/**
 * 时间重映射布局的几何与时序（纯函数，无 DOM / Vue 依赖，便于单测）
 *
 * 视觉参考：CodePen clockmaker / JdJmrP「Three.js - Time Remap」
 * 原作（three.js r71 + TweenMax）做了三件事：
 *   1) 大量红色线框立方体（EdgesHelper）随机落在 20000×20000 的网格地面上，
 *      每个用 Bounce.easeOut 从 y=8000 弹跳落地，落下时长 3~5 秒各不相同；
 *   2) 相机在半径 1000 的圆上从 135° 绕到 0°，同时 y: 0→400、lookAt.y: 500→0，
 *      镜头从「仰看方块雨」慢慢转成「俯看网格地面」；
 *   3) 真正的主角是 Time Remap —— 用另一条 TimelineMax 改写主 timeline 的
 *      timeScale（1.5 → 0.01 定格 5 秒 → 1.5），整个世界因此忽快忽慢。
 *
 * 这里用 SVG 透视投影复刻（不新建 WebGL 上下文，壁纸 / glass 已占用）：
 *   - 世界坐标：y 向上，地面 y=0，格距 STEP；每个应用一个线框立方体 + billboard 图标；
 *   - 相机：位置 (R*cos(yaw), camY, R*sin(yaw))，lookAt(0, lookY, 0)，
 *     focal = (h/2)/tan(fov/2)，标准 lookAt 基向量 + 透视除法；
 *   - 时间：调制器走**墙钟时间**，被调制的 worldTime 才驱动相机、下落、呼吸与脉冲。
 *     如果调制器也用 worldTime，慢放会把自己锁死，永远回不到正常速度。
 *   - 原作的纯黑底 / 纯红线框被改成淡线 + 霓虹色，且不铺底、不画外围边框
 *     （与其它布局一致，图标直接浮在壁纸上）。
 */

export const MAX_TILES = 48 // 与其它 3D 布局一致的应用上限
export const REMAP_PERIOD = 7.6 // timeScale 调制周期（秒，墙钟）
export const REMAP_PREHEAT = 4.5 // 入场预热：先让方块全部落地、相机到位，再开始慢放
export const DROP_INTERVAL = 30 // 弹跳落地动画的重新执行周期（秒，墙钟）
export const NORMAL_SCALE = 1.5
// 原作定格在 0.01 且长达 5 秒；桌面启动器里那样会像卡死，改成 0.04 / 3.2 秒
export const SLOW_SCALE = 0.04
export const CAMERA_INTRO = 3.5 // 相机从仰视转到俯视的时长（秒，世界时间）

const STEP = 120
const FOV = 45
const DECOR_COUNT = 64
// 画框已铺满全屏，但时间重映射是「整体式」布局：方块像素大小 / 形态保持不变。
// 用固定参考画框算相机半径与焦距，真实画框只用于把整片方块居中。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790
// 原作 8R 的高空让绝大多数方块在视野外（它有 1500 个才显得密），这里压到 2.4R
const HIGH_Y_RATIO = 2.4
const FACE_INDICES = [
  [0, 1, 2, 3], [4, 5, 6, 7], // 上 / 下
  [0, 1, 5, 4], [2, 3, 7, 6], // 前 / 后
  [0, 3, 7, 4], [1, 2, 6, 5] // 左 / 右
]
// 立方体 8 角与 12 条棱（轴对齐，不随相机旋转）
const CORNERS = [
  [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1],
  [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]
]
const EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]
]

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const lerp = (a, b, p) => a + (b - a) * p
const r2 = (v) => Math.round(v * 100) / 100

/** 确定性散列：列表刷新后位置 / 颜色 / 相位都不跳变。 */
function hash(n, salt) {
  const x = Math.sin((n + 1) * 127.1 + (salt || 0) * 311.7) * 43758.5453
  return x - Math.floor(x)
}

