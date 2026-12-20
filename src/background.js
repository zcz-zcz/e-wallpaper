import { app, BrowserWindow, screen, Tray, nativeImage, Menu, ipcMain, shell, dialog, protocol, session, net, globalShortcut, powerMonitor } from 'electron'
import fs from 'fs/promises'
import nodeFs, { watch as fsWatch } from 'node:fs'
import { exec, execFile } from 'node:child_process'
import os from 'os'
import path from 'path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { initWallpaperBridge, setMode, shutdown, setInteractive, setPerfMode, refreshWallpaperBounds } from './main/wallpaperBridge.js'
import { translate, normalizeLocale, DEFAULT_LOCALE } from './locales/index.js'
import {
  buildGeocodeUrl, buildForecastUrl, pickGeo, normalizeWeather,
  FALLBACK_CITIES, WEATHER_CACHE_MS, WEATHER_GEO_CACHE_MS
} from './utils/weatherApi.js'
import {
  LOCATION_PROVIDERS, LOCATION_CACHE_MS, LOCATION_TIMEOUT_MS, stripCitySuffix
} from './utils/locationApi.js'
import {
  downloadAsset, resolveVideoAsset, assetStatusList, clearDownloaded
} from './main/wallpaperAssets.js'
import { VIDEO_ASSETS } from './utils/videoAssets.js'
import { setupAutoUpdater, checkForUpdates, downloadUpdate, installUpdate, getUpdateState } from './main/autoUpdate.js'
import { initLicense, getLicenseStatus, activateLicense, deactivateLicense } from './main/license.js'
import { setWindowFeedbackEnabled, stopWindowFeedback } from './main/windowFeedback.js'
import {
  setCatchlightPetEnabled, pushCatchlightPetMusic, stopCatchlightPet,
  setCatchlightPetModel, setCatchlightPetSize, listCatchlightPetModels,
  importCatchlightPetModel, deleteCatchlightPetModel
} from './main/catchlightPet.js'
import { createSplash, closeSplash, destroySplash } from './main/splash.js'

// 当前体验模式（沉浸式/轻量），用于托盘菜单与退出时卸载壁纸
let currentMode = 'deep'

// 当前界面语言：主进程只影响托盘菜单和系统文件对话框标题，
// 由渲染层启动时（及用户切换语言时）通过 'settings-language' IPC 同步。
let currentLocale = DEFAULT_LOCALE
const t = (key) => translate(currentLocale, key)

// ---------- P1：统一命令通道 / 全局快捷键 / 电源事件 ----------
// 托盘、全局快捷键、设置面板、电源事件都通过 'wallpaper-command' IPC 把命令发给渲染层，
// 渲染层再派发 CustomEvent，由壁纸组件 / HomeView 各自响应，避免多路逻辑分叉。
function sendWallpaperCommand(cmd) {
  if (win && win.webContents) {
    try {
      win.webContents.send('wallpaper-command', cmd)
    } catch (_e) {
      /* ignore */
    }
  }
}

const GLOBAL_SHORTCUTS = [
  ['Ctrl+Alt+P', 'toggle-pause'],
  ['Ctrl+Alt+N', 'next-wallpaper'],
  ['Ctrl+Alt+M', 'toggle-mute'],
  ['Ctrl+Alt+L', 'toggle-mode']
]
let shortcutsEnabled = true

function registerGlobalShortcuts() {
  try {
    globalShortcut.unregisterAll()
  } catch (_e) {
    /* ignore */
  }
  if (!shortcutsEnabled) return
  GLOBAL_SHORTCUTS.forEach(([accelerator, cmd]) => {
    try {
      const ok = globalShortcut.register(accelerator, () => sendWallpaperCommand(cmd))
      if (!ok) console.warn('[shortcuts] 注册失败（可能已被其他程序占用）:', accelerator)
    } catch (e) {
      console.warn('[shortcuts] 注册异常:', accelerator, e)
    }
  })
}

// 设置面板里的总开关；渲染层启动时也会上报一次已保存的值
ipcMain.on('settings-shortcuts', (_e, on) => {
  shortcutsEnabled = !!on
  registerGlobalShortcuts()
})

// 性能档位：转发给 helper 调整全局鼠标轮询频率（省电档可降一个数量级的唤醒/IPC 开销）
ipcMain.on('settings-perf', (_e, mode) => {
  setPerfMode(typeof mode === 'string' ? mode : 'balanced')
})

// 新开应用反馈：前台窗口切换时画一圈透明光晕；watcher 按需启停，不动目标窗口
ipcMain.on('settings-window-feedback', (_e, on) => setWindowFeedbackEnabled(on))

// 眸光少女桌面伙伴：右下角常驻浮窗，设置面板开关控制显示/隐藏
ipcMain.on('settings-catchlight-pet', (_e, on) => setCatchlightPetEnabled(on))
// 渲染层订阅音乐律动后转发给浮窗（仅在浮窗开启时生效）
ipcMain.on('catchlight-pet-music', (_e, level, bass, beat, playing) =>
  pushCatchlightPetMusic(level, bass, beat, playing))
// 桌面伙伴：切换角色模型 / 调整尺寸
ipcMain.on('catchlight-pet-model', (_e, id) => setCatchlightPetModel(id))
ipcMain.on('catchlight-pet-size', (_e, w, h) => setCatchlightPetSize(w, h))
// 桌面伙伴：模型列表 / 导入 / 删除（invoke 返回结果给设置面板）
ipcMain.handle('catchlight-pet-list-models', () => listCatchlightPetModels())
ipcMain.handle('catchlight-pet-import-model', () => importCatchlightPetModel())
ipcMain.handle('catchlight-pet-delete-model', (_e, id) => deleteCatchlightPetModel(id))

// 界面语言：切换后立即重建托盘菜单（文件对话框标题在下一次打开时生效）
ipcMain.on('settings-language', (_e, locale) => {
  const next = normalizeLocale(locale)
  if (next === currentLocale) return
  currentLocale = next
  updateTrayMenu()
})

function bindPowerEvents() {
  // 具体是否暂停由渲染层按设置决定（主进程只把系统事件翻译成命令），
  // 这样不需要在主进程重复实现配置读取。
  try {
    powerMonitor.on('on-battery', () => sendWallpaperCommand('battery-pause'))
    powerMonitor.on('on-ac', () => sendWallpaperCommand('battery-resume'))
    powerMonitor.on('resume', () => {
      // 休眠唤醒后 Win32 窗口层级/尺寸可能失效，先强制重设内容区再恢复播放
      refreshWallpaperBounds()
      sendWallpaperCommand('sleep-resume')
    })
  } catch (e) {
    console.warn('[powerMonitor] 事件绑定失败:', e)
  }
}

// 在 app ready 之前把 localmedia:// 注册为「特权协议」。
// 关键点：<audio>/<video> 媒体元素要求协议带 stream:true，否则会拒绝加载并报告
// "The element has no supported sources."；secure/standard/supportFetchAPI 让渲染进程
// 能正常 fetch 该源并视为安全上下文。必须且仅能在 ready 前调用一次。
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'localmedia',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        // corsEnabled：允许渲染进程以 XHR/fetch 跨源读取该协议资源（网页壁纸同目录资源等）
        corsEnabled: true,
      stream: true,
      bypassCSP: true
    }
  }
])

// 允许无用户手势自动播放音频：本应用播放的是用户本地已选文件，且能避免
// AudioContext 被自动播放策略挂起（suspended）导致「能加载但无声音/频谱不动」。
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

// 支持的音频格式（用于文件夹扫描与本地协议鉴权）
const AUDIO_EXTS = ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.wma', '.opus']
const AUDIO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wma': 'audio/x-ms-wma',
  '.opus': 'audio/ogg'
}

// 支持的图片 / 视频格式（供壁纸「添加本地文件」后由 localmedia:// 协议回传，避免渲染进程跨域访问 file://）
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg', '.ico']
const VIDEO_EXTS = ['.mp4', '.webm', '.ogg', '.mov', '.mkv', '.avi', '.m4v', '.flv']
const IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}
const VIDEO_MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.m4v': 'video/mp4',
  '.flv': 'video/x-flv',
  '.html': 'text/html',
  '.htm': 'text/html'
}

// 自定义 HTML 效果/网页可能引用同目录的脚本、样式与字体与 json 数据，一并放行
// （仅本地协议、由用户主动添加的文件，不涉及远程资源）
const WEB_ASSET_EXTS = ['.css', '.js', '.mjs', '.cjs', '.json', '.woff', '.woff2', '.ttf', '.otf', '.map']
const WEB_ASSET_MIME = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.cjs': 'text/javascript',
  '.json': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.map': 'application/json'
}

// 本地协议统一允许清单（音频 + 图片 + 视频 + 网页 + 模块/样式/字体/json），仅放行白名单扩展名 + 防目录穿越
const PROTOCOL_ALLOWED_EXTS = [
  ...AUDIO_EXTS,
  ...IMAGE_EXTS,
  ...VIDEO_EXTS,
  '.html',
  '.htm',
  ...WEB_ASSET_EXTS
]

// 运行时用户数据目录（可写），用于存放 lowdb 的配置 json
let userDataPath = ''

// 系统资源占用统计：CPU 用两次采样增量计算，内存用 os 接口
let lastCpuSnapshot = null

// 逻辑核心数在进程生命周期内不变，缓存一次即可；避免每次 get-system-stats 都
// 再调一遍 os.cpus()（cpuSnapshot 里已经调过一次完整的核心详情）。
let _logicalCpuCount = 0
function logicalCpuCount() {
  if (!_logicalCpuCount) _logicalCpuCount = Math.max(1, os.cpus().length || 1)
  return _logicalCpuCount
}

function cpuSnapshot() {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    for (const type in cpu.times) total += cpu.times[type]
    idle += cpu.times.idle
  }
  return { idle, total }
}

