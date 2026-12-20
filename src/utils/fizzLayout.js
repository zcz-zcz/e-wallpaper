/**
 * Fizzualizer 布局几何 —— 纯函数，不碰 DOM / Vue / Canvas。
 *
 * 视觉参照 GIF「Fizzualizer 2」：深色底上两排水平点阵，静止时整齐排列；
 * 一旦有声音，点会向上「嘶嘶」地迸出一团粒子云、横向散开，再落回原位重排。
 *
 * 布局映射：
 * - 每个应用是一个点（图标缩成圆形小点），按两排交错铺在画面中央；
 * - 音乐律动（getMusicPulse().level）决定抬升高度、发光强度与粒子发射率；
 * - 没有音乐时走一个 5 秒的演示循环（蓄势→迸发→回落→静止），
 *   这样预览 GIF 与未播放音乐时也能看到完整动效。
 *
 * 约束：dt 秒推进、组件 30fps 调用并 clamp dt；纯数值状态，渲染层只读不写。
 */

export const MAX_FIZZ_APPS = 48
export const MAX_FIZZ_PARTICLES = 320

const TAU = Math.PI * 2
const SIZE_REF_W = 1280
const SIZE_REF_H = 790
const INIT_DUR = 0.78          // 入场动画单节点时长（秒）
const INIT_STAGGER = 0.012     // 相邻节点入场的错峰延迟（秒）

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
function easeOutBack(t) {
  const c1 = 1.70158
  const c3 = c1 + 1
  const u = t - 1
  return 1 + c3 * u * u * u + c1 * u * u
}

// FNV-1a：给应用名生成稳定 0~1，用于相位 / 频段 / 配色
export function fizzHash01(str) {
  let h = 2166136261
  const s = String(str == null ? '' : str)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

// 5 秒演示包络：0~0.15 蓄势，0.15~0.55 迸发，0.55~0.8 回落，0.8~1 静止
function demoEnvelope(t) {
  const p = (t % 5) / 5
  if (p < 0.15) return p / 0.15
  if (p < 0.55) return 1
  if (p < 0.8) return 1 - (p - 0.55) / 0.25
  return 0
}

function random(state) {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0
  return state.seed / 4294967296
}

/**
 * 图标基准半径与圆心距的换算：
 * 律动峰值时图标会放大到 PEAK_SCALE 倍，再叠加横向漂移，
 * 因此圆心距必须 ≥ 峰值直径 × 1.20，保证任何一帧相邻图标都不相交。
 */
const PEAK_SCALE = 1.24
const GAP_FACTOR = 2 * PEAK_SCALE * 1.20

/** 依据画框尺寸重算两排点阵的基准坐标与尺寸（resize / 首次构建时调用） */
export function layoutFizz(state, w, h) {
  if (!state || w < 2 || h < 2) return
  const s = clamp(Math.min(w / SIZE_REF_W, h / SIZE_REF_H), 0.26, 1.2)
  state.scale = s
  state.w = w
  state.h = h
  const nodes = state.nodes
  const cols = Math.max(1, Math.ceil(nodes.length / 2))
  const usableW = Math.max(40, w - 96 * s)
  const spreadGap = cols > 1 ? (usableW * 0.9) / (cols - 1) : 0
  // 先按理想半径 29*s 计算；横向放不下时等比缩小图标，宁可小一点也不叠在一起
  let rBase = 29 * s
  const gap = Math.min(spreadGap || 96 * s, 96 * s)
  if (cols > 1 && gap < rBase * GAP_FACTOR) {
    rBase = Math.max(12 * s, gap / GAP_FACTOR)
  }
  // 行距在圆心距基础上再放宽 10%，容下两排因 band 不同造成的抬升差
  const rowGap = rBase * GAP_FACTOR * 1.10
  const cx = w / 2
  const cy = h / 2
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const col = Math.floor(i / 2)
    const row = i % 2
    n.bx = cx + (col - (cols - 1) / 2) * gap
    n.by = cy + (row === 0 ? -1 : 1) * rowGap / 2
    n.r = rBase
  }
}

/** 创建布局状态；apps 为桌面应用数组 */
export function createFizzState(apps, w, h) {
  const list = Array.isArray(apps) ? apps.slice(0, MAX_FIZZ_APPS) : []
  const state = {
    nodes: [],
    particles: [],
    time: 0,
    demoTime: 0,
    initT: 0,
    beatNow: 0,
    energy: 0,
    emitAcc: 0,
    seed: 0x9e3779b9,
    scale: 1,
    w: 0,
    h: 0
  }
  for (let i = 0; i < list.length; i++) {
    const app = list[i]
    const key = (app && (app.path || app.name)) || 'app-' + i
    const h1 = fizzHash01(key + '#phase')
    const h2 = fizzHash01(key + '#band')
    state.nodes.push({
      key: i,
      appIndex: i,
      phase: h1 * TAU,
      band: h2,
      x: 0,
      y: 0,
      bx: 0,
      by: 0,
      r: 30,
      glow: 0,
      scale: 0.2,
      alpha: 0
    })
  }
  layoutFizz(state, w, h)
  return state
}

