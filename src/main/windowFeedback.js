/**
 * windowFeedback.js
 * --------------------------------------------------------------------------
 * 「新开应用反馈」：前台窗口切换到另一个应用时，在它周围画一圈 240ms 的
 * 缩放光晕描边，观感接近 macOS / Linux 的窗口入场动效。
 *
 * 核心原则（与用户确认过的安全边界）：
 *   - 只读取目标窗口的位置（helper 进程 DwmGetWindowAttribute），
 *     **绝不调用 SetWindowPos / SetLayeredWindowAttributes 改动别人的窗口**；
 *   - 特效画在自己创建的透明置顶窗口里（focusable:false + ignoreMouseEvents），
 *     不抢焦点、不拦截鼠标、不进任务栏；
 *   - watcher 按需拉起，关闭开关立即退出，不常驻高频定时器。
 *
 * 受 wallpaper-helper/runtime 里的内置 Python 驱动，打包版无需用户装 Python。
 */
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow } from 'electron'

// 光晕层：边框 + 外发光，入场 240ms。prefers-reduced-motion 下缩到几乎瞬时。
const OVERLAY_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;overflow:hidden}
#glow{position:absolute;inset:3px;border:2px solid rgba(90,190,255,.92);border-radius:12px;
box-shadow:0 0 22px rgba(90,190,255,.42),inset 0 0 14px rgba(90,190,255,.16);
opacity:0;transform:scale(1.035)}
#glow.play{animation:wf .24s cubic-bezier(.2,.85,.3,1) forwards}
@keyframes wf{0%{opacity:0;transform:scale(1.035)}22%{opacity:1}100%{opacity:0;transform:scale(.995)}}
@media (prefers-reduced-motion:reduce){#glow.play{animation-duration:.01s}}
</style></head><body><div id="glow"></div><script>
window.__wfPlay=function(){var g=document.getElementById('glow');g.classList.remove('play');void g.offsetWidth;g.classList.add('play')};
</script></body></html>`

const DEDUPE_MS = 1200
const HIDE_MS = 280
const PAD = 5

let enabled = false
let stopping = false
let watcher = null
let watcherHandlers = null
let retryTimer = null
let overlay = null
let overlayReady = false
let hideTimer = null
let stdoutBuffer = ''
let lastHwnd = null
let lastAt = 0

function helperDirs() {
  const dirs = []
  if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'wallpaper-helper'))
  dirs.push(path.join(app.getAppPath(), 'wallpaper-helper'))
  dirs.push(path.join(__dirname, '..', 'wallpaper-helper'))
  dirs.push(path.join(process.cwd(), 'wallpaper-helper'))
  return [...new Set(dirs.filter(Boolean))]
}

function findWatcherScript() {
  for (const dir of helperDirs()) {
    const script = path.join(dir, 'foreground-watcher.py')
    try {
      if (fs.existsSync(script)) return script
    } catch (_e) { /* 继续 */ }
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
      try {
        if (fs.existsSync(exe)) return exe
      } catch (_e) { /* 继续 */ }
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

// Electron 自己的窗口（主窗口 / 光晕层）不能触发反馈，
// 否则沉浸式模式下点击桌面就会闪一圈。用原生 HWND 精确排除。
function isOwnWindow(hwnd) {
  const target = String(hwnd || '').toLowerCase()
  if (!target.startsWith('0x')) return false
  for (const w of BrowserWindow.getAllWindows()) {
    let handle
    try { handle = w.getNativeWindowHandle() } catch (_e) { continue }
    if (!handle || handle.length === 0) continue
    let value
    try {
      value = handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0))
    } catch (_e) {
      continue
    }
    if (`0x${value.toString(16)}` === target) return true
  }
  return false
}

function ensureOverlay() {
  if (overlay && !overlay.isDestroyed()) return overlay
  overlayReady = false
  overlay = new BrowserWindow({
    x: -10000,
    y: -10000,
    width: 1,
    height: 1,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false
    }
  })
  // 鼠标完全穿透：光晕只是视觉反馈，不能挡住用户对目标窗口的操作
  overlay.setIgnoreMouseEvents(true)
  overlay.webContents.on('did-finish-load', () => { overlayReady = true })
  overlay.on('closed', () => {
    overlay = null
    overlayReady = false
  })
  overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(OVERLAY_HTML)}`)
  return overlay
}

