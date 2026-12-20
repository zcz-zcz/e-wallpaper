/**
 * 渲染层多语言（Vue 2.7 轻量实现，不引入 vue-i18n 依赖）
 *
 * 设计要点：
 *  - 字典与纯翻译函数在 src/locales/，主进程（托盘 / 文件对话框）也能直接复用
 *  - state 用 Vue.observable，$t() 内部读取 state.locale，因此在模板里调用会
 *    被当前渲染 watcher 收集依赖；切换语言时所有界面文案自动重渲染，无需重启
 *  - 设置持久化沿用 appSettings（sysConfig.settings.language），并广播
 *    APP_SETTINGS_CHANGED / LOCALE_CHANGED，同时通过 IPC 同步主进程托盘语言
 */
import Vue from 'vue'
import * as ElementLocaleNS from 'element-ui/lib/locale'
import enLocale from 'element-ui/lib/locale/lang/en'
import zhLocale from 'element-ui/lib/locale/lang/zh-CN'
import {
  translate,
  translateText,
  normalizeLocale,
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE
} from '@/locales/index.js'
import { readSettings, updateSettings } from '@/utils/appSettings.js'

export const LOCALE_CHANGED = 'app-locale-changed'

const state = Vue.observable({ locale: DEFAULT_LOCALE })

/** 模板 / JS 里统一用 $t('menu.background', { name: '...' }) */
export function t(key, params) {
  return translate(state.locale, key, params)
}

/** 给遗留的中文字符串做兜底翻译（toast.js 会用它统一拦截） */
export function autoTranslate(text) {
  return translateText(text, state.locale)
}

/**
 * 翻译「内置内容名称」：模型名、律动效果名/描述在数据层存的是中文原名
 * （要兼容已有存档，不能改数据），这里按中文原文反查语言包。
 * 未收录的文本（用户自定义名称、路径、歌曲名）原样返回。
 * 读取 state.locale 会建立响应式依赖，因此模板与 computed 里调用会随语言切换自动更新。
 */
export function tt(text) {
  return translateText(text, state.locale)
}

export function getLocale() {
  return state.locale
}

export function supportedLocales() {
  return SUPPORTED_LOCALES.map(item => ({ ...item }))
}

function applyElementLocale(locale) {
  try {
    // element-ui/lib/locale 是 CJS，不同打包工具的 default / 具名导出互操作不一致，两种都兼容
    const use = ElementLocaleNS.use || (ElementLocaleNS.default && ElementLocaleNS.default.use)
    if (typeof use === 'function') use(locale === 'en-US' ? enLocale : zhLocale)
  } catch (e) {
    console.warn('[i18n] Element UI locale 切换失败:', e)
  }
}

function notifyMain(locale) {
  try {
    const ipc = window.electronAPI && window.electronAPI.ipc
    if (ipc && typeof ipc.send === 'function') ipc.send('settings-language', locale)
  } catch (e) {
    /* 纯浏览器预览环境没有 bridge，忽略 */
  }
}

/** 同步 <html lang> 与窗口标题（任务栏 / Alt+Tab 会显示标题）。 */
function applyDocumentMeta(locale) {
  if (typeof document === 'undefined') return
  try {
    document.documentElement.lang = locale === 'en-US' ? 'en' : 'zh-CN'
    document.title = translate(locale, 'app.title')
  } catch (e) {
    /* ignore */
  }
}

/**
 * 切换语言。传入 mydb 时会一并写盘（从设置面板调用）；
 * 启动初始化不传，只应用语言并同步主进程，避免重复写盘。
 */
export function setLocale(locale, mydb) {
  const next = normalizeLocale(locale)
  state.locale = next
  applyElementLocale(next)
  applyDocumentMeta(next)
  notifyMain(next)
  if (mydb) {
    try {
      updateSettings(mydb, { language: next })
    } catch (e) {
      console.warn('[i18n] 保存语言设置失败:', e)
    }
  }
  try {
    window.dispatchEvent(new CustomEvent(LOCALE_CHANGED, { detail: { locale: next } }))
  } catch (e) {
    /* ignore */
  }
  return next
}

/** 启动时调用：source 可以是 datastore 缓存、settings 对象或语言字符串。 */
export function initLocale(source) {
  let saved = DEFAULT_LOCALE
  if (typeof source === 'string') {
    saved = source
  } else if (source && typeof source === 'function') {
    try { saved = readSettings(source).language } catch (e) { /* use default */ }
  } else if (source && typeof source === 'object') {
    const cfg = source.sysConfig || source
    saved = (cfg.settings && cfg.settings.language) || cfg.language || DEFAULT_LOCALE
  }
  return setLocale(saved)
}

export default {
  install(VueCtor) {
    VueCtor.prototype.$t = t
    VueCtor.prototype.$tt = tt
    VueCtor.prototype.$locale = state
    VueCtor.prototype.$setLocale = setLocale
    VueCtor.prototype.$locales = SUPPORTED_LOCALES
  }
}
