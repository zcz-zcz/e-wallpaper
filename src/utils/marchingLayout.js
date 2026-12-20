/**
 * Marching Squares 等值线布局（纯函数，无 DOM / Vue 依赖）
 *
 * 视觉参考：OpenProcessing「WCCChallenge'25Wk26 - Marching」by Project Somedays。
 * 原站有 Cloudflare 校验与 API 限流，无法直接取源码；这里按该周挑战的主题复刻核心：
 * 一批缓慢行进的 metaball 构成标量场，用 marching squares 在多条等值线上抽出轮廓，
 * 场随小球移动而持续融合 / 分离，形成不断游走的等高线。
 *
 * 桌面可用性收敛：每个 metaball 承载一个应用（图标固定在球心、始终正立），
 * 上限 24；单 rAF 30fps；外壳透明，只画细线轮廓，不铺底色。
 *
 * 坐标均为画布 CSS 像素。
 */

export const MARCH_MAX = 24 // 标量场求值 O(cells × movers)，限制数量
export const ICON_SIZE = 52 // 参考画框 1280×790 下的图标尺寸
export const REF_W = 1280
export const REF_H = 790

const ISO_LEVELS = [0.18, 0.38, 0.62] // 外晕 / 主轮廓 / 内核（配合紧支撑核函数，彼此不会全融成一团）
const CELL_MIN = 12
const CELL_MAX = 20
const WALL_PAD = 16

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** 确定性散列：同一份应用列表刷新后位置 / 速度 / 配色不跳变。 */
function hash(n, salt) {
  const x = Math.sin((n + 1) * 127.1 + (salt || 0) * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** 创建物理状态。 */
export function createMarchingState(items, w, h) {
  const list = Array.isArray(items) ? items : []
  const W = Math.max(320, Number(w) || 900)
  const H = Math.max(260, Number(h) || 560)
  const count = Math.min(list.length, MARCH_MAX)
  const scaleRef = Math.min(1, W / REF_W, H / REF_H)
  const iconSize = Math.max(34, ICON_SIZE * scaleRef)
  const radius = iconSize * 0.78 + 6

  // 网格密度随画框缩放：全屏 20px 一格，缩略图 12px 一格，兼顾细节与开销
  const cell = clamp(W / 64, CELL_MIN, CELL_MAX)
  const cols = Math.max(8, Math.ceil(W / cell))
  const rows = Math.max(6, Math.ceil(H / cell))
  const cellW = W / cols
  const cellH = H / rows
  const field = new Float32Array((cols + 1) * (rows + 1))

  // 每个光点只在自己的锚点附近小范围飘动：范围随画框缩放，避免满屏乱窜
  const roam = clamp(Math.min(W, H) * 0.06, 16, 50)
  // 黄金角螺旋：图标在画面中心铺成圆形团块（半径取画框短边），
  // 不同数量下间距都均匀，且比矩形网格更聚拢。
  const golden = Math.PI * (3 - Math.sqrt(5))
  const spreadR = Math.min(W, H) * 0.28

  const movers = []
  for (let i = 0; i < count; i++) {
    const item = list[i]
    const frac = count > 1 ? (i + 0.5) / count : 0.25
    const rr = Math.sqrt(frac) * spreadR
    const posAngle = golden * i + (hash(i, 11.1) - 0.5) * 0.35
    const x = W / 2 + Math.cos(posAngle) * rr + (hash(i, 12.2) - 0.5) * cell
    const y = H / 2 + Math.sin(posAngle) * rr + (hash(i, 13.4) - 0.5) * cell
    const angle = hash(i, 13.3) * Math.PI * 2
    // 基础速度（每 30fps 帧）上限约 5px；音乐律动最多再乘 1.45，峰值仍 <10px
    const speed = (1.6 + hash(i, 14.4) * 3.4) * Math.max(0.38, scaleRef)
    const homeX = clamp(x, WALL_PAD + radius, W - WALL_PAD - radius)
    const homeY = clamp(y, WALL_PAD + radius, H - WALL_PAD - radius)
    movers.push({
      item,
      index: i,
      key: (item && (item.path || item.lnkPath)) || i,
      x: homeX,
      y: homeY,
      bx: homeX, // 游走坐标（不含音乐呼吸），避免呼吸偏移被逐帧累积
      by: homeY,
      homeX,
      homeY,
      roam,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      r: radius * (0.92 + hash(i, 15.5) * 0.2),
      phase: hash(i, 16.6) * Math.PI * 2,
      hue: Math.round((i * 47 + hash(count, 17.7) * 180) % 360)
    })
  }

  return {
    w: W,
    h: H,
    cols,
    rows,
    cellW,
    cellH,
    field,
    movers,
    hiddenCount: Math.max(0, list.length - count),
    iconSize,
    radius,
    isoLevels: ISO_LEVELS.slice(),
    t: 0
  }
}

/**
 * 推进一帧：metaball 缓慢行进，只在各自锚点的一小片区域内反弹，
 * 叠加极轻的正弦摆动避免直线感；画框边界再做一次兜底。
 * beat（0~1）来自音乐低频强度：以画框中心为锚点对圆形团块做等比呼吸，
 * 只轻微加快游走，不让律动变成乱窜。
 * frozenIndex >= 0 时该图标原地锁定（保留速度/相位，移开鼠标后自然续跑）。
 */
export function stepMarching(state, dt, beat, frozenIndex) {
  if (!state) return
  const d = clamp((Number(dt) || 1 / 30) * 30, 0.5, 1.5) // 归一化到 30fps 的每帧位移
  const b = clamp(Number(beat) || 0, 0, 1)
  const step = d * (1 + b * 0.18)
  state.t += d / 30
  const W = state.w
  const H = state.h
  const cx = W / 2
  const cy = H / 2
  const breathe = 1 + b * 0.08 // 低频越强，圆形团块整体放大最多 8%
  for (const m of state.movers) {
    // 鼠标悬停锁定：位置和速度都不推进，其余图标继续飘动
    if (frozenIndex >= 0 && m.index === frozenIndex) continue
    // 轻微转向：只改方向不改速率，整体仍是匀速「行进」
    const wobble = Math.sin(state.t * 0.53 + m.phase) * 0.035 * d
    const ca = Math.cos(wobble)
    const sa = Math.sin(wobble)
    const vx = m.vx * ca - m.vy * sa
    const vy = m.vx * sa + m.vy * ca
    m.vx = vx
    m.vy = vy
    // bx/by 是纯游走坐标；m.x/m.y 叠加呼吸后的实际显示位置
    m.bx += vx * step
    m.by += vy * step
    const roam = m.roam
    if (m.bx < m.homeX - roam) { m.bx = m.homeX - roam; m.vx = Math.abs(m.vx) }
    else if (m.bx > m.homeX + roam) { m.bx = m.homeX + roam; m.vx = -Math.abs(m.vx) }
    if (m.by < m.homeY - roam) { m.by = m.homeY - roam; m.vy = Math.abs(m.vy) }
    else if (m.by > m.homeY + roam) { m.by = m.homeY + roam; m.vy = -Math.abs(m.vy) }
    const pad = WALL_PAD + m.r
    if (m.bx < pad) { m.bx = pad; m.vx = Math.abs(m.vx) }
    else if (m.bx > W - pad) { m.bx = W - pad; m.vx = -Math.abs(m.vx) }
    if (m.by < pad) { m.by = pad; m.vy = Math.abs(m.vy) }
    else if (m.by > H - pad) { m.by = H - pad; m.vy = -Math.abs(m.vy) }
    m.x = cx + (m.bx - cx) * breathe
    m.y = cy + (m.by - cy) * breathe
  }
}

/**
 * 采样标量场到 state.field。
 * 每个 metaball 用紧支撑平滑核 (1 - d²/R²)²：R 之外严格为 0，
 * 因此只有相邻光点才会融合，缩略图里也能保留各自独立的等值环。
 * 场在所有等值线之间共用，每帧只算一次。
 */
export function sampleField(state) {
  if (!state) return
  const { cols, rows, cellW, cellH, field, movers } = state
  const stride = cols + 1
  for (let row = 0; row <= rows; row++) {
    const gy = row * cellH
    for (let col = 0; col <= cols; col++) {
      const gx = col * cellW
      let sum = 0
      for (let i = 0; i < movers.length; i++) {
        const m = movers[i]
        const dx = gx - m.x
        const dy = gy - m.y
        const R2 = m.r * m.r * 2.56 // R = 1.6r
        const t = 1 - (dx * dx + dy * dy) / R2
        if (t > 0) sum += t * t
      }
      field[row * stride + col] = sum
    }
  }
}

/**
 * 从已采样的场抽取一条等值线的线段集合。
 * 返回扁平数组 [x1,y1,x2,y2, ...]，调用方一次 beginPath 批量 stroke。
 */
export function contourSegments(state, iso) {
  if (!state) return []
  const { cols, rows, cellW, cellH, field } = state
  const stride = cols + 1
  const out = []

  const interp = (a, b) => {
    const d = b - a
    return Math.abs(d) < 1e-6 ? 0.5 : clamp((iso - a) / d, 0, 1)
  }

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * stride + col
      const tl = field[i]
      const tr = field[i + 1]
      const bl = field[i + stride]
      const br = field[i + stride + 1]
      let code = 0
      if (tl >= iso) code |= 8
      if (tr >= iso) code |= 4
      if (br >= iso) code |= 2
      if (bl >= iso) code |= 1
      if (code === 0 || code === 15) continue

      const x0 = col * cellW
      const y0 = row * cellH
      const T = () => [x0 + cellW * interp(tl, tr), y0]
      const R = () => [x0 + cellW, y0 + cellH * interp(tr, br)]
      const B = () => [x0 + cellW * interp(bl, br), y0 + cellH]
      const L = () => [x0, y0 + cellH * interp(tl, bl)]
      const seg = (p, q) => { out.push(p[0], p[1], q[0], q[1]) }

      switch (code) {
        case 1: case 14: seg(L(), B()); break
        case 2: case 13: seg(B(), R()); break
        case 3: case 12: seg(L(), R()); break
        case 4: case 11: seg(T(), R()); break
        case 5: seg(T(), R()); seg(B(), L()); break
        case 6: case 9: seg(T(), B()); break
        case 7: case 8: seg(L(), T()); break
        case 10: seg(L(), T()); seg(B(), R()); break
        default: break
      }
    }
  }
  return out
}

/** 命中测试：返回图标中心附近的 metaball 下标，-1 表示没命中。 */
export function hitTest(state, x, y) {
  if (!state) return -1
  const reach = state.iconSize * 0.62 + 10
  let best = -1
  let bestD = reach * reach
  for (const m of state.movers) {
    const dx = m.x - x
    const dy = m.y - y
    const d = dx * dx + dy * dy
    if (d < bestD) { bestD = d; best = m.index }
  }
  return best
}

export const MARCH_CONSTANTS = { ISO_LEVELS, CELL_MIN, CELL_MAX, WALL_PAD, clamp, hash }
