/**
 * catchlightPet.js
 * --------------------------------------------------------------------------
 * 「眸光少女 · 桌面伙伴」：把 Catchlight 2.5D 角色做成一个常驻屏幕右下角的
 * 透明置顶浮窗，可在设置面板里显示/隐藏、切换角色模型、调整尺寸。
 *
 * 设计边界（与 windowFeedback 同源的安全约定）：
 *   - 只画自己的窗口，绝不改动其它程序窗口（无 SetWindowPos / 分层属性）；
 *   - focusable:false + skipTaskbar:true，不抢焦点、不进任务栏；
 *   - 点击穿透：setIgnoreMouseEvents(true, { forward:true })，鼠标点击落到下层；
 *     全局光标位置由主进程轮询 screen.getCursorScreenPoint() 推给页面，保留
 *     视线跟随与靠近问候；
 *   - 隐藏时用 hide() 而非 destroy()，避免每次显示都重新解析 ~19MB 的
 *     wasm+模型单文件；退出应用时再彻底销毁。
 *
 * 定位：贴主显示器 workArea（排除任务栏）右下角，留边距；显示器/分辨率
 * 变化时重新贴合。
 *
 * 模型：HTML 内联一份默认模型（builtin:lan）保证零外链可用；运行时可通过
 *   window.__clSetModel(base64) 热切换到其它 .clm。源码在 public/models/，
 *   构建后随渲染资源落到 out/renderer/models/；用户导入的放 userData/models/。
 *   切换时读取字节注入浮窗。
 */
import { app, BrowserWindow, screen, dialog } from 'electron'
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const MARGIN_R = 18
const MARGIN_B = 22

// 尺寸：只由宽度控制，高度按固定 4:3 宽高比等比推导（与渲染层 appSettings 保持一致）。
const PET_ASPECT = 480 / 360
const DEFAULT_SIZE = { w: 360, h: 480 }
const SIZE_MIN = { w: 160, h: 214 }
const SIZE_MAX = { w: 640, h: 854 }

let petW = DEFAULT_SIZE.w
let petH = DEFAULT_SIZE.h

// 内置角色：id -> { name, file }。文件随构建产物放在 renderer 资源目录的 models/ 下。
const BUILTIN_MODELS = [
  { id: 'builtin:lan', name: '眸光少女 · Lan', file: 'lan.clm', builtin: true },
  { id: 'builtin:linai', name: '琳奈 · Linai', file: 'linai.clm', builtin: true },
  { id: 'builtin:feibi', name: '菲比 · Feibi', file: 'feibi.clm', builtin: true },
  { id: 'builtin:phrolova', name: '弗洛洛 · Phrolova', file: 'phrolova.clm', builtin: true },
  { id: 'builtin:lupa', name: '露帕 · Lupa', file: 'lupa.clm', builtin: true }
]

let pet = null
let enabled = false
let loadFailed = false
let activeModelId = 'builtin:lan' // HTML 内联的默认模型，无需首次注入
let cursorTimer = null
let lastCursor = { x: -9999, y: -9999 }
let lastCursorSentAt = 0

// 全屏避让：前台应用全屏（游戏 / 视频）盖住主显示器时，浮窗隐藏让位，
// 绝不压在其它应用的全屏画面之上；退出全屏再恢复。
let suppressed = false
let fsWatch = null
let fsHandlers = null
let fsRetryTimer = null
let fsShowTimer = null
let fsStateKnown = false
let fsBuffer = ''

function userModelsDir() {
  return path.join(app.getPath('userData'), 'models')
}
// 资源目录要和渲染层保持一致：开发时 public/ 是源，打包后只有 out/renderer/。
// 按「文件是否存在」选根，避免打包后仍去 app.asar/public/ 找文件（必然 ENOENT）。
function rendererResourceRoot() {
  const appPath = app.getAppPath()
  const candidates = app.isPackaged
    ? [path.join(appPath, 'out', 'renderer'), path.join(appPath, 'renderer')]
    : [
        path.join(appPath, 'public'),
        path.join(appPath, 'out', 'renderer'),
        path.join(process.cwd(), 'public'),
        path.join(process.cwd(), 'out', 'renderer')
      ]
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, 'catchlight-muse.html'))) return dir
    } catch (_e) { /* 继续候选 */ }
  }
  return candidates[0]
}
function builtinModelsDir() {
  return path.join(rendererResourceRoot(), 'models')
}
function petPageFile() {
  return path.join(rendererResourceRoot(), 'catchlight-muse.html')
}

