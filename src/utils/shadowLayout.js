/**
 * Shadows 布局几何 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 CodePen r-i-c-h/JjwjOyJ「Canvas: Interactive Shadow Boxes」：
 * 一组彩色半透明方块在画框中心区缓慢漂浮 + 自转（碰壁反弹），一个跟随鼠标的
 * 光源让每个方块沿「背离光源」方向投射一条柔长的渐变阴影。
 *
 * 实现要点：
 * - 色相按 HSL 色轮均分（BASE_HUE + i·360/n），还原原作的多彩渐变排布。
 * - 每个方块：稳定散列决定大小 / 初始位置 / 速度 / 转向 / 自转速率，切走再切回不跳变。
 * - 光源默认在画框中心；组件把鼠标坐标写进 state.light，阴影方向随之实时变化。
 * - 漂移区收窄到画框中心（四周留白），方块只在区内漂浮 + 反弹，不再贴满全屏。
 * - 每个方块只投一条背光阴影，避免原作 4 条放射状阴影叠成「多个阴影」的杂乱感。
 * - 大小锁定：方块尺寸用固定参考画框算（真实全屏 scale=1，预览小画框等比缩小），
 *   位置 / 漂移区用真实全屏画框，实现「图标大小不变、可见范围全屏」。
 * - 时间按 dt（秒）推进；组件 30fps 调用并 clamp dt。
 */

export const MAX_SHADOW_TILES = 48

const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const BASE_HUE = 205        // 起始色相（偏蓝），整体色轮从此展开
const SHADOW_LENGTH = 2000  // 阴影投射长度（px），足够长到画框边缘
const DRIFT_MARGIN_X = 0.18 // 漂移区左右留白比例（区宽 = 64% 画框）
const DRIFT_MARGIN_Y = 0.16 // 漂移区上下留白比例（区高 = 68% 画框）
const TAU = Math.PI * 2

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100

function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * 创建阴影方块状态。
 * @param {Array} appList 应用数组
 * @param {number} w 画框宽（px，真实全屏可用区）
 * @param {number} h 画框高（px）
 */
export function createShadowState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_SHADOW_TILES)

  // 大小锁定：真实全屏画框 scale=1；预览小画框等比缩小以便看全整组方块
  const scale = clamp(Math.min(view.w / SIZE_REF_W, view.h / SIZE_REF_H), 0.42, 1)

  // 漂移活动区：收窄到画框中心，四周留白；方块只在区内漂浮 + 反弹
  const region = {
    x0: view.w * DRIFT_MARGIN_X,
    y0: view.h * DRIFT_MARGIN_Y,
    x1: view.w * (1 - DRIFT_MARGIN_X),
    y1: view.h * (1 - DRIFT_MARGIN_Y)
  }

  const nodes = []
  for (let i = 0; i < n; i++) {
    const app = list[i] || {}
    const seed = (app.name || app.path || ('app-' + i))
    // 用名字的稳定散列做初始位置 / 速度 / 转向，避免每次 rebuild 重排
    let hv = 2166136261
    for (let k = 0; k < seed.length; k++) { hv ^= seed.charCodeAt(k); hv = Math.imul(hv, 16777619) }
    const s = (hv >>> 0) / 4294967295

    // 参考画框下的边长 44–76px，图标居中可读；乘 scale 适配小画框
    const size = round((44 + hash(s, 1) * 32) * scale)
    const hue = Math.round((BASE_HUE + i * (360 / Math.max(1, n))) % 360)
    const sat = Math.round(52 + hash(s, 2) * 30)
    const lit = Math.round(50 + hash(s, 3) * 8)

    nodes.push({
      key: 'shadow-' + i,
      appIndex: i,
      // 初始位置撒在收窄后的漂移区内（留半方块边距，避免首帧贴墙）
      x: round(region.x0 + size / 2 + hash(s, 4) * Math.max(1, (region.x1 - region.x0) - size)),
      y: round(region.y0 + size / 2 + hash(s, 5) * Math.max(1, (region.y1 - region.y0) - size)),
      size,
      // 速度 ∝ 1/size（原作 (60-size)/40 的思路），大块慢、小块快；
      // 漂移区收窄后约 0.7 倍速度，保持舒缓不显得来回乱撞
      vx: (hash(s, 6) < 0.5 ? -1 : 1) * (0.16 + hash(s, 7) * 0.26) * (56 / Math.max(24, size / scale)),
      vy: (hash(s, 8) < 0.5 ? -1 : 1) * (0.13 + hash(s, 9) * 0.24) * (56 / Math.max(24, size / scale)),
      // 自转：慢速，方向随散列
      r: hash(s, 10) * TAU,
      omega: (hash(s, 11) < 0.5 ? -1 : 1) * (0.006 + hash(s, 12) * 0.012),
      color: `hsl(${hue}, ${sat}%, ${lit}%)`,
      // 阴影用同色系暗色，投影更融合；单条阴影略加深以补回叠层消失的浓度
      shadow: `hsla(${hue}, ${Math.min(100, sat + 10)}%, 16%, 0.42)`
    })
  }

  return {
    view,
    scale,
    region,
    nodes,
    light: { x: view.w / 2, y: view.h / 2 },
    total: n,
    time: 0
  }
}

