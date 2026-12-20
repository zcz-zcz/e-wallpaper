/**
 * 3D 晶格布局几何（纯函数，无 DOM / Vue 依赖，便于单测）
 *
 * 参考 Observable「3D Lattice Tiler」的视觉：斜视角下脸贴脸铺砌的立方体、
 * 顶面亮 / 两侧暗的平面着色、黑色棱线、相邻方块不同色。这里用 SVG 等距投影
 * 复现，不引入 three.js / 额外 WebGL 上下文。
 *
 * 投影：screen(x, z, y) = [ox + (x - z) * wt, oy + (x + z) * ht - y * ch]
 *   x/z 是格点行列，y 是高度（单位立方体高 1）。晶格是「画家算法」：
 *   按 depth = col + row 从小到大绘制，前排自然盖住后排，不需要 z-buffer。
 *
 * 每个 cube 返回：
 *  - top / left / right : 三个可见面的多边形点集（顶面菱形 + 左右侧面）
 *  - colors             : 顶面 / 左面 / 右面颜色（同一色相按光照系数压暗）
 *  - iconMatrix         : 把正方形图标贴到顶面菱形的 SVG matrix(...) 变换
 *  - iconPlate          : 图标底下的菱形底板，保证深色图标也看得清
 *  - cx / cy            : 顶面中心，用于悬浮标签与点击脉冲
 *
 * 另外导出 waveFrame()：按 depth 给每个方块算「周期性波动」的抬升量，纯函数、可单测。
 */

export const ICON_SIZE = 64 // <image> 的源尺寸，matrix 系数按它归一化
export const MAX_TILES = 48 // 画得下的上限，超出的计入 hiddenCount
export const MIN_WTILE = 26 // 方块半宽下限，低于它就减少显示数量而不是硬挤

// 画框已铺满全屏，但晶格是「整体式」布局：阵列大小 / 形态必须保持原样。
// 用固定参考画框算全部几何，只把最终阵列居中到真实全屏画框，避免图标被放大。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790

// 来自参考 notebook 的 10 色调色板；分配时避开左 / 上 / 左上邻居
export const LATTICE_PALETTE = [
  '#e74c3c', '#3498db', '#f1c40f', '#2ecc71', '#9b59b6',
  '#e67e22', '#1abc9c', '#34495e', '#d35400', '#7f8c8d'
]

const MAX_COLS = 8
const EDGE = 34 // 画布四周留白
const HT_RATIO = 0.52 // 等距 2:1：菱形半高 ≈ 半宽的一半
const CUBE_RATIO = 0.95 // 立方体侧面高度 ≈ 半宽
const PLATE_INSET = 0.1
const ICON_INSET = 0.19

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
// 3 位小数：路径序列化后顶面仍严格是平行四边形；matrix 系数另用 5 位
const r3 = (v) => Math.round(v * 1000) / 1000
const r5 = (v) => Math.round(v * 100000) / 100000

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.round(((n >> 16) & 255) * k)
  const g = Math.round(((n >> 8) & 255) * k)
  const b = Math.round((n & 255) * k)
  return `rgb(${r},${g},${b})`
}

function pathOf(points) {
  return points.map((p, i) => `${i ? 'L' : 'M'} ${r3(p[0])} ${r3(p[1])}`).join(' ') + ' Z'
}

/** 顶面菱形上的仿射插值：u 沿 A→B，v 沿 A→D。 */
function facePoint(A, B, D, u, v) {
  return [
    A[0] + u * (B[0] - A[0]) + v * (D[0] - A[0]),
    A[1] + u * (B[1] - A[1]) + v * (D[1] - A[1])
  ]
}

/** 按画布宽高比挑行列数，让整片菱形的形状尽量贴合画框。 */
function gridFor(count, W, H) {
  const cols = clamp(Math.round(Math.sqrt(count * Math.max(1, W / H) * 0.9)), 1, MAX_COLS)
  const rows = Math.max(1, Math.ceil(count / cols))
  return { cols, rows }
}

/** 画面自适应方块半宽：同时受宽度与高度约束，取较小者。 */
function tileSize(cols, rows, W, H) {
  const span = cols + rows
  const byWidth = (W - EDGE * 2) / Math.max(1, span)
  const byHeight = (H - EDGE * 2) / Math.max(1, span * HT_RATIO + CUBE_RATIO)
  return Math.min(byWidth, byHeight)
}

