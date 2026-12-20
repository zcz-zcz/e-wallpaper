<template>
  <div class="circuit-box" :class="{ 'is-paused': paused }">
    <svg
      ref="svgEl"
      class="circuit-svg"
      :viewBox="'0 0 ' + view.w + ' ' + view.h"
      preserveAspectRatio="xMidYMid meet"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id="ww-core-glow">
          <stop offset="0%" stop-color="#5FC8F0" stop-opacity="0.24"></stop>
          <stop offset="100%" stop-color="#5FC8F0" stop-opacity="0"></stop>
        </radialGradient>
        <linearGradient id="ww-chip" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0b1c3e"></stop>
          <stop offset="100%" stop-color="#060f26"></stop>
        </linearGradient>
        <filter id="ww-glow" x="-150%" y="-150%" width="400%" height="400%">
          <feGaussianBlur stdDeviation="3.4" result="blur"></feGaussianBlur>
          <feMerge>
            <feMergeNode in="blur"></feMergeNode>
            <feMergeNode in="SourceGraphic"></feMergeNode>
          </feMerge>
        </filter>
      </defs>

      <!-- 背景走线：四边平行线束 + 横贯长线，逐条描边生长（0/45/90 折线） -->
      <g class="pcb-traces">
        <path
          v-for="t in traces"
          :key="t.key"
          :d="t.d"
          class="pcb-trace"
          :class="{ hot: t.hot }"
          :style="traceStyle(t)"
        ></path>
      </g>

      <!-- 端口导线单独一层，便于选中时高亮 -->
      <g class="pcb-port-wires">
        <path
          v-for="t in portTraces"
          :key="t.key"
          :d="t.d"
          class="pcb-port-line"
          :class="{ active: selectedIndex === t.portIndex }"
          :style="traceStyle(t)"
        ></path>
      </g>

      <!-- 电流亮段：一段短 dash 沿折线滑动，纯 CSS 动画、无常驻 rAF -->
      <g class="pcb-flows">
        <path
          v-for="t in flowTraces"
          :key="'f-' + t.key"
          :d="t.d"
          class="pcb-flow"
          :class="{ hot: t.hot }"
          :style="flowStyle(t)"
        ></path>
      </g>

      <!-- 小焊盘：拐点 / 终点 + 中心焊盘环，跟着所属走线的生长时序淡入 -->
      <g class="pcb-vias">
        <circle
          v-for="(v, k) in pads"
          :key="'v-' + k"
          :cx="v.x"
          :cy="v.y"
          :r="v.r"
          class="pcb-via"
          :class="{ big: v.big }"
          :style="{ '--delay': v.delay + 's' }"
        ></circle>
        <circle
          v-for="(v, k) in ringPads"
          :key="'r-' + k"
          :cx="v.x"
          :cy="v.y"
          :r="v.r"
          class="pcb-via ring"
          :style="{ '--delay': v.delay + 's' }"
        ></circle>
      </g>

      <!-- 中心芯片：一块净空，给四周汇聚的走线一个视觉落点 -->
      <g class="pcb-chip">
        <circle :cx="cx" :cy="cy" :r="coreGlow" fill="url(#ww-core-glow)"></circle>
        <rect
          :x="core.x"
          :y="core.y"
          :width="core.w"
          :height="core.h"
          rx="8"
          class="chip-body"
        ></rect>
        <line
          v-for="(p, k) in chipPins"
          :key="'pin-' + k"
          :x1="p.x1"
          :y1="p.y1"
          :x2="p.x2"
          :y2="p.y2"
          class="chip-pin"
        ></line>
        <rect
          v-for="(d, k) in chipDots"
          :key="'dot-' + k"
          :x="d.x"
          :y="d.y"
          width="2"
          height="2"
          class="chip-dot"
        ></rect>
        <text :x="cx" :y="cy - 6" class="chip-title">Wallwhisper</text>
        <text :x="cx" :y="cy + 15" class="chip-sub">{{ ports.length }} / {{ total }} NODES</text>
        <circle :cx="cx" :cy="cy + 32" r="3" class="chip-led"></circle>
        <!-- 光粒抵达中心时重建此环，CSS 动画重新播放一次脉冲 -->
        <circle
          v-if="pulseKey > 0"
          :key="pulseKey"
          :cx="cx"
          :cy="cy"
          r="7"
          class="core-pulse"
        ></circle>
      </g>

      <!-- 芯片内部汇流虚线，画在芯片之上 -->
      <g class="pcb-buses">
        <path
          v-for="(p, i) in ports"
          :key="'bus-' + i"
          :d="p.bus"
          class="bus"
          :class="{ active: selectedIndex === i }"
        ></path>
      </g>

      <!-- 隐形能量路径：点击端口时光粒沿它飞向芯片中心 -->
      <g class="energy-layer">
        <path
          v-for="(p, i) in ports"
          :key="'e-' + i"
          :d="p.d"
          class="energy-path"
          ref="energyPaths"
        ></path>
      </g>

      <!-- 走线末端焊盘 = 应用图标 -->
      <g
        v-for="(p, i) in ports"
        :key="'port-' + (p.item.path || i)"
        :class="['port', selectedIndex === i ? 'selected' : '']"
        :style="{ '--delay': (portTraces[i] ? portTraces[i].delay : 1.4) + 's' }"
        @click="onPortClick(p, i)"
        @dblclick="onPortDblClick"
      >
        <title>{{ p.item.name }}</title>
        <circle :cx="p.px" :cy="p.py" r="28" class="pad-halo"></circle>
        <circle :cx="p.px" :cy="p.py" r="25" class="pad-ring"></circle>
        <circle :cx="p.px" :cy="p.py" r="22" class="pad"></circle>
        <image
          :href="iconOf(p.item)"
          :x="p.px - 16"
          :y="p.py - 16"
          width="32"
          height="32"
          preserveAspectRatio="xMidYMid meet"
          class="pad-icon"
        ></image>
        <text :x="p.px" :y="p.py + 41" class="pad-label">{{ shortName(p.item.name) }}</text>
      </g>

      <!-- 光粒层：原生 DOM 直接操作，避免每帧触发 Vue 重渲染 -->
      <g ref="particleLayer" class="particles"></g>
    </svg>

    <div class="circuit-foot">
      <span>{{ $t('desk.circuit.hint') }}</span>
      <span v-if="hiddenCount" class="circuit-more">{{ $t('desk.circuit.more', { count: hiddenCount }) }}</span>
    </div>
  </div>
