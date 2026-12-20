/**
 * 软体果冻布局几何 / 物理（纯函数，无 DOM / Vue 依赖，便于单测）
 *
 * 视觉参考：CodePen @dissimulate / dJgMaO「Jelly」。原作用 canvas + 自写质点弹簧：
 * 4 个 8×8 ~ 14×14 的点阵方块靠距离约束维持形状，受重力下落、撞墙回弹，
 * 鼠标按住时把半径内的质点一起拖走，方块因此被拉长、挤压、旋转，松手后抖动回弹。
 *
 * 这里保留「半透明果冻块 + 距离约束 + 鼠标拖拽形变 + 松手回弹」的核心手感，
 * 但按桌面可用性做两点收敛：
 *  1. 每个果冻承载一个应用，最多 24 个；点阵缩到 4×4（含两条对角约束抗剪切），
 *     单 rAF 30fps 下约束求解量可控；
 *  2. 去掉持续重力堆积，改为「每个质点弱弹簧回到自己的网格槽位」。
 *     初始位置从上方落下，靠惯性自然过冲 / 抖动 settles 到整齐网格；之后鼠标拖动
 *     只形变被抓的果冻、松手弹回，不会把图标堆到屏幕底部。
 *
 * 坐标都是画布 CSS 像素（dpr 缩放只在组件绘制时处理）。
 */

export const JELLY_MAX = 24 // 软体格点求解比普通布局重，限制数量
export const GRID = 4 // 每个果冻 4×4 质点
export const ICON_SIZE = 56 // 图标视觉尺寸（px，不随画框放大）
export const FRAME_SIZE = 66 // 外框固定边长（px），保证每个果冻看起来一样大
export const FRAME_RADIUS = 10 // 外框圆角半径（px）

const UNIT = 20 // 相邻质点间距（px）；果冻边长 = (GRID - 1) * UNIT = 60px
const HALF = (GRID - 1) / 2
const ITERATIONS = 5 // 每帧约束松弛次数
const DAMPING = 0.92 // Verlet 速度衰减
const HOME_K = 0.016 // 回到槽位的弹簧刚度
const RELEASE_HOME_K = 0.038 // 松手归位窗口内的刚度：比常态快，但比原来平缓
const RELEASE_DAMPING = 0.8 // 归位窗口内的阻尼，略高于原值以免过冲
const RELEASE_WINDOW = 1.2 // 归位窗口时长（秒）
const RELEASE_IMPULSE = 0.12 // 松手朝槽位的初速度系数
const RELEASE_IMPULSE_MAX = 8 // 初速度上限（px/帧）
const ANGLE_RETURN_K = 0.045 // 松手后倾角回正速度（每帧比例，30fps 下约 2s 归零）
const STRUCT_K = 0.85 // 横 / 纵结构约束刚度
const SHEAR_K = 0.28 // 对角约束刚度（抗剪切，让方块不被拉成菱形）
const DRAG_RADIUS = 64 // 鼠标抓取半径
const DRAG_K = 0.32 // 抓取时朝目标点的拉力
const EDGE = 12 // 画布边界留白

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const r3 = (v) => Math.round(v * 1000) / 1000

/** 确定性散列：同一份应用列表刷新后位置 / 配色 / 初始抖动都不跳变。 */
function hash(n, salt) {
  const x = Math.sin((n + 1) * 127.1 + (salt || 0) * 311.7) * 43758.5453
  return x - Math.floor(x)
}

function makeSprings() {
  const springs = []
  const at = (x, y) => y * GRID + x
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (x + 1 < GRID) springs.push([at(x, y), at(x + 1, y), UNIT, STRUCT_K])
      if (y + 1 < GRID) springs.push([at(x, y), at(x, y + 1), UNIT, STRUCT_K])
      if (x + 1 < GRID && y + 1 < GRID) {
        const d = UNIT * Math.SQRT2
        springs.push([at(x, y), at(x + 1, y + 1), d, SHEAR_K])
        springs.push([at(x + 1, y), at(x, y + 1), d, SHEAR_K])
      }
    }
  }
  return springs
}

const SPRINGS = makeSprings()

/** 边界点顺序：上边 → 右边 → 下边 → 左边（用于画平滑闭合轮廓）。 */
function makeOutline() {
  const at = (x, y) => y * GRID + x
  const out = []
  for (let x = 0; x < GRID; x++) out.push(at(x, 0))
  for (let y = 1; y < GRID; y++) out.push(at(GRID - 1, y))
  for (let x = GRID - 2; x >= 0; x--) out.push(at(x, GRID - 1))
  for (let y = GRID - 2; y >= 1; y--) out.push(at(0, y))
  return out
}

const OUTLINE = makeOutline()

/**
 * 建立物理状态。
 * @param {Array} items 应用列表
 * @param {number} w 画布 CSS 宽
 * @param {number} h 画布 CSS 高
 */
