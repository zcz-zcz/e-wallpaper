/**
 * wallpaperBridge.js
 * --------------------------------------------------------------------------
 * 主进程侧的「壁纸挂载」桥接层。
 *
 * 职责：
 *   - 找到并拉起 wallpaper-helper.exe（独立 native helper 进程）；
 *   - 通过 stdio 与它用 JSON 行协议通信：attach（挂载到桌面背景）/ detach（还原）；
 *   - 把挂载结果（wallpaper-status）回报给渲染进程，供 UI 决策（如隐藏控制条）。
 *
 * 设计要点：
 *   - Electron 只负责渲染壁纸内容；helper 负责把窗口挂到 Windows 桌面背景层（WorkerW）。
 *   - 若找不到 helper exe（用户尚未编译），自动降级：lite 模式仍是独立无边框窗口，
 *     只是不再「嵌进桌面背景」，功能照常可用。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app, screen } from 'electron'

let helper = null
let getWin = null
let available = false
let attached = false
let waitReady = null
let buffer = ''
let attachTimer = null
let readyTimer = null
// 缓存当前性能档位：helper 崩溃重启 / 首次启动时都要重新下发一次
let pendingPerfMode = 'balanced'
// 保存 helper 子进程的监听回调，shutdown 时成对移除：避免 kill() 触发的 exit/error
// 回调在关闭后继续 emitStatus，也避免旧实例回调串扰到新 helper。
let helperHandlers = null

function clearReadyTimer() {
  if (readyTimer) { clearTimeout(readyTimer); readyTimer = null }
}

// 优先找编译好的 .exe；找不到时回退到 .py（用系统 Python 运行，无需 C++ 编译器）。
// 返回 { file, kind: 'exe' | 'py' } 或 null。
function findHelper() {
  const dirs = [
    path.join(process.resourcesPath || '', 'wallpaper-helper'),
    path.join(app.getAppPath(), 'wallpaper-helper'),
    path.join(__dirname, '..', 'wallpaper-helper'),
    path.join(__dirname, 'wallpaper-helper'),
    path.join(process.cwd(), 'wallpaper-helper')
  ]
  for (const dir of dirs) {
    try {
      if (!dir || !fs.existsSync(dir)) continue
    } catch (_e) {
      continue
    }
    const exe = path.join(dir, 'wallpaper-helper.exe')
    if (fs.existsSync(exe)) return { file: exe, kind: 'exe' }
    const py = path.join(dir, 'wallpaper-helper.py')
    if (fs.existsSync(py)) return { file: py, kind: 'py' }
  }
  console.error('[wallpaper-helper] 在所有候选目录都找不到 wallpaper-helper(.exe/.py)，无法挂载壁纸')
  return null
}

// 解析可用的 python 解释器（用于运行 .py 版 helper）。
// 优先级：① 项目自带的 runtime/python.exe（零外部依赖，已随工程打包）；
//          ② 系统 PATH 上的 python / py 启动器（兜底）。
function findPythonInterpreter(helperDir) {
  // 1) 工程内自带的 Python 运行时（wallpaper-helper/runtime/python.exe）
  const bundled = [
    path.join(helperDir, 'runtime', 'python.exe'),
    path.join(helperDir, 'runtime', 'python3.exe'),
    path.join(helperDir, 'runtime', 'bin', 'python.exe')
  ]
  for (const p of bundled) {
    try {
      if (p && fs.existsSync(p)) return p
    } catch (_e) {
      /* 继续 */
    }
  }
  // 2) 系统 PATH 兜底
  return findPython()
}

// 在系统 PATH 上查找 python 解释器（兜底用）。
function findPython() {
  const names = ['python.exe', 'python3.exe', 'python', 'python3', 'py.exe', 'py']
  for (const n of names) {
    try {
      const resolved = require('node:child_process')
        .execSync(`where ${n}`, { windowsHide: true })
        .toString()
        .trim()
        .split(/\r?\n/)[0]
      if (resolved && fs.existsSync(resolved)) return resolved
    } catch (_e) {
      /* 继续尝试下一个 */
    }
  }
  return null
}

function emitStatus(s) {
  const win = getWin && getWin()
  if (win && win.webContents) {
    try {
      win.webContents.send('wallpaper-status', s)
    } catch (_e) {
      /* ignore */
    }
  }
  // 同时在主进程控制台也打一条，便于开发模式直接看（打包后无终端时以 UI toast 为准）
  if (s && s.error) {
    console.error('[wallpaper-helper] 壁纸状态:', JSON.stringify(s))
  }
}

