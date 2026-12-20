/**
 * Force Graph 布局几何 + 2D 力导向物理 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 AntV G6 力导向布局 (g6.antv.antgroup.com/zh/examples/layout/force-directed/drag-fixed)：
 * d3-force 力导向图 —— 连线弹簧把相邻节点拉到固定距离、多体斥力把节点推开、
 * 碰撞检测避免重叠。这里不引入 G6（体积大且要 DOM），改为手写 2D 积分 + 屏幕空间圆分离，
 * 满足壁纸的单 rAF / 30fps / 无额外依赖约束。
 * 按反馈去掉 G6 的 `fixed:true` 拖拽固定效果：拖动只临时移动节点，松手立即恢复受力、
 * 由力导向自然重排，没有任何节点会永久停住。
 *
 * 关键约束：
 * - 节点半径、弹簧距离都锁参考画框（全屏大小不变），散布范围用真实画框。
 * - 边只从列表里已有的「此电脑」节点放射到其它应用，应用之间不连线；不插入虚拟节点。
 * - 音乐律动只作用于连线驻波（见 deskForceGraph.vue），节点物理保持静止时的一致性。
 * - dragging / hovered 仅在交互期间当临时锚点（避免抖动），松手即刻恢复受力。
 * - 全部按 dt（秒）推进；project 输出节点与边，组件直接写 DOM / canvas。
 */

export const MAX_FORCE_NODES = 40

const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100
const TAU = Math.PI * 2

function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

// FNV-1a：给应用名/路径生成稳定整数（拓扑、颜色都从它派生）
function strHash(s) {
  let h = 2166136261
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// 四组节点配色（对应 G6 示例里节点的分类色），文字用深色保证图标底上可读
export const FORCE_PALETTE = [
  { main: '#8ad4ff', dark: '#3c8ed6', text: 'rgba(12, 46, 82, 0.85)' },
  { main: '#c3a6ff', dark: '#7a54cf', text: 'rgba(38, 18, 78, 0.85)' },
  { main: '#ffc48a', dark: '#d98230', text: 'rgba(82, 40, 6, 0.85)' },
  { main: '#8ef0cf', dark: '#2ba883', text: 'rgba(8, 66, 50, 0.85)' }
]

// 桌面快捷方式里「此电脑」的名称（中英文常见写法）；找不到时退化用第一个应用当中心
const HUB_NAMES = ['此电脑', '我的电脑', 'this pc', 'my computer']

function hubIndexOf(list) {
  for (let i = 0; i < list.length; i++) {
    const name = String((list[i] && list[i].name) || '').trim().toLowerCase()
    if (HUB_NAMES.includes(name)) return i
  }
  return 0
}

/**
 * 构造边：纯星形拓扑 —— 列表里的「此电脑」连到其它每个应用，
 * 应用之间不连任何边（按反馈去掉相邻边与跨接边）。
 */
function buildEdges(n, hubIndex) {
  const edges = []
  for (let i = 0; i < n; i++) {
    if (i === hubIndex) continue
    edges.push({ a: hubIndex, b: i, seed: hash(i, 71) })
  }
  return edges
}

/**
 * 创建初始状态。
 * @param {Array} appList 应用数组
 * @param {number} w 画框宽（px）
 * @param {number} h 画框高（px）
 */
export function createForceGraphState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_FORCE_NODES)
  // 「此电脑」是列表里已有的普通应用，不额外插入虚拟节点
  const hubIndex = hubIndexOf(list)

  const cx = view.w / 2
  const cy = view.h / 2
  const scaleRef = clamp(Math.min(view.w / SIZE_REF_W, view.h / SIZE_REF_H), 0.3, 1)
  const spread = {
    x: Math.max(60, view.w * 0.42),
    y: Math.max(60, view.h * 0.4)
  }

  const seeds = []
  for (let i = 0; i < n; i++) {
    const app = list[i] || {}
    seeds.push(strHash(app.name || app.path || ('app-' + i)))
  }

  // 半径锁参考画框（全屏不变，小预览等比缩），弹簧距离按参考值随半径一起缩放
  const minR = clamp(26 * scaleRef, 11, 30)
  const maxR = clamp(40 * scaleRef, 16, 44)
  const linkDist = clamp(146 * scaleRef, 62, 160)

  const nodes = []
  for (let i = 0; i < n; i++) {
    const seed = seeds[i]
    const r = minR + (seed % 1000) / 1000 * (maxR - minR)
    const family = strHash((list[i] && (list[i].name || list[i].path) || '') + '#family') % FORCE_PALETTE.length
    // 黄金角螺旋初始散布，力导向再整理成放射状；中心节点从原点起步
    const theta = i * Math.PI * (3 - Math.sqrt(5)) + hash(seed, 3) * 0.6
    const ring = i === hubIndex ? 0 : 0.24 + hash(seed, 5) * 0.5
    const x = Math.cos(theta) * spread.x * ring
    const y = Math.sin(theta) * spread.y * ring

    nodes.push({
      key: 'force-' + i,
      appIndex: i,
      isHub: i === hubIndex,
      x, y,
      vx: 0, vy: 0,
      r,
      mass: r * r,
      family,
      phase: hash(seed, 9) * TAU,
      wobble: 0.5 + hash(seed, 11) * 0.7,
      dragging: false,
      hovered: false
    })
  }

  const state = {
    view, cx, cy, spread, scaleRef,
    nodes,
    edges: buildEdges(n, hubIndex),
    linkDist,
    minR, maxR,
    hubIndex,
    total: n,
    hiddenCount: Math.max(0, list.length - n),
    time: 0,
    dragIndex: -1
  }

  // 预跑物理：首次挂载就是整理好的网络，不会看到「从螺旋炸开」的过程
  for (let k = 0; k < 100; k++) stepForceGraph(state, 1 / 60)
  return state
}

