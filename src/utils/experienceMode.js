/**
 * 体验模式：轻体验 / 沉浸式体验
 *
 * 轻体验（lite）：整个窗口只渲染当前选中的壁纸（图片 / 视频 / 网页），
 *                 （模型自动播放；因挂载到桌面背景后鼠标穿透，其切换控制条由代码隐藏）。
 *                 顶栏、桌面图标、Dock、音乐播放器、律动效果在 lite 下仍不显示。
 * 沉浸式体验（deep）：完整桌面（当前已开发的所有功能）。
 *
 * 模式保存在 sysConfig.experienceMode 中，默认 deep（老数据没有该字段时也是 deep）。
 * 切换时派发 EXPERIENCE_CHANGED 事件，HomeView / 设置面板都会即时响应，不需要重启。
 */
export const MODE_DEEP = 'deep'
export const MODE_LITE = 'lite'
export const EXPERIENCE_CHANGED = 'experience-mode-changed'

export function normalizeMode(value) {
  return value === MODE_LITE ? MODE_LITE : MODE_DEEP
}

export function readExperienceMode(mydb) {
  try {
    const cfg = mydb('sysConfig').value() || {}
    return normalizeMode(cfg.experienceMode)
  } catch (e) {
    console.warn('[experienceMode] 读取失败，回退为沉浸式体验:', e)
    return MODE_DEEP
  }
}

export function writeExperienceMode(mydb, mode) {
  const next = normalizeMode(mode)
  try {
    mydb('sysConfig').assign({ experienceMode: next }).write()
  } catch (e) {
    console.error('[experienceMode] 保存失败:', e)
  }
  window.dispatchEvent(new CustomEvent(EXPERIENCE_CHANGED, { detail: { mode: next } }))
  return next
}

export const MODE_META = {
  [MODE_LITE]: { name: '轻体验', desc: '只展示壁纸' },
  [MODE_DEEP]: { name: '沉浸式体验', desc: '完整桌面' }
}
