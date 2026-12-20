/**
 * 球面蜂窝布局（honeycomb）几何
 *
 * 视觉参考：CodePen「Watch Apps · Reactive CSS」by Maseone (Paul)
 * https://codepen.io/Maseone/pen/01a17e27-5d00-70df-9b4b-fd7582fe5a22
 * 原作是 Apple Watch 的应用网格：每 7 个图标为一组，先一行 3 个、再一行 4 个
 * （错开半格），整片按到屏幕中心的椭圆距离做球面缩放并往中心收拢；
 * 拖动 / 转动表冠改变平移量，图标随之重新计算大小与位置。
 *
 * 这里把它的排布与缩放抽成纯函数，用画布实测尺寸自适应：
 *  - 不画表壳 / 黑底屏幕：应用图标直接浮在壁纸上（与 circuit / lattice 一致）；
 *  - 不引入 Reactive CSS 运行时：平移后由组件用一条 rAF 直接写 DOM，
 *    不触发 Vue 每帧 patch，也不会和壁纸抢 WebGL 上下文；
 *  - 圆形底座用真实应用图标，色相按序号错开，避免相邻两个应用同色。
 *
 * 坐标全部相对画框中心（px），组件把 DOM 绝对定位到 50%/50% 后写 transform。
 */

export const MAX_APPS = 48

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const r3 = (v) => Math.round(v * 1000) / 1000

/** 把平移量夹回可浏览范围，保证第一行到最后一行都能滚到中心。
 *  返回 { x, y }，与组件内部的平移状态字段一致。 */
export function clampPan(geom, panX, panY) {
  const g = geom && geom.grid
  if (!g) return { x: 0, y: 0 }
  return {
    x: clamp(Number(panX) || 0, -g.panXLimit, g.panXLimit),
    y: clamp(Number(panY) || 0, geom.panLimit.min, geom.panLimit.max)
  }
}

/**
 * @param {Array}  items  应用列表 { name, icon, path, ... }
 * @param {number} w      画框实测宽度
 * @param {number} h      画框实测高度
 * @param {Object} opts   { panX, panY, focusRow }
 * @returns {{ view, grid, nodes, hiddenCount, panLimit }}
 */
export function buildHoneycombGeometry(items, w, h, opts) {
  const W = Math.max(240, Number(w) || 900)
  const H = Math.max(200, Number(h) || 620)
  const o = opts || {}
  const all = Array.isArray(items) ? items : []
  const list = all.slice(0, MAX_APPS)
  const hiddenCount = Math.max(0, all.length - list.length)
  const n = list.length

  // 参考比例：横向间距 : 行距 : 圆直径 = 78 : 68 : 62
  // 画框通常比手表屏幕宽得多，所以只在一块居中的「虚拟屏」里算尺寸，
  // 再留出两侧壁纸；宽高比变化时由滑块自己决定松紧。
  const stageW = Math.min(W * 0.78, 760)
  const stageH = H * 0.88
  const unit = clamp(Math.min(stageW / 4.6, stageH / 5.6), 40, 118)
  const gapX = unit
  const gapY = unit * 0.872
  const diameter = unit * 0.795
  const slide = gapX * 0.59 // 参考里缩小的图标向中心滑 46px（≈0.59 * 78）

  // 每 7 个应用两行：3 个一行 + 4 个一行
  const rows = Math.max(2, Math.ceil(n / 7) * 2)
  const rowY = (row) => (row - (rows - 1) / 2) * gapY
  // 默认把第 3 行放在中心（和参考 pen 一样），上面两行、下面若干行依次缩小；
  // 应用少时自动退化成「上面一行 + 中心一行」。仍可通过 opts.focusRow 指定。
  const focusRow = clamp(
    o.focusRow === undefined ? Math.min(2, rows - 1) : Number(o.focusRow) || 0,
    0, rows - 1
  )
  const basePanY = -rowY(focusRow)
  const panX = Number(o.panX) || 0
  const panY = (Number(o.panY) || 0) + basePanY

  // 椭圆半轴：横向按阵列自身跨度，纵向按画框高度，形成上下收缩更明显的球面感
  const rx = unit * 2.05
  const ry = Math.max(gapY * 2.1, H * 0.5 * 0.74)

  const panLimit = {
    min: (focusRow - (rows - 1)) * gapY,
    max: focusRow * gapY
  }
  const grid = {
    unit: r3(unit), gapX: r3(gapX), gapY: r3(gapY),
    diameter: r3(diameter), rows, focusRow,
    panXLimit: r3(gapX * 0.9), panY: r3(panY), panX: r3(panX)
  }

  const nodes = list.map((item, i) => {
    const j = i % 7
    const four = j >= 3 ? 1 : 0
    const row = 2 * Math.floor(i / 7) + four
    // 3 个那行居中原点两侧，4 个那行整体错开半格
    const bx = (j - 3 * four - 1 - four / 2) * gapX + panX
    const by = rowY(row) + panY

    // 球面缩放：中心最大（1.16×），到椭圆边缘迅速缩到 0
    const e = Math.hypot(bx / rx, by / ry)
    const t = e / 1.2
    const t4 = t * t * t * t
    const shrink = 1 - clamp(1 - t4, 0, 1)
    const focus = clamp(1 - e / 0.4, 0, 1)
    const scale = (1 - shrink) * (1 + 0.16 * focus)

    // 缩小的图标同时朝中心滑一段，避免小图标仍贴着画框边缘
    const k = -slide * shrink / (Math.hypot(bx, by) + 1)
    const x = bx + bx * k
    const y = by + by * k
    const opacity = clamp((scale - 0.03) / 0.25, 0, 1)

    // 色相错开：相邻序号差 47°，同一行的 4 个也差 47°，不会出现邻格同色
    const hue = (198 + i * 47 + row * 29) % 360
    const light = 56 + (i % 3) * 4
    return {
      key: (item && item.path) || ('app-' + i),
      index: i,
      row,
      col: j - 3 * four,
      item,
      x: r3(x),
      y: r3(y),
      e: r3(e),
      scale: r3(scale),
      opacity: r3(opacity),
      diameter: r3(diameter),
      active: scale > 0.08,
      z: Math.round(scale * 1000),
      delay: Math.round(Math.min(e, 1.2) * 180 + row * 26),
      hue,
      colorTop: `hsl(${hue}, 82%, ${light + 16}%)`,
      colorBottom: `hsl(${hue}, 66%, ${light - 8}%)`
    }
  })

  return {
    view: { w: W, h: H },
    grid,
    nodes,
    hiddenCount,
    panLimit
  }
}
