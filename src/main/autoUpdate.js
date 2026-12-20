/**
 * 自动更新 —— 基于 electron-updater。
 *
 * 设计要点：
 * - **主进程独占**：autoUpdater 只能在主进程用，渲染层通过 IPC 查询/触发；
 * - **不打断使用**：检查更新只在用户主动点击时进行，绝不静默下载；
 *   下载完成后也不自动重启，提示用户择机重启（避免正在用的壁纸被中断）；
 * - **未打包不检查**：开发态（app.isPackaged === false）直接返回「开发模式跳过」，
 *   否则会误判成「已是最新」让用户困惑；
 * - **发布源可切换**：默认走通用 provider（GitHub Releases / 私有 HTTP 源），
 *   由环境变量 WALLPAPER_UPDATE_FEED 覆盖，方便把更新包放自己的对象存储；
 * - **商店版自禁**：包内 package.json 带 buildTarget=store 时不注册任何更新事件，
 *   更新完全交给 Microsoft Store（`WALLPAPER_STORE=1` 可在源码态模拟）。
 */
import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import fs from 'fs'
import path from 'path'

/**
 * 商店版（MSIX / AppX）由 Microsoft Store 负责更新，必须完全关掉 electron-updater。
 * 构建脚本通过 electron-builder.store.yml 的 extraMetadata 写入 buildTarget=store；
 * 本地调试可设 WALLPAPER_STORE=1 模拟商店版。
 */
function isStoreBuild() {
  if (process.env.WALLPAPER_STORE === '1') return true
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'))
    return !!(pkg && pkg.buildTarget === 'store')
  } catch (_e) {
    return false
  }
}

const STORE_BUILD = isStoreBuild()

// 更新状态：供渲染层查询与展示
const state = {
  checking: false,
  available: false,
  version: '',
  notes: '',
  downloading: false,
  progress: 0,
  downloaded: false,
  error: '',
  // 尚未开始检查时为空，表示「未知」
  lastResult: ''
}

function publish(channel, payload) {
  const wins = BrowserWindow.getAllWindows()
  for (const w of wins) {
    if (w && w.webContents) {
      try { w.webContents.send(channel, payload) } catch (_e) { /* ignore */ }
    }
  }
}

let initialized = false

/** 初始化 autoUpdater（应用启动时调用一次） */
export function setupAutoUpdater(getWindow) {
  if (initialized) return
  initialized = true

  // 开发态不启用：避免误下载/误报
  if (!app.isPackaged) return

  // 商店版更新由 Microsoft Store 接管：不注册事件、不连自有更新源。
  if (STORE_BUILD) {
    state.lastResult = 'store'
    return
  }

  try {
    autoUpdater.autoDownload = false // 不自动下载，由用户点「下载更新」
    autoUpdater.autoInstallOnAppQuit = true // 退出时若已下载完则自动装

    const feed = process.env.WALLPAPER_UPDATE_FEED
    if (feed) {
      // 自定义发布源（通用 provider）：需与 electron-builder.yml 的 publish 配置一致
      autoUpdater.setFeedURL({ provider: 'generic', url: feed })
    }

    autoUpdater.on('checking-for-update', () => {
      state.checking = true
      state.error = ''
      publish('update-status', snapshot())
    })

    autoUpdater.on('update-available', (info) => {
      state.checking = false
      state.available = true
      state.version = (info && info.version) || ''
      state.notes = (info && info.releaseNotes) || ''
      state.lastResult = 'available'
      publish('update-status', snapshot())
    })

    autoUpdater.on('update-not-available', () => {
      state.checking = false
      state.available = false
      state.lastResult = 'latest'
      publish('update-status', snapshot())
    })

    autoUpdater.on('error', (err) => {
      state.checking = false
      state.error = String((err && err.message) || err || 'unknown')
      state.lastResult = 'error'
      publish('update-status', snapshot())
    })

    autoUpdater.on('download-progress', (p) => {
      state.downloading = true
      state.progress = Math.round((p && p.percent) || 0)
      publish('update-status', snapshot())
    })

    autoUpdater.on('update-downloaded', (info) => {
      state.downloading = false
      state.downloaded = true
      state.progress = 100
      if (info && info.version) state.version = info.version
      state.lastResult = 'downloaded'
      publish('update-status', snapshot())
    })
  } catch (e) {
    state.error = String((e && e.message) || e)
  }
}

function snapshot() {
  return { ...state, store: STORE_BUILD }
}

/** 主动检查更新 */
export async function checkForUpdates() {
  if (STORE_BUILD) {
    return {
      ok: false,
      code: 'store-build',
      message: '商店版本由 Microsoft Store 管理更新',
      ...snapshot()
    }
  }
  if (!app.isPackaged) {
    return { ok: false, code: 'dev-mode', message: '开发模式不检查更新' }
  }
  if (state.checking) return { ok: true, ...snapshot() }
  try {
    state.checking = true
    state.error = ''
    publish('update-status', snapshot())
    const result = await autoUpdater.checkForUpdates()
    if (result && result.updateInfo) {
      state.version = result.updateInfo.version || state.version
    }
    return { ok: true, ...snapshot() }
  } catch (e) {
    state.checking = false
    state.error = String((e && e.message) || e)
    state.lastResult = 'error'
    publish('update-status', snapshot())
    return { ok: false, ...snapshot() }
  }
}

/** 下载更新包 */
export async function downloadUpdate() {
  if (STORE_BUILD) return { ok: false, code: 'store-build', ...snapshot() }
  if (!app.isPackaged) return { ok: false, code: 'dev-mode' }
  if (state.downloading) return { ok: true, ...snapshot() }
  try {
    state.downloading = true
    state.progress = 0
    state.error = ''
    publish('update-status', snapshot())
    await autoUpdater.downloadUpdate()
    return { ok: true, ...snapshot() }
  } catch (e) {
    state.downloading = false
    state.error = String((e && e.message) || e)
    publish('update-status', snapshot())
    return { ok: false, ...snapshot() }
  }
}

/** 安装更新并重启 */
export async function installUpdate() {
  if (STORE_BUILD) return { ok: false, code: 'store-build', ...snapshot() }
  if (!app.isPackaged) return { ok: false, code: 'dev-mode' }
  if (!state.downloaded) return { ok: false, code: 'not-downloaded', ...snapshot() }
  try {
    // 立即退出并安装：不打断当前会话，由用户主动触发
    setImmediate(() => autoUpdater.quitAndInstall(false, true))
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) }
  }
}

/** 查询当前状态 */
export function getUpdateState() {
  return { ok: true, ...snapshot() }
}
