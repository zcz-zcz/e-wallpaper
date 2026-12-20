/**
 * 等距方块布局几何（纯函数，无 DOM / Vue 依赖，便于单测）
 *
 * 视觉参考：OpenProcessing @Senbaku / 2500532「genuary2025-01-05 · Isometric Art
 * (No vanishing points)」。原作是 p5.js WEBGL：`ortho()` 正交投影（无灭点）+
 * `rotateX(-35) rotateY(45)`，在 10×10×10 格点里按约 10% 概率画一个 box：
 * 三轴尺寸各自 random(0.3, 1)、半透明随机色填充 + 异色描边，外面再套一层
 * `noFill()` 的异色线框 box；每帧用 randomSeed 固定形态，只让尺寸随时间正弦脉动。
 *
 * 这里用 SVG 等距投影复现「稀疏悬浮的方块群 + 柔和调色板 + 双层线框 + 缓慢呼吸」，
 * 每个方块承载一个桌面应用。与 lattice 的区别：lattice 是紧密铺砌的一整片阵列、
 * 统一立方体、高饱和实色 + 黑棱线、对角波浪；这里方块散布在 3D 空间的不同高度、
 * 各轴尺寸独立随机、半透明玻璃感、双层异色线框、各自相位的呼吸浮动。
 * 不引入 three.js / WebGL 上下文（壁纸已占用），几何可用纯函数单测。
 *
 * 投影：screen(x, y, z) = [ox + (x - y) * U, oy + (x + y) * U * HT - z * U * CH]
 *   x / y 为水平格点，z 为高度（向上为正），U 为每格单位在屏幕上的半宽。
 *   HT = 0.58 比标准 2:1 略高，接近原作 rotateX(-35°) 的俯视角；CH 为高度缩放。
 *
 * 每个 cube 返回：
 *  - topPath / leftPath / rightPath : 三个可见面（顶面菱形 + 两个侧面）
 *  - wirePath / backPath            : 异色双层线框（可见 9 条棱 + 淡背面棱）
 *  - colors                         : 三面 / 描边 / 线框的 rgba 颜色
 *  - iconMatrix / iconPlate         : 把正方形图标贴到顶面菱形的变换与底板
 *  - cx / cy                        : 顶面中心，用于标签与点击脉冲
 *  - phase / breath / floatPx       : 呼吸浮动的相位与幅度（组件用单条 rAF 消费）
 */

export const ICON_SIZE = 64 // <image> 源尺寸，matrix 系数按它归一化
export const MAX_TILES = 48 // 画得下的上限，超出的计入 hiddenCount

// 摘自参考作品 tab2 的调色板；每组前两色偏浅，用作描边 / 底板，其余做方块填充
export const ISO_PALETTES = [
  ['#e9dbce', '#fceade', '#ea526f', '#e2c290', '#6b2d5c', '#25ced1'],
  ['#e29578', '#ffffff', '#006d77', '#83c5be', '#ffddd2', '#edf6f9'],
  ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#073b4c'],
  ['#5bc0eb', '#fde74c', '#9bc53d', '#e55934', '#fa7921'],
  ['#223843', '#e9dbce', '#eff1f3', '#dbd3d8', '#d8b4a0', '#d77a61'],
  ['#3d5a80', '#98c1d9', '#e0fbfc', '#ee6c4d', '#293241']
]

const EDGE = 36 // 画布四周留白
const HT = 0.58 // 等距垂直压缩（原作 rotateX(-35°) 的近似）
const CH = 1.06 // 高度方向缩放
const MIN_UNIT = 15
const MAX_UNIT = 74
// 画框已铺满全屏，但等距方块是「整体式」布局：方块大小与阵列形态保持不变。
// 用固定参考画框算 U，真实 W/H 只用于把阵列居中（ox/oy）。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790
const PLATE_INSET = 0.12
const ICON_INSET = 0.21

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const r3 = (v) => Math.round(v * 1000) / 1000
const r5 = (v) => Math.round(v * 100000) / 100000

/** 确定性散列：同一份应用列表刷新后位置 / 颜色 / 相位都不跳变。 */
function hash(n, salt) {
  const x = Math.sin((n + 1) * 127.1 + (salt || 0) * 311.7) * 43758.5453
  return x - Math.floor(x)
}

function rgba(hex, alpha, k) {
  const n = parseInt(hex.slice(1), 16)
  const scale = k == null ? 1 : k
  const r = Math.round(clamp(((n >> 16) & 255) * scale, 0, 255))
  const g = Math.round(clamp(((n >> 8) & 255) * scale, 0, 255))
  const b = Math.round(clamp((n & 255) * scale, 0, 255))
  return `rgba(${r},${g},${b},${r3(clamp(alpha, 0, 1))})`
}

