// 右上角律动效果配置：音乐播放器（配置项）与 设置面板（效果文件切换）共用同一份数据。
// 数据存放在 music.json 的 visualizer 字段（与播放列表同一集合），
// 任一侧修改后派发 VIZ_CHANGED_EVENT，另一侧据此实时刷新，避免两处配置分叉。
//
// 效果分三类：
//   1) 内置效果：本文件内的 BUILTIN_EFFECTS，render(ctx, env) 直接用 Canvas 画
//   2) 自定义 JS：用户本地 .js/.mjs，导出 render(ctx, env)（或 default / window.__mplayCustomEffect）
//   3) 自定义 HTML：用户本地 .html/.htm，由 <iframe> 承载，父页面通过 postMessage 推送每帧数据
//      —— 动态 import JS 在打包环境下有 CSP / 协议限制，HTML 是最稳的兜底方案

import { baseName } from './localMedia.js'

export const VIZ_CHANGED_EVENT = 'mplay-visualizer-changed'

// 默认配置
export const DEFAULT_VISUALIZER = {
  show: true,             // 是否显示右上角律动
  opacity: 0.85,          // 透明度 0.1 ~ 1
  size: 62,               // 大小（占窗口短边百分比，20 ~ 100）
  hideWhenStopped: false, // 音乐停止时是否隐藏（false = 持续展示空闲律动）
  effectId: 'ring',       // 当前选中的效果 id（内置 id 或自定义效果 id）
  effects: []             // 用户添加的效果文件 [{ id, name, path, kind: 'js' | 'html' }]
}

// ---------------------------------------------------------------------------
// 内置效果
// ---------------------------------------------------------------------------
function getArr(state, key, len) {
  let arr = state[key]
  if (!Array.isArray(arr) || arr.length !== len) {
    arr = new Array(len).fill(0)
    state[key] = arr
  }
  return arr
}

// 快起慢落：起跳迅速、回落缓，避免频谱抖动生硬
function ease(arr, i, target, up, down) {
  const prev = arr[i]
  arr[i] = target > prev ? prev + (target - prev) * up : prev + (target - prev) * down
  return arr[i]
}

// 取对数映射后的频谱值（0~1），让低频占比更高、视觉更均衡
function binAt(dataArray, bufferLength, frac, spread = 0.72) {
  const bin = Math.min(bufferLength - 1, Math.floor(Math.pow(frac, 1.5) * bufferLength * spread))
  return Math.max(0.03, (dataArray[bin] || 0) / 255)
}

// 1) 圆环频谱：中心柔光 + 脉冲内圈 + 径向频谱条（缓速自转）
function renderRing(env) {
  const { ctx, width: S, cx, cy, dataArray, bufferLength } = env
  const dt = env.dt || 1 / 60 // 与帧率解耦：mPlay 的律动循环已限制为 30fps
  const st = env.state
  const bars = 72
  const baseR = S * 0.22
  const maxLen = S * 0.2
  const hs = getArr(st, 'ring', bars)
  st.rot = (st.rot || 0) + dt * 0.21

  const glow = ctx.createRadialGradient(cx, cy, baseR * 0.2, cx, cy, baseR * 1.15)
  glow.addColorStop(0, 'rgba(124, 106, 255, 0.20)')
  glow.addColorStop(1, 'rgba(124, 106, 255, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, baseR * 1.15, 0, Math.PI * 2)
  ctx.fill()

  const bass = dataArray[2] / 255
  ctx.strokeStyle = 'rgba(124, 106, 255, 0.55)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, baseR - 10 + bass * 14, 0, Math.PI * 2)
  ctx.stroke()

  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, (S * 0.62 / bars) * 0.5)
  for (let i = 0; i < bars; i++) {
    const frac = i / bars
    const h = ease(hs, i, binAt(dataArray, bufferLength, frac), 0.55, 0.16)
    const len = h * maxLen
    const ang = st.rot + frac * Math.PI * 2 - Math.PI / 2
    const cosA = Math.cos(ang)
    const sinA = Math.sin(ang)
    ctx.strokeStyle = `hsla(${250 + frac * 40}, 85%, 68%, 0.92)`
    ctx.beginPath()
    ctx.moveTo(cx + cosA * baseR, cy + sinA * baseR)
    ctx.lineTo(cx + cosA * (baseR + len), cy + sinA * (baseR + len))
    ctx.stroke()
  }
}

