/**
 * 同心玻璃（Orb Glass）布局几何 —— 纯函数，不碰 DOM / Vue，便于单测与截图预览。
 *
 * 视觉参照 CodePen「DepthFold · Orb glass」(https://codepen.io/Kan3an/pen/YPpyVWd)：
 * 原作卡片右上角有 5 层 `.ux-circle`，它们都锚在 `top:0; right:0`，只是宽高
 * 170→50、top/right 8→30 各自不同，因此是「右上角对齐的偏心扇形弧」，
 * 不是同心圆。本布局按用户要求把**所有层级改成严格同心**（共享 cx / cy），
 * 半径等比例递减、Z 深度逐层升高，应用图标沿各层圆周分布。
 *
 * 原作 hover 动画（保留并迁移到组件 CSS）：
 *   - `.ux-card` 整卡 `rotate3d(1,1,0,28deg)` 3D 倾斜
 *   - 5 层圆 `translateZ(20/40/60/80/100px)` → hover 依次抬到 60/80/100/120px，
 *     并带 0.05/0.1/0.15/0.2s 递增 delay
 *   - 圆形按钮 hover 抬起 `translateZ(50px)`、底色变深、图标变白，同样错峰 delay
 * 本实现不依赖 `preserve-3d`（Electron 透明窗口下不稳），用 scale / 阴影 / 位移
 * 模拟层叠深度，但保留「依次浮起」的节奏。
 */

export const MAX_ORB_TILES = 48 // 与晶格 / 蜂窝 / 等距一致的上限，超出计入 hiddenCount
export const ORB_RING_COUNT = 5 // 与原作一致：5 层玻璃圆，恒为严格同心

// 参考画框：整张玻璃卡片按这个比例等比缩放后再居中。
// 这张面板是「整体式」构图（左侧信息区 + 右侧同心圆组），不是随画框铺开的阵列，
// 所以必须封顶——否则 2560×1440 下卡片铺满全屏、外圈直径近千像素，
// 而图标只有 60px，视觉上就是「玻璃盘巨大、按钮像芝麻」。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790
// 大屏最多放大到参考尺寸的 1.2 倍：够看清，又不会把壁纸全遮住
const MAX_CARD_SCALE = 1.2

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 10) / 10

// 确定性散列：让每圈起始角错开，避免径向对齐成「辐条」，且刷新不跳变
function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * @param {Array}  appList 桌面快捷方式 [{ name, path, icon, ... }]
 * @param {number} w       画框宽（px，全屏可用区的实测宽度）
 * @param {number} h       画框高（px）
 */