function pathOf(points, close) {
  const s = points.map((p, i) => `${i ? 'L' : 'M'} ${r3(p[0])} ${r3(p[1])}`).join(' ')
  return close === false ? s : s + ' Z'
}

/** 顶面菱形上的仿射插值：u 沿 A→B，v 沿 A→D。 */
function facePoint(A, B, D, u, v) {
  return [
    A[0] + u * (B[0] - A[0]) + v * (D[0] - A[0]),
    A[1] + u * (B[1] - A[1]) + v * (D[1] - A[1])
  ]
}

/**
 * 按应用数量决定 3D 格点空间大小，保持约 1/4 ~ 1/3 的稀疏度：
 * 太多格子会让方块小得看不清，太少就退化成整齐阵列，失去原作的散点感。
 */
function spaceFor(count) {
  const gh = clamp(Math.ceil(Math.max(1, count) / 8), 2, 5)
  const cells = Math.max(1, count) * 3
  const gn = clamp(Math.ceil(Math.sqrt(cells / gh)), 4, 10)
  return { gn, gh }
}

/**
 * 从所有格点里挑 count 个：先用确定性 hash 打乱，再按「屏幕投影距离」贪心拉开。
 *
 * 关键：等距投影沿 (1, 1, 2*HT/CH) 方向会退化 —— 两个在 3D 里相距很远的格点
 * 可能投影到几乎同一个屏幕位置（Δx=Δy=1 时 sx 不变，x+y 的下压又被 z 抵消）。
 * 只用 3D 曼哈顿距离防重叠会让 48 个应用时图标糊成一团，必须按屏幕距离筛。
 * 阈值逐级放宽，保证格点不够时仍一定能选够 count 个。
 */
function pickCells(gn, gh, count) {
  const all = []
  let idx = 0
  for (let gz = 0; gz < gh; gz++) {
    for (let gy = 0; gy < gn; gy++) {
      for (let gx = 0; gx < gn; gx++) {
        all.push({ gx, gy, gz, r: hash(idx++, 7.3) })
      }
    }
  }
  all.sort((a, b) => a.r - b.r)
  // 与 project() 同构，但省略 U / ox / oy（等比缩放与平移不影响相对距离）
  const screen = (c) => [c.gx - c.gy, (c.gx + c.gy) * HT - (c.gz + 0.5) * CH]
  for (const minSep of [1.6, 1.35, 1.15, 1.0, 0.85, 0.7, 0]) {
    const picked = []
    const points = []
    for (let i = 0; i < all.length && picked.length < count; i++) {
      const p = screen(all[i])
      if (minSep > 0 && points.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < minSep)) continue
      picked.push(all[i])
      points.push(p)
    }
    if (picked.length >= count) return picked.slice(0, count)
  }
  return all.slice(0, count)
}

/**
 * 生成整幅几何。
 * @param {Array} items 桌面快捷方式列表
 * @param {number} w 画布宽（px，实测容器尺寸）
 * @param {number} h 画布高（px）
 */