/** 确定性散列，保证刷新后颜色 / 顺序不跳变。 */
function hash(i) {
  const x = Math.sin((i + 1) * 127.1) * 43758.5453
  return x - Math.floor(x)
}

export function buildLatticeGeometry(items, w, h) {
  const list = items || []
  const W = Math.max(360, Number(w) || 900)
  const H = Math.max(300, Number(h) || 620)
  // 几何尺寸用固定参考画框锁定，保证图标大小与阵列形态不随全屏画框变化；
  // 但参考值只作上限——窗口还原成小窗时画框可能比参考更矮，必须按真实尺寸收缩，
  // 否则整片晶格会被 overflow:hidden 上下裁掉。真实 W/H 另用于最后把阵列居中（ox/oy）。
  const GW = Math.min(W, SIZE_REF_W)
  const GH = Math.min(H, SIZE_REF_H)

  // 逐步减少显示数量，直到方块不小于 MIN_WTILE；小窗口下宁可少画几个
  let count = Math.min(list.length, MAX_TILES)
  let cols = 1
  let rows = 1
  // 空列表也要有合法尺寸：deskMenu 不会渲染本组件，但几何函数本身不应返回 0
  let wt = clamp(tileSize(1, 1, GW, GH), MIN_WTILE, 82)
  while (count > 0) {
    const g = gridFor(count, GW, GH)
    const size = tileSize(g.cols, g.rows, GW, GH)
    if (size >= MIN_WTILE || count === 1) {
      cols = g.cols
      rows = g.rows
      wt = clamp(size, MIN_WTILE, 82)
      break
    }
    count = Math.max(1, Math.floor(count * 0.85))
  }

  const ht = wt * HT_RATIO
  const ch = wt * CUBE_RATIO

  // 整片晶格居中：投影后的包围盒中心对齐画布中心
  const minX = -(rows) * wt
  const maxX = cols * wt
  const minY = -ch // 最高顶面（y=1）
  const maxY = (cols + rows) * ht
  const ox = W / 2 - (minX + maxX) / 2
  const oy = H / 2 - (minY + maxY) / 2
  const project = (x, z, y) => [ox + (x - z) * wt, oy + (x + z) * ht - y * ch]

  // 地板：整片晶格坐在同一个平面上，四周留出的地面让 3D 体积更明确
  const floor = [
    project(0, 0, 0), project(cols, 0, 0),
    project(cols, rows, 0), project(0, rows, 0)
  ]
  const floorGrid = []
  for (let c = 0; c <= cols; c++) {
    floorGrid.push([project(c, 0, 0), project(c, rows, 0)])
  }
  for (let r = 0; r <= rows; r++) {
    floorGrid.push([project(0, r, 0), project(cols, r, 0)])
  }

  // 颜色：按行优先分配，避开左 / 上 / 左上邻居，跟参考 notebook 的选色规则一致
  const colorIds = {}
  for (let i = 0; i < count; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    const used = new Set()
    ;[[col - 1, row], [col, row - 1], [col - 1, row - 1]].forEach(([c, r]) => {
      const k = `${c},${r}`
      if (colorIds[k] !== undefined) used.add(colorIds[k])
    })
    const free = LATTICE_PALETTE.map((_, k) => k).filter(k => !used.has(k))
    const id = free.length ? free[Math.floor(hash(i) * free.length) % free.length] : 0
    colorIds[`${col},${row}`] = id
  }

  const cubes = []
  for (let i = 0; i < count; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    const hex = LATTICE_PALETTE[colorIds[`${col},${row}`]]

    const A = project(col, row, 1) // 后
    const B = project(col + 1, row, 1) // 右
    const C = project(col + 1, row + 1, 1) // 前
    const D = project(col, row + 1, 1) // 左
    const B0 = project(col + 1, row, 0)
    const C0 = project(col + 1, row + 1, 0)
    const D0 = project(col, row + 1, 0)

    const q00 = facePoint(A, B, D, ICON_INSET, ICON_INSET)
    const q10 = facePoint(A, B, D, 1 - ICON_INSET, ICON_INSET)
    const q01 = facePoint(A, B, D, ICON_INSET, 1 - ICON_INSET)
    const a = (q10[0] - q00[0]) / ICON_SIZE
    const b = (q10[1] - q00[1]) / ICON_SIZE
    const c = (q01[0] - q00[0]) / ICON_SIZE
    const d = (q01[1] - q00[1]) / ICON_SIZE
    const center = facePoint(A, B, D, 0.5, 0.5)

    cubes.push({
      item: list[i],
      index: i,
      key: (list[i] && (list[i].path || list[i].lnkPath)) || i,
      col,
      row,
      depth: col + row,
      hex,
      colors: {
        top: shade(hex, 1),
        left: shade(hex, 0.72),
        right: shade(hex, 0.52)
      },
      top: [A, B, C, D],
      left: [D, C, C0, D0],
      right: [B, C, C0, B0],
      topPath: pathOf([A, B, C, D]),
      leftPath: pathOf([D, C, C0, D0]),
      rightPath: pathOf([B, C, C0, B0]),
      iconPlate: pathOf([
        facePoint(A, B, D, PLATE_INSET, PLATE_INSET),
        facePoint(A, B, D, 1 - PLATE_INSET, PLATE_INSET),
        facePoint(A, B, D, 1 - PLATE_INSET, 1 - PLATE_INSET),
        facePoint(A, B, D, PLATE_INSET, 1 - PLATE_INSET)
      ]),
      iconMatrix: `matrix(${r5(a)} ${r5(b)} ${r5(c)} ${r5(d)} ${r3(q00[0])} ${r3(q00[1])})`,
      cx: r3(center[0]),
      cy: r3(center[1])
    })
  }

  // 远 → 近：同深度按 col 升序，保证遮挡关系确定
  cubes.sort((p, q) => (p.depth - q.depth) || (p.col - q.col))

  return {
    view: { w: W, h: H },
    grid: { cols, rows, wt: r3(wt), ht: r3(ht), ch: r3(ch) },
    floor: pathOf(floor),
    floorGrid,
    cubes,
    hiddenCount: Math.max(0, list.length - count)
  }
}

