/**
 * Gears 布局几何 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 CodePen AriTheElk/JbjKzo「Canvas Gear Animation」（PaintCode 生成）：
 * 红 / 黄 / 绿 / 蓝四色齿轮相互啮合，相邻齿轮反向旋转、转速与齿数成反比。
 *
 * 实现要点（真实啮合，不是各转各的装饰圆）：
 * - 统一模数 MODULE = 2r / z：任意两齿轮中心距 = r1 + r2 时齿 precisely 相切。
 * - 啮合树：从中心大齿轮出发，每个新齿轮挂到一个宿主上，中心距 = 宿主半径 + 自身半径；
 *   候选角度里挑一个不与其它齿轮重叠、不与「同向齿轮」咬合的位置，保证树无转向冲突。
 * - 转向交替：子齿轮角速度 = -宿主角速度 × 宿主齿数 / 自身齿数（符号翻转即反向，
 *   大小按齿数反比 —— 小齿轮转得快，符合真实齿轮系）。
 * - 相位对齐：啮合点处一齿轮的齿尖对另一齿轮的齿谷，避免「齿撞齿」的穿模观感。
 *
 * 约束：
 * - 半径用固定参考画框算（锁定图标大小），排布范围 spread 用真实全屏画框。
 * - 半径由应用名的稳定散列分档，刷新 / 切走再切回不跳变。
 * - 时间按 dt（秒）推进；组件 30fps 调用并 clamp dt；每帧只写 CSS 变量，不触发 Vue patch。
 */

export const MAX_GEAR_TILES = 48

// 画框已铺满全屏，但齿轮（= 图标载体）的半径要保持不变：用固定参考画框锁定。
// 预览小画框会按 min(真实/参考) 等比缩小，保证 GIF 里也能看全整簇齿轮。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const MODULE = 8                  // 齿轮模数：r = z * MODULE / 2
const TEETH_TIERS = [10, 12, 16]  // 齿数档位 → 半径 40 / 48 / 64（参考画框）
const BASE_OMEGA = 0.34           // 根齿轮（16 齿）角速度 rad/s，约 20°/s
const TAU = Math.PI * 2

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100

function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