function clampSize(w, _h) {
  // 忽略传入的高度，始终按宽度等比推导，保证任何入口缩放后比例不变
  let nw = Math.round(Number(w) || DEFAULT_SIZE.w)
  nw = Math.max(SIZE_MIN.w, Math.min(SIZE_MAX.w, nw))
  let nh = Math.round(nw * PET_ASPECT)
  nh = Math.max(SIZE_MIN.h, Math.min(SIZE_MAX.h, nh))
  return { w: nw, h: nh }
}

/** 贴主显示器工作区右下角；窗口尚不存在时不做事。 */
function placeBottomRight() {
  if (!pet || pet.isDestroyed()) return
  try {
    const area = screen.getPrimaryDisplay().workArea
    const x = Math.round(area.x + area.width - petW - MARGIN_R)
    const y = Math.round(area.y + area.height - petH - MARGIN_B)
    pet.setBounds({ x, y, width: petW, height: petH })
  } catch (e) {
    // 极端多屏/无显示器环境下保持默认位置即可
  }
}

function resolveModelFile(id) {
  if (!id) return null
  if (id.startsWith('builtin:')) {
    const m = BUILTIN_MODELS.find(x => x.id === id)
    if (!m) return null
    return path.join(builtinModelsDir(), m.file)
  }
  if (id.startsWith('user:')) {
    const name = id.slice(5)
    // 防目录穿越：只接受纯文件名
    if (!name || name !== path.basename(name) || !/\.clm$/i.test(name)) return null
    return path.join(userModelsDir(), name)
  }
  return null
}

/** 等待浮窗页面就绪后，注入模型字节并热切换。 */
async function injectModel(id) {
  const file = resolveModelFile(id)
  if (!file || !fs.existsSync(file)) {
    console.warn('[catchlight-pet] model not found:', id, file)
    return
  }
  const w = pet
  if (!w || w.isDestroyed()) return
  try {
    const b64 = fs.readFileSync(file).toString('base64')
    const js =
      "(async()=>{let n=0;while(!(window.__clReady&&window.__clSetModel)&&n<150){" +
      "await new Promise(r=>setTimeout(r,100));n++}" +
      "if(!window.__clSetModel)throw new Error('page api not ready');" +
      "await window.__clSetModel('" + b64 + "');return true})()"
    await w.webContents.executeJavaScript(js)
    activeModelId = id
    console.log('[catchlight-pet] model switched to', id)
  } catch (e) {
    console.error('[catchlight-pet] inject model failed:', e.message)
  }
}

function ensurePet() {
  if (pet && !pet.isDestroyed()) return pet
  loadFailed = false
  pet = new BrowserWindow({
    width: petW,
    height: petH,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false,
      // 壁纸单文件是本地 file://，允许 file 访问自身即可
      webSecurity: true
    }
  })
  // 不抢焦点：show 时用 showInactive；screen-saver 在 macOS 上也能压住普通全屏空间
  pet.setAlwaysOnTop(true, 'screen-saver')
  // 点击穿透：鼠标点击落到下层桌面/壁纸；forward 保留 mousemove 转发，视线跟随仍生效
  pet.setIgnoreMouseEvents(true, { forward: true })
  pet.on('closed', () => { pet = null })
  // 页面就绪后，若目标模型不是内联默认，则注入之。
  pet.webContents.once('did-finish-load', () => {
    if (activeModelId !== 'builtin:lan') injectModel(activeModelId)
  })
  try {
    const file = petPageFile()
    if (!fs.existsSync(file)) {
      loadFailed = true
      console.error('[catchlight-pet] 浮窗页面不存在:', file)
    } else {
      // loadFile 自动处理 asar 路径与 query（?pet=1），比手工拼 file:// URL 稳
      pet.loadFile(file, { query: { pet: '1' } }).catch(e => {
        loadFailed = true
        console.error('[catchlight-pet] 加载失败:', e.message)
      })
    }
  } catch (e) {
    loadFailed = true
    console.error('[catchlight-pet] 加载失败:', e.message)
  }
  return pet
}

/* ---------- 全屏避让（只读监视前台窗口） ---------- */

