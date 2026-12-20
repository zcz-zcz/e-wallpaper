/**
 * 音乐律动共享状态（轻量单例，刻意不进 Vue data，避免每帧触发响应式 patch）。
 *
 * mPlay 的 30fps 律动循环采样频谱后写入这里，桌面布局每帧读取：
 * 有音乐播放时 level 随低频能量起伏（0~1），未播放 / 律动关闭时为 0，
 * 布局自动退回基础慢速飘动。读取方只拿引用，不要写。
 */

const state = {
  level: 0,      // 平滑后的低频强度（0~1）
  bass: 0,       // 原始低频均值（0~1）
  beat: 0,       // 击拍包络（0~1）：低频上升沿触发、慢衰减，做“打击感”
  isPlaying: false
}

// 订阅者（当前只有壁纸桥接用）。用 Set 而非数组：重复订阅天然去重，
// 取消订阅是一个闭包，组件销毁时调用即可，不会残留引用。
const listeners = new Set()

function emit() {
  if (!listeners.size) return
  listeners.forEach((fn) => {
    try {
      fn(state)
    } catch (e) {
      /* 单个订阅者出错不能影响播放器主循环 */
    }
  })
}

/**
 * 订阅律动状态变化：mPlay 的 30fps 循环每帧调一次，状态对象是同一个引用。
 * 返回取消订阅函数。
 */
export function subscribeMusicPulse(fn) {
  if (typeof fn !== 'function') return () => {}
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setMusicPulse(next) {
  if (!next || typeof next !== 'object') return state
  if (typeof next.level === 'number' && isFinite(next.level)) {
    state.level = Math.min(1, Math.max(0, next.level))
  }
  if (typeof next.bass === 'number' && isFinite(next.bass)) {
    state.bass = Math.min(1, Math.max(0, next.bass))
  }
  if (typeof next.beat === 'number' && isFinite(next.beat)) {
    state.beat = Math.min(1, Math.max(0, next.beat))
  }
  if (typeof next.isPlaying === 'boolean') state.isPlaying = next.isPlaying
  emit()
  return state
}

export function getMusicPulse() {
  return state
}

export function resetMusicPulse() {
  state.level = 0
  state.bass = 0
  state.beat = 0
  state.isPlaying = false
  emit()
  return state
}
