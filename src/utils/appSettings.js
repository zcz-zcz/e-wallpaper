/**
 * 应用参数配置（P1 体验打磨）
 *
 * 数据存在 sysConfig.settings 里，沿用现有 datastore（IPC + 主进程 fs 持久化）。
 * 关键点：老用户的 sysConfig.json 没有 settings 字段，因此所有读取都走 normalize()
 * 做「字段级默认值合并」，升级后不会因缺字段而出现 undefined 行为。
 *
 * 注意区分两类状态：
 *   - 持久化设置（音量/静音/开关/界面语言等）→ 本模块；
 *   - 运行时状态（当前是否暂停）→ runtimePaused，不写盘，重启后总是恢复播放。
 */
import { normalizeLocale, DEFAULT_LOCALE } from '@/locales/index.js'

export const APP_SETTINGS_CHANGED = 'app-settings-changed'
export const WALLPAPER_COMMAND = 'wallpaper-command'
export const PLAYBACK_CHANGED = 'wallpaper-playback-changed'

// 左侧桌面图标区（desk-box）的可选布局；新增布局只需在这里注册 + 在 deskMenu 分流
export const DESK_LAYOUTS = ['circuit', 'lattice', 'honeycomb', 'isometric', 'jelly', 'marching', 'glass', 'remap', 'orb', 'spheres', 'neighbors', 'gears', 'shadows', 'flycubes', 'forcegraph', 'fizzualizer']

// 旧版「居中画框宽高百分比」的范围限制；画框已改全屏、滑块移除，仅保留兼容旧配置读取
export const CIRCUIT_SIZE_LIMITS = {
  width: { min: 50, max: 94 },
  height: { min: 50, max: 86 }
}

// 3D 晶格周期波动的间隔范围（秒）
export const LATTICE_WAVE_LIMITS = { min: 3, max: 30 }

// 背景自动切换的间隔范围（秒）：10s ~ 30min，步长 10s
export const AUTO_SWITCH_LIMITS = { min: 10, max: 1800, step: 10 }

// 桌面环境效果（自主粒子）：雨 / 雪 / 闪电 / 樱花；鼠标跟随效果单独归类
export const ENV_EFFECTS = ['off', 'rain', 'snow', 'lightning', 'sakura']
// 鼠标跟随效果：涟漪 / 放大镜 / 环绕箭头，与环境效果分开配置、可同时开启
export const MOUSE_EFFECTS = ['off', 'ripple', 'lens', 'arrows']

// 背景切换过渡效果：none=无 / fade=淡入淡出 / slide=水平滑动 / zoom=缩放 / blur=模糊 / wipe=擦除 / flip=3D 翻页
export const BG_TRANSITIONS = ['none', 'fade', 'slide', 'zoom', 'blur', 'wipe', 'flip']