function formatBytes(bytes) {
  if (!bytes || bytes < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  const val = bytes / Math.pow(1024, i)
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

// 进程占用快照：PowerShell Get-Process 取各进程 CPU（累计秒）与 WorkingSet（内存字节），
// 按进程名聚合；仅在顶栏「前 5 占用」下拉展开期间异步采样（见 set-process-monitor），
// get-system-stats 用相邻两帧的 CPU 增量算百分比再随系统占用返回渲染层。
// 用异步 exec（不阻塞主线程 IPC / 窗口事件）；排除 Idle / System / _Total 等系统聚合项，
// 它们累计 CPU 时间会把占用榜带歪。
const PROC_EXCLUDE = new Set(['Idle', 'System', '_Total', 'Registry', ''])
let _procCur = null
let _procPrev = null

function snapshotProcesses(cb) {
  // 关键：中文 Windows 上 PowerShell 经 stdout 管道输出的是系统 OEM 代码页（GBK）字节，
  // 主进程用 utf8 解码会变成乱码（方块/菱形）。因此改为「PowerShell 把 JSON 以 UTF-8
  // 无 BOM 写入临时文件 → 主进程用 nodeFs 读回」的链路，彻底绕开控制台代码页问题。
  const tmp = path.join(
    os.tmpdir(),
    `wallwhisper-procs-${process.pid}-${Date.now()}.json`
  )
  const escaped = tmp.replace(/'/g, "''")
  const script =
    `$enc=[System.Text.UTF8Encoding]::new($false);` +
    `$j=(Get-Process | Select-Object Name,CPU,WorkingSet | ConvertTo-Json -Compress);` +
    `[System.IO.File]::WriteAllText('${escaped}', $j, $enc)`
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { timeout: 8000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
    (err) => {
      if (err) {
        // 出错提前返回也要删临时文件，否则每次超时/失败都会在 %TEMP% 残留 JSON
        try { nodeFs.unlinkSync(tmp) } catch (_e) { /* ignore */ }
        return cb(null)
      }
      let raw
      try {
        raw = nodeFs.readFileSync(tmp, 'utf8')
      } catch (_e) {
        return cb(null)
      } finally {
        try {
          nodeFs.unlinkSync(tmp)
        } catch (_e) {
          /* ignore */
        }
      }
      try {
        const parsed = JSON.parse(raw)
        const list = Array.isArray(parsed) ? parsed : [parsed]
        const map = {}
        for (const p of list) {
          const name = p.Name || 'unknown'
          if (PROC_EXCLUDE.has(name)) continue
          const cpu = typeof p.CPU === 'number' ? p.CPU : 0
          const mem = typeof p.WorkingSet === 'number' ? p.WorkingSet : 0
          if (!map[name]) map[name] = { cpu: 0, mem: 0 }
          map[name].cpu += cpu
          map[name].mem += mem
        }
        cb({ time: Date.now(), map })
      } catch (_e) {
        cb(null)
      }
    }
  )
}

let _procBusy = false
function refreshProcSnapshot() {
  // 上一轮 PowerShell 还没返回就不再拉起新进程，避免进程堆积放大 CPU / IO 尖峰
  if (_procBusy) return
  _procBusy = true
  snapshotProcesses((snap) => {
    _procBusy = false
    if (!snap) return
    _procPrev = _procCur
    _procCur = snap
  })
}

// 取相邻两帧 CPU 时间增量，按整机逻辑核心数归一到「整机占用百分比」，按 CPU 降序取前 5。
// 关键：Get-Process 的 CPU 字段是「所有核心累计秒」，dcpu/dt 得到的是「单核占用率」，
// 多核满载时会远超 100%；需再除以逻辑核心数（= 任务管理器口径），单个应用上限即 100%。
function topProcesses() {
  const numCpus = logicalCpuCount()
  const rows = []
  if (_procCur && _procPrev) {
    const dt = (_procCur.time - _procPrev.time) / 1000
    if (dt > 0.2) {
      for (const name in _procCur.map) {
        const cur = _procCur.map[name]
        const prev = _procPrev.map[name]
        const dcpu = prev ? cur.cpu - prev.cpu : 0
        let cpuPct = (dcpu / dt / numCpus) * 100
        cpuPct = Math.max(0, Math.min(100, cpuPct))
        rows.push({
          name,
          cpu: Math.round(cpuPct * 10) / 10,
          mem: Math.round(cur.mem / 1048576)
        })
      }
      rows.sort((a, b) => b.cpu - a.cpu)
    }
  }
  return rows.slice(0, 5)
}

// 进程快照改为「按需」采样（仅 Windows 有意义）。
// 每轮 Get-Process | ConvertTo-Json 都要冷启动一个完整 PowerShell 进程，是数百毫秒级的
// CPU / 磁盘尖峰；原来无条件每 3s 一次，正好表现为播放音乐时隔几秒一顿。
// 现在只有顶栏「前 5 占用」下拉展开期间才采样，收起即停（见 set-process-monitor）。
let procMonitorActive = false
let procBurstTimer = null
if (process.platform === 'win32') {
  setInterval(() => {
    if (procMonitorActive) refreshProcSnapshot()
  }, 3000)
}

// 主窗口引用，供顶部 IPC 监听使用
let win = null
// 托盘引用（模块级，便于切换模式时刷新菜单）
let tray = null

// 刷新系统托盘右键菜单：根据当前体验模式显示「进入/返回」入口，文案跟随界面语言
// 把主窗口从最小化 / 隐藏状态拉回来。渲染层只有在窗口可见时才继续 rAF 绘制，
// 否则 document.hidden=true，壁纸与所有布局动效都会静止。
function ensureWindowVisible() {
  if (!win || win.isDestroyed()) return false
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
  return true
}

function updateTrayMenu() {
  if (!tray) return
  const items = []
  // 窗口被最小化 / 隐藏时，托盘是唯一的找回入口（渲染层此时 document.hidden=true，
  // 所有动效与壁纸绘制都会暂停，看起来像应用「死了」）。
  items.push({
    label: t('tray.showWindow'),
    click: () => ensureWindowVisible()
  })
  items.push({ type: 'separator' })
  if (currentMode === 'lite') {
    items.push({
      label: t('tray.backDeep'),
      click: () => { ensureWindowVisible(); if (win) win.webContents.send('experience-mode-request', 'deep') }
    })
  } else {
    items.push({
      label: t('tray.enterLite'),
      click: () => { ensureWindowVisible(); if (win) win.webContents.send('experience-mode-request', 'lite') }
    })
  }
  items.push({ type: 'separator' })
  items.push({
    label: t('tray.openSettings'),
    click: () => { ensureWindowVisible(); if (win) win.webContents.send('open-settings') }
  })
  items.push({ type: 'separator' })
  items.push({
    label: t('tray.togglePause'),
    click: () => sendWallpaperCommand('toggle-pause')
  })
  items.push({
    label: t('tray.next'),
    click: () => sendWallpaperCommand('next-wallpaper')
  })
  items.push({
    label: t('tray.mute'),
    click: () => sendWallpaperCommand('toggle-mute')
  })
  items.push({ type: 'separator' })
  items.push({
    label: t('tray.quit'),
    click: () => app.quit()
  })
  tray.setContextMenu(Menu.buildFromTemplate(items))
  tray.setToolTip(currentMode === 'lite' ? t('tray.tooltipLite') : t('tray.tooltipDeep'))
}

// 渲染进程通过同步 IPC 获取可写的数据目录路径
ipcMain.on('get-user-data-path', (event) => {
  event.returnValue = userDataPath || app.getPath('userData')
})

// 解析默认 json 目录（打包内/项目内），按顺序尝试
function resolveDefaultJsonDirs() {
  if (app.isPackaged) {
    return [path.join(app.getAppPath(), 'out', 'renderer', 'json')]
  }
  return [
    path.join(app.getAppPath(), 'public', 'json'),
    path.join(process.cwd(), 'public', 'json')
  ]
}

// 从默认目录读取某个集合，失败返回 undefined
async function readDefaultJson(name) {
  for (const dir of resolveDefaultJsonDirs()) {
    try {
      const text = await fs.readFile(path.join(dir, `${name}.json`), 'utf-8')
      if (text && text.trim()) return JSON.parse(text)
    } catch {
      // 尝试下一个候选目录
    }
  }
  return undefined
}

// 网页壁纸分两个独立 session：手工本地 html 只能读 /we/，导入的 WE 网页壁纸只能读
// /sandbox/。两者都禁掉 http(s)/file 与 localmedia 标准形式的任意绝对路径，
// 避免壁纸脚本借 localmedia:// 读本机 json/js 或偷偷联网。
function setupWallpaperWebSessions() {
  const policies = [
    { partition: 'wallpaper-local', prefixes: ['/we/'] },
    { partition: 'wallpaper-we', prefixes: ['/sandbox/'] }
  ]
  for (const { partition, prefixes } of policies) {
    const sess = session.fromPartition(partition)
    // 每个 partition 是独立 session，localmedia 必须各自注册一份，
    // 否则壁纸页（<webview>）的顶层导航会被判为未知协议直接中止。
    try {
      sess.protocol.handle('localmedia', handleLocalMedia)
    } catch (e) {
      console.error('[localmedia] 壁纸 session 注册失败:', partition, e)
    }
    sess.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'file://*/*', 'localmedia://*/*'] },
      (details, callback) => {
        const url = details.url || ''
        if (/^https?:/i.test(url)) {
          // 开发态：壁纸页与它的资源由 vite dev server（本机回环）提供，仅此时放行；
          // 打包后一律不放行任何网络请求。
          const devLoopback = !app.isPackaged &&
            /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(url)
          return callback({ cancel: !devLoopback })
        }
        if (/^file:/i.test(url)) return callback({ cancel: true })
        if (/^localmedia:/i.test(url)) {
          let pathname = ''
          try { pathname = new URL(url).pathname } catch (_e) { /* ignore */ }
          if (!prefixes.some((p) => pathname.startsWith(p))) return callback({ cancel: true })
        }
        callback({ cancel: false })
      }
    )
  }
}