export function easeCubicInOut(p) {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

export function easeExpoInOut(p) {
  if (p <= 0) return 0
  if (p >= 1) return 1
  return p < 0.5
    ? Math.pow(2, 20 * p - 10) / 2
    : (2 - Math.pow(2, -20 * p + 10)) / 2
}

/** TweenMax Bounce.easeOut：原作方块落地时的弹跳。 */
export function easeBounceOut(p) {
  if (p <= 0) return 0
  if (p >= 1) return 1
  if (p < 1 / 2.75) return 7.5625 * p * p
  if (p < 2 / 2.75) {
    const q = p - 1.5 / 2.75
    return 7.5625 * q * q + 0.75
  }
  if (p < 2.5 / 2.75) {
    const q = p - 2.25 / 2.75
    return 7.5625 * q * q + 0.9375
  }
  const q = p - 2.625 / 2.75
  return 7.5625 * q * q + 0.984375
}

/**
 * Time Remap 曲线：0.8s 正常 1.5× → 1.2s 降到 0.04× → 定格 3.2s → 1.2s 回到 1.5×
 * → 1.2s 正常，周期 7.6s。对应原作 `set(1.5).to(1.5, 0.01, "+=0.8").to(1.5, 1.5, "+=5")`，
 * 但定格段略短、慢放倍率略高，避免桌面上看起来像卡死。
 *
 * 前 REMAP_PREHEAT 秒恒为正常速度：切到布局时先让方块全部落地、相机绕到位，
 * 否则第一次慢放会把一堆图标冻在半空，画面大半空白。
 */
export function timeScaleAt(wallSeconds) {
  if (wallSeconds < REMAP_PREHEAT) return NORMAL_SCALE
  const t = (((wallSeconds - REMAP_PREHEAT) % REMAP_PERIOD) + REMAP_PERIOD) % REMAP_PERIOD
  if (t < 0.8) return NORMAL_SCALE
  if (t < 2.0) return lerp(NORMAL_SCALE, SLOW_SCALE, easeExpoInOut((t - 0.8) / 1.2))
  if (t < 5.2) return SLOW_SCALE
  if (t < 6.4) return lerp(SLOW_SCALE, NORMAL_SCALE, easeExpoInOut((t - 5.2) / 1.2))
  return NORMAL_SCALE
}

/** 慢放强度 0~1，供 UI / 染色使用。 */
export function slowAmount(scale) {
  return clamp((NORMAL_SCALE - scale) / (NORMAL_SCALE - SLOW_SCALE), 0, 1)
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const norm = (a) => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / n, a[1] / n, a[2] / n]
}

/**
 * 构造一帧的相机（含预计算的 lookAt 基向量）。
 * opts: { zoom, yawOffset(弧度), pitchOffset(相对 R) }
 */
export function makeCamera(worldTime, geom, view, opts) {
  const o = opts || {}
  const R = geom.radius * clamp(o.zoom == null ? 1 : o.zoom, 0.72, 1.5)
  const intro = easeCubicInOut(clamp(worldTime / CAMERA_INTRO, 0, 1))
  const yaw = (135 - 135 * intro + Math.sin(worldTime * 0.13) * 13) * Math.PI / 180
    + (o.yawOffset || 0)
  // 起点比原作（lookY=0.5R / camY=0）温和一些，地面网格从第一帧就在下半屏可见
  const camY = (0.08 + 0.32 * intro) * R + Math.sin(worldTime * 0.17) * 0.022 * R
    + (o.pitchOffset || 0) * R
  const lookY = 0.3 * R * (1 - intro)
  const C = [R * Math.cos(yaw), camY, R * Math.sin(yaw)]
  const T = [0, lookY, 0]
  const f = norm(sub(T, C))
  const r = norm(cross(f, [0, 1, 0]))
  const u = cross(r, f)
  // 焦距用 geom 锁定的参考画框算，保证方块投影像素大小不随全屏画框放大；
  // cam.w/h 仍用真实画框，让整片内容居中于全屏。
  const pv = geom.projView || view
  const focal = (pv.h / 2) / Math.tan((geom.fov * Math.PI / 180) / 2)
  return { C, T, f, r, u, focal, w: view.w, h: view.h, R }
}

