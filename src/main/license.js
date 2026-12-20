/**
 * 授权激活（离线验签 + 永久授权 + 多席位）
 *
 * 设计要点：
 * - 激活码 = WW1-<base64url(payload)>.<base64url(Ed25519 签名)>，公钥编译进主进程，
 *   私钥只留在发行方手里。校验全程本地完成，不联网、不上传设备信息。
 * - 设备指纹只用于「本机席位登记 / 客服识别」，不是加密绑定：
 *   离线模式下不同设备之间不通信，无法跨设备统计已用席位。严格的多席位限制
 *   必须接入在线激活服务端（见 README「授权激活」章节）。
 * - 状态存 userData/license.json，与 lowdb 配置分离；原子写入（.tmp + rename）。
 * - 开发态（app.isPackaged === false）直接视为已授权，避免调试时反复输码。
 *
 * 对外只暴露快照，不回传完整激活码字符串，避免它被日志/界面意外泄露。
 */
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { app } from 'electron'
import PUBLIC_KEY_PEM from './licenseKeys.js'

const STATE_VERSION = 1
const CODE_PREFIX = 'WW1-'
const B64URL_RE = /^[A-Za-z0-9_-]+$/

let statePath = ''
let state = null
let devMode = true
let publicKey = null

function defaultState() {
  return {
    version: STATE_VERSION,
    deviceId: '',
    salt: '',
    activated: false,
    code: '',
    payload: null,
    activatedAt: '',
    devices: []
  }
}

function getPublicKey() {
  if (!publicKey) publicKey = crypto.createPublicKey(PUBLIC_KEY_PEM)
  return publicKey
}

// Windows 机器 GUID 比 hostname 稳定（改计算机名/重装应用不会变），用作设备指纹的主成分。
// reg.exe 是系统自带工具，1.5s 超时 + windowsHide，失败时静默回退到其他硬件信息。
function machineGuid() {
  if (process.platform !== 'win32') return Promise.resolve('')
  return new Promise((resolve) => {
    try {
      execFile(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { timeout: 1500, windowsHide: true, maxBuffer: 64 * 1024 },
        (err, stdout) => {
          if (err) return resolve('')
          const m = String(stdout || '').match(/MachineGuid\s+REG_SZ\s+([0-9a-zA-Z-]+)/i)
          resolve(m ? m[1] : '')
        }
      )
    } catch (_e) {
      resolve('')
    }
  })
}

async function ensureDeviceIdentity() {
  if (state.deviceId && state.salt) return
  if (!state.salt) state.salt = crypto.randomUUID ? crypto.randomUUID() : String(Date.now())
  const guid = await machineGuid()
  let username = ''
  let cpu = ''
  try { username = (os.userInfo() || {}).username || '' } catch (_e) { /* 某些受限环境无用户信息 */ }
  try { cpu = (os.cpus() && os.cpus()[0] && os.cpus()[0].model) || '' } catch (_e) { /* ignore */ }
  const material = [
    guid,
    os.hostname(),
    username,
    cpu,
    String(os.totalmem()),
    process.platform,
    process.arch,
    state.salt
  ].join('|')
  state.deviceId = crypto.createHash('sha256').update(material).digest('hex').slice(0, 24)
}

async function persist() {
  if (!statePath) return
  try {
    await fs.mkdir(path.dirname(statePath), { recursive: true })
    const tmp = `${statePath}.tmp`
    await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8')
    await fs.rename(tmp, statePath)
  } catch (e) {
    console.warn('[license] 状态写入失败:', e)
  }
}

function snapshot() {
  const payload = state && state.payload
  const seats = payload && Number(payload.seats) > 0 ? Number(payload.seats) : 0
  const devices = state && Array.isArray(state.devices) ? state.devices : []
  return {
    // licensed 是渲染层唯一需要关心的字段：开发态恒为 true
    licensed: devMode || !!(state && state.activated),
    devMode,
    activated: !!(state && state.activated),
    codeId: (payload && payload.id) || '',
    name: (payload && payload.name) || '',
    email: (payload && payload.email) || '',
    type: (payload && payload.type) || '',
    seats,
    seatsUsed: state && state.activated ? Math.max(1, devices.length) : 0,
    deviceId: (state && state.deviceId) || '',
    activatedAt: (state && state.activatedAt) || '',
    expiresAt: (payload && payload.expiresAt) || null
  }
}

