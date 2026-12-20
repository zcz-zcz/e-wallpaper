/**
 * Spheres 布局几何 + 轻量物理 —— 纯函数，不碰 DOM / Vue / WebGL，便于单测与截图预览。
 *
 * 视觉参照 CodePen soju22/MWyorNd「Spheres」：
 * 中心一颗大球（静态受体），周围散布大小与颜色各异的小球；每个小球受一个「朝向目标的
 * 自定义引力 + 阻尼」驱动向鼠标聚拢，同时彼此排斥、被中心球顶开、被软边界收回。
 * 原作用 three.js + cannon.js 跑 3D 物理；这里为满足壁纸/多布局性能约束，改成
 * 纯 JS 数值积分 + 手写透视投影，组件只把结果直写 DOM transform（无 WebGL 上下文）。
 *
 * 关键约束：
 * - 全部按 dt（秒）推进，30fps 与任意帧率下运动一致；组件会 clamp dt。
 * - 初始状态用确定性散列生成，刷新 / 切走再切回不跳变。
 * - 渲染节点数组每帧复用同一批 key，Vue 只建一次 DOM，rAF 内只改 style。
 */

export const MAX_SPHERE_TILES = 48

// 画框已铺满全屏，但小球半径（= 图标大小）用固定参考画框锁定，散布范围仍用真实画框。
const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100

// 确定性散列：同一 index 每次得到同一 [0,1)，避免刷新跳变
function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

// 三色插值（模仿原作 chroma.scale([white, #c5777c, #437b7f])）
const STOPS = [
  [232, 240, 248],
  [197, 119, 124],
  [67, 123, 127]
]
function colorAt(t) {
  const u = clamp(t, 0, 1) * 2
  const i = u < 1 ? 0 : 1
  const f = u - i
  const a = STOPS[i]
  const b = STOPS[i + 1]
  const c = (k) => Math.round(a[k] + (b[k] - a[k]) * f)
  return `rgb(${c(0)},${c(1)},${c(2)})`
}

/**
 * 创建初始物理状态。
 * @param {Array}  appList 应用数组
 * @param {number} w       画框宽（px）
 * @param {number} h       画框高（px）
 */
export function createSpheresState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_SPHERE_TILES)

  const cx = view.w / 2
  const cy = view.h / 2
  const short = Math.min(view.w, view.h)

  // 相机焦距（像素）：z=0 平面 1:1，前方放大、后方缩小
  const camZ = Math.max(320, short * 2.6)
  const spread = {
    x: view.w * 0.42,
    y: view.h * 0.4,
    z: short * 0.2
  }
  // 中心大球半径必须与 CSS 一致：deskSpheres.vue 的 .sphere-core 宽度 = clamp(画框宽*19%, 70, 180)
  // 物理核心 z=0 → scale=1，世界半径即屏幕半径；两者不一致会出现「物理上没碰到、视觉上压住图标」
  const coreVisualR = Math.max(70, Math.min(180, view.w * 0.19)) / 2
  const core = { x: 0, y: 0, z: 0, r: coreVisualR }

  // 球半径随数量自适应：应用少时球更大；用参考画框短边锁定大小，不随全屏放大
  const refShort = Math.min(SIZE_REF_W, SIZE_REF_H)
  const baseR = clamp(refShort * (0.078 - n * 0.0009), 6, 34)

  const nodes = []
  for (let i = 0; i < n; i++) {
    // 黄金角螺旋铺满一个椭球壳 + 确定性抖动，避免初始扎堆
    const y0 = 1 - (2 * (i + 0.5)) / Math.max(1, n)
    const rad = Math.sqrt(Math.max(0, 1 - y0 * y0))
    const theta = i * Math.PI * (3 - Math.sqrt(5)) + hash(i, 3) * 0.6
    const shell = 0.55 + hash(i, 11) * 0.45
    const r = baseR * (0.55 + hash(i, 5) * 0.85)

    // 初始位置 = 该球的 home 锚点：散布整个画框，不是都挤在中心
    const hx = Math.cos(theta) * rad * spread.x * shell
    const hy = y0 * spread.y * shell
    const hz = Math.sin(theta) * rad * spread.z * shell

    nodes.push({
      key: 'sphere-' + i,
      appIndex: i,
      // 当前位置
      x: hx,
      y: hy,
      z: hz,
      // home 锚点（无鼠标时回归这里，散布全框）
      hx, hy, hz,
      vx: 0, vy: 0, vz: 0,
      r,
      mass: r * r,                       // 大球更难被推动
      color: colorAt(hash(i, 17)),
      phase: hash(i, 23) * TAU,          // 自主漂浮的相位差
      wobble: 0.7 + hash(i, 29) * 0.6
    })
  }

  return {
    view,
    cx,
    cy,
    camZ,
    spread,
    core,
    nodes,
    total: n,
    hiddenCount: Math.max(0, list.length - nodes.length),
    time: 0,
    baseR
  }
}