// 注册本地媒体协议 localmedia://，渲染进程通过该协议安全访问本地文件（音频 / 图片 / 视频 / 网页），
// 避免直接使用 file:// 触发 Electron 跨域限制（app:// 或 http:// 页面加载 file:// 会被拦截）。
// 关键：用 net.fetch(pathToFileURL(...)) 从 file:// 读取，由系统自动处理 Range（seek）/ 流式响应；
// 并显式按扩展名设置正确的 Content-Type，确保 <img>/<video>/<webview> 能正确解析媒体。
// 自定义协议必须配合 registerSchemesAsPrivileged 的 stream 特权，<audio>/<video> 元素才能识别为可用音源。
// 仅放行白名单扩展名（PROTOCOL_ALLOWED_EXTS）+ 防目录穿越。
// localmedia 请求处理：默认 session 与两个壁纸 partition 共用同一份实现。
// <webview> 用独立 session，协议必须在该 session 里再注册一次，
// 否则壁纸页面导航会被 Chromium 直接中止（net::ERR_ABORTED）。
async function handleLocalMedia(request) {
  try {
    const url = new URL(request.url)
    const pathname = url.pathname
    let filePath
    const isSandbox = pathname.startsWith('/sandbox/')
    if (pathname.startsWith('/we/') || isSandbox) {
      // 目录映射形式：/we/<encodeURIComponent(绝对目录)>/<相对路径...>
      // 供手工添加的本地 html 使用；导入的 WE 网页壁纸改走 /sandbox/，
      // 并把目录限制在 userData/imported-we 内，避免构造 URL 读任意本地文件。
      const rest = pathname.slice(isSandbox ? 9 : 4)
      const slash = rest.indexOf('/')
      const encDir = slash >= 0 ? rest.slice(0, slash) : rest
      const rel = slash >= 0 ? rest.slice(slash + 1) : ''
      let dir
      try { dir = decodeURIComponent(encDir) } catch (_e) {
        return new Response('Forbidden', { status: 403 })
      }
      dir = dir.replace(/\\/g, '/')
      if (isSandbox) {
        const sandboxRoot = path.join(app.getPath('userData'), 'imported-we').replace(/\\/g, '/')
        const normSandbox = path.resolve(sandboxRoot).replace(/\\/g, '/')
        const normDir = path.resolve(dir).replace(/\\/g, '/')
        if (normDir !== normSandbox && !normDir.startsWith(normSandbox + '/')) {
          return new Response('Forbidden', { status: 403 })
        }
      }
      const relParts = rel.split('/').filter(Boolean).map((s) => {
        try { return decodeURIComponent(s) } catch (_e) { return s }
      })
      filePath = path.resolve(dir, ...relParts).replace(/\\/g, '/')
      // 防目录穿越：解析后必须仍在 dir 内
      const normDir = path.resolve(dir).replace(/\\/g, '/')
      if (filePath !== normDir && !filePath.startsWith(normDir + '/')) {
        return new Response('Forbidden', { status: 403 })
      }
    } else {
      // standard 协议下 pathname 形如 /<encodeURIComponent(路径)>，去掉前导 /
      const encoded = pathname.startsWith('/') ? pathname.slice(1) : pathname
      // 统一分隔符：路径里可能混用反斜杠，统一成正斜杠再取扩展名
      filePath = decodeURIComponent(encoded).replace(/\\/g, '/')
    }
    const ext = path.extname(filePath).toLowerCase()
    if (!PROTOCOL_ALLOWED_EXTS.includes(ext)) {
      return new Response('Forbidden', { status: 403 })
    }
    if (filePath.includes('..')) {
      return new Response('Forbidden', { status: 403 })
    }
    // net.fetch 会正确处理 file:// 的 Content-Type 与 Range 请求（用于播放进度拖动）
    const resp = await net.fetch(pathToFileURL(filePath).toString())
    // 显式按扩展名覆盖 Content-Type，确保图片 / 视频 / 网页被正确解析
    const headers = new Headers(resp.headers)
    const mime = IMAGE_MIME[ext] || VIDEO_MIME[ext] || AUDIO_MIME[ext] ||
      WEB_ASSET_MIME[ext] || 'application/octet-stream'
    headers.set('Content-Type', mime)
    // 允许跨源读取：渲染进程经该协议 fetch / XHR 读取本地文件时，
    // 同源策略要求响应带 CORS 头，否则会被拦截。
    headers.set('Access-Control-Allow-Origin', '*')
    return new Response(resp.body, {
      status: resp.status,
      statusText: resp.statusText,
      headers
    })
  } catch (e) {
    console.error('[localmedia] 处理请求失败:', e)
    return new Response('Not found', { status: 404 })
  }
}

function registerLocalMediaProtocol() {
  try {
    protocol.handle('localmedia', handleLocalMedia)
    console.log('[localmedia] 协议已注册')
  } catch (e) {
    console.error('[localmedia] 协议注册失败:', e)
  }
}

// productName 决定 Electron 的 userData 目录（Windows 上是 %APPDATA%/<productName>）。
// 历次改名：小鸡桌面 → e-wallpaper → Wallwhisper，老用户的数据可能留在任意一个旧目录。
// 这里按「由新到旧」顺序做一次性、非破坏性迁移：先补最近一版的数据，更早的目录
// 只补目标目录仍然缺失的 json，绝不覆盖已有数据，也不删除旧目录。
// 顺序不能颠倒，否则先写入的旧数据会让新数据被「只补不覆盖」跳过。
const LEGACY_USER_DATA_NAMES = ['e-wallpaper', '小鸡桌面']

async function migrateLegacyUserData(targetDir) {
  try {
    const appData = app.getPath('appData')
    const targetJson = path.join(targetDir, 'json')
    for (const legacyName of LEGACY_USER_DATA_NAMES) {
      const legacyDir = path.join(appData, legacyName)
      if (path.resolve(legacyDir) === path.resolve(targetDir)) continue
      const legacyJson = path.join(legacyDir, 'json')
      const files = await fs.readdir(legacyJson).catch(() => null)
      if (!files) continue // 没装过这一版，跳过
      const jsonFiles = files.filter(f => f.toLowerCase().endsWith('.json'))
      if (!jsonFiles.length) continue
      await fs.mkdir(targetJson, { recursive: true })
      let copied = 0
      for (const file of jsonFiles) {
        const dest = path.join(targetJson, file)
        const exists = await fs.access(dest).then(() => true).catch(() => false)
        if (exists) continue
        await fs.copyFile(path.join(legacyJson, file), dest)
        copied++
      }
      if (copied) {
        console.log(`[userData] 已从旧版「${legacyName}」迁移 ${copied} 个配置文件到 ${targetJson}`)
      }
    }
  } catch (e) {
    console.warn('[userData] 旧配置迁移失败（不影响启动）:', e)
  }
}

// 首次运行时，把打包内的默认 json 配置拷贝到用户数据目录
// （asar 包内是只读的，lowdb 必须写到用户目录才能持久化）
async function ensureUserData() {
  try {
    userDataPath = app.getPath('userData')
    await migrateLegacyUserData(userDataPath)
    const dataJsonDir = path.join(userDataPath, 'json')
    await fs.mkdir(dataJsonDir, { recursive: true })

    const candidates = resolveDefaultJsonDirs()
    let defaultJsonDir = null
    for (const dir of candidates) {
      try {
        await fs.access(dir)
        defaultJsonDir = dir
        break
      } catch {
        // 尝试下一个候选目录
      }
    }
    if (!defaultJsonDir) {
      console.error('[ensureUserData] 未找到默认 json 目录，跳过拷贝')
      return
    }

    const files = await fs.readdir(defaultJsonDir)
    for (const file of files) {
      const src = path.join(defaultJsonDir, file)
      const dest = path.join(dataJsonDir, file)
      let needCopy = false
      try {
        // 仅当用户目录中不存在、或文件为空、或内容不是合法 JSON 时才覆盖（避免污染用户已保存的修改）
        const st = await fs.stat(dest)
        if (st.size === 0) {
          needCopy = true
        } else {
          JSON.parse(await fs.readFile(dest, 'utf-8'))
        }
      } catch {
        needCopy = true
      }
      if (needCopy) {
        await fs.copyFile(src, dest).catch(() => {})
      }
    }
    // 用户已有配置时，默认壁纸（尤其后来新增的网页壁纸）不会因上面的拷贝逻辑补入，
    // 导致「网页」标签页为空、看起来像没有网页选项。这里把缺失的默认壁纸增量合并进去。
    await mergeDefaultBgList(defaultJsonDir, dataJsonDir)
    console.log('[ensureUserData] 数据目录已就绪:', dataJsonDir)
  } catch (err) {
    console.error('[ensureUserData] 初始化失败:', err)
  }
}

// 纯内存合并：把默认配置里用户尚缺的壁纸补进 userCfg.bgList（按 name+path 去重），
// 不动用户已有条目与选中态，新增项默认不勾选；用户在设置里删掉的内置壁纸记在
// removedBgPaths 里，跳过避免复活。返回是否有改动。不写盘，供 db-load-all 复用。
function mergeBgListInMemory(userCfg, defCfg) {
  if (!userCfg || !defCfg || !Array.isArray(userCfg.bgList) || !Array.isArray(defCfg.bgList)) return false
  const origLen = userCfg.bgList.length

  // 1) 先对用户已有列表去重（保留首次出现，重复副本里任一被勾选则继承勾选态）
  const seen = new Map()
  const deduped = []
  for (const it of userCfg.bgList) {
    const key = (it.name || '') + ' ' + (it.path || '')
    if (seen.has(key)) {
      const kept = seen.get(key)
      if (it && it.checked && !(kept && kept.checked)) kept.checked = true
      if (it && it.favorite && !(kept && kept.favorite)) kept.favorite = true
      continue
    }
    seen.set(key, it)
    deduped.push(it)
  }
  userCfg.bgList = deduped

  // 2) 补默认里缺失的壁纸。
  // 坑：这里必须用 Map.set —— 写成 seen.add 会抛 TypeError 被外层 catch 吞掉，
  // 导致整次合并中断：只要用户删过任意内置壁纸（removedBgPaths 非空），
  // 之后所有新增壁纸就永远补不进老配置。
  const removed = new Set(Array.isArray(userCfg.removedBgPaths) ? userCfg.removedBgPaths : [])
  let added = 0
  for (const d of defCfg.bgList) {
    const key = (d.name || '') + ' ' + (d.path || '')
    if (removed.has(d.path)) { seen.set(key, d); continue }
    if (!seen.has(key)) {
      const item = { ...d, checked: false, favorite: false }
      userCfg.bgList.push(item)
      seen.set(key, item)
      added++
    }
  }
  return added > 0 || deduped.length < origLen
}

// 启动时把默认 sysConfig 里用户尚缺的壁纸补进磁盘配置（复用上面的纯内存合并）
async function mergeDefaultBgList(defaultDir, userDir) {
  const file = 'sysConfig.json'
  const defPath = path.join(defaultDir, file)
  const userPath = path.join(userDir, file)
  try {
    const defRaw = await fs.readFile(defPath, 'utf-8')
    const defCfg = JSON.parse(defRaw)
    let userRaw
    try {
      userRaw = await fs.readFile(userPath, 'utf-8')
    } catch {
      return // 用户配置尚未生成，拷贝逻辑会处理
    }
    const userCfg = JSON.parse(userRaw)
    if (!mergeBgListInMemory(userCfg, defCfg)) return
    await fs.writeFile(userPath, JSON.stringify(userCfg, null, 2), 'utf-8')
    console.log(`[ensureUserData] 已合并默认壁纸至 ${userCfg.bgList.length} 条（原 ${JSON.parse(userRaw).bgList.length} 条）`)
  } catch (e) {
    console.warn('[ensureUserData] 合并默认壁纸失败（不影响启动）:', e.message)
  }
}


// 冷启动加载窗口：dev 首次启动时 Vite 要编译整个模块图，主窗口已创建但页面
// 还没就绪，会露出几秒黑屏。这里等渲染层真正挂载完成再切出主窗口。
let startupDone = false
let startupTimer = null

