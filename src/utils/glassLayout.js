/**
 * 液态玻璃面板（glass）布局的几何纯函数。
 *
 * 只算数值，不碰 three.js / DOM，方便单测。世界单位约定：大面板宽度固定
 * BOARD_W = 10，组件用 FOV + camera.z 把这块板子放进居中的画框里；一个应用 =
 * 贴在玻璃板上的一枚独立液态玻璃片（tile），图标与名称由组件合成 CanvasTexture。
 *
 * 视觉参照 jeantimex/glass-effect-webgpu：中心几乎全透，质感全部集中在「厚
 * bezel 边框」的 Snell 折射、色散与方向性高光上，所以主板只做一圈很淡的边框，
 * 每个 tile 才是完整的玻璃片。tint 因此压到接近中性白（原作 glassBgOpacity=0），
 * shader 里也只占 14% 的混合权重，只留极淡冷暖倾向，避免 48 片玻璃互相抢色。
 */
export const MAX_TILES = 48
export const BOARD_W = 10
export const FOV = 38
// 画框已铺满全屏，但液态玻璃是「整体式」布局：卡片像素大小 / 板子形态保持不变。
// 用固定参考画框算全部几何与相机基准 z，再按真实画框宽度等比拉远相机，
// 使投影到屏幕的像素大小恒定（= 参考画框下的大小），板子居中于全屏。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790
// 固定倾角：绕 X 微微后仰、绕 Y 侧转，Z 给一点点歪斜，避免画面太端正
export const TILT = { x: -0.145, y: -0.205, z: -0.018 }
export const PANEL_TINT = [0.90, 0.94, 1.00]

// 每张玻璃片的极淡冷暖 tint（线性 RGB，0..1），按序号确定性分配
export const GLASS_TINTS = [
  [0.94, 0.96, 1.00],
  [0.98, 0.95, 1.00],
  [0.93, 0.99, 0.98],
  [1.00, 0.97, 0.93],
  [0.95, 0.97, 1.00],
  [0.99, 0.95, 0.99]
]

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

/** 确定性 hash：同样的输入永远得到同样的相位 / 配色，避免每次重排都闪一下 */
function hash(i, seed) {
  const x = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * @param {Array} items 桌面快捷方式列表（{ name, path, icon, ... }）
 * @param {number} w 画框实测宽度（px）
 * @param {number} h 画框实测高度（px）
 */
export function buildGlassLayout(items, w, h) {
  const W = clamp(Number(w) || 1100, 240, 4096)
  const H = clamp(Number(h) || 740, 180, 4096)
  // 板子形态与 tile 世界尺寸用固定参考画框，保证大小/排布不随全屏画框变化
  const aspect = SIZE_REF_W / SIZE_REF_H
  const list = Array.isArray(items) ? items : []
  const shown = list.slice(0, MAX_TILES)
  const n = shown.length
  const hiddenCount = Math.max(0, list.length - n)

  // 板子形状跟随画框比例，但略收一点：倾斜后近侧边缘会被透视放大
  const boardW = BOARD_W
  const boardH = clamp(boardW / aspect * 0.94, 3.6, 9.2)

  const cols = clamp(Math.ceil(Math.sqrt(n * boardW / boardH)), 1, 8)
  const rows = clamp(Math.ceil(n / cols) || 1, 1, 8)
  const padX = boardW * 0.055
  const padY = boardH * 0.082
  const cellW = (boardW - padX * 2) / cols
  const cellH = (boardH - padY * 2) / rows

  // 卡片略竖（图标在上、名称在下），尺寸同时受行列格约束，不会被拉变形
  const tileRatio = 1.16
  const tileW = Math.min(cellW * 0.84, (cellH * 0.84) / tileRatio, 2.3)
  const tileH = tileW * tileRatio
  const x0 = -boardW / 2 + padX + cellW / 2
  const y0 = boardH / 2 - padY - cellH / 2

  const tiles = shown.map((item, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    return {
      index: i,
      key: String((item && item.path) || i),
      item,
      col,
      row,
      x: x0 + col * cellW,
      y: y0 - row * cellH,
      z: 0.055,
      w: tileW,
      h: tileH,
      phase: hash(i, 1.7) * Math.PI * 2,
      // 呼吸浮动用世界单位：BOARD_W=10，0.01 相当于板宽的千分之一
      float: 0.010 + hash(i, 2.3) * 0.016,
      breath: 0.006 + hash(i, 3.1) * 0.010,
      tint: GLASS_TINTS[Math.floor(hash(i, 4.1) * GLASS_TINTS.length) % GLASS_TINTS.length]
    }
  })

  // 相机距离：先用参考画框算基准 z_ref（此时投影像素 = 参考画框下的大小），
  // 再按真实画框高度 / 参考高度等比拉远。投影像素 ∝ tileW × focal / z，
  // 而 focal = H/(2·tan(fov/2))，故让 z ∝ H 即可使像素大小恒定、板子居中于全屏。
  const halfTan = Math.tan(FOV * Math.PI / 360)
  const zByH = boardH * 1.34 / (2 * halfTan)
  const zByW = boardW * 1.26 / (2 * halfTan * aspect)
  const zRef = Math.max(zByH, zByW, 8) * 1.08
  const z = zRef * (H / SIZE_REF_H)

  return {
    view: { w: W, h: H },
    board: { w: boardW, h: boardH, radius: 0.055 },
    tiles,
    hiddenCount,
    cols,
    rows,
    camera: { fov: FOV, z, tilt: { ...TILT } },
    tint: PANEL_TINT.slice()
  }
}
