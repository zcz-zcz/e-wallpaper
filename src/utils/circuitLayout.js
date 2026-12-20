/**
 * 集成电路（PCB）布局几何 —— 纯函数，无 DOM / Vue 依赖，便于单测
 *
 * 视觉参照：public/circuit-board.html（CodePen potassiumrich/aNQKrr「Circuit Board」）
 *  - 深靛蓝细走线 + 0°/45°/90° 折线 + 平行线束 + 大量 r≈2 小焊盘 + 中心焊盘环
 *  - 每条走线带 delay/dur/len，供组件用 stroke-dashoffset 做「逐条描边生长」
 *  - 部分走线带 flow 参数，供组件叠加一段沿路径滑动的电流亮段
 *  - 中央芯片是一块净空，四周线束向它汇聚
 *
 * 功能约束（保留早期版本里已验证过的部分）：
 *  - 应用端口挂在各边走线末端的焊盘上，端口上限 20（每边 5）
 *  - distribute() 按「上→右→下→左」轮流分配，应用少时铺得开
 *  - findConflicts() 检查焊盘间距 / 焊盘压线 / 正交导线交叉；
 *    冲突先 boost 向外翻折 6 轮，仍冲突就移除并计入 hiddenCount
 *  - 外壳保持透明：这里只产出线与点的坐标，不画整块背景
 *
 * 每个 port 返回：
 *  - px/py  : 焊盘（应用图标）中心
 *  - ex/ey  : 芯片上的引脚
 *  - wire   : 可见导线（引脚 → 焊盘，严格 0/45/90 折线）
 *  - d      : 隐形能量路径（焊盘 → 芯片中心，点击时的光粒沿它飞行）
 *  - bus    : 芯片内部汇流虚线
 *  - bends  : 折线拐点，用于画焊点
 *  - trace  : 该端口导线的生长 / 电流参数
 */

export const PAD_R = 22 // 焊盘（应用图标）半径，与 deskCircuit.vue 样式一致
export const PAD_MIN_DIST = 76 // 两个焊盘中心最小间距（含标签占位）

const SIDES = ['top', 'bottom', 'left', 'right']
const MAX_PER_SIDE = 5
const PIN_MARGIN = 12
const EDGE_KEEP = 26 // 焊盘标签 / 光晕离画布边缘的额外留白

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const r2 = (v) => Math.round(v * 10) / 10
/** 确定性伪随机，保证同一尺寸 / 同一应用数下几何完全稳定 */
function hash(s) {
  const x = Math.sin(s * 127.13 + 0.7) * 43758.5453
  return x - Math.floor(x)
}

function toPath(points) {
  return points
    .map((p, i) => `${i ? 'L' : 'M'} ${r2(p[0])} ${r2(p[1])}`)
    .join(' ')
}

function pathLen(points) {
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1])
  }
  return total
}

/** n 个槽位时，第 i 个槽位在 [span0, span1] 上的坐标；单个槽位取中点。 */
function slot(i, n, span) {
  if (n <= 1) return (span[0] + span[1]) / 2
  return span[0] + (i * (span[1] - span[0])) / (n - 1)
}