function helperDirs() {
  const dirs = []
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'wallpaper-helper'))
  dirs.push(path.join(app.getAppPath(), 'wallpaper-helper'))
  if (typeof __dirname === 'string') dirs.push(path.join(__dirname, '..', 'wallpaper-helper'))
  dirs.push(path.join(process.cwd(), 'wallpaper-helper'))
  return [...new Set(dirs.filter(Boolean))]
}

function findFullscreenScript() {
  for (const dir of helperDirs()) {
    const script = path.join(dir, 'fullscreen-watch.py')
    try { if (fs.existsSync(script)) return script } catch (_e) { /* 继续 */ }
  }
  return null
}

function findPython() {
  for (const dir of helperDirs()) {
    for (const rel of [
      ['runtime', 'python.exe'],
      ['runtime', 'python3.exe'],
      ['runtime', 'bin', 'python.exe']
    ]) {
      const exe = path.join(dir, ...rel)
      try { if (fs.existsSync(exe)) return exe } catch (_e) { /* 继续 */ }
    }
  }
  for (const name of ['python.exe', 'python3.exe', 'python', 'python3']) {
    try {
      const lines = execFileSync('where', [name], {
        windowsHide: true, encoding: 'utf8', timeout: 3000
      }).trim().split(/\r?\n/)
      if (lines[0] && fs.existsSync(lines[0])) return lines[0]
    } catch (_e) { /* 继续 */ }
  }
  return null
}

// 全屏窗口所在显示器与浮窗所在的主显示器是否有重叠（外接屏全屏不影响主屏伙伴）
function monitorHitsPrimary(mon) {
  if (!Array.isArray(mon) || mon.length !== 4) return true
  try {
    const d = screen.getPrimaryDisplay()
    const sf = d.scaleFactor || 1
    const l = mon[0] / sf
    const t = mon[1] / sf
    const r = mon[2] / sf
    const b = mon[3] / sf
    const p = d.bounds
    return r > p.x + 2 && l < p.x + p.width - 2 && b > p.y + 2 && t < p.y + p.height - 2
  } catch (_e) { return true }
}

function applyFullscreenState(on) {
  const next = !!on
  if (next === suppressed) return
  suppressed = next
  console.log('[catchlight-pet] fullscreen', suppressed ? 'enter -> hide pet' : 'leave -> restore pet')
  if (!enabled || !pet || pet.isDestroyed()) return
  if (suppressed) {
    if (pet.isVisible()) pet.hide()
  } else {
    showPetWindow()
  }
}

function showPetWindow() {
  if (!enabled || suppressed || !pet || pet.isDestroyed()) return
  placeBottomRight()
  try { pet.setAlwaysOnTop(true, 'screen-saver') } catch (_e) { /* ignore */ }
  if (!pet.isVisible()) pet.showInactive()
}

function detachFsWatcher(child) {
  if (!fsHandlers) return
  const { onOut, onErr, onError, onExit } = fsHandlers
  child.stdout.removeListener('data', onOut)
  child.stderr.removeListener('data', onErr)
  child.removeListener('error', onError)
  child.removeListener('exit', onExit)
  fsHandlers = null
}

function markFsStateKnown() {
  if (fsStateKnown) return
  fsStateKnown = true
  if (fsShowTimer) { clearTimeout(fsShowTimer); fsShowTimer = null }
  // 确认前台不是主屏全屏之后才真正显示，避免切开关时在全屏画面上闪一下
  if (enabled && !suppressed) showPetWindow()
}

function handleFsLine(line) {
  let msg
  try { msg = JSON.parse(line) } catch (_e) { return }
  if (!msg || msg.event !== 'fullscreen') return
  if (!msg.fullscreen) {
    applyFullscreenState(false)
    markFsStateKnown()
    return
  }
  // 本应用自己的窗口全屏不算；其它应用全屏但不在主屏也不影响伙伴
  if (msg.pid && msg.pid === process.pid) {
    applyFullscreenState(false)
    markFsStateKnown()
    return
  }
  if (!monitorHitsPrimary(msg.monitor)) {
    applyFullscreenState(false)
    markFsStateKnown()
    return
  }
  applyFullscreenState(true)
  markFsStateKnown()
}