export function buildIsometricGeometry(items, w, h) {
  const list = Array.isArray(items) ? items : []
  const W = Math.max(360, Number(w) || 900)
  const H = Math.max(300, Number(h) || 620)
  const count = Math.min(list.length, MAX_TILES)
  const { gn, gh } = spaceFor(count)

  // 同时受宽 / 高约束取较小者，保证整片方块群落在画框内。
  // 参考画框只作为「上限」：窗口被还原成小窗（frame:true 可退出全屏）时画框会比
  // 1280×790 更矮，此时必须按真实 W/H 收缩，否则方块群上下会被 overflow:hidden 裁掉。
  const spanX = 2 * gn + 1.2
  const spanY = 2 * gn * HT + gh * CH + 1.6
  const U = clamp(
    Math.min(
      (Math.min(W, SIZE_REF_W) - EDGE * 2) / spanX,
      (Math.min(H, SIZE_REF_H) - EDGE * 2) / spanY
    ),
    MIN_UNIT,
    MAX_UNIT
  )
  // 水平天然对称；垂直把 (x+y) 的下压与 z 的抬升一起居中
  const ox = W / 2
  const oy = H / 2 - ((2 * gn * HT - gh * CH) * U) / 2
  const project = (x, y, z) => [
    ox + (x - y) * U,
    oy + (x + y) * U * HT - z * U * CH
  ]

  // 地面等距格线：只作空间参照，不铺底、不画外框（外壳保持透明）
  const gridLines = []
  for (let k = 0; k <= gn; k++) {
    gridLines.push([project(k, 0, 0), project(k, gn, 0)])
    gridLines.push([project(0, k, 0), project(gn, k, 0)])
  }

  // 参考作品每次随机选一组调色板；这里按应用数量确定性挑选，列表稳定时不跳色
  const paletteSeed = hash(count + list.length * 3, 13.7)
  const palette = ISO_PALETTES[Math.floor(paletteSeed * ISO_PALETTES.length) % ISO_PALETTES.length]
  const cells = pickCells(gn, gh, count)

  const cubes = []
  for (let i = 0; i < count; i++) {
    const cell = cells[i]
    const item = list[i]
    // 三轴尺寸独立随机：扁的、高的、接近正方的混在一起，是原作最显眼的特征
    const sx = 0.42 + hash(i, 2.1) * 0.50
    const sy = 0.42 + hash(i, 3.2) * 0.50
    const sz = 0.42 + hash(i, 4.3) * 0.50
    const cx = cell.gx + 0.5
    const cy = cell.gy + 0.5
    const cz = cell.gz + 0.5
    const x0 = cx - sx / 2, x1 = cx + sx / 2
    const y0 = cy - sy / 2, y1 = cy + sy / 2
    const z0 = cz - sz / 2, z1 = cz + sz / 2

    // 顶面四角 + 底面四角
    const A = project(x0, y0, z1)
    const B = project(x1, y0, z1)
    const C = project(x1, y1, z1)
    const D = project(x0, y1, z1)
    const A0 = project(x0, y0, z0)
    const B0 = project(x1, y0, z0)
    const C0 = project(x1, y1, z0)
    const D0 = project(x0, y1, z0)

    // 调色板里前两色偏浅，留给描边 / 底板；填充从第 3 色起取
    const fillHex = palette[2 + Math.floor(hash(i, 5.1) * (palette.length - 2))]
    const edgeHex = palette[Math.floor(hash(i, 6.1) * palette.length)]
    const wireHex = palette[1 + Math.floor(hash(i, 7.1) * (palette.length - 1))]
    const alpha = 0.38 + hash(i, 8.1) * 0.34

    const q00 = facePoint(A, B, D, ICON_INSET, ICON_INSET)
    const q10 = facePoint(A, B, D, 1 - ICON_INSET, ICON_INSET)
    const q01 = facePoint(A, B, D, ICON_INSET, 1 - ICON_INSET)
    const a = (q10[0] - q00[0]) / ICON_SIZE
    const b = (q10[1] - q00[1]) / ICON_SIZE
    const c = (q01[0] - q00[0]) / ICON_SIZE
    const d = (q01[1] - q00[1]) / ICON_SIZE
    const center = facePoint(A, B, D, 0.5, 0.5)

    cubes.push({
      item,
      index: i,
      key: (item && (item.path || item.lnkPath)) || i,
      gx: cell.gx,
      gy: cell.gy,
      gz: cell.gz,
      depth: cell.gx + cell.gy + cell.gz * 0.5,
      size: [r3(sx), r3(sy), r3(sz)],
      topPath: pathOf([A, B, C, D]),
      leftPath: pathOf([D, C, C0, D0]),
      rightPath: pathOf([B, C, C0, B0]),
      // 第二层 box：可见棱线 + 淡背面棱，复现原作 noFill() 线框套实心 box 的效果
      wirePath: pathOf([A, B, C, D]) + ' ' +
        pathOf([B, B0, C0, D0], false) + ' ' +
        pathOf([C, C0], false),
      backPath: pathOf([A, A0], false) + ' ' +
        pathOf([A0, B0], false) + ' ' +
        pathOf([A0, D0], false),
      iconPlate: pathOf([
        facePoint(A, B, D, PLATE_INSET, PLATE_INSET),
        facePoint(A, B, D, 1 - PLATE_INSET, PLATE_INSET),
        facePoint(A, B, D, 1 - PLATE_INSET, 1 - PLATE_INSET),
        facePoint(A, B, D, PLATE_INSET, 1 - PLATE_INSET)
      ]),
      iconMatrix: `matrix(${r5(a)} ${r5(b)} ${r5(c)} ${r5(d)} ${r3(q00[0])} ${r3(q00[1])})`,
      colors: {
        top: rgba(fillHex, alpha, 1),
        left: rgba(fillHex, alpha, 0.76),
        right: rgba(fillHex, alpha, 0.58),
        edge: rgba(edgeHex, 0.78),
        wire: rgba(wireHex, 0.92),
        back: rgba(wireHex, 0.22)
      },
      cx: r3(center[0]),
      cy: r3(center[1]),
      phase: r3(hash(i, 21.1) * Math.PI * 2),
      breath: r3(0.035 + hash(i, 22.1) * 0.05),
      floatPx: r3(2 + hash(i, 23.1) * 3.4)
    })
  }

  // 画家算法：远 → 近；同深度先画低的，让悬浮在上层的方块盖在前面
  cubes.sort((p, q) => (p.depth - q.depth) || (p.gz - q.gz) || (p.gx - q.gx))

  return {
    view: { w: W, h: H },
    space: { gn, gh, unit: r3(U), ht: HT, ch: CH },
    palette,
    gridLines,
    cubes,
    hiddenCount: Math.max(0, list.length - count)
  }
}
