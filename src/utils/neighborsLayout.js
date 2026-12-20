/**
 * Neighbors 布局几何 + 2D 物理 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 CodePen danzen/daJjpr「Ages of Neighbors」：
 * 一组半径不一的彩色圆形（用半径编码数值、用颜色区分家庭），零重力下彼此碰撞，
 * 持续受到一个指向重心的引力；拖动任意一个圆即可让它成为新的引力核心，其余圆会围过来。
 * 原作用 ZIM + Box2D；这里改成手写 2D 积分 + 屏幕空间圆分离，满足壁纸性能约束。
 *
 * 关键约束：
 * - 半径由应用名/路径的确定性散列映射，刷新与切走再切回不会跳变。
 * - 全部按 dt（秒）推进；组件按 30fps 调用并 clamp dt。
 * - project 后直接写 DOM style，不每帧触发 Vue patch。
 */

export const MAX_NEIGHBOR_TILES = 48

// 画框已铺满全屏，但圆的半径（= 图标大小）要保持不变。
// 半径用固定参考画框算，散布范围 spread 仍用真实全屏画框，做到「大小不变、范围全屏」。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100

function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

// FNV-1a：给应用名/路径生成稳定整数，用于「数值→半径」与「家庭→颜色」
function strHash(s) {
  let h = 2166136261
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// 四组颜色对应原作的 pink / blue / green / yellow 家庭
export const NEIGHBOR_PALETTE = [
  { main: '#ff8fab', dark: '#d94f78', text: 'rgba(90, 18, 42, 0.82)' },
  { main: '#7fb6ff', dark: '#3977d6', text: 'rgba(14, 44, 92, 0.85)' },
  { main: '#8fdcb2', dark: '#35a86c', text: 'rgba(12, 66, 42, 0.85)' },
  { main: '#ffd77a', dark: '#dfa229', text: 'rgba(82, 52, 6, 0.85)' }
]

/**
 * 创建初始状态。
 * @param {Array} appList 应用数组
 * @param {number} w 画框宽（px）
 * @param {number} h 画框高（px）
 */
export function createNeighborsState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_NEIGHBOR_TILES)

  const cx = view.w / 2
  const cy = view.h / 2
  const short = Math.min(view.w, view.h)
  const spread = {
    x: Math.max(48, view.w * 0.44),
    y: Math.max(48, view.h * 0.4)
  }

  // 对应原作 Proportion(minAge,maxAge → minRadius,maxRadius)：
  // 这里没有真实「年龄」，用应用名的稳定散列映射到 16~78，再按比例换成半径。
  const refShort = Math.min(SIZE_REF_W, SIZE_REF_H)
  const minR = clamp(refShort * 0.04, 14, 32)
  const maxR = clamp(refShort * 0.085, 28, 72)
  const AGE_MIN = 16
  const AGE_MAX = 78

  const nodes = []
  for (let i = 0; i < n; i++) {
    const app = list[i] || {}
    const seed = strHash(app.name || app.path || ('app-' + i))
    const ageValue = AGE_MIN + (seed % 1000) / 1000 * (AGE_MAX - AGE_MIN)
    const t = (ageValue - AGE_MIN) / (AGE_MAX - AGE_MIN)
    const r = minR + t * (maxR - minR)
    const family = strHash((app.name || app.path || '') + '#family') % NEIGHBOR_PALETTE.length

    // 初始散布在一个椭圆云里；随后由物理自行向重心聚拢
    const theta = i * Math.PI * (3 - Math.sqrt(5)) + hash(i, 7) * 0.9
    const ring = 0.3 + hash(i, 11) * 0.58
    const x = Math.cos(theta) * spread.x * ring
    const y = Math.sin(theta) * spread.y * ring

    nodes.push({
      key: 'neighbor-' + i,
      appIndex: i,
      x, y,
      vx: 0, vy: 0,
      r,
      mass: r * r,
      family,
      angle: hash(i, 13) * 360,
      spin: (hash(i, 17) - 0.5) * 64,   // deg/s
      phase: hash(i, 23) * TAU,
      wobble: 0.6 + hash(i, 29) * 0.8,
      dragging: false,
      hovered: false
    })
  }

  const state = {
    view, cx, cy, spread, nodes,
    minR, maxR,
    avgR: (minR + maxR) / 2,
    total: n,
    hiddenCount: Math.max(0, list.length - n),
    time: 0,
    dragIndex: -1
  }

  // 预跑一段物理：首次挂载就是已聚拢的稳定画面，不会看到「从四周炸开」的过程
  for (let k = 0; k < 45; k++) stepNeighbors(state, 1 / 60)
  return state
}

/**
 * 单步物理推进（原地修改 state.nodes）。
 * @param {object} state createNeighborsState 的返回值
 * @param {number} dt 时间步（秒，调用方已 clamp）
 */