function startFullscreenWatch() {
  if (fsWatch || !enabled || process.platform !== 'win32') return
  const script = findFullscreenScript()
  const python = findPython()
  if (!script || !python) {
    console.warn('[catchlight-pet] 找不到 fullscreen-watch.py 或 Python，全屏避让不可用:', { script, python })
    return
  }
  let child
  try {
    child = spawn(python, [script, '--parent-pid', String(process.pid)], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
    })
  } catch (e) {
    console.error('[catchlight-pet] 启动全屏监视器失败:', e.message)
    return
  }
  fsWatch = child
  fsBuffer = ''
  const onOut = chunk => {
    fsBuffer += chunk.toString('utf8')
    const lines = fsBuffer.split('\n')
    fsBuffer = lines.pop() || ''
    for (const line of lines) {
      const t = line.trim()
      if (t) handleFsLine(t)
    }
  }
  const onErr = chunk => {
    const text = chunk.toString('utf8').trim()
    if (text) console.error('[catchlight-pet] fullscreen-watch:', text)
  }
  const onError = e => console.error('[catchlight-pet] fullscreen-watch error:', e.message)
  const onExit = () => {
    detachFsWatcher(child)
    if (fsWatch === child) fsWatch = null
    // 意外退出时重试一次；主动关闭/停用由 enabled 拦住
    if (enabled && !fsRetryTimer) {
      fsRetryTimer = setTimeout(() => {
        fsRetryTimer = null
        startFullscreenWatch()
      }, 1500)
    }
  }
  fsHandlers = { onOut, onErr, onError, onExit }
  child.stdout.on('data', onOut)
  child.stderr.on('data', onErr)
  child.on('error', onError)
  child.on('exit', onExit)
}

function stopFullscreenWatch() {
  if (fsRetryTimer) { clearTimeout(fsRetryTimer); fsRetryTimer = null }
  if (fsShowTimer) { clearTimeout(fsShowTimer); fsShowTimer = null }
  fsStateKnown = false
  const child = fsWatch
  if (child) {
    fsWatch = null
    detachFsWatcher(child)
    try { child.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n') } catch (_e) { /* ignore */ }
    const killTimer = setTimeout(() => { try { child.kill() } catch (_e) { /* ignore */ } }, 500)
    if (killTimer.unref) killTimer.unref()
  }
  fsBuffer = ''
  suppressed = false
}

/**
 * 全屏光标跟随：点击穿透后浮窗收不到外部鼠标事件，这里轮询系统光标位置，
 * 换算成窗口内坐标推给页面（视线跟随 / 靠近问候），约 30fps、仅移动时发。
 */
function startCursorFeed() {
  if (cursorTimer) return
  cursorTimer = setInterval(() => {
    if (!enabled || suppressed || !pet || pet.isDestroyed() || !pet.isVisible()) return
    let pt
    try { pt = screen.getCursorScreenPoint() } catch (_e) { return }
    const moved = Math.abs(pt.x - lastCursor.x) >= 2 || Math.abs(pt.y - lastCursor.y) >= 2
    const now = Date.now()
    if (!moved && now - lastCursorSentAt < 1000) return
    lastCursor = pt
    lastCursorSentAt = now
    const b = pet.getBounds()
    const x = Math.round(pt.x - b.x)
    const y = Math.round(pt.y - b.y)
    try {
      pet.webContents.executeJavaScript(
        'window.__clPetCursor && window.__clPetCursor(' + x + ',' + y + ')'
      ).catch(() => {})
    } catch (_e) { /* ignore */ }
  }, 33)
}
function stopCursorFeed() {
  if (cursorTimer) { clearInterval(cursorTimer); cursorTimer = null }
  lastCursor = { x: -9999, y: -9999 }
}

/** 渲染层设置值变化时调用；只在值真的变化时显示/隐藏。 */
export function setCatchlightPetEnabled(on) {
  const next = !!on
  if (next === enabled) return
  enabled = next
  if (enabled) {
    const w = ensurePet()
    if (!w || loadFailed) return
    placeBottomRight()
    screen.on('display-metrics-changed', placeBottomRight)
    startFullscreenWatch()
    if (fsWatch) {
      // 等监视器报出第一帧前台状态再决定是否显示（~200ms）；超时兜底显示
      if (fsShowTimer) clearTimeout(fsShowTimer)
      fsShowTimer = setTimeout(() => {
        fsShowTimer = null
        markFsStateKnown()
      }, 1200)
    } else {
      markFsStateKnown()
    }
    startCursorFeed()
  } else {
    stopCursorFeed()
    stopFullscreenWatch()
    try { screen.removeListener('display-metrics-changed', placeBottomRight) } catch (_e) { /* ignore */ }
    if (pet && !pet.isDestroyed() && pet.isVisible()) pet.hide()
  }
}

/** 切换角色模型（渲染层选择后调用）。 */
export function setCatchlightPetModel(id) {
  if (!id || id === activeModelId) return
  activeModelId = id
  if (enabled && pet && !pet.isDestroyed()) injectModel(id)
}

/** 调整浮窗尺寸（等比缩放），实时生效。 */
export function setCatchlightPetSize(w, h) {
  const sz = clampSize(w, h)
  petW = sz.w
  petH = sz.h
  if (enabled && pet && !pet.isDestroyed()) placeBottomRight()
  return sz
}

/** 列出可选角色：内置 + 用户导入（userData/models/*.clm）。 */
export function listCatchlightPetModels() {
  const out = BUILTIN_MODELS.map(m => ({ ...m }))
  try {
    const dir = userModelsDir()
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (!/\.clm$/i.test(f)) continue
        out.push({ id: 'user:' + f, name: f.replace(/\.clm$/i, ''), file: f, builtin: false })
      }
    }
  } catch (e) { /* ignore */ }
  return out
}