export const DEFAULT_SETTINGS = {
  // 桌面图标区布局：'circuit' 集成电路 / 'lattice' 3D 晶格（默认） / 'honeycomb' 球面蜂窝 / 'isometric' 等距方块 / 'jelly' 软体果冻 / 'glass' 玻璃面板 / 'remap' 时间重映射 / 'orb' 同心玻璃 / 'spheres' 悬浮星球 / 'neighbors' 邻里星球 / 'gears' 齿轮传动 / 'shadows' 光影方块 / 'flycubes' 飞行星球 / 'forcegraph' 引力网络 / 'fizzualizer' 气泡律动
  deskLayout: 'lattice',
  // 旧版居中画框宽高百分比（已废弃：画框固定全屏，设置页滑块已移除），保留字段兼容旧配置
  circuitWidth: 76,
  circuitHeight: 74,
  // 3D 晶格：每隔一段时间让一道波沿对角线抬升方块（仅 lattice 布局生效）
  latticeWaveEnabled: true,
  latticeWaveInterval: 7,
  // 背景自动切换：只轮播被右键加入列表（favorite:true）的背景；间隔单位为秒
  autoSwitchEnabled: false,
  autoSwitchInterval: 60,
  // 底部应用栏（Dock）：默认显示，可在「设置 → 应用」里隐藏；轻体验模式仍强制隐藏
  dockVisible: true,
  // 桌面应用布局（desk-box）：默认显示，顶栏眼睛图标可切换；轻体验模式仍强制隐藏
  deskVisible: true,
  // 背景切换过渡效果：none/fade/slide/zoom/blur/wipe/flip（默认 fade）
  bgTransition: 'fade',
  // 桌面环境效果：叠加在壁纸上的自主粒子（雨/雪/闪电/樱花）
  envEffect: 'off',
  // 顶栏「显示项」一键开关记住上次选中的效果：关掉时只写 envEffect='off'，再打开自动恢复
  envEffectLast: 'rain',
  // 鼠标跟随效果：涟漪/放大镜，与环境效果独立、可同时开启
  mouseEffect: 'off',
  mouseEffectLast: 'ripple',
  // 默认静音：与历史行为一致，避免升级后视频壁纸突然出声
  wallpaperVolume: 100,
  wallpaperMuted: true,
  // 轻体验下把鼠标左键按下/抬起转发给网页壁纸（供点击特效）
  mouseClickEnabled: true,
  // 新开应用反馈：前台切换到其他应用时，在其窗口边缘播放一圈轻微光晕（不改动对方窗口）
  windowFeedbackEnabled: true,
  // 眸光少女桌面伙伴：屏幕右下角常驻的 Catchlight 角色浮窗（默认关闭，避免升级后突然出现）
  catchlightPetEnabled: false,
  // 桌面伙伴：当前角色模型 id（builtin:lan / user:文件名）
  catchlightPetModel: 'builtin:lan',
  // 桌面伙伴：显示宽度（高度按 4:3 等比推导，见 petSizeForWidth）
  catchlightPetW: 360,
  catchlightPetH: 480,
  // 弹窗动效：设置/确认弹窗与右键菜单使用缩放淡入；关闭后恢复瞬时出现
  dialogMotionEnabled: true,
  // WE 导入：网页壁纸能运行脚本，默认不导入；仅在用户明确信任来源时开启
  allowWeWebWallpaper: false,
  // 切换到电池供电时自动暂停壁纸
  pauseOnBattery: false,
  // 休眠唤醒后自动恢复播放并刷新窗口尺寸
  resumeAfterSleep: true,
  // 性能档位：控制鼠标事件向 webview 转发的频率
  performanceMode: 'balanced',
  // 全局快捷键总开关
  shortcutsEnabled: true,
  // 顶栏天气：数据来自 Open-Meteo（免密钥、CC BY 4.0），仅每 30 分钟低频请求
  weatherEnabled: true,
  // 自动定位：用 IP 获取当前经纬度来查天气；失败时回退到 weatherCity
  weatherAutoLocate: true,
  weatherCity: '北京',
  // 界面语言：'zh-CN' | 'en-US'
  language: DEFAULT_LOCALE
}

// 各档位下向 webview 注入鼠标事件的节流间隔（ms）
export const PERF_MOUSE_INTERVAL = {
  high: 16,
  balanced: 50,
  powersave: 120
}

// 把性能档位同步给主进程 → helper 的鼠标轮询线程（渲染层无法直接改子进程频率）
function syncPerfToMain(mode) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('settings-perf', mode)
  } catch (e) {
    /* 非 Electron 环境（浏览器调试）忽略 */
  }
}

// 把「新开应用反馈」开关同步给主进程：watcher 只在开启时拉起
function syncFeedbackToMain(on) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('settings-window-feedback', !!on)
  } catch (e) {
    /* 非 Electron 环境（浏览器调试）忽略 */
  }
}