/**
 * 单步力导向物理（原地修改 state.nodes）。
 * 力的组合：连线弹簧（link）+ 多体斥力（charge）+ 碰撞分离（collide）
 *          + 弱中心引力 + 极低频游走（让静止的图仍有呼吸感）。
 */
export function stepForceGraph(state, dt, beat) {
  if (!state || !state.nodes.length || dt <= 0) return
  const d = Math.min(0.05, dt)
  // beat 只驱动连线驻波（组件里绘制），节点物理刻意保持不变，避免整图随拍乱晃
  void beat
  state.time += d

  const nodes = state.nodes
  const { spread, scaleRef, linkDist, time } = state
  const LINK_K = 2.4        // 弹簧刚度
  const CHARGE = 520        // 多体斥力系数（乘 r²/d²）
  const CENTER_K = 0.5      // 弱中心引力
  const WOBBLE = 16         // 低频游走幅度
  const DAMP = 0.82         // 速度衰减（每步乘，抑制震荡）
  const limX = spread.x * 1.04
  const limY = spread.y * 1.04

  const locked = (n) => n.dragging || n.hovered

  // 1) 连线弹簧：每条边把两端拉向 linkDist（d3-force 的 link force）
  const edges = state.edges
  for (let e = 0; e < edges.length; e++) {
    const a = nodes[edges[e].a]
    const b = nodes[edges[e].b]
    if (!a || !b) continue
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.hypot(dx, dy)
    if (dist < 0.001) continue
    // 每条边的目标距离略有差异，避免网络过于规整
    const target = linkDist * (0.82 + edges[e].seed * 0.42)
    const f = (dist - target) * LINK_K * d
    const ux = dx / dist
    const uy = dy / dist
    if (!locked(a)) { a.vx += ux * f; a.vy += uy * f }
    if (!locked(b)) { b.vx -= ux * f; b.vy -= uy * f }
  }

  // 2) 多体斥力：任意两节点互推（d3-force 的 manyBody charge）
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d2 = dx * dx + dy * dy
      if (d2 < 1) continue
      const dist = Math.sqrt(d2)
      const reach = linkDist * 3.2
      if (dist > reach) continue
      const f = clamp(CHARGE * scaleRef * a.mass * b.mass / (d2 * 900), 0, 26) * d
      const ux = dx / dist
      const uy = dy / dist
      if (!locked(a)) { a.vx -= ux * f; a.vy -= uy * f }
      if (!locked(b)) { b.vx += ux * f; b.vy += uy * f }
    }
  }

  // 3) 中心引力 + 游走 + 边界回拉 + 速度衰减
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (locked(n)) {
      n.vx = 0
      n.vy = 0
      continue
    }
    if (n.isHub) {
      // 「此电脑」始终贴近画框中心：强回中且不游走，连线从这里放射出去
      n.vx += (-n.x) * CENTER_K * 18 * d
      n.vy += (-n.y) * CENTER_K * 18 * d
    } else {
      const massFactor = clamp((state.minR + state.maxR) / (2 * n.r), 0.6, 1.5)
      n.vx += ((-n.x) * CENTER_K + Math.sin(time * n.wobble + n.phase) * WOBBLE) * massFactor * d
      n.vy += ((-n.y) * CENTER_K + Math.cos(time * n.wobble * 0.83 + n.phase) * WOBBLE) * massFactor * d
    }
    if (n.x > limX) n.vx -= (n.x - limX) * 12 * d
    if (n.x < -limX) n.vx += (-limX - n.x) * 12 * d
    if (n.y > limY) n.vy -= (n.y - limY) * 12 * d
    if (n.y < -limY) n.vy += (-limY - n.y) * 12 * d
    n.vx *= DAMP
    n.vy *= DAMP
    n.x += n.vx * d
    n.y += n.vy * d
  }

  // 4) 碰撞分离：d3-force 的 collide，屏幕空间硬约束，拖动/悬停节点当临时锚点
  separateCircles(state)
}