/**
 * 单步物理推进（原地修改 state.nodes 的位置与速度）。
 * @param {object} state  createSpheresState 的返回值
 * @param {number} dt     时间步（秒，调用方已 clamp）
 * @param {object|null} target 目标点 {x,y,z}（画框中心为原点的世界坐标）；null 时自主漂浮
 */
export function stepSpheres(state, dt, target) {
  if (!state || !state.nodes.length || dt <= 0) return
  const d = Math.min(0.05, dt)
  state.time += d

  const nodes = state.nodes
  const { spread, core, time } = state

  // 无鼠标时：每颗球回归自己的 home 锚点（散布全框），只叠一点低频游走；
  // 有鼠标时：目标向鼠标位置偏移 blend 比例（默认 0.55，保留 home 差异避免堆成一点）。
  const MOUSE_BLEND = 0.55
  const roamX = Math.cos(time * 0.38) * spread.x * 0.06
  const roamY = Math.sin(time * 0.51) * spread.y * 0.06

  const HOME_PULL = 3.4      // 回归 home 的刚度
  const DRAG = 3.6           // 阻尼（过阻尼，聚拢不震荡）
  const WOBBLE = 10          // 自主漂浮幅度
  const REPEL = 95           // 球间排斥刚度（线性惩罚，够硬才不堆一起）
  const CORE_PUSH = 30       // 中心大球顶开强度

  // 1) 目标点 = home + 游走；有鼠标时按 blend 混向鼠标
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    let tx = n.hx + roamX
    let ty = n.hy + roamY
    let tz = n.hz
    if (target) {
      tx = tx * (1 - MOUSE_BLEND) + target.x * MOUSE_BLEND
      ty = ty * (1 - MOUSE_BLEND) + target.y * MOUSE_BLEND
      tz = tz * (1 - MOUSE_BLEND) + target.z * MOUSE_BLEND
    }

    const dx = tx - n.x
    const dy = ty - n.y
    const dz = tz - n.z

    let ax = dx * HOME_PULL - n.vx * DRAG
    let ay = dy * HOME_PULL - n.vy * DRAG
    let az = dz * HOME_PULL - n.vz * DRAG

    // 每颗球叠加低频正弦漂移，保持「活着」的呼吸感
    ax += Math.sin(time * n.wobble + n.phase) * WOBBLE
    ay += Math.cos(time * n.wobble * 0.83 + n.phase) * WOBBLE
    az += Math.sin(time * n.wobble * 1.17 + n.phase * 0.5) * WOBBLE * 0.6

    // 中心大球：进入其半径 + 自身半径就沿法线顶开
    const cr = core.r + n.r
    const cd2 = n.x * n.x + n.y * n.y + n.z * n.z
    if (cd2 < cr * cr) {
      const cd = Math.sqrt(cd2) || 0.001
      const push = (cr - cd) * CORE_PUSH
      ax += (n.x / cd) * push
      ay += (n.y / cd) * push
      az += (n.z / cd) * push
    }

    // 软边界：越界越远拉回越强
    if (n.x > spread.x) ax -= (n.x - spread.x) * 12
    if (n.x < -spread.x) ax += (-spread.x - n.x) * 12
    if (n.y > spread.y) ay -= (n.y - spread.y) * 12
    if (n.y < -spread.y) ay += (-spread.y - n.y) * 12
    if (n.z > spread.z) az -= (n.z - spread.z) * 12
    if (n.z < -spread.z) az += (-spread.z - n.z) * 12

    n.vx += ax * d
    n.vy += ay * d
    n.vz += az * d
  }

  // 2) 球间排斥：只处理距离足够近的对，避免全挤到光标一点
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dz = b.z - a.z
      const minD = (a.r + b.r) * 1.15
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 >= minD * minD || d2 < 1e-6) continue
      const dist = Math.sqrt(d2)
      const f = (minD - dist) * REPEL
      const ux = dx / dist, uy = dy / dist, uz = dz / dist
      a.vx -= ux * f * d; a.vy -= uy * f * d; a.vz -= uz * f * d
      b.vx += ux * f * d; b.vy += uy * f * d; b.vz += uz * f * d
    }
  }

  // 3) 积分位置
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    n.x += n.vx * d
    n.y += n.vy * d
    n.z += n.vz * d
  }

  // 4) 屏幕空间分离（关键）：3D 排斥无法保证「投影后不重叠」——
  //    两颗 z 不同的球在世界里离得够远，投影到屏幕却可能压在同一点，图标就看不见了。
  //    积分后按投影半径做位置修正，保证任意两球（含中心大球）在屏幕上互不遮挡。
  separateOnScreen(state)
}