// FNV-1a：给应用名 / 路径生成稳定整数，用于齿数分档与颜色分组
function strHash(s) {
  let h = 2166136261
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// 复刻原作四色：红 / 黄 / 绿 / 蓝
export const GEAR_PALETTE = [
  { main: '#eb3931', dark: '#9f2019', text: 'rgba(255, 240, 238, 0.95)' },
  { main: '#f5b43d', dark: '#ad791c', text: 'rgba(58, 37, 3, 0.92)' },
  { main: '#00a157', dark: '#00683a', text: 'rgba(232, 255, 242, 0.95)' },
  { main: '#357ee4', dark: '#1c50a4', text: 'rgba(238, 246, 255, 0.95)' }
]

/**
 * 生成一个齿轮的 SVG path（归一化坐标，中心 0,0，外径 ≈ 98，viewBox 用 -100..100）。
 * 梯形齿：每齿四个点（齿根左 / 齿顶左 / 齿顶右 / 齿根右），直线连接，视觉上是标准直齿轮。
 */
export function gearPath(z) {
  const teeth = Math.max(6, Math.round(z))
  const step = TAU / teeth
  const tipHalf = step * 0.23
  const rootHalf = step * 0.31
  const rTip = 98
  const rRoot = 79
  const pt = (r, a) => round(r * Math.cos(a)) + ' ' + round(r * Math.sin(a))
  let d = ''
  for (let k = 0; k < teeth; k++) {
    const a = k * step
    d += (k === 0 ? 'M' : 'L') + pt(rRoot, a - rootHalf)
    d += 'L' + pt(rTip, a - tipHalf)
    d += 'L' + pt(rTip, a + tipHalf)
    d += 'L' + pt(rRoot, a + rootHalf)
  }
  return d + 'Z'
}

/**
 * 计算子齿轮初始相位：让宿主在啮合角 theta 处的齿尖，对准子齿轮在 theta+π 处的齿谷。
 * 角速度严格按齿数反比且反向，所以对齐一次后整段动画都保持啮合。
 */
function alignPhase(host, theta, zNew) {
  const stepH = TAU / host.z
  let f = ((theta - host.phase) / stepH) % 1
  if (f < 0) f += 1
  const stepN = TAU / zNew
  let p = theta + Math.PI - (f + 0.5) * stepN
  p %= TAU
  if (p < 0) p += TAU
  return p
}

/**
 * 创建齿轮系状态。
 * @param {Array} appList 应用数组
 * @param {number} w 画框宽（px，真实全屏可用区）
 * @param {number} h 画框高（px）
 */
export function createGearsState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_GEAR_TILES)
  const cx = view.w / 2
  const cy = view.h / 2

  // 半径锁定：真实全屏画框 scale=1（大小不变）；预览小画框等比缩小以便看全整簇
  const scale = clamp(Math.min(view.w / SIZE_REF_W, view.h / SIZE_REF_H), 0.5, 1)
  const spread = {
    x: Math.max(90, view.w * 0.46),
    y: Math.max(80, view.h * 0.44)
  }

  // 每个应用的齿数 / 半径 / 颜色（稳定散列）
  const defs = []
  for (let i = 0; i < n; i++) {
    const app = list[i] || {}
    const seed = strHash(app.name || app.path || ('app-' + i))
    let z = TEETH_TIERS[seed % TEETH_TIERS.length]
    if (i === 0) z = 16 // 根齿轮固定用最大档，视觉中心是一颗大齿轮
    const c = GEAR_PALETTE[i % GEAR_PALETTE.length]
    defs.push({ z, r: (z * MODULE / 2) * scale, color: c })
  }

  const nodes = []
  if (n > 0) {
    const d0 = defs[0]
    nodes.push({
      key: 'gear-0',
      appIndex: 0,
      x: 0, y: 0,
      z: d0.z, r: d0.r,
      color: d0.color.main,
      dark: d0.color.dark,
      text: d0.color.text,
      phase: 0,
      omega: BASE_OMEGA,
      path: gearPath(d0.z)
    })
  }

  // 啮合树：每个新齿轮挂到一个宿主，中心距 = 两半径之和（相切啮合）。
  const ANGLES = 16
  for (let i = 1; i < n; i++) {
    const d = defs[i]
    const z = d.z
    const r = d.r
    let best = null
    for (let h = 0; h < nodes.length; h++) {
      const host = nodes[h]
      const omega = -host.omega * host.z / z // 反向 + 齿数反比
      const centerDist = host.r + r
      for (let k = 0; k < ANGLES; k++) {
        const theta = (k / ANGLES) * TAU + (hash(i, h * 7 + k) - 0.5) * 0.16
        const nx = host.x + Math.cos(theta) * centerDist
        const ny = host.y + Math.sin(theta) * centerDist
        if (Math.abs(nx) > spread.x || Math.abs(ny) > spread.y) continue

        let ok = true
        let conflict = 0
        for (let j = 0; j < nodes.length; j++) {
          const o = nodes[j]
          const dd = Math.hypot(nx - o.x, ny - o.y)
          const need = o.r + r
          if (dd < need - 3) { ok = false; break } // 与别的齿轮明显重叠
          // 咬合距离内若对方转向相同 → 真实齿轮会卡死，避开这种位置
          if (Math.abs(dd - need) <= 4 && Math.sign(o.omega) === Math.sign(omega)) conflict++
        }
        if (!ok) continue

        // 优先靠近中心（簇紧凑居中），再惩罚转向冲突
        const score = Math.hypot(nx, ny) + conflict * 220
        if (!best || score < best.score) best = { nx, ny, host, theta, omega, score }
      }
    }
    if (!best) continue // 画框放不下就计入未显示，不硬塞造成重叠
    nodes.push({
      key: 'gear-' + i,
      appIndex: i,
      x: best.nx, y: best.ny,
      z, r,
      color: d.color.main,
      dark: d.color.dark,
      text: d.color.text,
      phase: alignPhase(best.host, best.theta, z),
      omega: best.omega,
      path: gearPath(z)
    })
  }

  return {
    view, cx, cy, spread, scale, nodes,
    total: nodes.length,
    hiddenCount: Math.max(0, n - nodes.length),
    time: 0
  }
}

/** 推进时间（角度在 project 里按 phase + omega*time 算，不修改节点相位，避免累积误差）。 */
export function stepGears(state, dt) {
  if (!state || dt <= 0) return
  state.time += Math.min(0.05, dt)
}

/** 投影成可直接写 DOM 的数据：位置固定，只有 spin 每帧变化。 */
export function projectGears(state) {
  if (!state) return []
  const { nodes, cx, cy, time } = state
  const out = new Array(nodes.length)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    out[i] = {
      key: n.key,
      appIndex: n.appIndex,
      x: round(cx + n.x),
      y: round(cy + n.y),
      size: round(n.r * 2),
      spin: round((n.phase + n.omega * time) * 180 / Math.PI),
      color: n.color,
      dark: n.dark,
      text: n.text,
      path: n.path
    }
  }
  return out
}
