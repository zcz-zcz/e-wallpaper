import { contextBridge, ipcRenderer, shell } from 'electron'

// 同步获取主进程计算好的可写数据目录路径（供 lowdb 使用）
const userDataPath = ipcRenderer.sendSync('get-user-data-path')

// 暴露安全的 API 给渲染进程（隔离上下文，只暴露必要能力）
contextBridge.exposeInMainWorld('electronAPI', {
  // 可写的用户数据目录（用于 lowdb 持久化）
  userDataPath,
  // 读取桌面应用列表
  getDesktopApps: () => ipcRenderer.invoke('get-desktop-apps'),
  // 读取桌面全部文件 / 文件夹（供顶栏「文件」按钮展开浏览）；传 dirPath 时只列该目录
  getDesktopFiles: (dirPath) => ipcRenderer.invoke('get-desktop-files', dirPath),
  // 手动选择应用图标：主进程读图并统一缩放，返回 { dataUrl, filePath }
  pickIconFile: () => ipcRenderer.invoke('pick-icon-file'),
  // 主进程代理打开文件选择对话框，返回 { canceled, filePaths }
  showOpenDialog: (options) => ipcRenderer.invoke('show-open-dialog', options),
  // 主进程代理获取系统路径（如桌面）
  getPath: (name) => ipcRenderer.invoke('get-path', name),
  // 获取系统资源占用（CPU%、内存% 及明细），由主进程用 os 模块计算
  getSystemStats: () => ipcRenderer.invoke('get-system-stats'),
  // 按需开关「前 5 占用」的 PowerShell 进程采样：仅下拉展开时开启，收起即停
  setProcessMonitor: (enabled) => ipcRenderer.invoke('set-process-monitor', enabled),
  // 顶部中间「已打开应用」：展开时才采样一次带窗口的进程（含缓存图标），不做常驻轮询
  getOpenApps: () => ipcRenderer.invoke('get-open-apps'),
  // 把指定窗口切到前台（主进程校验 hwnd 后调用 user32）
  activateApp: (hwnd) => ipcRenderer.invoke('activate-app', hwnd),
  // IP 定位：主进程代理免费接口拿当前经纬度（6h 缓存）；force=true 强制重新定位
  getCurrentLocation: (force) => ipcRenderer.invoke('locate-ip', { force: !!force }),
  // 天气：主进程代理 Open-Meteo（免密钥）；可传城市名或 { city, lat, lon }（自动定位时传经纬度）
  getWeather: (payload) => ipcRenderer.invoke(
    'fetch-weather',
    payload && typeof payload === 'object' ? payload : { city: payload }
  ),
  // 选择 Wallpaper Engine 壁纸根目录并扫描其中的 project.json；allowWeb 默认 false，网页壁纸需显式开启
  scanWeWallpapers: (options) => ipcRenderer.invoke('scan-we-wallpapers', options || {}),
  // 选择本地音乐文件夹并返回其中的音频文件列表（主进程读目录，渲染进程只拿到路径）
  pickMusicFolder: () => ipcRenderer.invoke('pick-music-folder'),
  // 读取本地音频文件字节（主进程读磁盘 -> 渲染端生成同域 blob，避免跨源静音）
  readAudioFile: (filePath) => ipcRenderer.invoke('read-audio-file', filePath),
  // 读取文本文件（供「自定义律动 JS」导入）：主进程按扩展名鉴权后回传 UTF-8 文本
  readTextFile: (filePath) => ipcRenderer.invoke('read-text-file', filePath),
  // 删除背景时同时删除其本地源文件（壁纸本体 + 配套缩略图），主进程做路径白名单校验
  deleteBgFiles: (item) => ipcRenderer.invoke('delete-bg-files', item),
  // 壁纸资源按需下载：安装包不含 4K 视频，选中时由主进程下载到 userData
  resolveVideoAsset: (fileName) => ipcRenderer.invoke('resolve-video-asset', fileName),
  downloadVideoAsset: (fileName) => ipcRenderer.invoke('download-video-asset', fileName),
  videoAssetStatus: () => ipcRenderer.invoke('video-asset-status'),
  clearVideoAssets: () => ipcRenderer.invoke('clear-video-assets'),
  // 授权激活：验签 / 设备指纹 / 状态持久化都在主进程，这里只暴露受控入口
  licenseStatus: () => ipcRenderer.invoke('license-status'),
  licenseActivate: (code) => ipcRenderer.invoke('license-activate', code),
  licenseDeactivate: () => ipcRenderer.invoke('license-deactivate'),
  // 自动更新：检查 / 下载 / 安装重启，均由主进程执行
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  updateState: () => ipcRenderer.invoke('update-state'),
  // 受控的 shell 能力（html 壁纸已在 <webview> 内沙箱化）
  shell: {
    openPath: (p) => shell.openPath(p),
    openExternal: (u) => shell.openExternal(u)
  },
  // 数据层：渲染进程拉取全部集合 / 持久化单个集合（底层由主进程用 fs 写入 userData）
  dbLoadAll: () => ipcRenderer.invoke('db-load-all'),
  dbSave: (collection, data) => ipcRenderer.invoke('db-save', collection, data),
  // 通用 IPC 通道
  ipc: {
    send: (channel, ...args) => ipcRenderer.send(channel, ...args),
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    on: (channel, listener) => ipcRenderer.on(channel, listener),
    removeListener: (channel, listener) => ipcRenderer.removeListener(channel, listener)
  }
})