function send(msg) {
  if (helper && helper.stdin && helper.stdin.writable) {
    try {
      helper.stdin.write(JSON.stringify(msg) + '\n')
    } catch (_e) {
      /* ignore */
    }
  }
}

/**
 * 强制把内容区重设为整屏。helper 改了 Win32 样式/reparent 后，Electron 内部的
 * contentSize 缓存仍可能停在旧值，导致 webContents 不铺满（白边）或休眠唤醒后错位。
 * 挂载成功、休眠唤醒都会调用它，驱动 Electron 重排 webContents。
 */
export function refreshWallpaperBounds() {
  if (!attached) return
  try {
    const disp = screen.getPrimaryDisplay()
    const b = disp && disp.bounds
    if (!b) return
    const w = getWin && getWin()
    if (w && typeof w.setContentBounds === 'function') {
      w.setContentBounds({ x: b.x, y: b.y, width: b.width, height: b.height })
    }
  } catch (_e) { /* ignore */ }
}

function onHelperMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  if (msg.event === 'ready') {
    clearReadyTimer()
    // helper 刚上线（首次启动或崩溃重启）：补发一次当前性能档位，避免回落到默认 60fps
    send({ cmd: 'perf', interval: PERF_POLL_INTERVAL[pendingPerfMode] || PERF_POLL_INTERVAL.balanced })
    if (waitReady) {
      const r = waitReady
      waitReady = null
      r(true)
    }
  } else if (msg.event === 'attached') {
    attached = !!msg.ok
    if (attachTimer) { clearTimeout(attachTimer); attachTimer = null }
    emitStatus({ available: true, mounted: attached, error: msg.error || null })
    // 挂载成功后强制重设内容区（见 refreshWallpaperBounds 注释）；延迟一帧，
    // 确保 helper 的 reparent + 样式变更已彻底生效（避免竞态）。
    if (attached) setTimeout(() => refreshWallpaperBounds(), 80)
  } else if (msg.event === 'detached') {
    attached = false
    emitStatus({ available: true, mounted: false })
  } else if (msg.event === 'mouse-move') {
    // helper 全局轮询回传的光标屏幕坐标（仅 lite 挂载后）。转发给渲染进程，
    // 由渲染进程换算为窗口局部坐标后派发事件，驱动网页壁纸随鼠标交互。
    const win = getWin && getWin()
    if (win && win.webContents) {
      try {
        win.webContents.send('wallpaper-mouse', { x: msg.x || 0, y: msg.y || 0 })
      } catch (_e) {
        /* ignore */
      }
    }
  } else if (msg.event === 'mouse-down' || msg.event === 'mouse-up') {
    // 左键按下/抬起边沿（helper 用 GetAsyncKeyState 检测），转发给渲染层
    // 供网页壁纸做点击特效。只做通知，不拦截也不改变桌面点击行为。
    const win = getWin && getWin()
    if (win && win.webContents) {
      try {
        win.webContents.send('wallpaper-mouse-button', {
          down: msg.event === 'mouse-down',
          x: msg.x || 0,
          y: msg.y || 0,
          button: 'left'
        })
      } catch (_e) {
        /* ignore */
      }
    }
  } else if (msg.event === 'error') {
    console.error('[wallpaper-helper]', msg.message)
  }
}

function handleData(chunk) {
  buffer += chunk.toString()
  let idx
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim()
    buffer = buffer.slice(idx + 1)
    if (!line) continue
    try {
      onHelperMessage(JSON.parse(line))
    } catch (_e) {
      /* 非 JSON 行忽略 */
    }
  }
}