// 启动诊断开关：WALLPAPER_STARTUP_TRACE=1 时打印窗口可见性状态与窗口事件时间线，
// 用于排查「后台/脚本启动后窗口停在最小化、渲染层 document.hidden 一直为 true」。
const STARTUP_TRACE = process.env.WALLPAPER_STARTUP_TRACE === '1'
const traceT0 = Date.now()
function traceWin(tag) {
  if (!STARTUP_TRACE) return
  const w = win
  if (!w || w.isDestroyed()) {
    console.log(`[trace +${Date.now() - traceT0}ms] ${tag}: no window`)
    return
  }
  console.log(
    `[trace +${Date.now() - traceT0}ms] ${tag}: visible=${w.isVisible()} minimized=${w.isMinimized()} fullscreen=${w.isFullScreen()} focused=${w.isFocused()} bounds=${JSON.stringify(w.getBounds())}`
  )
}
function bindWindowTrace(w) {
  if (!STARTUP_TRACE || !w) return
  for (const ev of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur', 'enter-full-screen', 'leave-full-screen', 'ready-to-show']) {
    w.on(ev, () => traceWin(`event:${ev}`))
  }
}

function finishStartup() {
  if (startupDone) return
  startupDone = true
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  traceWin('finishStartup:before-show')
  if (win && !win.isDestroyed() && !win.isVisible()) win.show()
  traceWin('finishStartup:after-show')
  // show() 通常已把最小化的窗口恢复；个别桌面/远程会话下仍可能停在最小化，
  // 那种状态渲染层被判 hidden、rAF 不再派发，桌面看起来是「冻住的」。
  if (win && !win.isDestroyed() && win.isMinimized()) {
    console.warn('[startup] show() 后窗口仍是最小化，强制 restore')
    win.restore()
    win.focus()
  }
  closeSplash()
  initWallpaperBridge({ getWin: () => win })
  if (!app.isPackaged) console.log('[startup] 加载完成，已切出主窗口')
  if (STARTUP_TRACE) setTimeout(() => traceWin('finishStartup:+800ms'), 800)
}

// 渲染层 Vue 挂载完成后上报；splash 淡出的同时主窗口显示
ipcMain.on('app-renderer-ready', () => finishStartup())

async function createWindow() {
  let { width, height } = screen.getPrimaryDisplay().bounds
  win = new BrowserWindow({
    width,
    height,
    // dev 模式先隐藏，避免 Vite 首次编译期间露出黑屏；由 finishStartup 统一显示
    show: false,
    transparent: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    frame: true,
    alwaysOnTop: false,
    // 深色底色：万一窗口某瞬间处于非全屏态（如切换模式过渡），边框/未覆盖区显示为黑色而非白边
    backgroundColor: '#000000',
    fullscreen: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: true,
      contextIsolation: true,
      webviewTag: true
    }
  })

  // 兜底计时从「窗口创建」就开始，而不是等 loadURL 返回：
  // dev 首次编译时 loadURL 可能卡住几十秒，那段时间内 splash 必须不能被无限期挂住。
  bindWindowTrace(win)
  traceWin('createWindow:created')
  if (!app.isPackaged) {
    startupTimer = setTimeout(() => {
      console.warn('[startup] 等待渲染层就绪超时，强制显示主窗口')
      finishStartup()
    }, 8000)
  }

  // 设置托盘图标
  const trayIconUrl = nativeImage.createFromPath(
    path.join(__dirname, '../renderer/favicon.ico')
  )
  tray = new Tray(trayIconUrl)
  // 左键点托盘直接唤回窗口（右键仍是菜单），最小化后不必去找任务栏
  tray.on('click', () => ensureWindowVisible())
  updateTrayMenu()

  win.on('closed', () => {
    win = null
  })

  // 开发用 Vite 开发服务器地址；生产加载打包后的 renderer
  if (process.env.ELECTRON_RENDERER_URL) {
    await win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    await win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
  traceWin('createWindow:loaded')

  // 页面 load 事件一到就切出主窗口：此时 Vue 要么已挂载，要么仍显示 index.html
  // 的内联 loading，两者都不会露出黑屏。渲染层 ready 通知与 8 秒兜底只是更早/更晚的保险。
  finishStartup()
}

// 窗口控制类 IPC 监听（放在 createWindow 之外，避免窗口重建时重复注册）
ipcMain.on('window-close', () => { app.quit() })
ipcMain.on('window-minimize', () => { win && win.minimize() })
ipcMain.on('window-maximize', () => { win && win.setFullScreen(true) })
ipcMain.on('window-unmaximize', () => { win && win.setFullScreen(false) })

// 渲染进程切换体验模式后通知主进程：lite=把窗口挂到桌面背景，deep=还原
ipcMain.on('experience-mode', (_e, mode) => {
  currentMode = mode === 'lite' ? 'lite' : 'deep'
  updateTrayMenu()
  setMode(currentMode)
})

// 设置弹窗开/关：让 helper 临时把窗口提升为可交互顶层（开）或沉回桌面背景（关），
// 解决轻体验（窗口点击穿透 + 沉在桌面图标之下）下设置弹窗点不到的问题。
ipcMain.on('wallpaper-interactive', (_e, on) => {
  setInteractive(on)
})

// 主进程代理打开文件选择对话框（渲染进程已无法使用 remote.dialog）
ipcMain.handle('show-open-dialog', (_event, options) => {
  return dialog.showOpenDialog(win, options)
})

// 手动配置应用图标：选本地图片 → 统一压到 128px 的内联 PNG dataURL。
// 图标内联进 sysConfig.json，不依赖外部路径，重装或移动图片后也不会失效。
ipcMain.handle('pick-icon-file', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: t('dialog.icon.pick'),
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'ico', 'bmp', 'webp'] }]
  })
  if (!res || res.canceled || !res.filePaths || !res.filePaths.length) return null
  try {
    const filePath = res.filePaths[0]
    let img = nativeImage.createFromBuffer(await fs.readFile(filePath))
    // Windows 的 .ico 无法从 buffer 解码（实测返回空图），createFromPath 会走
    // Shell 的图标加载路径，能拿到 256x256 的那一帧。
    if (img.isEmpty()) img = nativeImage.createFromPath(filePath)
    if (img.isEmpty()) return null
    const { width, height } = img.getSize()
    const scaled = (width > 128 || height > 128) ? img.resize({ width: 128, height: 128 }) : img
    return { dataUrl: scaled.toDataURL(), filePath }
  } catch (e) {
    console.warn('[apps] 读取图标文件失败:', e.message)
    return null
  }
})

// 暴露 app.getPath 给渲染进程（避免渲染进程直接依赖 remote）
ipcMain.handle('get-path', (_event, name) => {
  return app.getPath(name)
})

// 顶栏下拉按需开启 / 关闭进程采样。
// 展开时立即采一帧，1.5s 后再采一帧凑齐相邻样本，约 1.5s 就能出 Top5；
// 收起后不再拉起 PowerShell，听音乐时没有周期性 CPU 尖峰。
ipcMain.handle('set-process-monitor', (_event, enabled) => {
  const next = !!enabled
  if (next === procMonitorActive) return procMonitorActive
  procMonitorActive = next
  if (procBurstTimer) {
    clearTimeout(procBurstTimer)
    procBurstTimer = null
  }
  if (next && process.platform === 'win32') {
    refreshProcSnapshot()
    procBurstTimer = setTimeout(() => {
      procBurstTimer = null
      if (procMonitorActive) refreshProcSnapshot()
    }, 1500)
  }
  return procMonitorActive
})

// 系统资源占用：CPU（两次采样增量）+ 内存（总/已用）
ipcMain.handle('get-system-stats', () => {
  const cur = cpuSnapshot()
  let cpu = 0
  if (lastCpuSnapshot) {
    const idleDelta = cur.idle - lastCpuSnapshot.idle
    const totalDelta = cur.total - lastCpuSnapshot.total
    if (totalDelta > 0) {
      cpu = Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100))
    }
  }
  lastCpuSnapshot = cur

  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const usedMem = totalMem - freeMem
  const memPct = totalMem > 0 ? (usedMem / totalMem) * 100 : 0

  return {
    cpu: Math.round(cpu),
    mem: Math.round(memPct),
    memUsed: formatBytes(usedMem),
    memTotal: formatBytes(totalMem),
    topProcesses: topProcesses()
  }
})

// ---------- 顶部中间「已打开应用」：按需采样带窗口的进程 ----------
// 只在下拉展开时拉一次（渲染层调用），不做常驻轮询；图标按 exe 路径缓存，
// 避免每次展开都让 app.getFileIcon 冷启动一遍图标解析。
const OPEN_APPS_EXCLUDE = new Set([
  'Idle', 'System', '_Total', 'Registry', '',
  // 系统输入体验不是用户「打开的应用」；ApplicationFrameHost 是 UWP 容器壳，
  // 会和真正的应用（如 SystemSettings）同标题重复，下面按标题去重时优先保留后者
  'TextInputHost'
])
const _openAppIconCache = new Map()
const MAX_OPEN_APPS = 40

async function cachedAppIcon(exePath) {
  if (!exePath) return FALLBACK_APP_ICON
  if (_openAppIconCache.has(exePath)) return _openAppIconCache.get(exePath)
  let url = FALLBACK_APP_ICON
  try {
    const img = await app.getFileIcon(exePath, { size: 'small' })
    if (img && !img.isEmpty()) url = img.toDataURL()
  } catch (_e) { /* 路径失效 / 无权限 / UWP 特殊项，用通用图标 */ }
  _openAppIconCache.set(exePath, url)
  return url
}

