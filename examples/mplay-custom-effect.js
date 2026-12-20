// mPlay 自定义律动效果示例
// 在「律动效果 -> 选择 JS」中选中本文件即可替换右上角圆环的显示效果。
//
// 约定（任选其一）：
//   1) 导出函数：export function render(ctx, env) { ... }
//   2) 默认导出：export default function (ctx, env) { ... }
//   3) 全局赋值：window.__mplayCustomEffect = function (ctx, env) { ... }
//
// env 参数说明：
//   ctx            CanvasRenderingContext2D（已 clearRect，可直接绘制）
//   width, height  画布像素尺寸
//   cx, cy         画布中心坐标
//   time           当前时间（秒，performance.now()/1000），用于动画
//   isPlaying      是否正在播放（false 时会传入空闲呼吸数据）
//   analyser       AnalyserNode 或 null（null 时 dataArray 为合成空闲数据）
//   dataArray      Uint8Array 频域数据（0~255）
//   bufferLength   dataArray 长度
//   config         当前 visualizer 配置（{ show, opacity, size, hideWhenStopped, customEffectPath }）

function render(ctx, env) {
  const { cx, cy, time, dataArray, bufferLength } = env
  const R = Math.min(env.width, env.height) * 0.28

  // 随低频起伏的中心光球
  const bass = (dataArray[2] || 0) / 255
  const glow = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * (1.1 + bass * 0.5))
  glow.addColorStop(0, 'rgba(0, 230, 180, 0.35)')
  glow.addColorStop(1, 'rgba(0, 230, 180, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, R * (1.1 + bass * 0.5), 0, Math.PI * 2)
  ctx.fill()

  // 环形频谱（青绿色，顺时针旋转）
  const bars = 96
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, (R * 2 / bars) * 0.6)
  for (let i = 0; i < bars; i++) {
    const frac = i / bars
    const bin = Math.min(bufferLength - 1, Math.floor(Math.pow(frac, 1.4) * bufferLength * 0.7))
    const v = (dataArray[bin] || 0) / 255
    const len = R * 0.15 + v * R * 0.85
    const ang = time * 0.6 + frac * Math.PI * 2 - Math.PI / 2
    const cosA = Math.cos(ang)
    const sinA = Math.sin(ang)
    const x1 = cx + cosA * R
    const y1 = cy + sinA * R
    const x2 = cx + cosA * (R + len)
    const y2 = cy + sinA * (R + len)
    const hue = 150 + frac * 60
    ctx.strokeStyle = `hsla(${hue}, 90%, 62%, 0.95)`
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }

  // 外圈旋转刻度
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2)
  ctx.stroke()
}

// 同时兼容三种约定方式
export { render }
export default render
if (typeof window !== 'undefined') window.__mplayCustomEffect = render