export function createJellyState(items, w, h) {
  const list = Array.isArray(items) ? items : []
  const W = Math.max(320, Number(w) || 900)
  const H = Math.max(260, Number(h) || 560)
  const count = Math.min(list.length, JELLY_MAX)

  // 按画框宽高比决定列数；同时保证最小间距 ≥ 果冻边长 + 6px，
  // 小画框里自动多用几列，避免果冻上下叠在一起（预览缩略图就是 400×225）
  const MIN_GAP = UNIT * (GRID - 1) + 6
  const fitCols = clamp(Math.floor((W - 48) / MIN_GAP) + 1, 2, 8)
  const fitRows = Math.max(1, Math.floor((H - 48) / MIN_GAP) + 1)
  const cols = clamp(
    Math.max(Math.round(Math.sqrt(count * (W / H) * 1.15)), Math.ceil(count / fitRows)),
    2,
    Math.min(8, fitCols)
  )
  const rows = Math.max(1, Math.ceil(count / cols))
  const gapX = Math.max(MIN_GAP, Math.min(168, (W - 96) / Math.max(1, cols)))
  const gapY = Math.max(MIN_GAP, Math.min(140, (H - 96) / Math.max(1, rows)))
  const startX = (W - (cols - 1) * gapX) / 2
  const startY = (H - (rows - 1) * gapY) / 2

  const blobs = []
  for (let i = 0; i < count; i++) {
    const item = list[i]
    const col = i % cols
    const row = Math.floor(i / cols)
    const cx = startX + col * gapX
    const cy = startY + row * gapY
    const phase = hash(i, 31.1) * Math.PI * 2
    const drop = 220 + hash(i, 32.1) * 340 // 从上方落入，制造弹跳入场
    const drift = (hash(i, 33.1) - 0.5) * 36

    const points = []
    for (let gy = 0; gy < GRID; gy++) {
      for (let gx = 0; gx < GRID; gx++) {
        const hx = cx + (gx - HALF) * UNIT
        const hy = cy + (gy - HALF) * UNIT
        const px = clamp(hx + drift, EDGE, W - EDGE)
        const py = clamp(hy - drop, EDGE, H - EDGE)
        points.push({
          x: px, y: py, px, py,
          hx, hy,
          grab: null // 拖拽时记录「质点 → 鼠标」的偏移
        })
      }
    }

    blobs.push({
      item,
      index: i,
      key: (item && (item.path || item.lnkPath)) || i,
      points,
      cx, cy, phase,
      hue: Math.round((i * 47 + hash(count, 34.1) * 180) % 360),
      // 每帧由 stepJelly 更新，组件只读
      drawX: cx,
      drawY: cy,
      angle: 0,
      hover: false
    })
  }

  return {
    w: W,
    h: H,
    blobs,
    hiddenCount: Math.max(0, list.length - count),
    unit: UNIT,
    iconSize: ICON_SIZE
  }
}

/**
 * 推进一帧物理。
 * @param {object} state createJellyState 的返回值
 * @param {number} dt 秒
 * @param {object} pointer { x, y, down, moved }，可为 null
 */