/**
 * 屏幕空间圆分离：在积分之后按透视投影后的半径推开重叠的球。
 * 只改 x/y（z 决定 scale 与前后关系，保持不变），多轮 Jacobi 迭代到基本不重叠。
 */
function separateOnScreen(state) {
  const nodes = state.nodes
  const total = nodes.length
  if (total < 2) return
  const { camZ, spread, core } = state
  const PAD = 1.06            // 屏幕圆间距系数（>1 留一点缝隙给图标）
  const ITER = 3
  const STIFF = 0.85          // 每轮修正比例，避免过冲抖动

  const sx = new Array(total)
  const sy = new Array(total)
  const sr = new Array(total)
  const sc = new Array(total)
  const sync = (i) => {
    const b = nodes[i]
    const z = clamp(b.z, -camZ * 0.7, camZ * 0.45)
    const s = camZ / (camZ - z)
    sc[i] = s
    sx[i] = b.x * s
    sy[i] = b.y * s
    sr[i] = b.r * s
  }
  for (let i = 0; i < total; i++) sync(i)

  for (let it = 0; it < ITER; it++) {
    // 球 vs 球
    for (let i = 0; i < total; i++) {
      for (let j = i + 1; j < total; j++) {
        let dx = sx[j] - sx[i]
        let dy = sy[j] - sy[i]
        const minD = (sr[i] + sr[j]) * PAD
        let dist = Math.sqrt(dx * dx + dy * dy)
        if (dist >= minD) continue
        if (dist < 0.001) { dx = 1; dy = 0; dist = 1 }
        const push = (minD - dist) * 0.5 * STIFF
        const ux = dx / dist, uy = dy / dist
        const ai = nodes[i], bj = nodes[j]
        ai.x -= (ux * push) / sc[i]
        ai.y -= (uy * push) / sc[i]
        bj.x += (ux * push) / sc[j]
        bj.y += (uy * push) / sc[j]
        // 同步缓存（Gauss-Seidel，收敛更快）
        sx[i] = ai.x * sc[i]; sy[i] = ai.y * sc[i]
        sx[j] = bj.x * sc[j]; sy[j] = bj.y * sc[j]
      }
    }
    // 球 vs 中心大球（屏幕圆心 = 世界原点，半径 core.r 无需缩放）
    for (let i = 0; i < total; i++) {
      const minD = sr[i] + core.r * PAD
      let dx = sx[i], dy = sy[i]
      let dist = Math.sqrt(dx * dx + dy * dy)
      if (dist >= minD) continue
      if (dist < 0.001) { dx = 1; dy = 0; dist = 1 }
      const push = (minD - dist) * STIFF
      nodes[i].x += (dx / dist) * push / sc[i]
      nodes[i].y += (dy / dist) * push / sc[i]
      sx[i] = nodes[i].x * sc[i]; sy[i] = nodes[i].y * sc[i]
    }
  }

  // 分离可能把球推出软边界，做一次硬性回收，避免飞出画框
  const limX = spread.x * 1.08
  const limY = spread.y * 1.08
  for (let i = 0; i < total; i++) {
    nodes[i].x = clamp(nodes[i].x, -limX, limX)
    nodes[i].y = clamp(nodes[i].y, -limY, limY)
  }
}

/**
 * 把 3D 状态投影成可直接写 DOM 的屏幕节点（不修改 state）。
 * @returns {Array<{key,appIndex,x,y,size,scale,depth,opacity,zIndex,color}>}
 */
export function projectSpheres(state) {
  if (!state) return []
  const { nodes, cx, cy, camZ, spread } = state
  const out = new Array(nodes.length)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    // 防止球跑到相机后面导致投影翻转
    const z = clamp(n.z, -camZ * 0.7, camZ * 0.45)
    const scale = camZ / (camZ - z)
      // 归一化深度（相对 spread.z）决定远近观感，避免 z/camZ 太小导致透明度区间过窄
      const depthRatio = clamp(n.z / (spread.z || 1), -1, 1)
      out[i] = {
        key: n.key,
        appIndex: n.appIndex,
        x: round(cx + n.x * scale),
        y: round(cy + n.y * scale),
        size: round(n.r * 2 * scale),
        scale: round(scale),
        // 深度：越靠前 opacity/zIndex 越高
        depth: round(n.z),
        opacity: round(clamp(0.68 + depthRatio * 0.3, 0.42, 1)),
        zIndex: Math.round(100 + scale * 100),
        color: n.color
      }
  }
  return out
}

// 给组件 / 预览展示的配色常量（中心大球、地面光晕等）
export const SPHERE_PALETTE = {
  core: 'radial-gradient(circle at 34% 28%, #ffffff 0%, #eef3f9 34%, #b9c6d6 72%, #7d8ea3 100%)',
  coreGlow: 'rgba(140, 180, 220, 0.28)',
  title: '#eaf1ff',
  body: 'rgba(224, 236, 255, 0.78)',
  accent: '#c5777c'
}