// 把「眸光少女桌面伙伴」开关同步给主进程：浮窗按需创建/显示
function syncCatchlightPetToMain(on) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('settings-catchlight-pet', !!on)
  } catch (e) {
    /* 非 Electron 环境（浏览器调试）忽略 */
  }
}
// 桌面伙伴角色模型 / 尺寸同步给主进程
function syncCatchlightPetModel(id) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('catchlight-pet-model', id)
  } catch (e) { /* ignore */ }
}
function syncCatchlightPetSize(w, h) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('catchlight-pet-size', w, h)
  } catch (e) { /* ignore */ }
}

// 桌面伙伴尺寸限制：只调宽度，高度按固定宽高比等比推导（与 catchlightPet.js 保持一致）
export const PET_SIZE_LIMITS = { wMin: 160, wMax: 640, hMin: 214, hMax: 854 }
export const PET_ASPECT = 480 / 360
/** 由宽度按 4:3 等比推导浮窗高度（夹紧在允许范围内）。 */
export function petSizeForWidth(w) {
  const width = Math.round(
    Math.max(PET_SIZE_LIMITS.wMin, Math.min(PET_SIZE_LIMITS.wMax, Number(w) || DEFAULT_SETTINGS.catchlightPetW))
  )
  const height = Math.round(
    Math.max(PET_SIZE_LIMITS.hMin, Math.min(PET_SIZE_LIMITS.hMax, width * PET_ASPECT))
  )
  return { w: width, h: height }
}

let current = { ...DEFAULT_SETTINGS }
let runtimePaused = false

// 弹窗动效开关落在根节点上：设置组件 destroy-on-close，class 必须比组件活得更久；
// HomeView 启动时 initAppSettings / 用户切换时 updateSettings 都会同步，刷新后依然保持。
function syncMotionToDom(on) {
  try {
    if (document && document.documentElement) {
      document.documentElement.classList.toggle('no-dialog-motion', !on)
    }
  } catch (e) {
    /* 非浏览器环境忽略 */
  }
}

// 8 套弹窗动效：每次打开设置面板随机挑一套，同一次会话内主弹窗/子弹窗/确认框保持一致。
// 具体 keyframes 与每套时长写在 setting.vue 的全局样式里；particles / ribbon 还会触发
// dialogFx.vue 的 canvas 特效层。这里只负责决定「这一轮用哪套」。
export const DIALOG_MOTIONS = ['pop', 'rise', 'slide', 'flip', 'blur', 'bounce', 'particles', 'ribbon']
export const DIALOG_MOTION_PLAY = 'dialog-motion-play'
let lastDialogMotion = ''

/** 随机切换弹窗动效；关闭开关时不改状态，由 html.no-dialog-motion 负责禁用。 */
export function randomizeDialogMotion() {
  if (!current.dialogMotionEnabled) return ''
  let pick = DIALOG_MOTIONS[Math.floor(Math.random() * DIALOG_MOTIONS.length)]
  // 避免连续两次打开抽到同一套，否则用户会以为开关没生效
  for (let i = 0; i < 3 && pick === lastDialogMotion; i += 1) {
    pick = DIALOG_MOTIONS[Math.floor(Math.random() * DIALOG_MOTIONS.length)]
  }
  lastDialogMotion = pick
  try {
    if (document && document.documentElement) document.documentElement.dataset.dialogMotion = pick
    // 粒子爆炸 / 彩虹飘带需要额外的 canvas 层，dialogFx.vue 监听这个事件按需播放
    window.dispatchEvent(new CustomEvent(DIALOG_MOTION_PLAY, { detail: { motion: pick } }))
  } catch (e) {
    /* 非浏览器环境忽略 */
  }
  return pick
}

