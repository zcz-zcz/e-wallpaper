// 应用图标统一解析：兼容开发态遗留的 /src/assets/icon/... URL、构建后的哈希资源名，
// 以及设置面板新增的 asset:<文件名> 稳定标记。解析失败时由调用方回退到系统图标或占位图。

export const DEFAULT_APP_ICON = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="14" fill="#E8E2F5"/>' +
  '<rect x="14" y="16" width="36" height="32" rx="3" fill="none" stroke="#6B5AA8" stroke-width="3"/>' +
  '<path d="M14 25h36" stroke="#6B5AA8" stroke-width="2.5"/>' +
  '<circle cx="42" cy="38" r="4" fill="#5FE3C0"/></svg>'
)

// Vite 会把 src/assets/icon/*.png 打成带哈希的 /assets/xxx-HASH.png；这里以文件名为键，
// 让持久化配置里存的稳定标记能映射到当前构建真实的 URL。
const modules = import.meta.glob('../assets/icon/*.png', { eager: true, import: 'default' })
const ASSET_BY_NAME = new Map()
const ASSET_LIST = []
for (const [key, url] of Object.entries(modules)) {
  const name = key.split('/').pop()
  ASSET_BY_NAME.set(name, url)
  ASSET_LIST.push({ name, url })
}

// 新增图标按文件名散布在 297 张里，用户容易误以为没加载；把最近新增的一批排到最前面。
const FEATURED_ICONS = [
  '哔哩哔哩', '抖音', '小红书', '知乎', '钉钉', '飞书', '淘宝', '京东',
  '拼多多', '支付宝', '美团', '高德地图', '百度网盘', '腾讯视频', 'QQ音乐', '快手',
  '微信读书', 'Spotify', 'Netflix', 'Instagram', 'X', 'Telegram', 'Discord', 'Notion',
  'DeepSeek', '豆包', 'ChatGPT', 'Figma'
].map(n => `icons8-${n}-100.png`)

export function getIconAssets() {
  const featured = []
  const rest = []
  for (const item of ASSET_LIST) {
    ;(FEATURED_ICONS.includes(item.name) ? featured : rest).push(item)
  }
  return featured.concat(rest)
}

function basenameOf(s) {
  const last = String(s || '').split(/[\\/]/).pop()
  try { return decodeURIComponent(last) } catch (e) { return last }
}

// icons8-ori-新-100-Cn-Up2FD.png -> icons8-ori-新-100.png
function stripHash(name) {
  return name.replace(/-[A-Za-z0-9_-]{6,10}\.png$/i, '.png')
}

function assetUrl(name) {
  return ASSET_BY_NAME.get(name) || ASSET_BY_NAME.get(stripHash(name)) || ''
}

// 把配置里可能失效的图标值解析成当前可直接显示的 URL；无法解析时返回 fallback。
export function resolveAppIcon(icon, fallback = '') {
  if (typeof icon !== 'string' || !icon.trim()) return fallback
  const s = icon.trim()

  // data URL（系统图标 / 本地选图）、远程图、blob、localmedia 原样透传
  if (/^(data:|https?:|blob:|localmedia:)/i.test(s)) return s

  // 设置面板当前写入的稳定标记
  if (/^asset:/i.test(s)) return assetUrl(basenameOf(s.slice(6))) || fallback

  // 内置配置的相对路径，构建后 out/renderer/icon/ 下仍然存在
  if (/^\.\/icon\//i.test(s)) return s

  // 旧的本地绝对路径：交给渲染进程的 localmedia 协议
  const slashed = s.replace(/\\/g, '/')
  if (/^[a-zA-Z]:\//.test(slashed)) return 'localmedia://localhost/' + encodeURIComponent(slashed)

  // 开发态遗留：/src/assets/icon/xxx.png、/assets/icons8-xxx-HASH.png、
  // assets/icons8-xxx-HASH.png、icons8-xxx.png
  if (/(^|\/)src\/assets\/icon\/|(^|\/)assets\/icons8-|^assets\/icons8-|^icons8-/i.test(s)) {
    return assetUrl(basenameOf(s)) || fallback
  }

  return fallback
}