/** 导入 .clm：弹对话框选文件 -> 复制到 userData/models -> 返回新列表。 */
export async function importCatchlightPetModel() {
  try {
    const res = await dialog.showOpenDialog({
      title: '导入角色模型 (.clm)',
      properties: ['openFile'],
      filters: [{ name: 'Catchlight 模型', extensions: ['clm'] }]
    })
    if (res.canceled || !res.filePaths || !res.filePaths.length) return null
    const src = res.filePaths[0]
    const dir = userModelsDir()
    fs.mkdirSync(dir, { recursive: true })
    let name = path.basename(src)
    // 同名去重
    let dest = path.join(dir, name)
    let i = 2
    while (fs.existsSync(dest)) {
      name = path.basename(src, '.clm') + '-' + i + '.clm'
      dest = path.join(dir, name)
      i++
    }
    fs.copyFileSync(src, dest)
    return listCatchlightPetModels()
  } catch (e) {
    console.error('[catchlight-pet] import failed:', e.message)
    return null
  }
}

/** 删除用户导入的模型；内置不可删。返回新列表。 */
export function deleteCatchlightPetModel(id) {
  if (!id || !id.startsWith('user:')) return listCatchlightPetModels()
  const name = id.slice(5)
  if (name !== path.basename(name) || !/\.clm$/i.test(name)) return listCatchlightPetModels()
  const file = path.join(userModelsDir(), name)
  try { if (fs.existsSync(file)) fs.unlinkSync(file) } catch (_e) { /* ignore */ }
  if (activeModelId === id) {
    activeModelId = 'builtin:lan'
    if (enabled && pet && !pet.isDestroyed()) injectModel(activeModelId)
  }
  return listCatchlightPetModels()
}

/** 由渲染层转发音乐律动，注入浮窗里的角色（wallpapermusic 事件）。 */
export function pushCatchlightPetMusic(level, bass, beat, playing) {
  if (!enabled || !pet || pet.isDestroyed()) return
  const lv = Math.round((Number(level) || 0) * 1000) / 1000
  const bs = Math.round((Number(bass) || 0) * 1000) / 1000
  const bt = Math.round((Number(beat) || 0) * 1000) / 1000
  const pl = !!playing
  const js =
    "try{window.dispatchEvent(new CustomEvent('wallpapermusic',{detail:{level:" +
    lv + ",bass:" + bs + ",beat:" + bt + ",playing:" + pl + "}}))}catch(e){}"
  try { pet.webContents.executeJavaScript(js) } catch (_e) { /* 未加载完成忽略 */ }
}

/** 退出应用：永久关闭并释放窗口与监听。 */
export function stopCatchlightPet() {
  enabled = false
  stopCursorFeed()
  stopFullscreenWatch()
  try { screen.removeListener('display-metrics-changed', placeBottomRight) } catch (_e) { /* ignore */ }
  if (pet && !pet.isDestroyed()) {
    pet.destroy()
  }
  pet = null
}