/**
 * 周期性波动的默认节奏（毫秒 / 像素）：
 *  - span  单个方块从抬起到落回的时长
 *  - step  相邻深度（col + row）之间的相位延迟，形成从远到近的一道波
 *  - lift  幅度按方块半宽缩放，避免小窗口里抬得太夸张 / 大窗口里看不出来
 */
export const WAVE_DEFAULTS = {
  span: 640,
  step: 96,
  liftRatio: 0.52,
  minLift: 12,
  maxLift: 34
}

/**
 * 求某一时刻整片晶格的起伏状态。
 *
 * 每个方块的局部相位 u = (elapsed - depth * step) / span，在 0..1 内用 sin²(πu)
 * 做一次平滑的「抬起 → 落回」（起止值与导数都为 0，不会跳变）；depth 越大越晚
 * 起跳，于是视觉上是一道波沿对角线扫过。
 *
 * @param {Array} cubes  buildLatticeGeometry().cubes
 * @param {number} elapsed 本轮波动开始到现在的毫秒数
 * @param {object} opts  { wt, span, step, liftRatio }（wt 一般取 grid.wt）
 * @returns {{lifts:number[], glows:number[], amplitude:number, duration:number, done:boolean}}
 *          lifts 为每个方块的抬升像素，glows 为归一化到 0..1 的亮度 / 阴影系数
 */
export function waveFrame(cubes, elapsed, opts = {}) {
  const list = Array.isArray(cubes) ? cubes : []
  const o = opts || {}
  const span = Math.max(80, Number(o.span) || WAVE_DEFAULTS.span)
  // step 允许显式传 0（整片晶格同步起伏），只有「没传」时才用默认的相位延迟
  const step = o.step == null ? WAVE_DEFAULTS.step : Math.max(0, Number(o.step) || 0)
  const ratio = Number(o.liftRatio) || WAVE_DEFAULTS.liftRatio
  const wt = Math.max(1, Number(o.wt) || 60)
  const amplitude = clamp(
    wt * ratio,
    WAVE_DEFAULTS.minLift,
    WAVE_DEFAULTS.maxLift
  )
  const raw = Number(elapsed)
  const time = isFinite(raw) ? Math.max(0, raw) : 0

  const lifts = []
  const glows = []
  let maxDepth = 0
  for (let i = 0; i < list.length; i++) {
    const depth = Math.max(0, Number(list[i] && list[i].depth) || 0)
    if (depth > maxDepth) maxDepth = depth
    const u = (time - depth * step) / span
    const s = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0
    const k = s * s
    glows.push(k)
    lifts.push(amplitude * k)
  }
  const duration = maxDepth * step + span
  return { lifts, glows, amplitude, duration, done: time >= duration }
}