function ensureHelper() {
  if (helper) return Promise.resolve(available)
  const found = findHelper()
  if (!found) {
    available = false
    emitStatus({ available: false, mounted: false, error: 'no-helper' })
    return Promise.resolve(false)
  }
  return new Promise((resolve) => {
    let child
    try {
      if (found.kind === 'exe') {
        child = spawn(found.file, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      } else {
        const helperDir = path.dirname(found.file)
        const py = findPythonInterpreter(helperDir)
        if (!py) {
          console.error(
            '[wallpaper-helper] 找不到 Python：工程内未打包 runtime/python.exe，且系统 PATH 上也没有 python。' +
            '请将 wallpaper-helper/runtime/ 一并随工程发布，或在系统安装 Python 3。'
          )
          available = false
          emitStatus({ available: false, mounted: false, error: 'no-python' })
          return resolve(false)
        }
        console.log('[wallpaper-helper] 使用解释器:', py)
        child = spawn(py, [found.file], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      }
    } catch (e) {
      console.error('[wallpaper-helper] spawn 失败:', e)
      available = false
      emitStatus({ available: false, mounted: false, error: 'spawn-failed' })
      return resolve(false)
    }
    helper = child
    available = true
    // 具名回调：shutdown 时必须成对移除，否则 kill() 触发的 exit 回调会在关闭后
    // 继续 emitStatus，覆盖新实例状态；同时避免闭包持有旧 helper 造成串扰。
    const onStderr = (d) => console.error('[wallpaper-helper]', d.toString())
    const onExit = () => {
      clearReadyTimer()
      if (waitReady) { const r = waitReady; waitReady = null; r(false) }
      available = false
      helper = null
      attached = false
      if (attachTimer) { clearTimeout(attachTimer); attachTimer = null }
      emitStatus({ available: false, mounted: false, error: 'helper-exited' })
    }
    const onError = (e) => {
      console.error('[wallpaper-helper] 进程异常:', e)
      clearReadyTimer()
      if (waitReady) { const r = waitReady; waitReady = null; r(false) }
      available = false
      helper = null
      if (attachTimer) { clearTimeout(attachTimer); attachTimer = null }
      emitStatus({ available: false, mounted: false, error: 'helper-error' })
    }
    helperHandlers = { onStderr, onExit, onError }
    helper.stdout.on('data', handleData)
    helper.stderr.on('data', onStderr)
    helper.on('exit', onExit)
    helper.on('error', onError)
    waitReady = resolve
    // 兜底：3 秒内没收到 ready 也视为不可用，避免永久挂起（同时回报超时错误码）。
    // 句柄必须保存并在所有清理路径移除：否则 helper 提前退出/崩溃后重建时，
    // 旧定时器到期会把新实例的 waitReady 误判为 no-ready（跨实例串扰）。
    clearReadyTimer()
    readyTimer = setTimeout(() => {
      readyTimer = null
      if (waitReady) {
        const r = waitReady
        waitReady = null
        r(false)
        emitStatus({ available: false, mounted: false, error: 'no-ready' })
      }
    }, 3000)
  })
}

function hwndHex() {
  const win = getWin && getWin()
  if (!win || typeof win.getNativeWindowHandle !== 'function') return null
  try {
    const b = win.getNativeWindowHandle()
    if (b.length >= 8) return '0x' + b.readBigUInt64LE(0).toString(16)
    return '0x' + b.readUInt32LE(0).toString(16)
  } catch (_e) {
    return null
  }
}

export async function setMode(mode) {
  if (mode === 'lite') {
    // 防御性：整段包 try/catch，任何意外异常都转为可见的错误码，避免「静默失败」
    //（窗口既没挂上、界面也不报错、控制条还不隐藏）。
    try {
      // 关键：进轻体验【先】退出全屏，再去做任何挂载。fullscreen 窗口在 Windows 上属于
      // 特殊顶层窗口，且若 helper 启动失败，窗口会一直保持全屏盖住桌面。先把窗口变回普通
      // 窗口，最坏情况也只是「普通窗口盖在桌面之上」，而不是「特殊全屏层盖住一切」。
      const w0 = getWin && getWin()
      if (w0) {
        try {
          if (typeof w0.setFullScreen === 'function') w0.setFullScreen(false)
        } catch (_e) { /* ignore */ }
        try {
          if (typeof w0.setBounds === 'function') {
            const { width, height } = screen.getPrimaryDisplay().bounds
            w0.setBounds({ x: 0, y: 0, width, height })
          }
        } catch (_e) { /* ignore */ }
      }

      // 通知界面「正在挂载」，便于用户确认挂载流程已启动（而非卡在更前面）
      emitStatus({ available: true, mounted: false, stage: 'starting' })

      const ok = await ensureHelper()
      if (!ok) {
        // ensureHelper 内部各失败分支已 emit 了带 error 的状态（no-helper / no-python /
        // spawn-failed / no-ready 等）。这里绝不再 emit 一个无 error 的状态。
        return
      }

      // 等窗口退出全屏 + 尺寸稳定（fullscreen 退出是异步的，若立即挂载会拿到旧层级）
      await new Promise((r) => setTimeout(r, 250))

      const hwnd = hwndHex()
      console.log('[wallpaper-helper] 进入轻体验，窗口 hwnd =', hwnd)
      if (!hwnd) {
        emitStatus({ available: true, mounted: false, error: 'no-hwnd' })
        return
      }
      send({ cmd: 'attach', hwnd, monitor: -1 })
      // 兜底：2.5s 内没收到 attached 事件（helper 卡死 / 崩溃 / 无响应），回报超时错误码
      if (attachTimer) clearTimeout(attachTimer)
      attachTimer = setTimeout(() => {
        if (!attached) {
          emitStatus({ available: true, mounted: false, error: 'mount-timeout' })
        }
      }, 2500)
    } catch (e) {
      console.error('[wallpaper-helper] setMode(lite) 异常:', e)
      emitStatus({ available: false, mounted: false, error: 'bridge-exception' })
    }
  } else {
    if (attachTimer) { clearTimeout(attachTimer); attachTimer = null }
    if (helper) send({ cmd: 'detach' })
    // 还原为沉浸式体验（全屏桌面，createWindow 初始即为全屏）。
    // 注意：不要走「setFullScreen(false) → setBounds(整屏) → setFullScreen(true)」——
    // 带 frame 的窗口 setBounds 会把「外框」设为整屏，内容区被内缩，露出窗口自带底色（白边）；
    // 同一次函数内连续切换全屏在 Windows 上常因无事件循环让出而失效，窗口停在带白边的非全屏态。
    // 直接 detach 还原窗口 + 恢复全屏即可，尺寸交给全屏自行处理，避免白边。
    try {
      const w = getWin && getWin()
      if (w) {
        if (typeof w.show === 'function') w.show()
        // 让 helper 的 detach（SetParent 还原为顶层窗口）先生效，再恢复全屏，规避状态竞争
        setTimeout(() => {
          try {
            if (w && typeof w.setFullScreen === 'function') w.setFullScreen(true)
          } catch (_e) { /* ignore */ }
        }, 50)
      }
    } catch (_e) {
      /* ignore */
    }
    emitStatus({ available: false, mounted: false })
  }
}

export function shutdown() {
  if (attachTimer) { clearTimeout(attachTimer); attachTimer = null }
  clearReadyTimer()
  if (waitReady) { const r = waitReady; waitReady = null; r(false) }
  if (helper) {
    try {
      send({ cmd: 'detach' })
    } catch (_e) {
      /* ignore */
    }
    // 先摘掉监听再 kill：否则 kill() 触发的 exit 回调仍会 emitStatus，
    // 把关闭动作误报成 helper-exited，并覆盖新实例状态。
    if (helperHandlers) {
      try { helper.stdout.removeListener('data', handleData) } catch (_e) { /* ignore */ }
      try { helper.stderr.removeListener('data', helperHandlers.onStderr) } catch (_e) { /* ignore */ }
      try { helper.removeListener('exit', helperHandlers.onExit) } catch (_e) { /* ignore */ }
      try { helper.removeListener('error', helperHandlers.onError) } catch (_e) { /* ignore */ }
      helperHandlers = null
    }
    try {
      helper.kill()
    } catch (_e) {
      /* ignore */
    }
    helper = null
  }
  available = false
  attached = false
  buffer = ''
}

export function initWallpaperBridge({ getWin: getWinFn }) {
  getWin = getWinFn
}

// 设置弹窗开/关时调用：让 helper 临时把窗口提升为可交互顶层（on=true）或沉回桌面背景（on=false）。
// 仅 lite 已挂载时 helper 才会真正生效；其余情况 helper 直接忽略，这里发送也无副作用。
// 发送失败（helper 未启动等）静默忽略——设置弹窗的交互性降级为「依赖普通窗口」，不影响功能。
export function setInteractive(on) {
  try {
    send({ cmd: 'interactive', on: !!on })
  } catch (_e) {
    /* ignore */
  }
}

// 性能档位 → helper 鼠标轮询间隔（秒）。helper 未启动时 send 会静默失败，
// 下次 ensureHelper 成功后由 background.js 重新下发一次当前档位。
export const PERF_POLL_INTERVAL = {
  high: 0.016,
  balanced: 0.024,
  powersave: 0.1
}

export function setPerfMode(mode) {
  pendingPerfMode = PERF_POLL_INTERVAL[mode] ? mode : 'balanced'
  const interval = PERF_POLL_INTERVAL[pendingPerfMode]
  try {
    send({ cmd: 'perf', interval })
  } catch (_e) {
    /* ignore */
  }
  return interval
}
