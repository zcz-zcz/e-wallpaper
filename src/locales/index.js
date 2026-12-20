import zhCN from './zh-CN.js'
import enUS from './en-US.js'

/** 默认语言；新增语言时把字典挂到 messages，并补一条 SUPPORTED_LOCALES 即可。 */
export const DEFAULT_LOCALE = 'zh-CN'
export const FALLBACK_LOCALE = 'zh-CN'

export const SUPPORTED_LOCALES = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' }
]

export const messages = {
  'zh-CN': zhCN,
  'en-US': enUS
}

/** 非法 / 未知语言一律回退默认，避免脏配置把界面搞成空白。 */
export function normalizeLocale(value) {
  return Object.prototype.hasOwnProperty.call(messages, value) ? value : DEFAULT_LOCALE
}

function interpolate(text, params) {
  if (!params || typeof text !== 'string') return text
  return text.replace(/\{(\w+)\}/g, (match, name) => {
    const v = params[name]
    return v === undefined || v === null ? match : String(v)
  })
}

/**
 * 按 key 取文案。目标语言缺 key 时回退中文，中文也没有就返回 key 本身，
 * 这样开发期漏翻译会显眼地暴露出来，而不是显示空白。
 * 这是纯函数，渲染进程和主进程（托盘菜单 / 文件对话框）都能用。
 */
export function translate(locale, key, params) {
  const dict = messages[normalizeLocale(locale)]
  let text = dict[key]
  if (text === undefined) text = messages[FALLBACK_LOCALE][key]
  if (text === undefined) return key
  return interpolate(text, params)
}

// 中文原文 → key 的反查表：给 toast / 日志里遗留的中文字符串做兜底翻译
const lookup = {}
Object.keys(zhCN).forEach((key) => {
  const value = zhCN[key]
  if (typeof value === 'string' && !lookup[value]) lookup[value] = key
})

/** 传入中文原文，按当前语言返回译文；没收录时原样返回。 */
export function translateText(text, locale, params) {
  if (typeof text !== 'string') return text
  const key = lookup[text]
  return key ? translate(locale, key, params) : text
}