/** 世界点 → 屏幕点。zc 为相机前向深度（<= 1 表示在相机背后）。 */
export function projectPoint(p, cam) {
  const d = sub(p, cam.C)
  const zc = dot(d, cam.f)
  if (zc <= 1) return { visible: false, zc, x: 0, y: 0, k: 0 }
  const xc = dot(d, cam.r)
  const yc = dot(d, cam.u)
  const k = cam.focal / zc
  return {
    visible: true,
    zc,
    x: cam.w / 2 + xc * k,
    y: cam.h / 2 - yc * k,
    k
  }
}

/** 屏幕空间裁剪：把投影后的线段夹到画面外一圈（Liang–Barsky）。
 *  近平面裁剪（z=1.01）之后，端点仍可能落在十几万像素外（超宽画框下尤其明显），
 *  这些路径会被 .desk-box 的 overflow:hidden 裁掉、看不到，但会把 d 字符串撑大，
 *  也让 SVG 每帧的包围盒计算白跑一趟。夹到外扩一屏的矩形里，视觉一致、代价可控。 */
function clipToRect(a, b, left, top, right, bottom) {
  let t0 = 0
  let t1 = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  const p = [-dx, dx, -dy, dy]
  const q = [a.x - left, right - a.x, a.y - top, bottom - a.y]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
      continue
    }
    const r = q[i] / p[i]
    if (p[i] < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy }
  ]
}

/** 把相机背后的线段裁到近平面，避免网格线横穿整个屏幕。 */
function clipSegment(a, b, cam) {
  const A = { p: a, z: dot(sub(a, cam.C), cam.f) }
  const B = { p: b, z: dot(sub(b, cam.C), cam.f) }
  if (A.z <= 1 && B.z <= 1) return null
  if (A.z <= 1 || B.z <= 1) {
    const t = (1.01 - A.z) / (B.z - A.z)
    const cut = [
      lerp(a[0], b[0], t),
      lerp(a[1], b[1], t),
      lerp(a[2], b[2], t)
    ]
    return A.z <= 1 ? [cut, b] : [a, cut]
  }
  return [a, b]
}

/** 在 [-N, N] 的地面格点里挑 n 个，用 2D 距离贪心拉开，避免图标挤在一起。 */
function pickCells(count) {
  const N = count <= 12 ? 3 : count <= 24 ? 4 : 5
  const all = []
  let idx = 0
  for (let gz = -N; gz <= N; gz++) {
    for (let gx = -N; gx <= N; gx++) {
      all.push({ gx, gz, r: hash(idx++, 3.7) })
    }
  }
  all.sort((a, b) => a.r - b.r)
  for (const sep of [1.8, 1.5, 1.25, 1.0, 0.75, 0]) {
    const picked = []
    for (let i = 0; i < all.length && picked.length < count; i++) {
      const c = all[i]
      if (sep > 0 && picked.some((q) => Math.hypot(q.gx - c.gx, q.gz - c.gz) < sep)) continue
      picked.push(c)
    }
    if (picked.length >= count) return { cells: picked, N }
  }
  return { cells: all.slice(0, count), N }
}

/**
 * 反算相机半径：让所有应用方块在若干典型 yaw 下都落在画框 84% 以内。
 * 直接固定 R 会在宽画框里把方块挤成一小团、在窄画框里切掉边角。
 */
function solveRadius(cells, view, fov) {
  let R = 1500
  for (let pass = 0; pass < 3; pass++) {
    let maxRatio = 0
    for (let s = 0; s < 8; s++) {
      const yaw = s * Math.PI / 4
      const C = [R * Math.cos(yaw), 0.4 * R, R * Math.sin(yaw)]
      const f = norm(sub([0, 0, 0], C))
      const r = norm(cross(f, [0, 1, 0]))
      const u = cross(r, f)
      const focal = (view.h / 2) / Math.tan((fov * Math.PI / 180) / 2)
      for (const c of cells) {
        const d = sub([c.gx * STEP, 0, c.gz * STEP], C)
        const zc = dot(d, f)
        if (zc <= 1) { maxRatio = Math.max(maxRatio, 3); continue }
        const x = view.w / 2 + dot(d, r) * focal / zc
        const y = view.h / 2 - dot(d, u) * focal / zc
        maxRatio = Math.max(maxRatio,
          Math.abs(x - view.w / 2) / (view.w * 0.42),
          Math.abs(y - view.h / 2) / (view.h * 0.42))
      }
    }
    R = clamp(R * maxRatio / 0.84, 700, 9000)
  }
  return R
}