/** 推进时间：位置 / 自转按 dt（秒）推进；漂移区内碰壁反弹。 */
export function stepShadow(state, dt) {
  if (!state || dt <= 0) return
  const d = Math.min(0.05, dt) * 60 // 原作速度以「帧」为单位，这里换算到 60fps 基准帧
  const { region, nodes } = state
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    n.x += n.vx * d
    n.y += n.vy * d
    n.r = (n.r + n.omega * d) % TAU
    // 漂移区边界反弹：方块始终留在收窄后的中心区，不再贴满全屏（也避免传送闪烁）
    const m = n.size
    if (n.x - m < region.x0) { n.x = region.x0 + m; n.vx = Math.abs(n.vx) }
    else if (n.x + m > region.x1) { n.x = region.x1 - m; n.vx = -Math.abs(n.vx) }
    if (n.y - m < region.y0) { n.y = region.y0 + m; n.vy = Math.abs(n.vy) }
    else if (n.y + m > region.y1) { n.y = region.y1 - m; n.vy = -Math.abs(n.vy) }
  }
  state.time += Math.min(0.05, dt)
}

/**
 * 投影成可直接写 DOM 的数据：位置 / 旋转每帧变化，由组件直写，不触发 Vue patch。
 */
export function projectShadow(state) {
  if (!state) return []
  const out = new Array(state.nodes.length)
  for (let i = 0; i < state.nodes.length; i++) {
    const n = state.nodes[i]
    out[i] = {
      key: n.key,
      appIndex: n.appIndex,
      x: round(n.x),
      y: round(n.y),
      size: n.size,
      spin: round(n.r * 180 / Math.PI),
      color: n.color,
      shadow: n.shadow
    }
  }
  return out
}

/**
 * 算方块背光侧的单个渐变阴影多边形（供组件 canvas 调用，此处只算顶点）。
 * 取「外法线最背离光源」的那条边向外延长 SHADOW_LENGTH：
 * 相比原作 4 条放射状阴影，单条更干净，鼠标移动时不会再看到一堆阴影交错。
 */
export function shadowQuads(node, light) {
  // 旋转正方形的 4 个顶点：中心到顶点距离 = size·√2/2
  const R = node.size * Math.SQRT2 / 2
  const pts = []
  for (let k = 0; k < 4; k++) {
    const a = node.r + Math.PI / 4 + k * (Math.PI / 2)
    pts.push({ x: node.x + R * Math.cos(a), y: node.y + R * Math.sin(a) })
  }

  // 光源 -> 方块中心的单位方向 = 阴影投射方向
  const dx = node.x - light.x
  const dy = node.y - light.y
  const dist = Math.hypot(dx, dy) || 1
  const ux = dx / dist
  const uy = dy / dist

  // 选最背光的一条边：边中点相对中心的外法线与投射方向点积最大
  let bestDot = -Infinity
  let bestK = 0
  for (let k = 0; k < 4; k++) {
    const p = pts[k]
    const q = pts[(k + 1) % 4]
    const nx = (p.x + q.x) / 2 - node.x
    const ny = (p.y + q.y) / 2 - node.y
    const dot = nx * ux + ny * uy
    if (dot > bestDot) { bestDot = dot; bestK = k }
  }

  const p = pts[bestK]
  const q = pts[(bestK + 1) % 4]
  const ap = Math.atan2(p.y - light.y, p.x - light.x)
  const aq = Math.atan2(q.y - light.y, q.x - light.x)
  return [{
    x0: p.x, y0: p.y,
    x1: q.x, y1: q.y,
    qx: q.x + Math.cos(aq) * SHADOW_LENGTH,
    qy: q.y + Math.sin(aq) * SHADOW_LENGTH,
    ex: p.x + Math.cos(ap) * SHADOW_LENGTH,
    ey: p.y + Math.sin(ap) * SHADOW_LENGTH
  }]
}