// 2) 条形频谱：中间低频、两侧高频的镜像柱状
function renderBars(env) {
  const { ctx, width: S, cx, cy, dataArray, bufferLength } = env
  const n = 48
  const hs = getArr(env.state, 'bars', n)
  const totalW = S * 0.78
  const barW = totalW / n
  const baseY = cy + S * 0.26
  const maxH = S * 0.28

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, barW * 0.42)
  for (let i = 0; i < n; i++) {
    const half = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2 || 1) // 0=中心 1=边缘
    const h = ease(hs, i, binAt(dataArray, bufferLength, half, 0.68), 0.55, 0.14)
    const len = Math.max(2, h * maxH)
    const x = cx - totalW / 2 + i * barW + barW / 2
    ctx.strokeStyle = `hsla(${250 + half * 45}, 86%, 70%, 0.9)`
    ctx.beginPath()
    ctx.moveTo(x, baseY)
    ctx.lineTo(x, baseY - len)
    ctx.stroke()
  }
  ctx.restore()
}

// 3) 脉冲光环：低频驱动的同心圆扩散
function renderPulse(env) {
  const { ctx, width: S, cx, cy, dataArray, bufferLength } = env
  const dt = env.dt || 1 / 60
  const st = env.state
  const bass = (dataArray[2] || 0) / 255
  if (!Array.isArray(st.rings)) st.rings = []
  st.t = (st.t || 0) + dt

  const interval = 0.66 - bass * 0.34
  if (st.t > interval) {
    st.t = 0
    st.rings.push({ r: S * 0.1, a: 0.5 + bass * 0.45 })
  }
  // 清理已淡出的环，避免无限增长
  if (st.rings.length > 24) st.rings.splice(0, st.rings.length - 24)

  const baseR = S * 0.12 + bass * S * 0.035
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, baseR * 2.4)
  glow.addColorStop(0, `rgba(150, 130, 255, ${0.35 + bass * 0.35})`)
  glow.addColorStop(0.5, 'rgba(124, 106, 255, 0.12)')
  glow.addColorStop(1, 'rgba(124, 106, 255, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, baseR * 2.4, 0, Math.PI * 2)
  ctx.fill()

  ctx.lineWidth = Math.max(1.5, S * 0.004)
  for (let k = st.rings.length - 1; k >= 0; k--) {
    const rg = st.rings[k]
    rg.r += S * 0.348 * dt
    rg.a -= 0.66 * dt
    if (rg.a <= 0.01) {
      st.rings.splice(k, 1)
      continue
    }
    ctx.strokeStyle = `rgba(150, 130, 255, ${rg.a})`
    ctx.beginPath()
    ctx.arc(cx, cy, rg.r, 0, Math.PI * 2)
    ctx.stroke()
  }

  // 中心核心：频谱轮廓
  ctx.beginPath()
  const n = 96
  for (let i = 0; i <= n; i++) {
    const frac = i / n
    const ang = frac * Math.PI * 2 - Math.PI / 2
    const wobble = binAt(dataArray, bufferLength, Math.abs(Math.sin(frac * Math.PI))) * S * 0.035
    const r = baseR + wobble
    const x = cx + Math.cos(ang) * r
    const y = cy + Math.sin(ang) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.strokeStyle = 'rgba(180, 168, 255, 0.85)'
  ctx.lineWidth = 2
  ctx.stroke()
}

// 4) 轨道粒子：随频谱起伏的旋转粒子环
function renderOrbit(env) {
  const { ctx, width: S, cx, cy, dataArray, bufferLength } = env
  const dt = env.dt || 1 / 60
  const st = env.state
  const n = 72
  const hs = getArr(st, 'orbit', n)
  st.rot = (st.rot || 0) + dt * 0.48
  const baseR = S * 0.2
  const maxLen = S * 0.13

  ctx.save()
  ctx.strokeStyle = 'rgba(140, 120, 255, 0.22)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(cx, cy, baseR * 0.86, 0, Math.PI * 2)
  ctx.stroke()

  for (let i = 0; i < n; i++) {
    const frac = i / n
    const h = ease(hs, i, binAt(dataArray, bufferLength, frac), 0.5, 0.12)
    const ang = st.rot + frac * Math.PI * 2
    const r = baseR + h * maxLen
    const size = Math.max(1.4, h * S * 0.016)
    ctx.fillStyle = `hsla(${250 + frac * 60}, 88%, 72%, ${0.3 + h * 0.65})`
    ctx.beginPath()
    ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// 5) 星轨圆环：贴圈白齿频谱 + 双层方块点环 + 中心时间（参照用户截图）
function renderAuroraClock(env) {
  const { ctx, width: S, cx, cy, dataArray, bufferLength } = env
  const dt = env.dt || 1 / 30
  const st = env.state
  const bars = 96
  const hs = getArr(st, 'auroraBars', bars)
  const bass = (dataArray[2] || 0) / 255

  // 内外点环反向缓转，低频越高转得越快
  st.rot = (st.rot || 0) + dt * (0.13 + bass * 0.15)
  st.rot2 = (st.rot2 || 0) - dt * (0.085 + bass * 0.10)

  const R1 = S * 0.225      // 频谱齿根部半径
  const R2 = S * 0.342      // 中圈
  const R3 = S * 0.408      // 外圈
  const maxLen = S * 0.060
  const white = (a) => `rgba(228, 238, 255, ${a.toFixed(3)})`

  // 冷蓝柔光：低频时更亮，白色齿条落在这层雾上更像参考图
  const glow = ctx.createRadialGradient(cx, cy, R1 * 0.15, cx, cy, R3 * 1.10)
  glow.addColorStop(0, `rgba(120, 158, 255, ${(0.06 + bass * 0.10).toFixed(3)})`)
  glow.addColorStop(0.55, `rgba(108, 138, 235, ${(0.035 + bass * 0.05).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(100, 130, 220, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, R3 * 1.10, 0, Math.PI * 2)
  ctx.fill()

  // 齿根内的一条细圆，把频谱齿托住
  ctx.strokeStyle = white(0.15 + bass * 0.12)
  ctx.lineWidth = Math.max(1, S * 0.0022)
  ctx.beginPath()
  ctx.arc(cx, cy, R1 - S * 0.014, 0, Math.PI * 2)
  ctx.stroke()

  // 白齿频谱：低频从正上方起算，长度随频段起伏；基础长度抬高，整体更像刻度环
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.1, S * 0.0044)
  for (let i = 0; i < bars; i++) {
    const frac = i / bars
    const h = ease(hs, i, binAt(dataArray, bufferLength, frac, 0.92), 0.52, 0.15)
    const len = S * 0.016 + h * maxLen
    const ang = -Math.PI / 2 + frac * Math.PI * 2
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    ctx.strokeStyle = white(0.46 + h * 0.52)
    ctx.beginPath()
    ctx.moveTo(cx + ca * R1, cy + sa * R1)
    ctx.lineTo(cx + ca * (R1 + len), cy + sa * (R1 + len))
    ctx.stroke()
  }

  // 方块点环：只旋转位置、方块保持轴对齐（跟着转会变菱形，像噪点）
  const drawDots = (radius, count, size, rot, alpha, kick) => {
    const sz = Math.max(1, size) * (1 + bass * kick)
    for (let i = 0; i < count; i++) {
      const a = rot + (i / count) * Math.PI * 2
      const x = cx + Math.cos(a) * radius
      const y = cy + Math.sin(a) * radius
      // 明暗微差，避免一圈点像机器打印出来的
      const flick = 0.78 + 0.22 * Math.sin(i * 2.1 + rot * 3.0)
      ctx.fillStyle = white((alpha * flick + bass * 0.18))
      ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz)
    }
  }
  drawDots(R2, 52, S * 0.0105, st.rot, 0.40, 0.55)
  drawDots(R3, 72, S * 0.0072, st.rot2, 0.26, 0.50)

  // 中心时间与日期：每秒才重建字符串，避免每帧拼字符串
  const now = new Date()
  const sec = now.getSeconds()
  if (st.lastSec !== sec) {
    st.lastSec = sec
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    st.timeStr = hh + ':' + mm
    st.dateStr = (now.getMonth() + 1) + '月' + now.getDate() + '日'
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `300 ${Math.round(S * 0.094)}px "Segoe UI", "PingFang SC", system-ui, sans-serif`
  ctx.fillStyle = white(0.80 + bass * 0.15)
  ctx.shadowColor = `rgba(138, 172, 255, ${(0.30 + bass * 0.35).toFixed(3)})`
  ctx.shadowBlur = S * 0.026
  ctx.fillText(st.timeStr || '', cx, cy - S * 0.010)
  ctx.shadowBlur = 0
  ctx.font = `400 ${Math.round(S * 0.025)}px "Segoe UI", "PingFang SC", system-ui, sans-serif`
  ctx.fillStyle = white(0.46)
  ctx.fillText(st.dateStr || '', cx, cy + S * 0.058)
}

export const BUILTIN_EFFECTS = [
  { id: 'ring', name: '圆环频谱', desc: '径向频谱条 + 中心光晕，缓速自转', render: renderRing },
  { id: 'bars', name: '条形频谱', desc: '中间低频两侧高频的镜像柱状', render: renderBars },
  { id: 'pulse', name: '脉冲光环', desc: '低频驱动的同心圆扩散', render: renderPulse },
  { id: 'orbit', name: '轨道粒子', desc: '随频谱起伏的旋转粒子环', render: renderOrbit },
  { id: 'aurora', name: '星轨圆环', desc: '贴圈白齿频谱 + 双层方块点环，中心显示时间', render: renderAuroraClock }
]

export const DEFAULT_EFFECT_ID = BUILTIN_EFFECTS[0].id

// ---------------------------------------------------------------------------
// 效果文件
// ---------------------------------------------------------------------------
// 按扩展名判断承载方式：html/htm 用 iframe，其余按 JS 模块处理
export function effectKindOf(p) {
  const m = String(p || '').match(/\.([a-zA-Z0-9]+)$/)
  const ext = (m && m[1] ? m[1] : '').toLowerCase()
  return ext === 'html' || ext === 'htm' ? 'html' : 'js'
}

function normalizeEffects(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  list.forEach((it, i) => {
    if (!it || typeof it.path !== 'string' || !it.path) return
    if (seen.has(it.path)) return
    seen.add(it.path)
    out.push({
      id: (typeof it.id === 'string' && it.id) ? it.id : 'fx-' + i,
      name: (typeof it.name === 'string' && it.name) ? it.name : baseName(it.path),
      path: it.path,
      kind: (it.kind === 'html' || it.kind === 'js') ? it.kind : effectKindOf(it.path),
      builtin: false
    })
  })
  return out
}

// 全部可选效果：内置 + 历史自定义（不再提供添加入口，保留兼容旧配置）
export function getAllEffects(viz) {
  const v = normalizeVisualizer(viz)
  const builtin = BUILTIN_EFFECTS.map((e) => ({
    id: e.id,
    name: e.name,
    desc: e.desc,
    kind: 'builtin',
    builtin: true,
    render: e.render
  }))
  return builtin.concat(v.effects)
}

// 按 id 查效果，找不到时回退到第一个内置效果
export function findEffect(viz, id) {
  const all = getAllEffects(viz)
  return all.find((e) => e.id === id) || all[0]
}

// ---------------------------------------------------------------------------
// 读写
// ---------------------------------------------------------------------------
// 归一化：以默认值为底，逐字段校验并夹取范围，避免脏数据把画布画坏
export function normalizeVisualizer(v) {
  const out = Object.assign({}, DEFAULT_VISUALIZER)
  if (!v || typeof v !== 'object') return out
  if (typeof v.show === 'boolean') out.show = v.show
  if (typeof v.hideWhenStopped === 'boolean') out.hideWhenStopped = v.hideWhenStopped
  if (typeof v.opacity === 'number' && isFinite(v.opacity)) {
    out.opacity = Math.min(1, Math.max(0.1, v.opacity))
  }
  if (typeof v.size === 'number' && isFinite(v.size)) {
    out.size = Math.min(100, Math.max(20, v.size))
  }

  out.effects = normalizeEffects(v.effects)
  // 兼容旧版本：只存了 customEffectPath，没有 effects 列表
  if (!out.effects.length && typeof v.customEffectPath === 'string' && v.customEffectPath) {
    out.effects = [{
      id: 'fx-legacy',
      name: baseName(v.customEffectPath),
      path: v.customEffectPath,
      kind: effectKindOf(v.customEffectPath),
      builtin: false
    }]
    out.effectId = 'fx-legacy'
  }

  // effectId 必须真实存在，否则回退默认内置效果
  const validIds = BUILTIN_EFFECTS.map((e) => e.id).concat(out.effects.map((e) => e.id))
  out.effectId = validIds.includes(v.effectId) ? v.effectId : DEFAULT_EFFECT_ID
  return out
}

// 从数据层读取（mydb 由组件传入，即 this.mydb）
export function readVisualizer(mydb) {
  try {
    const saved = mydb('music').value() || {}
    return normalizeVisualizer(saved.visualizer)
  } catch (e) {
    console.warn('[visualizer] 读取配置失败:', e)
    return Object.assign({}, DEFAULT_VISUALIZER)
  }
}

// 写回数据层并广播变更。
// persist=false 用于拖动滑块过程中的实时预览（只广播、不落盘），松手时再落盘，避免高频 IPC 写盘。
export function writeVisualizer(mydb, viz, { persist = true, notify = true } = {}) {
  const normalized = normalizeVisualizer(viz)
  if (persist) {
    try {
      mydb('music').assign({ visualizer: normalized }).write()
    } catch (e) {
      console.warn('[visualizer] 保存配置失败:', e)
    }
  }
  if (notify) {
    window.dispatchEvent(new CustomEvent(VIZ_CHANGED_EVENT, { detail: normalized }))
  }
  return normalized
}

// ---------------------------------------------------------------------------
// 自定义 JS 效果加载
// ---------------------------------------------------------------------------
// 导出约定：render(ctx, env) / default / window.__mplayCustomEffect
// 读取文本 -> 同域 blob -> 动态 import，取到可调用的绘制函数
export async function loadCustomEffectFn(filePath) {
  if (!filePath) return null
  if (!window.electronAPI || typeof window.electronAPI.readTextFile !== 'function') {
    console.warn('[visualizer] 当前环境不支持读取文本文件')
    return null
  }
  const res = await window.electronAPI.readTextFile(filePath)
  if (!res || res.error) {
    console.warn('[visualizer] 读取自定义律动失败:', res && res.error)
    return null
  }
  const blob = new Blob([res.text], { type: 'text/javascript' })
  const url = URL.createObjectURL(blob)
  let mod = null
  try {
    mod = await import(/* @vite-ignore */ url)
  } catch (e) {
    console.warn('[visualizer] 自定义律动模块加载失败，可改用 .html 效果文件:', e)
  } finally {
    URL.revokeObjectURL(url)
  }
  if (mod) {
    const fn = mod.render || mod.default
    if (typeof fn === 'function') return fn
  }
  if (typeof window.__mplayCustomEffect === 'function') return window.__mplayCustomEffect
  console.warn('[visualizer] 需导出 render(ctx, env) 或 default(ctx, env)，或设置 window.__mplayCustomEffect')
  return null
}