// 用 Get-Process 过滤 MainWindowHandle != 0（真正有窗口的应用），
// 走临时文件 + UTF8 无 BOM 链路避免中文窗口标题被 GBK 管道弄乱（同 snapshotProcesses）。
ipcMain.handle('get-open-apps', async () => {
  if (process.platform !== 'win32') return []
  const tmp = path.join(os.tmpdir(), `wallwhisper-openapps-${process.pid}-${Date.now()}.json`)
  const escaped = tmp.replace(/'/g, "''")
  const script =
    `$enc=[System.Text.UTF8Encoding]::new($false);` +
    `$j=(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' } | ` +
    `Select-Object Id,ProcessName,MainWindowTitle,MainWindowHandle,Path | ConvertTo-Json -Compress);` +
    `[System.IO.File]::WriteAllText('${escaped}', $j, $enc)`
  const ok = await new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 8000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
      (err) => resolve(!err))
  })
  let rows = []
  if (ok) {
    try {
      const parsed = JSON.parse(nodeFs.readFileSync(tmp, 'utf8'))
      const list = Array.isArray(parsed) ? parsed : [parsed]
      const filtered = []
      for (const p of list) {
        const pid = Number(p.Id)
        const name = String(p.ProcessName || 'unknown')
        const title = String(p.MainWindowTitle || '').trim()
        if (!title || !Number.isInteger(pid) || pid === process.pid) continue
        if (OPEN_APPS_EXCLUDE.has(name)) continue
        filtered.push({ id: pid, hwnd: Number(p.MainWindowHandle) || 0, name, title, path: String(p.Path || '') })
      }
      // 同标题去重：UWP 容器壳 ApplicationFrameHost 与真正应用（如 SystemSettings）
      // 共用窗口标题，优先保留后者，避免一次展开里出现两个「设置」
      const byTitle = new Map()
      for (const a of filtered) {
        const prev = byTitle.get(a.title)
        if (!prev || (prev.name === 'ApplicationFrameHost' && a.name !== 'ApplicationFrameHost')) {
          byTitle.set(a.title, a)
        }
      }
      filtered.length = 0
      for (const a of byTitle.values()) filtered.push(a)
      // 分批并发取图标，图标按 path 缓存，重复展开不再走 getFileIcon
      for (let i = 0; i < filtered.length; i += 8) {
        const chunk = filtered.slice(i, i + 8)
        const icons = await Promise.all(chunk.map((a) => cachedAppIcon(a.path)))
        chunk.forEach((a, j) => rows.push({ ...a, icon: icons[j] }))
      }
    } catch (_e) { /* 解析失败返回空，UI 显示「暂无」 */ }
  }
  try { nodeFs.unlinkSync(tmp) } catch (_e) { /* ignore */ }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.title.localeCompare(b.title))
  return rows.slice(0, MAX_OPEN_APPS)
})

// 点击列表项切到该窗口：hwnd 来自渲染进程，必须校验为合法整数再拼进 PowerShell，防命令注入。
ipcMain.handle('activate-app', async (_event, hwnd) => {
  if (process.platform !== 'win32') return false
  const h = Number(hwnd)
  if (!Number.isSafeInteger(h) || h <= 0) return false
  const script =
    `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;` +
    `public class WW{[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);` +
    `[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);}';` +
    `[WW]::ShowWindow([IntPtr]${h},9)|Out-Null;[WW]::SetForegroundWindow([IntPtr]${h})|Out-Null;`
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 5000, windowsHide: true },
      (err) => resolve(!err))
  })
})

// ---------- 天气（Open-Meteo，免 API key）----------
// 渲染层只传城市名；主进程用 net.fetch 请求外部 API，绕开 file:// 页面直连的 CORS 限制。
// 城市→经纬度缓存 24h、天气缓存 10min；网络抖动重试 1 次，失败返回 null 让顶栏安静降级。
const _weatherGeoCache = new Map()
const _weatherCache = new Map()

async function fetchWeatherJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await net.fetch(url, { signal: AbortSignal.timeout(12000) })
      if (!resp.ok) throw new Error('HTTP ' + resp.status)
      return await resp.json()
    } catch (_e) {
      if (attempt === 1) return null
      await new Promise((r) => setTimeout(r, 300))
    }
  }
  return null
}

async function resolveWeatherGeo(city) {
  const key = String(city || '').trim()
  const cached = _weatherGeoCache.get(key)
  if (cached && Date.now() - cached.ts < WEATHER_GEO_CACHE_MS) return cached.geo
  const geo = pickGeo(await fetchWeatherJson(buildGeocodeUrl(key)))
  if (geo) {
    _weatherGeoCache.set(key, { geo, ts: Date.now() })
    return geo
  }
  // geocoding 失败（离线 / 抖动）时常用城市走本地兜底表，其它城市放弃
  const fb = FALLBACK_CITIES[key]
  if (fb) {
    const fallback = { name: key, lat: fb[0], lon: fb[1], country: '' }
    _weatherGeoCache.set(key, { geo: fallback, ts: Date.now() })
    return fallback
  }
  return null
}

// ---------- 网络（IP）定位：给天气自动获取当前经纬度 ----------
// 免费接口无需 key；主进程代理避免 file:// 的 CORS。两源串行回退 + 6h 内存缓存，
// 并合并并发请求，避免设置面板和顶栏同时打开时重复打第三方。
let _locationCache = null
let _locationInflight = null

async function locateByIp(force) {
  const fresh = _locationCache && Date.now() - _locationCache.ts < LOCATION_CACHE_MS
  if (!force && fresh) return { ..._locationCache.data, cached: true }
  if (_locationInflight) return _locationInflight

  const task = (async () => {
    for (const provider of LOCATION_PROVIDERS) {
      try {
        const resp = await net.fetch(provider.url, {
          signal: AbortSignal.timeout(LOCATION_TIMEOUT_MS)
        })
        if (!resp.ok) continue
        // PConline 返回 GBK 编码的 JSON，其余源是 UTF-8；统一解码后再 parse
        const buf = await resp.arrayBuffer()
        const text = new TextDecoder(provider.encoding || 'utf-8').decode(buf)
        let data = provider.parse(JSON.parse(text))
        if (!data) continue
        // PConline 只给城市名：用城市名换经纬度（带 24h 缓存 + 本地兜底），失败就退到下一个源
        if (data.needsGeo) {
          const geo = await resolveWeatherGeo(stripCitySuffix(data.city))
          if (!geo) continue
          data = { ...data, lat: geo.lat, lon: geo.lon }
        }
        if (!Number.isFinite(data.lat) || !Number.isFinite(data.lon)) continue
        _locationCache = { data, ts: Date.now() }
        return { ...data, cached: false }
      } catch (_e) {
        // 单个定位源失败（超时 / 离线 / 限流 / 编码异常）属正常情况，静默试下一个
      }
    }
    // 全部失败时返回过期的上次结果并标记 stale；从未成功过就返回 null，天气回退到手动城市
    if (_locationCache) return { ..._locationCache.data, cached: true, stale: true }
    return null
  })()

  _locationInflight = task
  try {
    return await task
  } finally {
    if (_locationInflight === task) _locationInflight = null
  }
}

ipcMain.handle('locate-ip', async (_event, payload) => locateByIp(!!(payload && payload.force)))

ipcMain.handle('fetch-weather', async (_event, payload) => {
  const city = String((payload && payload.city) || '').trim() || '北京'
  let geo = null
  const lat = payload && payload.lat
  const lon = payload && payload.lon
  if (lat !== undefined && lat !== null && lat !== '' &&
      lon !== undefined && lon !== null && lon !== '' &&
      Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
    geo = { name: city, lat: Number(lat), lon: Number(lon), country: '' }
  } else {
    geo = await resolveWeatherGeo(city)
  }
  if (!geo) return null
  const cacheKey = geo.lat.toFixed(3) + ',' + geo.lon.toFixed(3)
  const cached = _weatherCache.get(cacheKey)
  if (cached && Date.now() - cached.ts < WEATHER_CACHE_MS) {
    return { ...cached.data, city: geo.name || city }
  }
  const data = normalizeWeather(await fetchWeatherJson(buildForecastUrl(geo.lat, geo.lon)), city, geo)
  if (!data) return null
  _weatherCache.set(cacheKey, { data, ts: Date.now() })
  return data
})

// 读取本地音频文件字节：主进程读磁盘，把 Buffer 直接回传给渲染进程，
// 由渲染端 new Blob([buffer]) 生成「同域 blob: URL」。
// 关键：同源 blob 不会触发 Web Audio 的跨域 taint，<audio> 既能正常出声，
// createMediaElementSource 也能拿到真实频谱数据（彻底绕开 localmedia:// 跨源静音）。
// 仅放行音频扩展名 + 防目录穿越，与原协议鉴权保持一致。
ipcMain.handle('read-audio-file', async (_event, filePath) => {
  try {
    const ext = path.extname(filePath || '').toLowerCase()
    if (!AUDIO_EXTS.includes(ext)) return { error: 'unsupported' }
    if (filePath.includes('..')) return { error: 'forbidden' }
    const buf = await fs.readFile(filePath)
    return { mime: AUDIO_MIME[ext] || 'audio/mpeg', buffer: buf }
  } catch (e) {
    return { error: String(e) }
  }
})

// 读取文本文件（供「自定义律动 JS」导入）：按扩展名鉴权后读取为 UTF-8 文本回传。
// 仅放行常见脚本/文本扩展名 + 防目录穿越，避免被当作任意文件读取通道。
ipcMain.handle('read-text-file', async (_event, filePath) => {
  try {
    if (!filePath || typeof filePath !== 'string') return { error: 'invalid' }
    if (filePath.includes('..')) return { error: 'forbidden' }
    const ext = path.extname(filePath).toLowerCase()
    if (!['.js', '.mjs', '.cjs', '.txt', '.json'].includes(ext)) return { error: 'unsupported' }
    const text = await fs.readFile(filePath, 'utf-8')
    return { text }
  } catch (e) {
    return { error: String(e) }
  }
})

// ---------- 背景删除：壁纸本体 + 配套缩略图一起从磁盘删除 ----------
// 只接受本地壁纸文件（相对 renderer 资源目录 或 绝对盘符路径），
// 拒绝 http(s)/data/blob/localmedia URL、内置图标、白名单外扩展名与目录穿越，
// 避免「删除背景」被用作任意文件删除通道。
const WALLPAPER_FILE_EXTS = [
  '.html', '.htm', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.svg',
  '.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v', '.flv'
]

function rendererRoots() {
  const appPath = app.getAppPath()
  if (app.isPackaged) {
    return [path.join(appPath, 'out', 'renderer'), path.join(appPath, 'renderer')]
  }
  return [
    path.join(appPath, 'out', 'renderer'),
    path.join(appPath, 'public'),
    path.join(process.cwd(), 'public'),
    path.join(process.cwd(), 'out', 'renderer')
  ]
}

// asar 内文件只读：打包时壁纸资源走 asarUnpack，删除要落到 .unpacked 目录
function wallpaperWritablePath(p) {
  if (!app.isPackaged) return p
  return p.replace(/(app\.asar)([\\/])/, 'app.asar.unpacked$2')
}