function normalize(raw) {
  const out = { ...DEFAULT_SETTINGS }
  if (raw && typeof raw === 'object') {
    Object.keys(DEFAULT_SETTINGS).forEach((k) => {
      const v = raw[k]
      if (v === undefined || v === null) return
      // 类型不符时保留默认值，避免脏数据把界面搞坏
      if (typeof DEFAULT_SETTINGS[k] === 'boolean' && typeof v !== 'boolean') return
      if (typeof DEFAULT_SETTINGS[k] === 'number' && typeof v !== 'number') return
      out[k] = v
    })
  }
  out.wallpaperVolume = Math.max(0, Math.min(100, Number(out.wallpaperVolume) || 0))
  if (!PERF_MOUSE_INTERVAL[out.performanceMode]) out.performanceMode = 'balanced'
  if (!DESK_LAYOUTS.includes(out.deskLayout)) out.deskLayout = DEFAULT_SETTINGS.deskLayout
  // 老配置把涟漪/放大镜也放在 envEffect 里：迁移到独立的 mouseEffect，避免升级后效果消失
  if (MOUSE_EFFECTS.includes(out.envEffect) && out.envEffect !== 'off') {
    if (!out.mouseEffect || out.mouseEffect === 'off') out.mouseEffect = out.envEffect
    if (!out.mouseEffectLast || out.mouseEffectLast === 'off') out.mouseEffectLast = out.envEffect
    out.envEffect = 'off'
  }
  if (!ENV_EFFECTS.includes(out.envEffect)) out.envEffect = 'off'
  if (!ENV_EFFECTS.includes(out.envEffectLast) || out.envEffectLast === 'off') {
    out.envEffectLast = DEFAULT_SETTINGS.envEffectLast
  }
  if (!MOUSE_EFFECTS.includes(out.mouseEffect)) out.mouseEffect = 'off'
  if (!MOUSE_EFFECTS.includes(out.mouseEffectLast) || out.mouseEffectLast === 'off') {
    out.mouseEffectLast = DEFAULT_SETTINGS.mouseEffectLast
  }
  if (!BG_TRANSITIONS.includes(out.bgTransition)) out.bgTransition = DEFAULT_SETTINGS.bgTransition
  // 老配置里没有这两个字段时用默认值；手改坏的数值也夹回可用范围，避免画框跑出屏幕
  const clampNum = (v, min, max, fallback) =>
    typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback
  out.circuitWidth = clampNum(
    out.circuitWidth, CIRCUIT_SIZE_LIMITS.width.min, CIRCUIT_SIZE_LIMITS.width.max,
    DEFAULT_SETTINGS.circuitWidth
  )
  out.circuitHeight = clampNum(
    out.circuitHeight, CIRCUIT_SIZE_LIMITS.height.min, CIRCUIT_SIZE_LIMITS.height.max,
    DEFAULT_SETTINGS.circuitHeight
  )
  out.latticeWaveInterval = clampNum(
    out.latticeWaveInterval, LATTICE_WAVE_LIMITS.min, LATTICE_WAVE_LIMITS.max,
    DEFAULT_SETTINGS.latticeWaveInterval
  )
  // 自动切换间隔：脏数据夹回范围并取整，避免 setTimeout 收到 NaN / 小数
  out.autoSwitchInterval = Math.round(clampNum(
    out.autoSwitchInterval, AUTO_SWITCH_LIMITS.min, AUTO_SWITCH_LIMITS.max,
    DEFAULT_SETTINGS.autoSwitchInterval
  ))
  // 城市名：只接受非空字符串并限长，避免脏数据把顶栏撑破 / 拼进 URL 异常
  out.weatherCity = typeof out.weatherCity === 'string' && out.weatherCity.trim()
    ? out.weatherCity.trim().slice(0, 40) : DEFAULT_SETTINGS.weatherCity
  out.language = normalizeLocale(out.language)
  // 桌面伙伴：模型 id 兜底；尺寸只存宽度，高度始终按 4:3 等比推导
  if (typeof out.catchlightPetModel !== 'string' || !out.catchlightPetModel) {
    out.catchlightPetModel = DEFAULT_SETTINGS.catchlightPetModel
  }
  const petSize = petSizeForWidth(out.catchlightPetW)
  out.catchlightPetW = petSize.w
  out.catchlightPetH = petSize.h
  return out
}