export function buildOrbGeometry(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_ORB_TILES)

  // 卡片：按参考画框的宽高比等比展开并居中，放大倍数封顶在 MAX_CARD_SCALE，
  // 小画框（含 GIF 预览 / 窗口还原）按比例收缩，永不溢出。
  const scale = clamp(
    Math.min(view.w / SIZE_REF_W, view.h / SIZE_REF_H),
    0.58,
    MAX_CARD_SCALE
  )
  // 0.96 是给卡片阴影留的呼吸边（参考画框下即原来的 2% pad，与旧版逐像素一致）
  const cardW = round(SIZE_REF_W * scale * 0.96)
  const cardH = round(SIZE_REF_H * scale * 0.96)
  const card = {
    x: round((view.w - cardW) / 2),
    y: round((view.h - cardH) / 2),
    w: cardW,
    h: cardH,
    radius: round(clamp(Math.min(cardW, cardH) * 0.145, 22, 62 * scale))
  }

  // 同心圆组：贴卡片右侧、垂直略偏上（保留原作「右上角一组层叠玻璃圆」的构图），
  // 但整组必须完整落在卡片内 —— 这与原作被裁成扇形弧不同，是「同心圆」的必然结果。
  // 0.385h + 圆心 0.46h：上方留约 0.075h、下方留约 0.155h，放大后的外圈按钮
  // 不会被卡片 overflow:hidden 裁掉，也不会压到底部信息条（bottom 5%）。
  // 注意：cx / cy 是**卡片局部坐标**（不含 card.x / card.y）——组件把圆组与图标
  // 都绝对定位在 .orb-card 内部，卡片居中后 card.x 不再等于 0，若这里混入画框
  // 坐标会让整组同心圆整体偏移到卡片外面。
  const R = Math.min(card.w * 0.32, card.h * 0.385)
  const cx = card.w - R - card.w * 0.035
  const cy = card.h * 0.46
  const center = { cx: round(cx), cy: round(cy), r: round(R) }

  // 5 层严格同心：半径由外到内线性递减，Z / 不透明度 / hover delay 逐层递增。
  // 递减系数 0.72 → 相邻层半径差 0.18R；图标最终尺寸会再按实测最小中心距收缩，
  // 见下面的 place() 迭代。expand 是 hover 时的外扩系数，外层扩得更多。
  const rings = []
  for (let i = 0; i < ORB_RING_COUNT; i++) {
    const t = i / (ORB_RING_COUNT - 1) // 0=最外, 1=最内
    const r = R * (1 - 0.72 * t)
    rings.push({
      key: 'ring-' + i,
      index: i,
      r: round(r),
      z: 20 + i * 20,
      // 卡片已调成半透明，圆环同步加深，否则叠在透出的壁纸上会糊成一片
      alpha: round((0.16 + i * 0.075) * 1000) / 1000,
      blur: round(6 - i * 0.7),
      delay: round(i * 0.05),
      expand: round((1 + (ORB_RING_COUNT - i) * 0.014) * 1000) / 1000
    })
  }

  // 图标直径按应用数量自适应：应用少时只占外圈、完全没有层间冲突，可以给到很大；
  // 应用多时分摊到 5 层，逐级收缩但仍明显大于早期的 24–40px。
  const sizeRatio = n <= 6 ? 0.24 : n <= 12 ? 0.22 : n <= 20 ? 0.2 : n <= 32 ? 0.185 : 0.17
  // 下限同样跟随 scale：小画框若硬保 48px，会超过「相邻层半径差 0.18R」而压叠。
  const minSize = clamp(R * 0.14, 28 * scale, 46 * scale)
  // 图标与面板同倍率缩放（参考画框下即原值），不再单独按 refR 封顶，
  // 否则面板放大、图标不动，就会出现「大玻璃盘 + 芝麻按钮」的比例失衡。
  let iconSize = round(clamp(R * sizeRatio, minSize, 84 * scale))

  // 按给定图标尺寸生成同心圆上的按钮。抽成函数是为了下面能按实测最小中心距
  // 迭代收缩尺寸，保证「尽可能大」且「绝不重叠」。
  function place(size) {
    // 每圈容量按「同圈相邻按钮的弦长 ≥ size * 1.42」估算，避免同圈挤在一起。
    const caps = rings.map((ring) =>
      clamp(Math.floor((2 * Math.PI * ring.r) / (size * 1.42)), 2, 18)
    )

    // 分配：应用少时只占最外圈（干净的一圈「卫星」）；多时按各圈周长容量
    // 比例分摊到全部 5 层，让层级真正体现在分布上。余数按剩余容量补齐，
    // 不允许任何一圈超容量（超了同圈就会挤在一起）。
    const counts = new Array(ORB_RING_COUNT).fill(0)
    if (n > 0 && n <= 12) {
      let rest = n
      for (let i = 0; i < ORB_RING_COUNT && rest > 0; i++) {
        const c = Math.min(caps[i], rest)
        counts[i] = c
        rest -= c
      }
    } else if (n > 12) {
      const totalCap = caps.reduce((a, b) => a + b, 0)
      for (let i = 0; i < ORB_RING_COUNT; i++) {
        counts[i] = Math.min(caps[i], Math.floor((n * caps[i]) / totalCap))
      }
      let rest = n - counts.reduce((a, b) => a + b, 0)
      for (let pass = 0; pass < 3 && rest > 0; pass++) {
        for (let i = 0; i < ORB_RING_COUNT && rest > 0; i++) {
          const add = Math.min(rest, caps[i] - counts[i])
          counts[i] += add
          rest -= add
        }
      }
    }

    const out = []
    let cursor = 0
    for (let i = 0; i < ORB_RING_COUNT && cursor < n; i++) {
      const ring = rings[i]
      const m = Math.min(counts[i], n - cursor)
      if (m <= 0) continue
      const step = (Math.PI * 2) / m
      const base = -Math.PI / 2 + i * 0.18 + hash(i, 7) * 0.12
      // 第一层直接用基准角（避免单个应用被角度搜索转到圆底部）；后续层在
      // 半个角步内试若干起始角，选「与已放置按钮最小中心距」最大的一个，
      // 让相邻两圈按钮错开而不是径向贴脸 / 连成辐条。
      const tries = out.length ? 12 : 1
      let best = null
      let bestGap = -1
      for (let k = 0; k < tries; k++) {
        const start = base + (tries > 1 ? (k / tries - 0.5) * step : 0)
        const pts = []
        for (let j = 0; j < m; j++) {
          const ang = start + j * step
          pts.push({ x: cx + Math.cos(ang) * ring.r, y: cy + Math.sin(ang) * ring.r, ang })
        }
        let gap = Infinity
        for (const p of pts) {
          for (const q of out) {
            const d = Math.sqrt((p.x - q.x) ** 2 + (p.y - q.y) ** 2)
            if (d < gap) gap = d
          }
        }
        if (gap > bestGap) { bestGap = gap; best = pts }
      }
      for (let j = 0; j < m; j++) {
        const p = best[j]
        out.push({
          key: 'r' + i + 'n' + j,
          appIndex: cursor + j,
          ringIndex: i,
          x: round(p.x),
          y: round(p.y),
          size,
          angle: round(p.ang * 1000) / 1000,
          delay: round(i * 0.05 + j * 0.018)
        })
      }
      cursor += m
    }
    return out
  }

  function minGap(nodes) {
    let g = Infinity
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const d = Math.sqrt((nodes[i].x - nodes[j].x) ** 2 + (nodes[i].y - nodes[j].y) ** 2)
        if (d < g) g = d
      }
    }
    return g
  }

  // 若实测最小中心距小于按钮直径（会贴脸重叠），按 0.94 逐档收缩再重排，
  // 最多 6 轮；收缩后每圈容量变大、重排也让角度错开有更多余地。
  let nodes = place(iconSize)
  for (let iter = 0; iter < 6; iter++) {
    const gap = minGap(nodes)
    if (gap === Infinity || gap >= iconSize * 1.06) break
    const next = round(Math.max(minSize, iconSize * 0.94))
    if (next >= iconSize) break
    iconSize = next
    nodes = place(iconSize)
  }

  // 左侧信息区（标题 / 说明），宽度让开同心圆组。同样用卡片局部坐标。
  const info = {
    x: round(card.w * 0.055),
    y: round(card.h * 0.3),
    w: round(Math.max(120, cx - R - card.w * 0.1))
  }

  // 隐藏数 = 超出 48 上限的部分 + 因容量不足本次未排下的部分
  const hiddenCount = Math.max(0, list.length - nodes.length)

  return {
    view,
    card,
    center,
    rings,
    nodes,
    info,
    iconSize,
    hiddenCount,
    total: nodes.length,
    // 配色常量集中在这里，组件与预览脚本共用，避免两处漂移
    palette: {
      gradient: 'linear-gradient(135deg, #00ffd6 0%, #08e260 100%)',
      orbit: 'rgba(0, 249, 203, 0.22)',
      title: '#00894d',
      body: 'rgba(0, 137, 78, 0.82)',
      cta: '#00c37b',
      fill: '#00894d'
    }
  }
}