// 把壁纸记录里的 path / icon 解析为磁盘绝对路径；返回 null 表示「不可删除」
function resolveWallpaperFilePath(raw) {
  if (!raw || typeof raw !== 'string') return null
  const s = raw.replace(/\\/g, '/')
  // URL / dataURL / 协议地址都不是磁盘文件
  if (/^(data|blob|https?|localmedia|file):/i.test(s)) return null
  if (s.includes('..')) return null
  const ext = path.extname(s).toLowerCase()
  if (!WALLPAPER_FILE_EXTS.includes(ext)) return null

  // 绝对 Windows 盘符路径（用户手动添加的图片/视频、WE 壁纸）
  if (/^[a-zA-Z]:/.test(s)) return wallpaperWritablePath(path.resolve(s))
  // 以 / 开头是 Unix 绝对路径或 Vite 的 /assets/... 内置图标，均不删
  if (s.startsWith('/')) return null

  // 相对路径：相对 renderer 资源目录（开发时还有 public 候选）
  const rel = s.startsWith('./') ? s.slice(2) : s
  for (const base of rendererRoots()) {
    const candidate = path.resolve(base, rel)
    const inside = path.relative(base, candidate)
    if (inside.startsWith('..') || path.isAbsolute(inside)) continue
    return wallpaperWritablePath(candidate)
  }
  return null
}

async function unlinkWallpaperFile(p) {
  if (!p) return 'skip'
  try {
    const st = await fs.lstat(p)
    if (!st.isFile()) return 'skip' // 只删普通文件，不碰目录 / 链接
    await fs.unlink(p)
    return 'deleted'
  } catch (_e) {
    // ENOENT 视为已删；只读(asar)/占用等如实回报失败，由 UI 提示
    return _e && _e.code === 'ENOENT' ? 'deleted' : 'failed'
  }
}

ipcMain.handle('delete-bg-files', async (_event, payload) => {
  const item = payload && typeof payload === 'object' ? payload : {}
  const main = resolveWallpaperFilePath(item.path)
  const thumb = resolveWallpaperFilePath(item.icon)
  const result = { main: 'skip', thumb: 'skip', deleted: [], failed: [] }
  const seen = new Set()
  for (const [kind, p] of [['main', main], ['thumb', thumb]]) {
    if (!p || seen.has(p)) continue // 图片壁纸的 icon 就是原图，去重
    seen.add(p)
    const status = await unlinkWallpaperFile(p)
    result[kind] = status
    if (status === 'deleted') result.deleted.push(p)
    else if (status === 'failed') result.failed.push(p)
  }
  return result
})

// ---------- 壁纸资源按需下载 ----------
// 打包后的安装包不再内置 4K 视频壁纸（原本 140MB+），
// 视频本体在用户首次选中时下载到 userData/wallpapers/，之后走本地文件。

// 解析 bgList 里的视频条目：已下载返回绝对路径，未下载返回 null 并告知需下载
ipcMain.handle('resolve-video-asset', async (_event, fileName) => {
  try {
    const r = await resolveVideoAsset(fileName)
    if (!r) return { ok: false, reason: 'not-found' }
    return {
      ok: true,
      needDownload: r.needDownload,
      path: r.path,
      asset: r.asset,
      localDevPath: r.localDevPath || null
    }
  } catch (e) {
    console.error('[resolve-video-asset] 失败:', e)
    return { ok: false, reason: String(e && e.message || e) }
  }
})

// 下载一个视频壁纸；进度通过 'video-asset-progress' 事件回报渲染层
ipcMain.handle('download-video-asset', async (_event, fileName) => {
  const { findAssetByFile } = await import('./utils/videoAssets.js')
  const asset = findAssetByFile(fileName)
  if (!asset) return { ok: false, reason: 'not-found' }
  try {
    const p = await downloadAsset(asset, (pct) => {
      if (win && win.webContents) {
        try {
          win.webContents.send('video-asset-progress', { file: asset.file, progress: pct })
        } catch (_e) { /* ignore */ }
      }
    })
    return { ok: true, path: p }
  } catch (e) {
    console.error('[download-video-asset] 失败:', e)
    return { ok: false, reason: String(e && e.message || e) }
  }
})

// 所有视频资源的下载状态（设置页展示）
ipcMain.handle('video-asset-status', async () => {
  try {
    return { ok: true, list: await assetStatusList(VIDEO_ASSETS) }
  } catch (e) {
    return { ok: false, list: [], reason: String(e && e.message || e) }
  }
})

// 清理已下载的视频（释放磁盘）
ipcMain.handle('clear-video-assets', async () => {
  try {
    return { ok: true, ...(await clearDownloaded(VIDEO_ASSETS)) }
  } catch (e) {
    return { ok: false, reason: String(e && e.message || e) }
  }
})

// ---------- 授权激活 ----------
// 验签、设备指纹、状态持久化全部在主进程完成；渲染层只能查询状态 / 提交激活码，
// 拿不到完整激活码字符串，也无法自行改写授权状态。
ipcMain.handle('license-status', () => getLicenseStatus())
ipcMain.handle('license-activate', async (_event, code) => activateLicense(code))
ipcMain.handle('license-deactivate', async () => deactivateLicense())

// ---------- 自动更新 ----------
ipcMain.handle('check-update', async () => {
  return checkForUpdates()
})
ipcMain.handle('download-update', async () => {
  return downloadUpdate()
})
ipcMain.handle('install-update', async () => {
  return installUpdate()
})
ipcMain.handle('update-state', async () => {
  return getUpdateState()
})

// 选择本地音乐文件夹，并列出其中的音频文件（主进程读目录，渲染进程只拿到路径列表）
ipcMain.handle('pick-music-folder', async () => {
  try {
    const result = await dialog.showOpenDialog(win, {
      title: t('main.dialog.musicFolder'),
      properties: ['openDirectory']
    })
    if (result.canceled || !result.filePaths || !result.filePaths.length) {
      return { canceled: true, folder: '', tracks: [] }
    }
    const folder = result.filePaths[0]
    const files = await fs.readdir(folder)
    const tracks = files
      .filter((f) => AUDIO_EXTS.includes(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      .map((f) => ({ name: f, path: path.join(folder, f) }))
    return { canceled: false, folder, tracks }
  } catch (e) {
    console.error('[pick-music-folder] 失败:', e)
    return { canceled: true, folder: '', tracks: [], error: String(e) }
  }
})

// ---------- Wallpaper Engine 壁纸目录导入 ----------
// WE 壁纸按目录组织，每个子目录含一个 project.json：
//   { title, type: 'scene'|'video'|'web'|'image', file: '<相对路径>', preview: 'preview.jpg' }
// file 是相对该壁纸目录的路径；scene 是 WE 专有渲染格式，无法在本应用直接渲染，跳过。
const WE_SCAN_MAX_DEPTH = 3          // 防止选到 Steam 根目录时递归过深
const WE_SCAN_MAX_PROJECTS = 500     // 单次导入上限，避免一次塞上千项卡住渲染层
const WE_SCAN_MAX_FILES = 500        // 单个项目最多检查 / 复制的文件数
const WE_MAX_PROJECT_JSON = 1024 * 1024
const WE_MAX_MEDIA_SIZE = 800 * 1024 * 1024
const WE_DANGEROUS_EXTS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.ps1', '.vbs', '.js', '.hta', '.scr', '.msi',
  '.jar', '.lnk', '.com', '.pif', '.zip', '.rar', '.7z', '.tar', '.gz', '.cab'
])
const WE_COPY_EXTS = new Set(PROTOCOL_ALLOWED_EXTS)

// 从 project.json 的 file 字段解析出真实媒体文件绝对路径。
// 兼容字符串 / 数组（部分 WE 版本 file 为数组）与子目录路径。
function weResolveFile(projectDir, fileField) {
  let rel = fileField
  if (Array.isArray(rel)) rel = rel[0]
  if (typeof rel !== 'string' || !rel.trim()) return null
  const clean = rel.trim().replace(/^[\\/]+/, '')
  const abs = path.resolve(projectDir, clean)
  // 防目录穿越：解析结果必须仍在项目目录内
  if (abs !== path.resolve(projectDir) && !abs.startsWith(path.resolve(projectDir) + path.sep)) return null
  return abs
}

// 用 realpath 阻断符号链接 /  junction 把项目内路径指向桌面等目录
async function weRealInside(root, target) {
  try {
    const realRoot = await fs.realpath(root)
    const realTarget = await fs.realpath(target)
    const rel = path.relative(realRoot, realTarget)
    return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
  } catch (_e) { return false }
}

// 扫描项目目录：出现可执行扩展名、压缩包、伪装 PE/ELF/ZIP 或越界链接即整项拒绝。
async function weInspectProjectDir(projectDir, allowWeb) {
  const queue = [projectDir]
  let count = 0
  while (queue.length && count < WE_SCAN_MAX_FILES) {
    const dir = queue.shift()
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch (_e) {
      return { ok: false, reason: '无法读取项目目录' }
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!e.name.startsWith('.')) queue.push(path.join(dir, e.name))
        continue
      }
      if (!e.isFile()) continue
      count += 1
      if (count > WE_SCAN_MAX_FILES) return { ok: false, reason: '文件数量超限' }
      const abs = path.join(dir, e.name)
      const ext = path.extname(abs).toLowerCase()
      // 开启网页壁纸后允许项目自带 .js（否则 WEB 类型根本用不了），但仍拒绝其它可执行文件
      if (WE_DANGEROUS_EXTS.has(ext) && !(allowWeb && ext === '.js')) {
        return { ok: false, reason: '发现可执行文件或压缩包' }
      }
      if (!(await weRealInside(projectDir, abs))) return { ok: false, reason: '发现越界链接' }
      let handle = null
      try {
        handle = await fs.open(abs, 'r')
        const buf = Buffer.alloc(16)
        const { bytesRead } = await handle.read(buf, 0, 16, 0)
        const h = buf.subarray(0, bytesRead)
        if (h.length >= 2 && h[0] === 0x4d && h[1] === 0x5a) return { ok: false, reason: '伪装可执行文件' }
        if (h.length >= 4 && h[0] === 0x7f && h[1] === 0x45 && h[2] === 0x4c && h[3] === 0x46) {
          return { ok: false, reason: '伪装可执行文件' }
        }
        if (h.length >= 4 && h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04) {
          return { ok: false, reason: '伪装压缩包' }
        }
      } catch (_e) { /* 读不到文件头的交给后续 copyFile 失败处理 */ } finally {
        if (handle) { try { await handle.close() } catch (_e) { /* ignore */ } }
      }
    }
  }
  return { ok: true }
}