function emitParticle(state, node) {
  if (state.particles.length >= MAX_FIZZ_PARTICLES) return
  const r = random(state)
  const a = random(state) * TAU
  // 粒子尺度设下限：小画框里也看得见迸发，不必跟图标一起缩到亚像素
  const s = Math.max(state.scale, 0.55)
  const spd = (30 + random(state) * 86) * s
  state.particles.push({
    x: node.x + Math.cos(a) * node.r * 0.55,
    y: node.y - node.r * 0.35,
    vx: Math.cos(a) * spd,
    vy: -(62 + r * 128) * s,
    life: 0.7 + random(state) * 1.05,
    maxLife: 0,
    size: (1.7 + random(state) * 2.9) * s,
    bright: 0.6 + random(state) * 0.4
  })
  const p = state.particles[state.particles.length - 1]
  p.maxLife = p.life
}

/**
 * 推进一帧。
 * @param {object} state  createFizzState 的返回值
 * @param {number} dt     秒，组件已 clamp
 * @param {number} beat   getMusicPulse().level（0~1）
 * @param {boolean} playing getMusicPulse().isPlaying
 */
export function stepFizz(state, dt, beat, playing) {
  if (!state) return
  state.time += dt
  state.initT += dt
  const nodes = state.nodes
  const initTotal = INIT_DUR + INIT_STAGGER * Math.max(0, nodes.length - 1)
  // 入场落位后才启动演示包络，避免点阵还没站好就迸发
  if (state.initT >= initTotal) state.demoTime += dt

  const initGate = clamp((state.initT - 0.20) / 0.70, 0, 1)
  const raw = playing
    ? clamp(beat || 0, 0, 1)
    : demoEnvelope(state.demoTime) * 0.85
  const target = initGate * raw
  // beatNow 快速跟随（鼓点一到图标立刻变大），energy 慢衰减（给粒子留余韵）
  state.beatNow += (target - state.beatNow) * Math.min(1, dt * 20)
  const rate = target > state.energy ? 12 : 2.6
  state.energy += (target - state.energy) * Math.min(1, dt * rate)
  const E = state.energy
  const s = state.scale
  const pscale = Math.max(s, 0.55)
  const inited = state.initT >= initTotal
  // 0.72 次幂提亮低电平响应：轻音乐也能看见明显起伏，而不是只有大声才动
  const D = Math.pow(clamp(state.beatNow, 0, 1), 0.72)
  const Ee = Math.pow(clamp(E, 0, 1), 0.72)

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const wob = Math.sin(state.time * 2.6 + n.phase)
    // 抬升幅度收窄（0.86~1.0）：两排相位差不足以让上下图标交叉
    const amp = 0.86 + 0.14 * wob
    // 全体同相起跳（20）叠加每点随机差（0~16）：既整齐又有参差，又不会越过对方那一排
    const lift = D * (20 + 16 * n.band) * pscale * amp
    let px = n.bx + Ee * 6 * s * Math.sin(state.time * 1.8 + n.phase * 1.3)
    let py = n.by - lift + (1 - Ee) * 1.4 * s * wob
    // 图标大小随鼓点整体膨胀（上限 24%，与 layoutFizz 的 PEAK_SCALE 对应）
    let sc = 1 + D * (0.14 + 0.10 * n.band) * (0.88 + 0.12 * wob)
    // 入场：从画面中心稍下方错峰弹出，带回弹与淡入
    if (!inited) {
      const rawIn = clamp((state.initT - i * INIT_STAGGER) / INIT_DUR, 0, 1)
      const ep = easeOutCubic(rawIn)
      const back = 1 - easeOutBack(rawIn)
      px += (state.w * 0.5 - px) * back * 0.88
      py += (state.h * 0.5 + 26 * s - py) * back * 0.88
      sc *= 0.24 + 0.76 * ep
      n.alpha = ep
    } else {
      n.alpha = 1
    }
    n.x = px
    n.y = py
    n.scale = sc
    n.glow = clamp(0.10 + D * (0.58 + 0.42 * n.band), 0, 1)
  }

  // 发射：能量越高越密；用累加器避免帧率波动导致数量忽多忽少
  if (Ee > 0.1 && nodes.length) {
    state.emitAcc += dt * Ee * nodes.length * 9.0
    while (state.emitAcc >= 1 && state.particles.length < MAX_FIZZ_PARTICLES) {
      state.emitAcc -= 1
      // 偏向能量高的点发射
      const idx = Math.floor(random(state) * nodes.length)
      emitParticle(state, nodes[idx])
    }
  } else {
    state.emitAcc = 0
  }

  const ps = state.particles
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]
    p.life -= dt
    if (p.life <= 0) { ps.splice(i, 1); continue }
    p.vy += 148 * pscale * dt
    p.vx -= p.vx * Math.min(1, 0.7 * dt)
    p.x += p.vx * dt
    p.y += p.vy * dt
    // 落回点阵基线附近就收掉，避免粒子沉到画面底部
    if (p.vy > 0 && p.y > state.h * 0.5 + 70 * pscale && p.life < p.maxLife * 0.7) {
      ps.splice(i, 1)
    }
  }
  return state
}

/** 供渲染层读取的快照（返回内部数组引用，不要修改） */
export function projectFizz(state) {
  if (!state) return { nodes: [], particles: [], energy: 0, scale: 1 }
  return {
    nodes: state.nodes,
    particles: state.particles,
    energy: state.energy,
    scale: state.scale
  }
}