/**
 * 生成静态几何。每个 cube 带：格点中心、边长、下落延迟 / 时长、相位、色相、基础不透明度。
 * decor 是不带应用的远景线框盒，用来复现原作密集的「方块雨」，不参与交互。
 */
export function buildTimeRemapGeometry(items, w, h) {
  const view = { w: Math.max(320, w || 960), h: Math.max(240, h || 620) }
  const list = Array.isArray(items) ? items.slice(0, MAX_TILES) : []
  const hiddenCount = Math.max(0, (Array.isArray(items) ? items.length : 0) - list.length)
  const { cells, N } = pickCells(Math.max(1, list.length))
  // 相机半径用参考画框反算，使方块投影像素大小 / 阵列形态保持旧画框尺寸
  const projView = { w: SIZE_REF_W, h: SIZE_REF_H }
  const radius = solveRadius(cells, projView, FOV)

  const cubes = []
  list.forEach((item, i) => {
    const c = cells[i]
    const jitter = 0.16 * STEP
    cubes.push({
      index: i,
      key: (item && (item.path || item.name)) || ('app-' + i),
      item,
      isApp: true,
      center: [
        c.gx * STEP + (hash(i, 11.3) - 0.5) * jitter,
        0,
        c.gz * STEP + (hash(i, 17.9) - 0.5) * jitter
      ],
      size: STEP * (0.52 + hash(i, 5.1) * 0.16),
      fallDelay: hash(i, 23.7) * 0.5,
      fallDuration: 1.8 + hash(i, 29.1) * 1.2,
      phase: hash(i, 31.9) * Math.PI * 2,
      hue: 350 + hash(i, 41.3) * 34, // 红 → 橙红
      opacityBase: 1
    })
  })

  const ring = (N + 6) * STEP
  for (let i = 0; i < DECOR_COUNT; i++) {
    const a = hash(i, 53.1) * Math.PI * 2
    const rad = (N + 1.3 + hash(i, 59.7) * 5.2) * STEP
    cubes.push({
      index: -1,
      key: 'decor-' + i,
      item: null,
      isApp: false,
      center: [Math.cos(a) * rad, 0, Math.sin(a) * rad],
      size: STEP * (0.3 + hash(i, 61.3) * 0.42),
      fallDelay: hash(i, 67.9) * 1.2,
      fallDuration: 1.8 + hash(i, 71.3) * 1.4,
      phase: hash(i, 73.7) * Math.PI * 2,
      hue: 352 + hash(i, 79.1) * 30,
      opacityBase: 0.36
    })
  }

  // 地面格线：只有淡线，不铺底（与其它布局的外壳约定一致）
  const gridLines = []
  const limit = ring
  for (let k = -(N + 7); k <= N + 7; k++) {
    const p = k * STEP
    gridLines.push({ a: [-limit, 0, p], b: [limit, 0, p] })
    gridLines.push({ a: [p, 0, -limit], b: [p, 0, limit] })
  }

  return { view, cubes, gridLines, hiddenCount, radius, fov: FOV, step: STEP, ring, projView }
}

function cubeCorners(c, y) {
  const s = c.size / 2
  return CORNERS.map(([dx, dy, dz]) => [
    c.center[0] + dx * s,
    y + dy * s,
    c.center[2] + dz * s
  ])
}