export function stepJelly(state, dt, pointer) {
  if (!state) return
  const step = clamp((Number(dt) || 1 / 30) / (1 / 30), 0.5, 1.5)
  const t = (state._t = (state._t || 0) + step / 30)
  const dragging = !!(pointer && pointer.down)
  const mx = pointer ? pointer.x : -9999
  const my = pointer ? pointer.y : -9999
  // 松手归位窗口：刚度/阻尼温和提高，比原来慢一拍，避免方块弹回时图标跟着乱转
  const releasing = t < (state._releaseUntil || 0)
  const homeK = releasing ? RELEASE_HOME_K : HOME_K
  const damping = releasing ? RELEASE_DAMPING : DAMPING

  for (const b of state.blobs) {
    const pts = b.points

    // 抓取：按住瞬间给半径内质点记偏移，之后每帧朝鼠标拉
    if (dragging) {
      for (const p of pts) {
        if (p.grab) continue
        const dx = p.x - mx
        const dy = p.y - my
        if (dx * dx + dy * dy <= DRAG_RADIUS * DRAG_RADIUS) {
          p.grab = { x: dx, y: dy }
        }
      }
    } else if (pts[0].grab || pts[pts.length - 1].grab) {
      for (const p of pts) p.grab = null
    }

    // Verlet 积分 + 回到槽位（槽位自身做很轻的呼吸，避免完全静止）
    for (const p of pts) {
      const vx = (p.x - p.px) * damping
      const vy = (p.y - p.py) * damping
      p.px = p.x
      p.py = p.y
      p.x += vx
      p.y += vy
      const bob = Math.sin(t * 0.9 + b.phase) * 3
      p.x += (p.hx - p.x) * homeK * step
      p.y += (p.hy + bob - p.y) * homeK * step
      if (p.grab) {
        const tx = mx + p.grab.x
        const ty = my + p.grab.y
        p.x += (tx - p.x) * DRAG_K * step
        p.y += (ty - p.y) * DRAG_K * step
      }
    }

    // 距离约束松弛：先结构后对角，保持方块形状又能被拉长
    for (let k = 0; k < ITERATIONS; k++) {
      for (const [a, bIdx, rest, stiff] of SPRINGS) {
        const p = pts[a]
        const q = pts[bIdx]
        const dx = q.x - p.x
        const dy = q.y - p.y
        const d = Math.sqrt(dx * dx + dy * dy) || 0.0001
        const f = ((d - rest) / d) * stiff * 0.5
        p.x += dx * f
        p.y += dy * f
        q.x -= dx * f
        q.y -= dy * f
      }
    }

    // 软边界：撞墙后横向速度衰减，模拟果冻贴边
    for (const p of pts) {
      if (p.x < EDGE) { p.x = EDGE; p.px = p.x + (p.px - p.x) * 0.5 }
      else if (p.x > state.w - EDGE) { p.x = state.w - EDGE; p.px = p.x + (p.px - p.x) * 0.5 }
      if (p.y < EDGE) { p.y = EDGE; p.py = p.y + (p.py - p.y) * 0.5 }
      else if (p.y > state.h - EDGE) { p.y = state.h - EDGE; p.py = p.y + (p.py - p.y) * 0.5 }
    }

    // 供绘制 / 图标定位使用：边界点重心 + 上边角决定的旋转角
    let sx = 0
    let sy = 0
    for (const idx of OUTLINE) { sx += pts[idx].x; sy += pts[idx].y }
    b.drawX = sx / OUTLINE.length
    b.drawY = sy / OUTLINE.length
    const topL = pts[OUTLINE[0]]
    const topR = pts[OUTLINE[GRID - 1]]
    const rawAngle = clamp(Math.atan2(topR.y - topL.y, topR.x - topL.x), -0.6, 0.6)
    // 拖拽时倾角跟随形变；松手后不再逐帧跟随约束松弛的瞬时夹角——它会在 ±0.6 限幅间
    // 跳变并残留一个歪着的角度（表现为图标一直旋转），改为按固定速率平滑回正到 0。
    b.angle = dragging ? rawAngle : b.angle + (0 - b.angle) * Math.min(1, ANGLE_RETURN_K * step)
    if (Math.abs(b.angle) < 0.0005) b.angle = 0
  }
}

/**
 * 鼠标左键抬起 / 拖拽取消时调用：清掉所有抓取偏移，并给质点一个朝槽位的初速度。
 * 配合 stepJelly 的短时高刚度，方块会在松手后快速回位。
 */
export function releaseJelly(state) {
  if (!state) return
  state._releaseUntil = (state._t || 0) + RELEASE_WINDOW
  for (const b of state.blobs) {
    for (const p of b.points) {
      if (!p.grab) continue
      p.grab = null
      let vx = (p.hx - p.x) * RELEASE_IMPULSE
      let vy = (p.hy - p.y) * RELEASE_IMPULSE
      const len = Math.hypot(vx, vy) || 1
      if (len > RELEASE_IMPULSE_MAX) { vx = vx / len * RELEASE_IMPULSE_MAX; vy = vy / len * RELEASE_IMPULSE_MAX }
      // Verlet 里速度 = x - px，所以反向设置 px/py 就是朝槽位的冲量
      p.px = p.x - vx
      p.py = p.y - vy
    }
  }
}

/**
 * 给 canvas 画一个平滑闭合果冻轮廓（二次曲线经过每条边的中点）。
 * 返回边界点数组，调用方自行 beginPath / quadraticCurveTo。
 */
export function outlinePoints(blob) {
  return OUTLINE.map((i) => blob.points[i])
}

/** 命中测试：返回离 (x, y) 最近且在半格内的果冻下标，-1 表示没命中。 */
export function hitTest(state, x, y) {
  if (!state) return -1
  const reach = (state.unit * GRID) / 2 + 10
  let best = -1
  let bestD = reach * reach
  for (const b of state.blobs) {
    const dx = b.drawX - x
    const dy = b.drawY - y
    const d = dx * dx + dy * dy
    if (d < bestD) { bestD = d; best = b.index }
  }
  return best
}

export const JELLY_CONSTANTS = {
  UNIT, HALF, ITERATIONS, DAMPING, HOME_K, RELEASE_HOME_K, RELEASE_DAMPING, RELEASE_WINDOW,
  ANGLE_RETURN_K, STRUCT_K, SHEAR_K, DRAG_RADIUS, DRAG_K, EDGE, OUTLINE, SPRINGS, r3
}