/** 从 sysConfig 读取并补齐默认值。注意用 .value() 取整对象，避免 .get(不存在的键).value() 抛错。 */
export function readSettings(mydb) {
  try {
    const cfg = mydb('sysConfig').value() || {}
    return normalize(cfg.settings)
  } catch (e) {
    console.warn('[appSettings] 读取失败，使用默认设置:', e)
    return normalize(null)
  }
}

export function initAppSettings(mydb) {
  current = readSettings(mydb)
  syncPerfToMain(current.performanceMode)
  syncFeedbackToMain(current.windowFeedbackEnabled)
  // 先同步模型/尺寸，再显示浮窗，避免首帧用默认角色闪一下
  syncCatchlightPetModel(current.catchlightPetModel)
  syncCatchlightPetSize(current.catchlightPetW, current.catchlightPetH)
  syncCatchlightPetToMain(current.catchlightPetEnabled)
  syncMotionToDom(current.dialogMotionEnabled)
  return { ...current }
}

export function getSettings() {
  return { ...current }
}

/** 局部更新设置 → 落盘 → 广播事件，所有界面/壁纸组件实时响应。 */
export function updateSettings(mydb, patch) {
  const merged = { ...current, ...(patch || {}) }
  // 设置页直接选了某个效果时记住它，供顶栏「显示项」一键开关恢复；
  // 传 'off'（含顶栏关闭）时不覆盖记忆
  if (patch && patch.envEffect && patch.envEffect !== 'off') {
    merged.envEffectLast = patch.envEffect
  }
  if (patch && patch.mouseEffect && patch.mouseEffect !== 'off') {
    merged.mouseEffectLast = patch.mouseEffect
  }
  const next = normalize(merged)
  const perfChanged = next.performanceMode !== current.performanceMode
  const feedbackChanged = next.windowFeedbackEnabled !== current.windowFeedbackEnabled
  const petChanged = next.catchlightPetEnabled !== current.catchlightPetEnabled
  const petModelChanged = next.catchlightPetModel !== current.catchlightPetModel
  const petSizeChanged = next.catchlightPetW !== current.catchlightPetW ||
    next.catchlightPetH !== current.catchlightPetH
  const motionChanged = next.dialogMotionEnabled !== current.dialogMotionEnabled
  current = next
  try {
    mydb('sysConfig').assign({ settings: next }).write()
  } catch (e) {
    console.error('[appSettings] 保存失败:', e)
  }
  if (perfChanged) syncPerfToMain(next.performanceMode)
  if (feedbackChanged) syncFeedbackToMain(next.windowFeedbackEnabled)
  if (petModelChanged) syncCatchlightPetModel(next.catchlightPetModel)
  if (petSizeChanged) syncCatchlightPetSize(next.catchlightPetW, next.catchlightPetH)
  if (petChanged) syncCatchlightPetToMain(next.catchlightPetEnabled)
  if (motionChanged) syncMotionToDom(next.dialogMotionEnabled)
  try {
    window.dispatchEvent(new CustomEvent(APP_SETTINGS_CHANGED, { detail: next }))
  } catch (e) {
    /* 非浏览器环境忽略 */
  }
  return { ...next }
}

export function getRuntimePaused() {
  return runtimePaused
}

export function setRuntimePaused(value) {
  runtimePaused = !!value
  try {
    window.dispatchEvent(new CustomEvent(PLAYBACK_CHANGED, { detail: { paused: runtimePaused } }))
  } catch (e) {
    /* ignore */
  }
  return runtimePaused
}

/** 派发一条壁纸控制命令（托盘 / 快捷键 / 设置面板走同一条通道）。 */
export function emitWallpaperCommand(cmd, extra) {
  try {
    window.dispatchEvent(
      new CustomEvent(WALLPAPER_COMMAND, { detail: { cmd, ...(extra || {}) } })
    )
  } catch (e) {
    /* ignore */
  }
}