/**
 * 屏幕空间圆分离：积分后按实际半径推开重叠的圆。
 * dragging / hovered 视为临时锁定，只移动对方（避免高频交互抖动）。
 */
function separateCircles(state) {
  const nodes = state.nodes
  const total = nodes.length
  if (total < 2) return
  const { spread, scaleRef } = state
  const PAD = 1.12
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

  const limX = spread.x * 1.06
  const limY = spread.y * 1.06
  for (let i = 0; i < total; i++) {
    const n = nodes[i]
    if (n.dragging) continue
    n.x = clamp(n.x, -limX, limX)
    n.y = clamp(n.y, -limY, limY)
  }
}

/**
 * 投影成可直接写 DOM / canvas 的数据（不修改 state）。
 * edges 带屏幕坐标与 hover 标记（组件用它高亮相关连线）。
 */
export function projectForceGraph(state, beat) {
  if (!state) return { nodes: [], edges: [] }
  void beat // 律动只走连线驻波，节点尺寸不再随拍变化
  const { nodes, edges, cx, cy } = state
  const outNodes = new Array(nodes.length)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const c = FORCE_PALETTE[n.family] || FORCE_PALETTE[0]
    outNodes[i] = {
      key: n.key,
      appIndex: n.appIndex,
      isHub: !!n.isHub,
      x: round(cx + n.x),
      y: round(cy + n.y),
      size: round(n.r * 2),
      color: c.main,
      dark: c.dark,
      labelColor: c.text
    }
  }
  const outEdges = new Array(edges.length)
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]
    const a = nodes[e.a]
    const b = nodes[e.b]
    if (!a || !b) continue
    outEdges[i] = {
      x1: round(cx + a.x),
      y1: round(cy + a.y),
      x2: round(cx + b.x),
      y2: round(cy + b.y),
      hover: a.hovered || b.hovered,
      seed: e.seed // 驻波相位：每条连线独立波纹
    }
  }
  return { nodes: outNodes, edges: outEdges }
}