function pointSegDistance(p, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0
  t = clamp(t, 0, 1)
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** 两条轴对齐线段是否真正交叉（共线 / 端点接触不算；斜段由调用方跳过） */
function segmentsCross(a, b) {
  const aH = Math.abs(a[1][1] - a[0][1]) < 0.01
  const bH = Math.abs(b[1][1] - b[0][1]) < 0.01
  if (aH === bH) return false
  const h = aH ? a : b
  const v = aH ? b : a
  const hx1 = Math.min(h[0][0], h[1][0])
  const hx2 = Math.max(h[0][0], h[1][0])
  const hy = h[0][1]
  const vy1 = Math.min(v[0][1], v[1][1])
  const vy2 = Math.max(v[0][1], v[1][1])
  const vx = v[0][0]
  return hx1 + 0.01 < vx && vx < hx2 - 0.01 && vy1 + 0.01 < hy && hy < vy2 - 0.01
}

function distribute(items, caps) {
  const buckets = { top: [], right: [], bottom: [], left: [] }
  const planned = { top: 0, right: 0, bottom: 0, left: 0 }
  const order = []
  for (let round = 0; round < MAX_PER_SIDE; round++) {
    SIDES.forEach((side) => {
      if (planned[side] < caps[side]) {
        planned[side]++
        order.push(side)
      }
    })
  }
  let placed = 0
  for (const side of order) {
    if (placed >= items.length) break
    buckets[side].push(items[placed++])
  }
  return { buckets, placed }
}

/** 每条边的 45° 切角统一朝向，保证同边端口的斜段全部平行、绝不互相交叉 */
const BEND_DIR = { top: 1, bottom: -1, left: 1, right: -1 }

/** 生成单个端口：从芯片引脚出发，垂直引出 → 45° 切角 → 继续向外 → 沿边到焊盘 */
function buildPort(spec, g) {
  const { side, i, n, item, boost } = spec
  const verticalSide = side === 'top' || side === 'bottom'
  const base = verticalSide ? g.baseV : g.baseH
  const step = verticalSide ? g.stepV : g.stepH
  const maxD = (verticalSide ? g.availV : g.availH) - 4
  const rank = Math.min(i, n - 1 - i)
  const d = Math.min(base + rank * step + boost, maxD)
  const isStraight = n % 2 === 1 && i === (n - 1) / 2
  const dist = isStraight
    ? Math.min(d + Math.min(step * 1.1, Math.max(0, maxD - d)), maxD)
    : d

  const pinSpan = verticalSide
    ? [g.L + PIN_MARGIN, g.R - PIN_MARGIN]
    : [g.T + PIN_MARGIN, g.B - PIN_MARGIN]
  const padSpan = verticalSide ? [g.bandL, g.bandR] : [g.bandT, g.bandB]
  const pinA = slot(i, n, pinSpan)
  const padA = isStraight ? pinA : slot(i, n, padSpan)

  const sg = BEND_DIR[side]
  const cut = Math.min(14, Math.max(6, dist * 0.24)) // 45° 切角的直角边长
  let pin, pad, points
  if (side === 'top') {
    pin = [pinA, g.T]
    const y = g.T - dist
    pad = [padA, y]
    points = isStraight
      ? [pin, pad]
      : [pin, [pinA, g.T - cut], [pinA + sg * cut, g.T - cut * 2], [pinA + sg * cut, y], pad]
  } else if (side === 'bottom') {
    pin = [pinA, g.B]
    const y = g.B + dist
    pad = [padA, y]
    points = isStraight
      ? [pin, pad]
      : [pin, [pinA, g.B + cut], [pinA + sg * cut, g.B + cut * 2], [pinA + sg * cut, y], pad]
  } else if (side === 'left') {
    pin = [g.L, pinA]
    const x = g.L - dist
    pad = [x, padA]
    points = isStraight
      ? [pin, pad]
      : [pin, [g.L - cut, pinA], [g.L - cut * 2, pinA + sg * cut], [x, pinA + sg * cut], pad]
  } else {
    pin = [g.R, pinA]
    const x = g.R + dist
    pad = [x, padA]
    points = isStraight
      ? [pin, pad]
      : [pin, [g.R + cut, pinA], [g.R + cut * 2, pinA + sg * cut], [x, pinA + sg * cut], pad]
  }

  // 极小画布下也不让焊盘跑出画布（只夹坐标，线段依旧保持折线）
  const safe = (p) => [
    r2(clamp(p[0], PAD_R + 8, g.W - PAD_R - 8)),
    r2(clamp(p[1], PAD_R + 8, g.H - PAD_R - 8))
  ]
  points = points.map(safe)
  pad = points[points.length - 1]
  pin = points[0]

  const inner = verticalSide
    ? [[pin[0], g.cy], [g.cx, g.cy]]
    : [[g.cx, pin[1]], [g.cx, g.cy]]

  return {
    item,
    side,
    px: pad[0],
    py: pad[1],
    ex: pin[0],
    ey: pin[1],
    points,
    bends: points.slice(1, -1),
    wire: toPath(points),
    d: toPath(points.slice().reverse().concat(inner)),
    bus: toPath([pin].concat(inner)),
    trace: {
      d: toPath(points),
      len: Math.round(pathLen(points)),
      delay: 1.45 + i * 0.045,
      dur: 0.9,
      hot: true,
      width: 1.6,
      flow: i % 2 === 0,
      flowDur: clamp(pathLen(points) / 78, 2.6, 5.2),
      flowDelay: 2.6 + i * 0.22
    }
  }
}

/** 焊盘压叠 / 焊盘压线 / 正交导线交叉 → 需要再向外翻一档的端口下标 */
function findConflicts(ports) {
  const bad = new Set()
  const ortho = []
  const allSegs = []
  ports.forEach((p, owner) => {
    for (let k = 0; k < p.points.length - 1; k++) {
      const a = p.points[k]
      const b = p.points[k + 1]
      const seg = { a, b, owner }
      allSegs.push(seg)
      // 45° 斜段不参与「轴对齐交叉」判定，同边斜段统一朝向，本身就平行
      const diag = Math.abs(a[0] - b[0]) > 0.01 && Math.abs(a[1] - b[1]) > 0.01
      if (!diag) ortho.push(seg)
    }
  })

  for (let i = 0; i < ports.length; i++) {
    for (let j = i + 1; j < ports.length; j++) {
      if (Math.hypot(ports[i].px - ports[j].px, ports[i].py - ports[j].py) < PAD_MIN_DIST) bad.add(j)
    }
  }
  for (let i = 0; i < ports.length; i++) {
    const pad = [ports[i].px, ports[i].py]
    for (const s of allSegs) {
      if (s.owner !== i && pointSegDistance(pad, s.a, s.b) < PAD_R) bad.add(i)
    }
  }
  for (let i = 0; i < ortho.length; i++) {
    for (let j = i + 1; j < ortho.length; j++) {
      if (ortho[i].owner === ortho[j].owner) continue
      if (segmentsCross([ortho[i].a, ortho[i].b], [ortho[j].a, ortho[j].b])) {
        bad.add(Math.max(ortho[i].owner, ortho[j].owner))
      }
    }
  }
  return Array.from(bad)
}

/** 局部坐标 (a 沿边, b 垂直向内) → 屏幕坐标；side 0/1/2/3 = 上/右/下/左 */
function toScreen(a, b, side, W, H) {
  if (side === 0) return [a, b]
  if (side === 1) return [W - b, a]
  if (side === 2) return [a, H - b]
  return [b, a]
}

/**
 * 背景装饰走线：四边平行线束 + 横贯画面的长走线 + 中心焊盘环。
 * 全部严格 0°/45°/90° 折线（相邻拐点的 dx/dy 只可能是 0、±相等）。
 * 这些线不参与端口冲突检测——PCB 上跨层走线本就允许交叉，且端口焊盘画在最上层。
 */
function buildDecor(W, H, GRID) {
  const traces = []
  const pads = []
  const ringPads = []
  const cx = W / 2
  const cy = H / 2
  const groups = clamp(Math.round((W * H) / 42000), 14, 34)
  let flowBudget = 14

  const pushTrace = (pts, seed, baseDelay, hot) => {
    const len = pathLen(pts)
    if (len < GRID * 2) return null
    const flow = hot || (seed % 9 === 0)
    const tr = {
      key: 'd' + seed,
      d: toPath(pts),
      len: Math.round(len),
      delay: baseDelay,
      dur: 0.85 + hash(seed * 17 + 13) * 0.65,
      hot: !!hot,
      width: hot ? 1.5 : 1.05,
      flow: false,
      flowDur: clamp(len / 86, 2.8, 6.4),
      flowDelay: 2.4 + hash(seed * 23 + 5) * 3.4
    }
    if (flow && flowBudget > 0) {
      tr.flow = true
      flowBudget--
    }
    traces.push(tr)
    return tr
  }
  const addPad = (p, r, tr, atRatio, big) => {
    pads.push({
      x: r2(p[0]),
      y: r2(p[1]),
      r: r2(r),
      big: !!big,
      delay: r2(tr ? tr.delay + tr.dur * atRatio : 1.4)
    })
  }

  // 1) 四边线束：45° 入板 → 垂直段 → 45° 转向 → 沿边段朝中心 → 末段折回
  for (let gi = 0; gi < groups; gi++) {
    const side = gi % 4
    const along = side === 0 || side === 2 ? W : H
    const inwardMax = side === 0 || side === 2 ? H : W
    const centerA = side === 0 || side === 2 ? cx : cy
    const groupLines = 3 + Math.floor(hash(gi * 31 + 9) * 2) // 3~4 条平行线
    const a0 = (0.02 + 0.96 * ((gi * 0.6180339887) % 1)) * along
    const sgn = hash(gi * 23 + 2) > 0.5 ? 1 : -1
    const d1 = GRID * (0.9 + hash(gi * 29 + 3) * 1.3)
    const L1 = GRID * (1.0 + hash(gi * 37 + 4) * 2.6)
    const d2 = GRID * (0.4 + hash(gi * 41 + 5) * 0.9)
    const k1 = 0.28 + hash(gi * 43 + 6) * 0.46
    const far = hash(gi * 47 + 7) > 0.34
    const targetB = inwardMax * (far ? 0.36 + hash(gi * 53 + 8) * 0.16 : 0.20 + hash(gi * 59 + 9) * 0.12)
    const targetA = centerA + (hash(gi * 61 + 10) - 0.5) * along * 0.42
    const shift = 9 + hash(gi * 67 + 11) * 4
    const groupDelay = (gi / groups) * 1.35 + hash(gi * 19 + 7) * 0.25

    for (let j = 0; j < groupLines; j++) {
      const seed = gi * 100 + j
      const a = a0 + j * shift
      const ta = targetA + (j - groupLines / 2) * shift * 0.6
      const tb = Math.max(-8 + d1 + L1 + d2 + GRID * 0.9, targetB + (j - groupLines / 2) * shift * 0.25)
      const a2 = a + sgn * d1
      const b1 = -8 + d1
      const b2 = b1 + L1
      const a3 = a2 - sgn * d2
      const b3 = b2 + d2
      const a4 = a3 + (ta - a3) * k1
      const b5 = b3 + (tb - b3) * 0.62
      const diag = Math.min(tb - b5, Math.abs(ta - a4))
      const sgn2 = ta >= a4 ? 1 : -1
      const a6 = a4 + sgn2 * diag
      const extra = GRID * (0.25 + hash(seed * 3 + 12) * 0.9)

      const local = [
        [a, -8],
        [a2, b1],                 // 严格 45°
        [a2, b2],                 // 垂直
        [a3, b3],                 // 严格 45°
        [a4, b3],                 // 沿边水平
        [a4, b5],                 // 垂直向内
        [a6, b5 + diag],          // 严格 45°
        [a6, tb],                 // 垂直补余
        [ta, tb],                 // 水平到目标
        [ta, tb + extra]          // 垂直收尾
      ]
      const pts = local.map((p) => toScreen(p[0], p[1], side, W, H))
      const hot = hash(seed * 13 + 11) > 0.86
      const tr = pushTrace(pts, seed, groupDelay + j * 0.035, hot)
      if (!tr) continue

      if (hash(seed * 7 + 21) > 0.28) {
        addPad(pts[1], 2.1 + hash(seed * 3 + 23) * 1.1, tr, 0.15, false)
        addPad(pts[3], 2.1 + hash(seed * 5 + 27) * 1.1, tr, 0.5, false)
      }
      if (hash(seed * 11 + 29) > 0.42) {
        const big = hash(seed * 13 + 31) > 0.72
        addPad(pts[9], big ? 4.2 + hash(seed + 33) * 2 : 2.4, tr, 1, big)
      }
    }
  }

  // 2) 横贯画面的长走线：中间带两个 45° 折角，填补中心带
  const longs = clamp(Math.round(Math.max(W, H) / 180), 6, 12)
  for (let li = 0; li < longs; li++) {
    const horizontal = li % 2 === 0
    const span = horizontal ? W : H
    const cross = horizontal ? H : W
    const base = (0.10 + 0.80 * ((li * 0.41421356) % 1)) * cross
    const lsg = hash(li * 71 + 3) > 0.5 ? 1 : -1
    const bend = GRID * (1.0 + hash(li * 73 + 5) * 1.4)
    for (let lj = 0; lj < 2; lj++) {
      const c0 = base + lj * 10
      const c1 = c0 + lsg * bend
      const c2 = c1 - lsg * bend * 0.7
      let pts
      if (horizontal) {
        const x1 = span * 0.17
        const x2 = span * 0.70
        const d3 = Math.abs(c2 - c1)
        pts = [
          [-8, c0], [x1, c0],
          [x1 + bend, c1],                 // 45°
          [x2, c1],
          [x2 + d3, c2],                   // 45°
          [span + 8, c2]
        ]
      } else {
        const y1 = span * 0.17
        const y2 = span * 0.70
        const d3 = Math.abs(c2 - c1)
        pts = [
          [c0, -8], [c0, y1],
          [c1, y1 + bend],                 // 45°
          [c1, y2],
          [c2, y2 + d3],                   // 45°
          [c2, span + 8]
        ]
      }
      const tr = pushTrace(pts, 9000 + li * 10 + lj, 0.2 + hash(li * 79 + 7) * 0.9, false)
      if (!tr) continue
      addPad(pts[2], 2.2, tr, 0.35, false)
      addPad(pts[4], 2.6, tr, 0.85, false)
    }
  }

  // 3) 中心焊盘环（原作中心是一圈密集小圆点），芯片压在环内成为净空
  for (let ring = 0; ring < 3; ring++) {
    const rr = GRID * (2.7 + ring * 0.9)
    const cnt = 16 + ring * 8
    for (let ci = 0; ci < cnt; ci++) {
      const ang = (ci / cnt) * Math.PI * 2 + ring * 0.13
      ringPads.push({
        x: r2(cx + Math.cos(ang) * rr),
        y: r2(cy + Math.sin(ang) * rr * 0.72),
        r: r2(1.4 + hash(ring * 97 + ci * 3 + 1) * 0.9),
        delay: r2(1.3 + ring * 0.12)
      })
    }
  }

  return { traces, pads, ringPads }
}

/**
 * @param {Array} items 桌面快捷方式列表
 * @param {number} w 画布宽（CSS 像素，实测容器）
 * @param {number} h 画布高（CSS 像素，实测容器）
 */
export function buildCircuitGeometry(items, w, h) {
  const list = items || []
  const W = Math.max(360, Number(w) || 900)
  const H = Math.max(300, Number(h) || 620)
  const cx = W / 2
  const cy = H / 2
  const coreW = clamp(W * 0.2, 148, 250)
  const coreH = clamp(H * 0.22, 100, 185)
  const core = { x: cx - coreW / 2, y: cy - coreH / 2, w: coreW, h: coreH }
  const L = core.x
  const R = core.x + coreW
  const T = core.y
  const B = core.y + coreH

  const availV = Math.max(60, Math.min(T, H - B) - PAD_R - EDGE_KEEP)
  const availH = Math.max(60, Math.min(L, W - R) - PAD_R - EDGE_KEEP)
  const baseV = clamp(availV * 0.46, 26, 108)
  const stepV = clamp(availV * 0.18, 14, 44)
  const baseH = clamp(availH * 0.48, 26, 140)
  const stepH = clamp(availH * 0.18, 14, 54)

  const bandL = L - baseH + PAD_R + 6
  const bandR = R + baseH - PAD_R - 6
  const bandT = T - baseV + PAD_R + 6
  const bandB = B + baseV - PAD_R - 6
  const bandW = Math.max(0, bandR - bandL)
  const bandH = Math.max(0, bandB - bandT)
  const capV = clamp(Math.floor(bandW / PAD_MIN_DIST) + 1, 1, MAX_PER_SIDE)
  const capH = clamp(Math.floor(bandH / PAD_MIN_DIST) + 1, 1, MAX_PER_SIDE)
  const caps = { top: capV, right: capH, bottom: capV, left: capH }

  const g = {
    W, H, cx, cy, L, R, T, B,
    availV, availH, baseV, stepV, baseH, stepH,
    bandL, bandR, bandT, bandB
  }

  const { buckets, placed } = distribute(list, caps)
  const specs = []
  SIDES.forEach((side) => {
    buckets[side].forEach((item, i) => {
      specs.push({ side, i, n: buckets[side].length, item, boost: 0 })
    })
  })

  let ports = specs.map((s) => buildPort(s, g))
  for (let pass = 0; pass < 6 && ports.length > 1; pass++) {
    const conflicts = findConflicts(ports)
    if (!conflicts.length) break
    conflicts.forEach((idx) => {
      const s = specs[idx]
      s.boost += s.side === 'top' || s.side === 'bottom' ? stepV * 0.62 : stepH * 0.62
      ports[idx] = buildPort(s, g)
    })
  }

  let hiddenCount = Math.max(0, list.length - placed)
  for (let pass = 0; pass < ports.length; pass++) {
    const conflicts = findConflicts(ports)
    if (!conflicts.length) break
    const idx = Math.max.apply(null, conflicts)
    ports.splice(idx, 1)
    specs.splice(idx, 1)
    hiddenCount++
  }

  const GRID = clamp(Math.min(W, H) / 22, 24, 56)
  const decor = buildDecor(W, H, GRID)
  // 端口导线单独渲染（可被选中高亮），但共用同一套生长 / 电流样式
  const portTraces = ports.map((p, i) => Object.assign({ key: 'p' + i, portIndex: i }, p.trace))

  return {
    view: { w: W, h: H },
    core,
    cx,
    cy,
    grid: GRID,
    ports,
    hiddenCount,
    traces: decor.traces,
    portTraces,
    pads: decor.pads,
    ringPads: decor.ringPads
  }
}