function playFeedback(rect) {
  if (!enabled || stopping) return
  if (!app.isPackaged) {
    console.log('[window-feedback] 光晕触发:', `${rect.w}x${rect.h} @${rect.x},${rect.y}`, rect.title || '')
  }
  const w = ensureOverlay()
  w.setBounds({
    x: Math.round(rect.x - PAD),
    y: Math.round(rect.y - PAD),
    width: Math.max(20, Math.round(rect.w + PAD * 2)),
    height: Math.max(20, Math.round(rect.h + PAD * 2))
  })
  // showInactive 不会把焦点从新窗口抢走
  if (!w.isVisible()) w.showInactive()

  const fire = () => {
    if (w.isDestroyed()) return
    w.webContents.executeJavaScript('window.__wfPlay && window.__wfPlay()').catch(() => { /* ignore */ })
  }
  if (overlayReady) fire()
  else w.webContents.once('did-finish-load', fire)

  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    hideTimer = null
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) overlay.hide()
  }, HIDE_MS)
}

function handleLine(line) {
  let msg
  try {
    msg = JSON.parse(line)
  } catch (_e) {
    return
  }
  if (!msg || msg.event !== 'foreground') return
  if (!msg.pid || msg.pid === process.pid) return
  if (isOwnWindow(msg.hwnd)) return
  if (![msg.x, msg.y, msg.w, msg.h].every(Number.isFinite)) return

  const now = Date.now()
  if (msg.hwnd === lastHwnd && now - lastAt < DEDUPE_MS) return
  lastHwnd = msg.hwnd
  lastAt = now
  playFeedback(msg)
}

function detachWatcher(child) {
  if (!watcherHandlers) return
  const { onOut, onErr, onError, onExit } = watcherHandlers
  child.stdout.removeListener('data', onOut)
  child.stderr.removeListener('data', onErr)
  child.removeListener('error', onError)
  child.removeListener('exit', onExit)
  watcherHandlers = null
}

function startWatcher() {
  if (watcher || !enabled || stopping || process.platform !== 'win32') return
  const script = findWatcherScript()
  const python = findPython()
  if (!script || !python) {
    console.warn('[window-feedback] 找不到 foreground-watcher.py 或 Python，已跳过:', { script, python })
    return
  }

  let child
  try {
    child = spawn(python, [script, '--parent-pid', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  } catch (e) {
    console.error('[window-feedback] 启动监视器失败:', e.message)
    return
  }
  watcher = child
  stdoutBuffer = ''
  lastHwnd = null
  lastAt = 0

  const onOut = (chunk) => {
    stdoutBuffer += chunk.toString('utf8')
    const lines = stdoutBuffer.split('\n')
    stdoutBuffer = lines.pop() || ''
    for (const line of lines) {
      if (line.trim()) handleLine(line.trim())
    }
  }
  const onErr = (chunk) => {
    const text = chunk.toString('utf8').trim()
    if (text) console.error('[window-feedback] watcher:', text)
  }
  const onError = (e) => console.error('[window-feedback] watcher error:', e.message)
  const onExit = () => {
    detachWatcher(child)
    if (watcher === child) watcher = null
    // watcher 意外退出（Python 崩溃 / 用户杀进程）时重试一次；
    // 用户主动关闭或应用退出时 enabled/stopping 会阻止重试。
    if (enabled && !stopping && !retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null
        startWatcher()
      }, 1500)
    }
  }
  watcherHandlers = { onOut, onErr, onError, onExit }
  child.stdout.on('data', onOut)
  child.stderr.on('data', onErr)
  child.on('error', onError)
  child.on('exit', onExit)
}

function stopWatcher() {
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  const child = watcher
  if (child) {
    watcher = null
    detachWatcher(child)
    try { child.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`) } catch (_e) { /* ignore */ }
    // 给 watcher 一点时间优雅退出；超时强杀，避免残留进程
    const killTimer = setTimeout(() => {
      try { child.kill() } catch (_e) { /* ignore */ }
    }, 500)
    if (killTimer.unref) killTimer.unref()
  }
  if (hideTimer) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
  if (overlay && !overlay.isDestroyed()) {
    overlay.destroy()
  }
  overlay = null
  overlayReady = false
  lastHwnd = null
  lastAt = 0
}

/** 渲染层上报设置值（默认开启）；只在值变化时真正启停。 */
export function setWindowFeedbackEnabled(on) {
  const next = !!on
  if (next === enabled) return
  enabled = next
  if (enabled) {
    stopping = false
    startWatcher()
  } else {
    stopWatcher()
  }
}

/** 退出应用时调用：永久停止并释放所有监听，不再重试。 */
export function stopWindowFeedback() {
  stopping = true
  enabled = false
  stopWatcher()
}
