/**
 * FlyCubes 布局几何 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 CodePen NiklasKnaack/rNgYdZO「Flying Cubes with backface culling
 * and dynamic light」的彩色立体感与动态光照，但按反馈把「方块」改为「圆球」：
 * canvas 用径向渐变（偏离中心的高光 → 边缘暗）模拟球体，高光方向由光向量决定。
 *
 * 运动模型（2026-11-22 由「隧道飞行」改为「椭圆轨道环绕漂浮」）：
 * - 每个应用 = 一个主球，图标浮在其投影中心（DOM 承载，尺寸锁参考画框）。
 * - 另加一批不带图标的装饰球做背景层次。
 * - 球在画框内的屏幕安全区沿各自椭圆轨道缓慢环绕，z 只做轻微呼吸（明暗/远近层次），
 *   不朝相机飞行穿屏回卷 —— 落点恒在视野内，不会飞出屏幕。
 * - 光源默认在相机方向，鼠标移动可轻微改变光向量（保留 dynamic light 交互）。
 *
 * 约束：
 * - 轨道落点按真实画框的屏幕像素算并留 margin，球 / 图标基础尺寸锁参考画框
 *   （真实全屏 scale=1，预览小画框等比缩小）。
 * - 稳定散列决定轨道 / 颜色 / 自转速度，切走再切回不跳变。
 * - 时间按 dt（秒）推进；组件 30fps 调用并 clamp dt。
 */

export const MAX_FLY_CUBES = 48       // 带图标的主球上限（= 应用数）
const DECOR_CUBES = 44                // 装饰球数量（纯背景层次，无图标）

const SIZE_REF_W = 1280
const SIZE_REF_H = 790

const FOV = 620                       // 透视焦距
const ORBIT_DEPTH = 6400              // 深度归一化基准（用于雾化/层级）
const FOG_START = 0.34                // 深度雾化起点（超过后逐渐淡出）
const TAU = Math.PI * 2

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const round = (v) => Math.round(v * 100) / 100