/** 启动时调用：读取/初始化本地授权状态与设备指纹 */
export async function initLicense(userDataPath) {
  statePath = path.join(userDataPath, 'license.json')
  // WALLPAPER_LICENSE_ENFORCE=1 可在源码运行时模拟打包版的强制授权行为，方便验证激活引导
  devMode = !app.isPackaged && process.env.WALLPAPER_LICENSE_ENFORCE !== '1'
  try {
    const raw = await fs.readFile(statePath, 'utf8')
    const parsed = JSON.parse(raw)
    state = parsed && typeof parsed === 'object' && parsed.version === STATE_VERSION
      ? { ...defaultState(), ...parsed }
      : defaultState()
  } catch (_e) {
    state = defaultState()
  }
  await ensureDeviceIdentity()
  await persist()
  console.log('[license] 状态已就绪（' + (devMode ? '开发模式，自动授权' : (state.activated ? '已激活' : '未激活')) + '）')
  return snapshot()
}

/** 校验激活码的签名与字段；返回 payload 或明确错误码 */
function verifyCode(code) {
  if (typeof code !== 'string') return { ok: false, errorCode: 'invalid-format' }
  const normalized = code.trim().replace(/\s+/g, '')
  if (!normalized.startsWith(CODE_PREFIX)) return { ok: false, errorCode: 'invalid-format' }

  const body = normalized.slice(CODE_PREFIX.length)
  const dot = body.lastIndexOf('.')
  if (dot <= 0 || dot === body.length - 1) return { ok: false, errorCode: 'invalid-format' }
  const payloadB64 = body.slice(0, dot)
  const sigB64 = body.slice(dot + 1)
  if (!B64URL_RE.test(payloadB64) || !B64URL_RE.test(sigB64)) {
    return { ok: false, errorCode: 'invalid-format' }
  }

  let payload
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch (_e) {
    return { ok: false, errorCode: 'invalid-format' }
  }

  // 签名对象是 payload 的 base64url 原文，不是重新序列化后的 JSON
  let valid = false
  try {
    valid = crypto.verify(
      null,
      Buffer.from(payloadB64, 'utf8'),
      getPublicKey(),
      Buffer.from(sigB64, 'base64url')
    )
  } catch (_e) {
    valid = false
  }
  if (!valid) return { ok: false, errorCode: 'bad-signature' }

  if (!payload || typeof payload !== 'object') return { ok: false, errorCode: 'invalid-format' }
  if (payload.v !== 1) return { ok: false, errorCode: 'unsupported-version' }
  if (payload.type !== 'permanent') return { ok: false, errorCode: 'unsupported-type' }
  if (typeof payload.id !== 'string' || !payload.id.trim()) return { ok: false, errorCode: 'invalid-format' }
  const seats = Number(payload.seats)
  if (!Number.isInteger(seats) || seats < 1 || seats > 100) {
    return { ok: false, errorCode: 'invalid-seats' }
  }
  if (payload.expiresAt) {
    const t = Date.parse(payload.expiresAt)
    if (Number.isFinite(t) && t < Date.now()) return { ok: false, errorCode: 'expired' }
  }
  return { ok: true, payload: { ...payload, seats }, normalized }
}

/** 激活：先验签，再登记本机席位并持久化 */
export async function activateLicense(code) {
  const r = verifyCode(code)
  if (!r.ok) {
    console.warn('[license] 激活失败：' + r.errorCode)
    return { ...snapshot(), ok: false, errorCode: r.errorCode }
  }

  const devices = Array.isArray(state.devices) ? state.devices.slice() : []
  const now = new Date().toISOString()
  const idx = devices.findIndex((d) => d && d.deviceId === state.deviceId)
  if (idx >= 0) {
    // 同一台机器重复激活同一个/新的码：幂等更新本机登记项
    devices[idx] = { ...devices[idx], activatedAt: now, current: true }
  } else {
    // 离线模式只能看到本机登记：席位超限仅在「本机已被多个 deviceId 占用」时生效。
    // 跨设备强制上限需要在线激活服务，见 README。
    if (devices.length >= r.payload.seats) {
      return { ...snapshot(), ok: false, errorCode: 'seats-full' }
    }
    let label = ''
    try { label = os.hostname() } catch (_e) { /* ignore */ }
    devices.push({ deviceId: state.deviceId, label, activatedAt: now, current: true })
  }

  state.activated = true
  state.code = r.normalized
  state.payload = r.payload
  state.activatedAt = now
  state.devices = devices
  await persist()
  console.log('[license] 激活成功：' + r.payload.id + '（' + r.payload.seats + ' 席位）')
  return { ...snapshot(), ok: true }
}

/** 释放本机席位：清空授权状态，保留设备指纹 */
export async function deactivateLicense() {
  state.activated = false
  state.code = ''
  state.payload = null
  state.activatedAt = ''
  state.devices = []
  await persist()
  console.log('[license] 已释放本机授权')
  return { ...snapshot(), ok: true }
}

/** 渲染层查询当前授权状态 */
export function getLicenseStatus() {
  return snapshot()
}