// 只把白名单资产复制进 userData/imported-we/<hash>/，彻底断开源目录。
async function weCopyProject(projectDir, mediaAbs, previewAbs) {
  const sandboxRoot = path.join(app.getPath('userData'), 'imported-we')
  const hash = createHash('sha256').update(projectDir.replace(/\\/g, '/')).digest('hex').slice(0, 16)
  const dest = path.join(sandboxRoot, hash)
  await fs.rm(dest, { recursive: true, force: true })
  await fs.mkdir(dest, { recursive: true })

  const queue = [projectDir]
  let copied = 0
  while (queue.length && copied < WE_SCAN_MAX_FILES) {
    const dir = queue.shift()
    const relDir = path.relative(projectDir, dir)
    const outDir = relDir ? path.join(dest, relDir) : dest
    try { await fs.mkdir(outDir, { recursive: true }) } catch (_e) { continue }
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch (_e) { continue }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!e.name.startsWith('.')) queue.push(path.join(dir, e.name))
        continue
      }
      if (!e.isFile()) continue
      const abs = path.join(dir, e.name)
      if (!WE_COPY_EXTS.has(path.extname(abs).toLowerCase())) continue
      if (!(await weRealInside(projectDir, abs))) continue
      const rel = path.relative(projectDir, abs)
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue
      const out = path.join(dest, rel)
      try {
        await fs.mkdir(path.dirname(out), { recursive: true })
        await fs.copyFile(abs, out)
        copied += 1
      } catch (_e) { /* 单个资源失败不影响整张壁纸 */ }
      if (copied >= WE_SCAN_MAX_FILES) break
    }
  }

  const insideRel = (abs) => {
    if (!abs) return ''
    const rel = path.relative(projectDir, abs)
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : ''
  }
  return {
    dest,
    media: path.join(dest, insideRel(mediaAbs)),
    preview: previewAbs ? path.join(dest, insideRel(previewAbs)) : ''
  }
}

ipcMain.handle('scan-we-wallpapers', async (_event, options) => {
  const allowWeb = !!(options && options.allowWeb)
  try {
    const result = await dialog.showOpenDialog(win, {
      title: t('dialog.weFolder'),
      properties: ['openDirectory']
    })
    if (result.canceled || !result.filePaths || !result.filePaths.length) {
      return { canceled: true, items: [], skipped: 0, skippedWeb: 0, blocked: 0, error: null }
    }
    const root = result.filePaths[0]
    const items = []
    let skipped = 0
    let skippedWeb = 0
    let blocked = 0

    // 广度优先扫描 project.json（迭代式，显式维护深度，避免深递归栈溢出）
    const queue = [{ dir: root, depth: 0 }]
    while (queue.length && items.length < WE_SCAN_MAX_PROJECTS) {
      const { dir, depth } = queue.shift()
      let entries
      try {
        entries = await fs.readdir(dir, { withFileTypes: true })
      } catch (_e) { continue }
      // 该目录自身就是一个 WE 项目：解析后不再深入它的子目录（里面是资源，不会再有 project.json）
      const hasProject = entries.some(e => e.isFile() && e.name.toLowerCase() === 'project.json')
      if (hasProject) {
        const projectPath = path.join(dir, 'project.json')
        try {
          const st = await fs.stat(projectPath)
          if (!st.isFile() || st.size > WE_MAX_PROJECT_JSON) { skipped++; continue }
        } catch (_e) { skipped++; continue }
        let project
        try {
          project = JSON.parse(await fs.readFile(projectPath, 'utf-8'))
        } catch (_e) { skipped++; continue }
        const type = String(project.type || '').toLowerCase()
        // scene = WE 专有场景（粒子/3D/脚本），本应用无法渲染；其余按 image/video/web 处理
        if (!['image', 'video', 'web'].includes(type)) { skipped++; continue }
        // 网页壁纸能跑脚本，默认跳过；只有用户在背景页显式打开开关才导入
        if (type === 'web' && !allowWeb) { skippedWeb++; continue }
        const media = weResolveFile(dir, project.file)
        if (!media || !(await weRealInside(dir, media))) { skipped++; continue }
        const ext = path.extname(media).toLowerCase()
        // 目标扩展名必须落在 localmedia 协议白名单内，否则界面加载不出来
        const okExt = type === 'image' ? IMAGE_EXTS.includes(ext)
          : type === 'video' ? VIDEO_EXTS.includes(ext)
            : (ext === '.html' || ext === '.htm')
        if (!okExt) { skipped++; continue }
        try {
          const st = await fs.stat(media)
          if (!st.isFile() || st.size > WE_MAX_MEDIA_SIZE) { skipped++; continue }
        } catch (_e) { skipped++; continue }
        // 缩略图：WE 的 preview 字段（相对路径）；必须真实存在，否则交给渲染层按 type 用默认图标
        let preview = weResolveFile(dir, project.preview || 'preview.jpg')
        if (preview && !(await weRealInside(dir, preview))) preview = null
        if (preview) {
          try { await fs.access(preview) } catch (_e) { preview = null }
        }
        // 危险扩展名 / 伪装 EXE / 越界链接：整项拒绝，不复制任何文件
        const inspect = await weInspectProjectDir(dir, allowWeb)
        if (!inspect.ok) { blocked++; continue }
        let copied
        try { copied = await weCopyProject(dir, media, preview) } catch (_e) { blocked++; continue }
        const title = String(project.title || '').trim() || path.basename(dir)
        items.push({
          name: title,
          // 指向隔离副本，不再引用 WE 原始目录
          path: copied.media.replace(/\\/g, '/'),
          icon: preview && IMAGE_EXTS.includes(path.extname(preview).toLowerCase())
            ? copied.preview.replace(/\\/g, '/') : '',
          type: type === 'web' ? 'html' : type,
          source: 'we'
        })
        continue
      }
      if (depth >= WE_SCAN_MAX_DEPTH) continue
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith('.')) queue.push({ dir: path.join(dir, e.name), depth: depth + 1 })
      }
    }
    return {
      canceled: false, items, skipped, skippedWeb, blocked,
      truncated: items.length >= WE_SCAN_MAX_PROJECTS, error: null
    }
  } catch (e) {
    console.error('[scan-we-wallpapers] 失败:', e)
    return { canceled: true, items: [], skipped: 0, skippedWeb: 0, blocked: 0, error: String(e) }
  }
})

// 数据层：渲染进程启动时拉取全部集合（从 userDataPath/json 下读取所有 .json）
// 自愈逻辑：优先读用户目录（含用户已保存修改）；
// 若用户文件为空/损坏则回退打包默认；用户目录缺失的集合也用默认补齐。
ipcMain.handle('db-load-all', async () => {
  const result = {}
  // 不依赖模块级 userDataPath（可能尚未初始化），直接取当前有效路径
  const base = userDataPath || app.getPath('userData')
  const dir = path.join(base, 'json')
  await fs.mkdir(dir, { recursive: true }).catch(() => {})

  let userFiles = []
  try {
    userFiles = await fs.readdir(dir)
  } catch {
    userFiles = []
  }

  // 1) 用户目录优先
  for (const file of userFiles) {
    if (!file.endsWith('.json')) continue
    const name = file.replace(/\.json$/, '')
    const userFile = path.join(dir, file)
    try {
      const text = await fs.readFile(userFile, 'utf-8')
      if (text && text.trim()) {
        result[name] = JSON.parse(text)
        continue
      }
    } catch (e) {
      console.error(`[db-load-all] 解析 ${file} 失败，回退默认:`, e)
    }
    const def = await readDefaultJson(name)
    result[name] = def !== undefined ? def : {}
  }

  // 2) 补齐用户目录中缺失的默认集合
  for (const dir2 of resolveDefaultJsonDirs()) {
    let defFiles = []
    try {
      defFiles = await fs.readdir(dir2)
    } catch {
      defFiles = []
    }
    for (const file of defFiles) {
      if (!file.endsWith('.json')) continue
      const name = file.replace(/\.json$/, '')
      if (result[name] === undefined) {
        const def = await readDefaultJson(name)
        result[name] = def !== undefined ? def : {}
      }
    }
  }

  // 渲染进程写回 bgList 是全量覆盖（自动切换 / 收藏都会写），若用户配置缺少
  // 运行期间新增的默认壁纸，下一次写回就会把它们永久抹掉。读取时做一次纯内存
  // 合并（不写盘）：设置页 reloadDb() 拿到完整列表后，后续写回自然带上新壁纸。
  if (result.sysConfig) {
    const defCfg = await readDefaultJson('sysConfig')
    if (defCfg) mergeBgListInMemory(result.sysConfig, defCfg)
  }

  console.log('[db-load-all] 已加载集合:', Object.keys(result).join(', '))
  return result
})

// 数据层：渲染进程写回单个集合（原子写入 userDataPath/json/<collection>.json）
ipcMain.handle('db-save', async (_event, collection, data) => {
  const base = userDataPath || app.getPath('userData')
  const dir = path.join(base, 'json')
  await fs.mkdir(dir, { recursive: true })
  const file = path.join(dir, `${collection}.json`)
  // 先写临时文件再重命名，避免写入过程中崩溃导致文件损坏
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
  await fs.rename(tmp, file)
  return true
})

// ---------- 桌面快捷方式（desk-box 的数据源） ----------
// desk-box 展示 Windows 桌面上的 .lnk / .url 快捷方式；tool-box(dock) 仍读
// sysConfig.applicationList，两者互不影响。
// 注意：启动路径一律用 .lnk 文件本身而不是 readShortcutLink().target——
// ShellExecute 打开 .lnk 才会保留命令行参数、起始目录和「以管理员运行」标志。
const FALLBACK_APP_ICON = 'data:image/svg+xml;base64,' + Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
  '<rect x="2" y="2" width="60" height="60" rx="14" fill="#2B1E55"/>' +
  '<rect x="12" y="15" width="40" height="34" rx="3" fill="none" stroke="#D8CCFF" stroke-width="2.5"/>' +
  '<path d="M12 24h40" stroke="#D8CCFF" stroke-width="2"/>' +
  '<circle cx="44" cy="40" r="4" fill="#5FE3C0"/></svg>'
).toString('base64')

// 用户桌面优先，其次是「所有用户」的公共桌面；同名时保留先出现的（用户桌面）
function desktopDirs() {
  const dirs = []
  try {
    const userDesktop = app.getPath('desktop')
    if (userDesktop) dirs.push({ dir: userDesktop, source: 'user' })
  } catch (_e) { /* ignore */ }
  try {
    const publicRoot = process.env.PUBLIC || path.join(path.dirname(os.homedir()), 'Public')
    const shared = path.join(publicRoot, 'Desktop')
    if (!dirs.some(d => d.dir.toLowerCase() === shared.toLowerCase())) {
      dirs.push({ dir: shared, source: 'public' })
    }
  } catch (_e) { /* ignore */ }
  return dirs
}