function hash(a, b) {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

function strHash(s) {
  let h = 2166136261
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// 复刻原作 13 色的暖冷混合调色板
export const FLY_CUBE_PALETTE = [
  [252, 189, 65], [239, 79, 46], [9, 81, 150], [76, 131, 194],
  [231, 219, 203], [221, 188, 76], [200, 81, 33], [252, 92, 62],
  [164, 171, 177], [226, 162, 122], [79, 75, 53], [222, 141, 96],
  [255, 235, 207]
]

function makeCube(seedKey, i, view, scaleRef, isDecor) {
  const s = (strHash(seedKey) >>> 0) / 4294967295
  // 基础直径锁参考画框（装饰更小）；乘 scaleRef 适配小预览框
  // 主球直径范围收窄（84–116），避免远近球大小悬殊、图标显得忽大忽小
  const size = Math.round((isDecor ? 26 + hash(s, 4) * 34 : 84 + hash(s, 4) * 32) * scaleRef)
  // 屏幕安全区：落点中心离画框边缘至少 size + 余量，保证球/图标不飞出
  const margin = size + 18
  const maxRx = Math.max(16, view.w * 0.5 - margin)
  const maxRy = Math.max(16, view.h * 0.5 - margin)
  // 漂浮范围收窄：轨道半径占安全区的 20%–72%（原 30%–98%），球更聚拢、漂浮更收敛
  const orbitRx = maxRx * (0.2 + hash(s, 1) * 0.52)
  const orbitRy = maxRy * (0.2 + hash(s, 2) * 0.52)
  const orbitAngle = hash(s, 3) * TAU
  const orbitSpeed = (isDecor ? 0.018 : 0.03) + hash(s, 6) * (isDecor ? 0.025 : 0.045)
  const orbitDir = hash(s, 7) < 0.5 ? -1 : 1
  // z 呼吸：主球远近跨度收窄（320–1120）让球大小更均匀；恒为正，落点不会被放大出框
  const baseZ = (isDecor ? 900 : 320) + hash(s, 5) * (isDecor ? 2600 : 800)
  const zAmp = (isDecor ? 140 : 60) * scaleRef
  const zSpeed = 0.18 + hash(s, 8) * 0.3
  const color = FLY_CUBE_PALETTE[i % FLY_CUBE_PALETTE.length]
  return {
    key: (isDecor ? 'decor-' : 'app-') + i,
    appIndex: isDecor ? -1 : i,
    orbitRx,
    orbitRy,
    orbitAngle,
    orbitSpeed: orbitSpeed * orbitDir,
    baseZ,
    zAmp,
    zSpeed,
    zPhase: hash(s, 9) * TAU,
    x: 0,
    y: 0,
    z: baseZ,
    size,
    color,
    spin: hash(s, 10) * TAU,
    spinSpeed: (0.12 + hash(s, 12) * 0.22) * (hash(s, 13) < 0.5 ? -1 : 1),
    isDecor
  }
}

/**
 * 创建球体状态。
 * @param {Array} appList 应用数组
 * @param {number} w 画框宽（真实全屏可用区）
 * @param {number} h 画框高
 */
export function createFlyCubesState(appList, w, h) {
  const view = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
  const list = Array.isArray(appList) ? appList : []
  const n = Math.min(list.length, MAX_FLY_CUBES)
  const scaleRef = clamp(Math.min(view.w / SIZE_REF_W, view.h / SIZE_REF_H), 0.42, 1)

  const cubes = []
  for (let i = 0; i < n; i++) {
    const app = list[i] || {}
    cubes.push(makeCube(app.name || app.path || ('app-' + i), i, view, scaleRef, false))
  }
  for (let i = 0; i < DECOR_CUBES; i++) {
    cubes.push(makeCube('decor-' + i, i + 3, view, scaleRef, true))
  }

  return {
    view,
    scaleRef,
    fov: FOV * scaleRef,
    center: { x: view.w / 2, y: view.h / 2 },
    cubes,
    total: n,
    orbit: 0,                                  // 场景整体绕 Z 轴公转角度（叠加在各自轨道上）
    orbitSpeed: 0.02,                          // rad/s（极慢，增强环绕感）
    light: { x: 0.28, y: -0.45, z: -0.85 },    // 光向量（单位向量，随鼠标轻微变化）
    time: 0
  }
}

/** 推进时间：椭圆轨道环绕 + z 呼吸 + 自转（不再朝相机飞行，落点恒在视野内）。 */
export function stepFlyCubes(state, dt) {
  if (!state || dt <= 0) return
  const d = Math.min(0.05, dt)
  state.orbit = (state.orbit + state.orbitSpeed * d) % TAU
  state.time += d
  const cubes = state.cubes
  for (let i = 0; i < cubes.length; i++) {
    const c = cubes[i]
    c.orbitAngle = (c.orbitAngle + c.orbitSpeed * d) % TAU
    c.z = c.baseZ + Math.sin(state.time * c.zSpeed + c.zPhase) * c.zAmp
    c.spin = (c.spin + c.spinSpeed * d) % TAU
  }
}

/**
 * 球在当前帧的世界中心坐标 + 中心透视缩放。
 * 轨道落点是「屏幕像素」且有 margin，这里除以 sc 反算成世界坐标，
 * 投影回来正好落在 center + (orbitRx*cos, orbitRy*sin)，恒在安全区内。
 */
function orbitWorld(cube, state) {
  const a = cube.orbitAngle + state.orbit
  const sc = state.fov / Math.max(1, state.fov + cube.z)
  return {
    ox: (cube.orbitRx * Math.cos(a)) / sc,
    oy: (cube.orbitRy * Math.sin(a)) / sc,
    sc
  }
}

/**
 * 算一个球当前帧的投影视图（供 canvas 画）。
 * 返回 { cx, cy, radius, hx, hy, shade, alpha, depth, scale }。
 * - 球体没有背面剔除：用径向渐变（高光偏离中心 → 边缘暗）模拟立体感。
 * - 动态光照：高光点方向由光向量 (light.x, light.y) 决定，整体明暗由 -light.z 决定。
 * - 深度雾化：z 呼吸带来的远处淡出，壁纸透明底用 alpha 而非填黑。
 */
export function sphereView(cube, state) {
  const fov = state.fov
  const { ox, oy, sc } = orbitWorld(cube, state)
  const cx = ox * sc + state.center.x
  const cy = oy * sc + state.center.y
  const radius = Math.max(1, cube.size * 0.5 * sc)
  const light = state.light
  const lm = Math.hypot(light.x, light.y) || 1
  const hx = cx + (light.x / lm) * radius * 0.34
  const hy = cy + (light.y / lm) * radius * 0.34
  const shade = 0.6 + 0.4 * clamp(-light.z, 0, 1)
  const depth = clamp((cube.z + fov) / (ORBIT_DEPTH + fov), 0, 1)
  const fog = clamp((depth - FOG_START) / (1 - FOG_START), 0, 1)
  const alpha = clamp(1 - fog * 0.55, 0.35, 1)
  return { cx, cy, radius, hx, hy, shade, alpha, depth, scale: sc }
}

/**
 * 投影出 DOM 图标数据：位置 / 尺寸 / 层级按需变化，组件直写，不触发 Vue patch。
 * 图标尺寸锁参考画框（scaleRef 已含在 size 里），再乘透视 scale 并 clamp 到可读区间。
 */
export function projectFlyCubes(state) {
  if (!state) return []
  const out = []
  for (let i = 0; i < state.cubes.length; i++) {
    const c = state.cubes[i]
    if (c.appIndex < 0) continue
    const p = sphereView(c, state)
    // 图标统一尺寸：不再乘透视 scale（否则远球图标被压小、大小悬殊），
    // 全屏固定 52px、预览按 scaleRef 等比缩放，所有应用图标一样大
    const iconSize = Math.round(52 * state.scaleRef)
    out.push({
      key: c.key,
      appIndex: c.appIndex,
      x: round(p.cx),
      y: round(p.cy),
      size: iconSize,
      alpha: round(p.alpha),
      zIndex: Math.round(100 + (1 - p.depth) * 1000),
      depth: round(p.depth)
    })
  }
  return out
}