/**
 * 每帧的全部绘制参数（纯函数，组件只负责把结果写进 DOM）。
 * fallTime 驱动「弹跳落地」进度，默认等于 worldTime；组件会传入一个
 * 每 DROP_INTERVAL 秒归零的真实时钟，使方块周期性重新从高空弹落（Time Remap
 * 只扭曲 worldTime，不影响这个真实时钟，所以重落动画永远干脆可辨）。
 * 相机绕行 / 呼吸相位仍由 worldTime 驱动，与下落解耦。
 */
export function frameState(geom, worldTime, cam, view, fallTime) {
  const R = cam.R
  const ft = fallTime == null ? worldTime : fallTime
  const cubes = []
  for (let i = 0; i < geom.cubes.length; i++) {
    const c = geom.cubes[i]
    const p = clamp((ft - c.fallDelay) / c.fallDuration, 0, 1)
    const restY = c.size / 2 + 1
    const breath = p >= 1 ? Math.sin(worldTime * 0.8 + c.phase) * 3 : 0
    const y = lerp(HIGH_Y_RATIO * R, restY, easeBounceOut(p)) + breath
    const pts3 = cubeCorners(c, y)
    const pts = pts3.map((p3) => projectPoint(p3, cam))
    const center = projectPoint([c.center[0], y, c.center[2]], cam)
    const anyVisible = pts.some((q) => q.visible) && center.visible

    let edgeD = ''
    let faceD = ''
    if (anyVisible) {
      const segs = []
      for (const [a, b] of EDGES) {
        if (!pts[a].visible || !pts[b].visible) continue
        segs.push(`M ${r2(pts[a].x)} ${r2(pts[a].y)} L ${r2(pts[b].x)} ${r2(pts[b].y)}`)
      }
      edgeD = segs.join(' ')
      // 只给朝向相机的那一面铺极淡的色，增加体积感又不遮壁纸
      let best = -Infinity
      let bestFace = null
      for (const f of FACE_INDICES) {
        if (f.some((n) => !pts[n].visible)) continue
        const cx = (pts3[f[0]][0] + pts3[f[2]][0]) / 2
        const cy = (pts3[f[0]][1] + pts3[f[2]][1]) / 2
        const cz = (pts3[f[0]][2] + pts3[f[2]][2]) / 2
        const n = [cx - c.center[0], cy - y, cz - c.center[2]]
        const score = dot(norm(n), norm(sub(cam.C, [cx, cy, cz])))
        if (score > best) { best = score; bestFace = f }
      }
      if (bestFace) {
        faceD = 'M ' + bestFace.map((n) => `${r2(pts[n].x)} ${r2(pts[n].y)}`).join(' L ') + ' Z'
      }
    }

    // 距离雾：远处线框淡出，等价于原作的 THREE.Fog(0x000000, 100, 12500)
    const fog = clamp(1 - (center.zc - R * 0.55) / (R * 3.6), 0.12, 1)
    const k = clamp(center.k * c.size / 52, 0.5, 1.6)
    cubes.push({
      index: c.index,
      isApp: c.isApp,
      visible: anyVisible && center.x > -80 && center.x < view.w + 80
        && center.y > -80 && center.y < view.h + 80,
      edgeD,
      faceD,
      x: center.x,
      y: center.y,
      k,
      opacity: fog * c.opacityBase,
      hue: c.hue
    })
  }

  // 画面外一圈（外扩一屏），既保留「线延伸到框外」的观感，又不会写出十几万像素的坐标
  const padX = view.w
  const padY = view.h
  const grid = []
  for (let i = 0; i < geom.gridLines.length; i++) {
    const g = geom.gridLines[i]
    const seg = clipSegment(g.a, g.b, cam)
    if (!seg) { grid.push(''); continue }
    const a = projectPoint(seg[0], cam)
    const b = projectPoint(seg[1], cam)
    if (!a.visible || !b.visible) { grid.push(''); continue }
    const clipped = clipToRect(a, b, -padX, -padY, view.w + padX, view.h + padY)
    if (!clipped) { grid.push(''); continue }
    grid.push(`M ${r2(clipped[0].x)} ${r2(clipped[0].y)} L ${r2(clipped[1].x)} ${r2(clipped[1].y)}`)
  }
  return { cubes, grid }
}