// Windows 上 app.getFileIcon() 对 .lnk 文件本身只返回「白纸 + 蓝箭头」的通用快捷方式
// 图标（视觉上等同没有图标）。实测必须解析出 target / icon 指向的真实 exe 再取图标，
// 才能得到 Chrome、VS Code 等应用各自的彩色图标。
// 候选按 target → icon → .lnk 自身排序；通用图标 PNG 通常不到 1KB，用长度做一次
// 简单判别，尽量挑信息量最大、最像真实应用图标的那张。
async function shortcutIcon(fullPath, link) {
  const candidates = [...new Set([
    link && link.target,
    link && link.iconPath,
    fullPath
  ].filter(Boolean))]
  let best = ''
  for (const p of candidates) {
    try {
      const img = await app.getFileIcon(p, { size: 'large' })
      if (!img || img.isEmpty()) continue
      const url = img.toDataURL()
      if (url.length > best.length) best = url
      if (url.length > 900) return url
    } catch (_e) { /* 路径失效 / UWP 特殊项，继续试下一个候选 */ }
  }
  return best || FALLBACK_APP_ICON
}

// .url 是纯文本 INI，形如 [InternetShortcut] / URL=https://...
// 桌面文件属于外部环境输入，只接受常见网络协议，避免把 file:/javascript: 等
// 未知 scheme 交给 shell.openExternal。解析失败的条目直接跳过，不进 desk-box。
const SAFE_URL_RE = /^(https?:\/\/|ftp:\/\/|mailto:)/i
async function readUrlShortcut(fullPath) {
  try {
    const text = await fs.readFile(fullPath, 'utf-8')
    const m = text.match(/^\s*URL\s*=\s*(.+)$/im)
    const url = m ? m[1].trim() : ''
    return SAFE_URL_RE.test(url) ? url : ''
  } catch (_e) {
    return ''
  }
}

ipcMain.handle('get-desktop-apps', async () => {
  const entries = []
  for (const { dir, source } of desktopDirs()) {
    let files
    try {
      files = await fs.readdir(dir, { withFileTypes: true })
    } catch (e) {
      console.warn('[desktop-apps] 桌面目录不可读:', dir, e.message)
      continue
    }
    for (const file of files) {
      if (!file.isFile() || file.name.startsWith('.')) continue
      const ext = path.extname(file.name).toLowerCase()
      if (ext !== '.lnk' && ext !== '.url') continue
      const name = path.basename(file.name, ext)
      if (!name) continue
      const fullPath = path.join(dir, file.name)
      let target = ''
      let args = ''
      let cwd = ''
      let iconPath = ''
      let url = ''
      if (ext === '.lnk') {
        try {
          const sc = shell.readShortcutLink(fullPath)
          // readShortcutLink 能拿到「应用路径」：target 是真实 exe，另有参数 / 工作目录 /
          // 图标来源。这些字段会原样透传给设置面板，供展示与手动配置图标时参考。
          target = (sc && sc.target) || ''
          args = (sc && sc.args) || ''
          cwd = (sc && sc.cwd) || ''
          iconPath = (sc && sc.icon) || ''
        } catch (e) {
          // UWP / 系统特殊快捷方式无法解析，仍保留入口（用 .lnk 自身启动）
          console.warn('[desktop-apps] 无法解析 .lnk（保留入口）:', file.name, e.message)
        }
      } else {
        url = await readUrlShortcut(fullPath)
        if (!url) {
          // 无法识别或不安全的 URL：不展示入口，也不把 .url 交给 ShellExecute
          console.warn('[desktop-apps] 跳过无法识别的 .url:', file.name)
          continue
        }
      }
      entries.push({ name, fullPath, source, target, args, cwd, iconPath, url, isUrl: !!url && ext === '.url' })
    }
  }

  // 同名去重（用户桌面优先）+ 按名称排序，保证多显示器 / 刷新时顺序稳定
  const seen = new Set()
  const unique = entries.filter(e => {
    const key = e.name.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  unique.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))

  // 分批并发取系统图标，避免一次向 Shell 发起过多请求
  const apps = []
  for (let i = 0; i < unique.length; i += 8) {
    const chunk = unique.slice(i, i + 8)
    const icons = await Promise.all(chunk.map(e => shortcutIcon(e.fullPath, e)))
    chunk.forEach((e, j) => {
      apps.push({
        name: e.name,
        // path 是启动入口：.lnk 用文件本身（保留参数 / 工作目录 / 管理员标志），
        // .url 用解析出的网址；target 才是用户关心的「应用真实路径」。
        path: e.isUrl ? e.url : e.fullPath,
        lnkPath: e.fullPath,
        target: e.target,
        args: e.args,
        cwd: e.cwd,
        iconPath: e.iconPath,
        isUrl: e.isUrl,
        isShortcut: true,
        source: e.source,
        icon: icons[j]
      })
    })
  }
  return apps
})

// 桌面文件浏览：供顶栏「文件」按钮展开查看。
// 不传 dirPath 时列出用户桌面（及公共桌面）下所有文件与文件夹；
// 传入 dirPath 时只列出该目录（用于面板内逐级进入子文件夹）。
// 与 get-desktop-apps 不同，这里返回全部条目（不限于 .lnk/.url），并附带 shell 图标、大小、修改时间。
async function collectFileEntries(targets) {
  const entries = []
  for (const { dir, source } of targets) {
    let items
    try {
      items = await fs.readdir(dir, { withFileTypes: true })
    } catch (e) {
      console.warn('[desktop-files] 目录不可读:', dir, e.message)
      continue
    }
    for (const it of items) {
      // 跳过隐藏项（以 . 开头），与 desk-box 的快捷方式扫描保持一致
      if (it.name.startsWith('.')) continue
      const fullPath = path.join(dir, it.name)
      const isDirectory = it.isDirectory()
      const ext = isDirectory ? '' : path.extname(it.name).toLowerCase()
      // 过滤快捷方式与配置文件（.lnk / .url / .ini）：它们已由 desk-box 作为应用入口展示，
      // 或属于桌面残留的配置项，在「桌面文件」面板里没有展示价值
      if (!isDirectory && (ext === '.lnk' || ext === '.url' || ext === '.ini')) continue
      entries.push({ name: it.name, fullPath, source, isDirectory, ext })
    }
  }
  return entries
}

// 去重、排序，并分批补全 size / mtime 与 shell 图标
async function decorateFileEntries(entries) {
  // 同名 / 同路径去重（用户桌面优先），再按「文件夹在前、其余按名称」排序，多屏刷新顺序稳定
  const seen = new Set()
  const unique = entries.filter((e) => {
    const key = e.fullPath.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  unique.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })

  // 分批并发取 size / mtime 与 shell 图标，避免一次性发起过多系统调用
  const out = []
  for (let i = 0; i < unique.length; i += 8) {
    const chunk = unique.slice(i, i + 8)
    const meta = await Promise.all(chunk.map(async (e) => {
      let size = 0
      let mtime = ''
      try {
        const st = await fs.stat(e.fullPath)
        if (!e.isDirectory) size = st.size
        mtime = st.mtime ? st.mtime.toISOString() : ''
      } catch (_e) { /* 条目已被删除 / 无权限，留空 */ }
      return { size, mtime }
    }))
    const icons = await Promise.all(chunk.map((e) =>
      app.getFileIcon(e.fullPath, { size: 'large' })
        .then((img) => (img && !img.isEmpty() ? img.toDataURL() : FALLBACK_APP_ICON))
        .catch(() => FALLBACK_APP_ICON)
    ))
    chunk.forEach((e, j) => {
      out.push({
        name: e.name,
        fullPath: e.fullPath,
        source: e.source,
        isDirectory: e.isDirectory,
        ext: e.ext,
        size: meta[j].size,
        mtime: meta[j].mtime,
        icon: icons[j]
      })
    })
  }
  return out
}

ipcMain.handle('get-desktop-files', async (_e, dirPath) => {
  const targets = (dirPath && typeof dirPath === 'string')
    ? [{ dir: dirPath, source: 'folder' }]
    : desktopDirs()
  const entries = await collectFileEntries(targets)
  return decorateFileEntries(entries)
})

// 桌面上新增 / 删除 / 重命名快捷方式时主动通知渲染层刷新（去抖 800ms）
let desktopWatchers = []
let desktopNotifyTimer = null
function watchDesktopApps() {
  if (process.platform !== 'win32') return
  // 幂等：重复调用（热重载 / 目录切换）时先关旧 watcher，避免同一目录被多层监听累积
  for (const w of desktopWatchers) {
    try { w.close() } catch (_e) { /* ignore */ }
  }
  desktopWatchers = []
  if (desktopNotifyTimer) { clearTimeout(desktopNotifyTimer); desktopNotifyTimer = null }
  const notify = () => {
    clearTimeout(desktopNotifyTimer)
    desktopNotifyTimer = setTimeout(() => {
      desktopNotifyTimer = null
      if (win && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('desktop-apps-changed')
      }
    }, 800)
  }
  for (const { dir } of desktopDirs()) {
    try {
      desktopWatchers.push(fsWatch(dir, (_event, filename) => {
        if (!filename) return notify()
        const ext = path.extname(String(filename)).toLowerCase()
        if (ext === '.lnk' || ext === '.url') notify()
      }))
    } catch (e) {
      console.warn('[desktop-apps] 无法监听桌面目录:', dir, e.message)
    }
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// 退出前先卸载壁纸（把窗口从桌面背景层还原），结束 helper 进程，并释放桌面目录监听
app.on('before-quit', () => {
  shutdown()
  destroySplash()
  stopWindowFeedback()
  stopCatchlightPet()
  if (desktopNotifyTimer) { clearTimeout(desktopNotifyTimer); desktopNotifyTimer = null }
  desktopWatchers.forEach(w => {
    try { w.close() } catch (_e) { /* ignore */ }
  })
  desktopWatchers = []
})

// 全局快捷键必须显式注销，否则进程退出后可能残留热键占用
app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll()
  } catch (_e) {
    /* ignore */
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.whenReady().then(async () => {
  // dev 冷启动第一帧就显示 loading（data URL，不依赖 Vite dev server）
  if (!app.isPackaged) createSplash()
  // 注册本地媒体协议（供音乐播放器播放本地文件），需在主进程 ready 后
  registerLocalMediaProtocol()
  // 网页壁纸的独立会话与网络白名单（必须在 createWindow 前就绪）
  setupWallpaperWebSessions()
  // 全局快捷键 + 电源事件（电池 / 休眠唤醒）都在 ready 之后绑定
  registerGlobalShortcuts()
  bindPowerEvents()
  // 先初始化可写的数据目录，再创建窗口（组件挂载时会读取 lowdb）
  await ensureUserData()
  // 授权状态要在渲染层查询前就绪：生成设备指纹 + 读取本机激活记录
  await initLicense(userDataPath)
  await createWindow()
  // 桌面快捷方式变化后自动刷新 desk-box
  watchDesktopApps()
  // 自动更新：仅打包后启用，不自动下载，由用户主动触发
  setupAutoUpdater()
})
