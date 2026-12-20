/**
 * 全局信息提示 → 右下角通知（自包含实现，不依赖 element-ui 的 Notification）
 *
 * 为什么不用 element-ui Notification：
 *   element-ui 的 Notification 组件根节点是 <transition>，在本项目 Electron + Vue 2.7
 *   的构建下，经 Vue.extend 之后 $el 会渲染成「空注释节点」，导致
 *   instance.dom.style.zIndex 报 "Cannot set properties of undefined"。
 *   这里改为直接操作 DOM 渲染通知卡：视觉与之前一致（毛玻璃小卡 + 左侧类型色竖条 +
 *   类型图标），但更可控，也顺带去掉了对 element-ui 通知模块的依赖。
 *
 * 用法（组件内无需 import，main.js 已挂到 Vue.prototype.$toast）：
 *   this.$toast.success('已切换为：xxx')
 *   this.$toast.error('播放失败：' + e.message)
 *   this.$toast.warning('该文件夹内未找到音频文件')
 *   this.$toast.info('提示内容')
 *   this.$toast.show('success', '文本', { duration: 5000 })  // 自定义类型/时长
 *
 * 也支持 import toast from '@/utils/toast.js' 直接使用。
 */

import { autoTranslate } from '@/utils/i18n.js'

// 距窗口底部留 100px：桌面底部的 dock 栏（高 70px + 下边距 20px）正好被避开，
// 通知仍稳居右下角，但不会压在 dock 图标上
const BOTTOM_OFFSET = 100
const RIGHT_OFFSET = 18

const ICON_CLASS = {
  success: 'el-icon-success',
  warning: 'el-icon-warning',
  error: 'el-icon-error',
  info: 'el-icon-info'
}

const BAR_COLOR = {
  success: '#17b26a',
  warning: '#f79009',
  error: '#f04438',
  info: '#2f7cf6'
}

// 成功/普通信息看一眼就够；警告和错误留久一点，避免用户错过
const DURATION = {
  success: 2400,
  info: 2400,
  warning: 3200,
  error: 3600
}

function toText(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.message || String(value)
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch (e) {
      return String(value)
    }
  }
  return String(value)
}

function ensureContainer() {
  if (typeof document === 'undefined') return null
  let c = document.getElementById('mplay-toast-container')
  if (!c) {
    c = document.createElement('div')
    c.id = 'mplay-toast-container'
    c.className = 'mplay-toast-container'
    document.body.appendChild(c)
  }
  return c
}

function dismiss(card) {
  if (!card || card._removed) return
  card._removed = true
  card.classList.remove('is-show')
  let done = false
  const remove = () => {
    if (done) return
    done = true
    if (card.parentNode) card.parentNode.removeChild(card)
  }
  card.addEventListener('transitionend', remove, { once: true })
  // 兜底：transitionend 万一没触发也能清掉
  setTimeout(remove, 420)
}

function show(type, text, extra) {
  const opts = extra && typeof extra === 'object' ? extra : {}
  // 兜底：调用处若还留着中文原文，按当前语言自动翻译（已用 $t 的则原样返回）
  const content = autoTranslate(toText(text))
  const container = ensureContainer()
  if (!container) return null

  const effectiveType = ICON_CLASS[type] ? type : 'info'
  const card = document.createElement('div')
  card.className = 'mplay-toast mplay-toast--' + effectiveType

  const icon = document.createElement('i')
  icon.className = 'mplay-toast__icon ' + (ICON_CLASS[effectiveType] || ICON_CLASS.info)

  const body = document.createElement('div')
  body.className = 'mplay-toast__body'
  // 用 textContent 写入，避免路径/文件名里的特殊字符被当成 HTML
  body.textContent = content

  card.appendChild(icon)
  card.appendChild(body)
  container.appendChild(card)

  // 进场动画（双 rAF 确保起始态已绘制）
  requestAnimationFrame(() => {
    requestAnimationFrame(() => card.classList.add('is-show'))
  })

  const duration =
    typeof opts.duration === 'number'
      ? opts.duration
      : DURATION[effectiveType] !== undefined
        ? DURATION[effectiveType]
        : 2600

  if (duration > 0) {
    const timer = setTimeout(() => dismiss(card), duration)
    card.addEventListener('mouseenter', () => {
      clearTimeout(timer)
      card._paused = true
    })
    card.addEventListener('mouseleave', () => {
      if (card._paused) {
        // 快速反复悬停会累积多个 dismiss 定时器；先清掉上一个
        clearTimeout(card._leaveTimer)
        card._leaveTimer = setTimeout(() => dismiss(card), 600)
      }
    })
  }
  return card
}

const toast = {
  show,
  success: (text, extra) => show('success', text, extra),
  warning: (text, extra) => show('warning', text, extra),
  error: (text, extra) => show('error', text, extra),
  info: (text, extra) => show('info', text, extra),
  closeAll: () => {
    if (typeof document === 'undefined') return
    const c = document.getElementById('mplay-toast-container')
    if (c) Array.prototype.slice.call(c.children).forEach(dismiss)
  }
}

export default toast