</template>

<script>
import { buildCircuitGeometry } from '@/utils/circuitLayout.js'

// ---------- 点击光粒（只在交互期间跑 rAF，30fps 节流） ----------
const SVG_NS = 'http://www.w3.org/2000/svg'
const PULSE_MS = 720
const TRAIL_COUNT = 3
const MAX_PARTICLES = 16
const FRAME_MS = 32

function makeDot(layer, radius, opacity, color) {
  const el = document.createElementNS(SVG_NS, 'circle')
  el.setAttribute('r', radius)
  el.setAttribute('fill', color)
  el.setAttribute('opacity', opacity)
  el.setAttribute('filter', 'url(#ww-glow)')
  el.setAttribute('pointer-events', 'none')
  layer.appendChild(el)
  return el
}

export default {
  name: 'deskCircuit',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 },
      selectedIndex: -1,
      pulseKey: 0,
      paused: false
    }
  },
  computed: {
    total() { return (this.applicationList || []).length },
    geom() { return buildCircuitGeometry(this.applicationList, this.size.w, this.size.h) },
    view() { return this.geom.view },
    core() { return this.geom.core },
    cx() { return this.geom.cx },
    cy() { return this.geom.cy },
    grid() { return this.geom.grid },
    ports() { return this.geom.ports },
    hiddenCount() { return this.geom.hiddenCount },
    traces() { return this.geom.traces },
    portTraces() { return this.geom.portTraces },
    pads() { return this.geom.pads },
    ringPads() { return this.geom.ringPads },
    flowTraces() {
      return this.traces.filter((t) => t.flow).concat(this.portTraces.filter((t) => t.flow))
    },
    coreGlow() {
      return Math.min(76, this.core.w * 0.4, this.core.h * 0.52)
    },
    chipPins() {
      const c = this.core
      const out = []
      const n = 7
      for (let i = 1; i < n; i++) {
        const x = c.x + (c.w * i) / n
        out.push({ x1: x, y1: c.y - 9, x2: x, y2: c.y })
        out.push({ x1: x, y1: c.y + c.h, x2: x, y2: c.y + c.h + 9 })
        const y = c.y + (c.h * i) / n
        out.push({ x1: c.x - 9, y1: y, x2: c.x, y2: y })
        out.push({ x1: c.x + c.w, y1: y, x2: c.x + c.w + 9, y2: y })
      }
      return out
    },
    chipDots() {
      const c = this.core
      const out = []
      for (let row = 0; row < 2; row++) {
        const y = c.y + c.h * (row ? 0.82 : 0.16)
        for (let a = 0; a < 6; a++) out.push({ x: c.x + c.w * (0.16 + a * 0.136), y })
      }
      return out
    }
  },
  watch: {
    // 尺寸 / 应用列表变化后，旧 energy-path 元素会被复用或移除，必须清掉在飞的光粒
    geom() {
      this.selectedIndex = -1
      this.clearParticles()
    }
  },
  created() {
    this.particles = []
    this.rafId = null
    this._lastTick = 0
    this._launchTimer = null
  },
  mounted() {
    this.measure()
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.measure())
      if (this.$refs.svgEl) this._ro.observe(this.$refs.svgEl)
    } else {
      this._onResize = () => this.measure()
      window.addEventListener('resize', this._onResize)
    }
    this._onVisibility = () => { this.paused = document.hidden }
    document.addEventListener('visibilitychange', this._onVisibility)
  },
  beforeDestroy() {
    if (this._ro) this._ro.disconnect()
    if (this._onResize) window.removeEventListener('resize', this._onResize)
    if (this._onVisibility) document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._launchTimer) clearTimeout(this._launchTimer)
    this._launchTimer = null
    this.clearParticles()
  },
  methods: {
    measure() {
      const el = this.$refs.svgEl
      if (!el) return
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (w < 40 || h < 40) return
      if (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2) return
      this.size = { w, h }
    },
    // CSS 变量驱动描边生长：dash 长度 = 路径总长，delay/dur 让线束逐条「画」出来
    traceStyle(t) {
      return {
        '--len': t.len + 'px',
        '--dur': t.dur + 's',
        '--delay': t.delay + 's',
        strokeWidth: t.width + 'px'
      }
    },
    // 一段 20px 亮 dash 沿折线滑动；gap 取路径长度，保证一条线上同时只有一段
    flowStyle(t) {
      return {
        '--gap': t.len + 30 + 'px',
        '--fend': -(t.len + 50) + 'px',
        '--fd': t.flowDur + 's',
        '--fdelay': t.flowDelay + 's',
        strokeWidth: (t.width + 1.1) + 'px'
      }
    },
    iconOf(item) {
      return (item && item.icon) || this.fallbackIcon
    },
    shortName(name) {
      const s = String(name || '')
      return s.length > 7 ? s.slice(0, 6) + '…' : s
    },
    onPortClick(port, index) {
      this.selectedIndex = index
      this.emitPulse(index)
      const app = port.item
      if (!app) return
      if (this._launchTimer) clearTimeout(this._launchTimer)
      this._launchTimer = setTimeout(() => {
        this._launchTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onPortDblClick() {
      if (this._launchTimer) {
        clearTimeout(this._launchTimer)
        this._launchTimer = null
      }
    },
    emitPulse(index) {
      const pathEl = this.$refs.energyPaths && this.$refs.energyPaths[index]
      const layer = this.$refs.particleLayer
      if (!pathEl || !layer || this.particles.length >= MAX_PARTICLES) return
      const len = pathEl.getTotalLength()
      if (!len) return
      const color = '#8CE8FF'
      const head = makeDot(layer, 5.2, 1, color)
      const trail = []
      for (let k = 0; k < TRAIL_COUNT; k++) {
        trail.push(makeDot(layer, 3.8 - k * 0.7, 0.5 - k * 0.13, color))
      }
      this.particles.push({ pathEl, len, start: performance.now(), head, trail })
      if (!this.rafId) this.rafId = requestAnimationFrame(this.tick)
    },
    tick(now) {
      if (now - this._lastTick >= FRAME_MS) {
        this._lastTick = now
        const alive = []
        for (const p of this.particles) {
          const t = Math.min(1, (now - p.start) / PULSE_MS)
          const eased = t * t * (3 - 2 * t)
          const fade = t < 0.8 ? 1 : Math.max(0, (1 - t) / 0.2)
          const place = (el, progress, opacity) => {
            const q = Math.max(0, Math.min(1, progress))
            const pt = p.pathEl.getPointAtLength(p.len * q)
            el.setAttribute('cx', pt.x)
            el.setAttribute('cy', pt.y)
            el.setAttribute('opacity', (opacity * fade).toFixed(3))
          }
          place(p.head, eased, 1)
          p.trail.forEach((el, k) => place(el, eased - (k + 1) * 0.055, 0.5 - k * 0.13))
          if (t < 1) {
            alive.push(p)
          } else {
            p.head.remove()
            p.trail.forEach((el) => el.remove())
            this.pulseKey++
          }
        }
        this.particles = alive
      }
      this.rafId = this.particles.length ? requestAnimationFrame(this.tick) : null
    },
    clearParticles() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      for (const p of this.particles || []) {
        if (p.head) p.head.remove()
        ;(p.trail || []).forEach((el) => el.remove())
      }
      this.particles = []
    }
  }
}
</script>

<style lang="less" scoped>
.circuit-box {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: #dbecff;

  .circuit-svg {
    width: 100%;
    flex: 1 1 auto;
    min-height: 0;
    display: block;
    user-select: none;
  }

  // ---------- 逐条描边生长 ----------
  .pcb-trace,
  .pcb-port-line {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: var(--len);
    stroke-dashoffset: var(--len);
    animation: pcb-grow var(--dur) ease-out var(--delay) forwards;
  }
  .pcb-trace {
    stroke: rgba(70, 122, 220, 0.72);
    &.hot { stroke: rgba(86, 206, 238, 0.92); }
  }
  .pcb-port-line {
    stroke: rgba(104, 178, 250, 0.88);
    transition: stroke 0.2s;
    &.active { stroke: rgba(140, 240, 255, 1); }
  }
  @keyframes pcb-grow {
    from { stroke-dashoffset: var(--len); }
    to   { stroke-dashoffset: 0; }
  }

  // ---------- 持续电流亮段 ----------
  .pcb-flow {
    fill: none;
    stroke: rgba(176, 220, 255, 0.95);
    stroke-linecap: round;
    stroke-dasharray: 20 var(--gap);
    animation: pcb-flow var(--fd) linear var(--fdelay) infinite;
    opacity: 0;
    pointer-events: none;
    &.hot { stroke: rgba(150, 244, 255, 1); }
  }
  @keyframes pcb-flow {
    0%   { stroke-dashoffset: 0; opacity: 0; }
    7%   { opacity: 0.95; }
    90%  { opacity: 0.95; }
    100% { stroke-dashoffset: var(--fend); opacity: 0; }
  }

  // ---------- 焊盘 ----------
  .pcb-via {
    fill: rgba(88, 140, 232, 0.42);
    opacity: 0;
    animation: pcb-via-in 0.5s ease-out var(--delay) forwards;
    &.big {
      fill: rgba(120, 178, 255, 0.52);
      stroke: rgba(214, 234, 255, 0.9);
      stroke-width: 1.1;
    }
    &.ring { fill: rgba(120, 176, 255, 0.34); }
  }
  @keyframes pcb-via-in { to { opacity: 1; } }
  @keyframes pcb-port-in { to { opacity: 1; } }

  // ---------- 中心芯片 ----------
  .chip-body {
    fill: url(#ww-chip);
    stroke: rgba(112, 178, 255, 0.62);
    stroke-width: 1.2;
  }
  .chip-pin {
    stroke: rgba(120, 182, 255, 0.5);
    stroke-width: 1;
  }
  .chip-dot { fill: rgba(150, 200, 255, 0.42); }
  .chip-title {
    fill: #e4f2ff;
    font-size: 15px;
    font-weight: 600;
    text-anchor: middle;
    letter-spacing: 0.6px;
  }
  .chip-sub {
    fill: rgba(146, 190, 244, 0.8);
    font-size: 10px;
    text-anchor: middle;
    letter-spacing: 1.4px;
  }
  .chip-led {
    fill: #6fe0ff;
    filter: url(#ww-glow);
    animation: pcb-led 2.4s ease-in-out infinite;
  }
  @keyframes pcb-led {
    0%, 100% { opacity: 0.45; }
    50%      { opacity: 1; }
  }
  .core-pulse {
    fill: none;
    stroke: #7ce6ff;
    stroke-width: 2.2;
    transform-box: fill-box;
    transform-origin: center;
    pointer-events: none;
    animation: pcb-core-pulse 620ms ease-out forwards;
  }
  @keyframes pcb-core-pulse {
    0%   { opacity: 0.9; transform: scale(0.35); }
    100% { opacity: 0;   transform: scale(8); }
  }

  .bus {
    fill: none;
    stroke: rgba(108, 200, 246, 0.5);
    stroke-width: 1.4;
    stroke-dasharray: 4 8;
    opacity: 0.22;
    transition: opacity 0.2s;
    &.active { opacity: 0.6; }
  }
  .energy-path {
    fill: none;
    stroke: none;
    opacity: 0;
    pointer-events: none;
  }

  // ---------- 应用端口 ----------
  .port {
    cursor: pointer;
    // 元件焊盘跟着自己那条导线「接通」的时序淡入，呼应原作逐条描边生长
    opacity: 0;
    animation: pcb-port-in 0.5s ease-out var(--delay) forwards;
    .pad-halo {
      fill: rgba(60, 140, 240, 0.09);
      stroke: rgba(96, 180, 250, 0.2);
      stroke-width: 1;
      transition: fill 0.2s, stroke 0.2s;
    }
    .pad-ring {
      fill: none;
      stroke: rgba(126, 190, 255, 0.34);
      stroke-width: 1;
      stroke-dasharray: 2 4;
    }
    .pad {
      fill: rgba(8, 20, 44, 0.94);
      stroke: rgba(108, 176, 255, 0.85);
      stroke-width: 1.8;
      transition: stroke 0.2s, fill 0.2s;
    }
    .pad-icon { pointer-events: none; }
    .pad-label {
      fill: #e8f4ff;
      font-size: 10px;
      text-anchor: middle;
      paint-order: stroke;
      stroke: rgba(3, 9, 22, 0.92);
      stroke-width: 3px;
      stroke-linejoin: round;
      pointer-events: none;
    }
    &:hover, &.selected {
      .pad { stroke: #7ce6ff; fill: rgba(14, 42, 78, 0.96); }
      .pad-ring { stroke: rgba(140, 240, 255, 0.8); }
      .pad-halo { fill: rgba(90, 200, 250, 0.18); stroke: rgba(140, 240, 255, 0.6); }
      .pad-label { fill: #fff; }
    }
  }

  .circuit-foot {
    flex: 0 0 auto;
    padding: 4px 12px 10px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: rgba(190, 215, 255, 0.6);
    .circuit-more { color: rgba(150, 224, 255, 0.85); }
  }

  // 窗口隐藏时冻结所有 CSS 动画，避免后台空转
  &.is-paused * { animation-play-state: paused !important; }
}
</style>