export function stepNeighbors(state, dt) {
  if (!state || !state.nodes.length || dt <= 0) return
  const d = Math.min(0.05, dt)
  state.time += d

  const nodes = state.nodes
  const { spread, time, avgR } = state
  const PULL = 1.9        // 向引力核心的刚度
  const DRAG = 2.6        // 阻尼（过阻尼，聚拢不震荡）
  const WOBBLE = 24       // 自主游走幅度
  const REPEL = 150       // 近邻排斥刚度
  const limX = spread.x * 1.06
  const limY = spread.y * 1.06

  // 被拖动的球成为新的引力核心（对应原作「drag around a core body」）
  const coreNode = state.dragIndex >= 0 ? nodes[state.dragIndex] : null
  const coreX = coreNode ? coreNode.x : 0
  const coreY = coreNode ? coreNode.y : 0

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    n.angle = (n.angle + n.spin * d) % 360
    // 拖拽或鼠标悬停的球视为锚点：停止自主游走，否则球会在鼠标边缘缓慢进出命中区，
    // 造成 mouseenter/mouseleave 反复触发（视觉上就是移入移出时的抖动）。
    if (n.dragging || n.hovered) {
      n.vx = 0
      n.vy = 0
      continue
    }

    // 目标 = 核心 + 一点低频游走；大质量球响应更慢
    const tx = coreX + Math.cos(time * 0.31 + n.phase) * spread.x * 0.07
    const ty = coreY + Math.sin(time * 0.37 + n.phase) * spread.y * 0.07
    const massFactor = clamp(avgR / n.r, 0.55, 1.6)

    let ax = (tx - n.x) * PULL * massFactor - n.vx * DRAG
    let ay = (ty - n.y) * PULL * massFactor - n.vy * DRAG
    ax += Math.sin(time * n.wobble + n.phase) * WOBBLE
    ay += Math.cos(time * n.wobble * 0.83 + n.phase) * WOBBLE

    if (n.x > limX) ax -= (n.x - limX) * 14
    if (n.x < -limX) ax += (-limX - n.x) * 14
    if (n.y > limY) ay -= (n.y - limY) * 14
    if (n.y < -limY) ay += (-limY - n.y) * 14

    n.vx += ax * d
    n.vy += ay * d
  }

  // 近邻排斥：速度层面先推开，避免全挤到核心一点
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const minD = (a.r + b.r) * 1.1
      const d2 = dx * dx + dy * dy
      if (d2 >= minD * minD || d2 < 1e-6) continue
      const dist = Math.sqrt(d2)
      const f = (minD - dist) * REPEL * d
      const ux = dx / dist
      const uy = dy / dist
      if (!a.dragging && !a.hovered) { a.vx -= ux * f; a.vy -= uy * f }
      if (!b.dragging && !b.hovered) { b.vx += ux * f; b.vy += uy * f }
    }
  }

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.dragging || n.hovered) continue
    n.x += n.vx * d
    n.y += n.vy * d
  }

  separateCircles(state)
}

/**
 * 屏幕空间圆分离：积分后按实际半径推开重叠的圆。
 * 被拖动的圆视为锁定，只移动对方，手感才像在推一堆积木。
 */
function separateCircles(state) {
  const nodes = state.nodes
  const total = nodes.length
  if (total < 2) return
  const { spread } = state
  const PAD = 1.06
  const ITER = 4
  const STIFF = 0.9

  for (let it = 0; it < ITER; it++) {
    for (let i = 0; i < total; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < total; j++) {
        const b = nodes[j]
        let dx = b.x - a.x
        let dy = b.y - a.y
        const minD = (a.r + b.r) * PAD
        let dist = Math.sqrt(dx * dx + dy * dy)
        if (dist >= minD) continue
        if (dist < 0.001) { dx = 1; dy = 0; dist = 1 }
        const push = (minD - dist) * STIFF
        const ux = dx / dist
        const uy = dy / dist
        const aLock = a.dragging || a.hovered
        const bLock = b.dragging || b.hovered
        if (aLock && bLock) continue
        if (aLock) {
          b.x += ux * push; b.y += uy * push
        } else if (bLock) {
          a.x -= ux * push; a.y -= uy * push
        } else {
          a.x -= ux * push * 0.5; a.y -= uy * push * 0.5
          b.x += ux * push * 0.5; b.y += uy * push * 0.5
        }
      }
    }
  }

  const limX = spread.x * 1.08
  const limY = spread.y * 1.08
  for (let i = 0; i < total; i++) {
    const n = nodes[i]
    if (n.dragging) continue
    n.x = clamp(n.x, -limX, limX)
    n.y = clamp(n.y, -limY, limY)
  }
}

/**
 * 投影成可直接写 DOM 的屏幕节点（不修改 state）。
 * rotation 给装饰环用，label 保持正立（对应原作 label.rotation = -body.rotation）。
 */
export function projectNeighbors(state) {
  if (!state) return []
  const { nodes, cx, cy } = state
  const out = new Array(nodes.length)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const c = NEIGHBOR_PALETTE[n.family] || NEIGHBOR_PALETTE[0]
    out[i] = {
      key: n.key,
      appIndex: n.appIndex,
      x: round(cx + n.x),
      y: round(cy + n.y),
      size: round(n.r * 2),
      rotation: round(n.angle),
      color: c.main,
      dark: c.dark,
      labelColor: c.text
    }
  }
  return out
}
