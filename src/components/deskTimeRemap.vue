<template>
  <div
    ref="boxEl"
    class="tr-box"
    @mousemove="onPointerMove"
    @mouseleave="onPointerLeave"
    @wheel.prevent="onWheel"
  >
    <svg
      ref="svgEl"
      class="tr-svg"
      :viewBox="'0 0 ' + view.w + ' ' + view.h"
      preserveAspectRatio="xMidYMid meet"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- 线框层：慢放时整层做色相偏移（红 → 青），图标层不受影响 -->
      <g ref="wiresEl" class="tr-wires">
        <g class="tr-grid">
          <path
            v-for="(line, i) in gridLines"
            :key="'grid-' + i"
            class="tr-grid-line"
          ></path>
        </g>
        <g
          v-for="(c, i) in cubes"
          :key="'wire-' + c.key"
          class="tr-wire"
          :data-i="i"
        >
          <path class="tr-face" :style="{ fill: faceColor(c), stroke: wireColor(c) }"></path>
          <path class="tr-edge" :style="{ stroke: wireColor(c) }"></path>
        </g>
      </g>

      <!-- 图标 billboard：永远正对屏幕，随透视深度缩放，保证应用名可读 -->
      <g class="tr-icons">
        <g
          v-for="(c, i) in appCubes"
          :key="'bill-' + c.key"
          :data-i="i"
          class="tr-bill"
          :class="{
            hover: hoverIndex === c.index,
            selected: selectedIndex === c.index
          }"
          @mouseenter="onEnter(c.index)"
          @mouseleave="onLeave(c.index)"
          @click="onClick(c)"
          @dblclick="onDblClick"
        >
          <title>{{ c.item && c.item.name }}</title>
          <rect class="tr-hit" x="-30" y="-30" width="60" height="60"></rect>
          <rect class="tr-plate" x="-25" y="-25" width="50" height="50" rx="12"></rect>
          <image
            :href="iconOf(c.item)"
            x="-20"
            y="-20"
            width="40"
            height="40"
            preserveAspectRatio="xMidYMid meet"
            class="tr-icon"
          ></image>
          <text class="tr-name" y="43" text-anchor="middle">{{ shortName(c.item && c.item.name) }}</text>
        </g>
      </g>

      <circle ref="pulseEl" class="tr-pulse" cx="0" cy="0" r="0"></circle>
    </svg>

    <!-- 时间重映射状态：把原作「看不见的 timeScale」变成可读的桌面指示 -->
    <div ref="hudEl" class="tr-hud">
      <span class="tr-hud-title">TIME REMAP</span>
      <span ref="hudScaleEl" class="tr-hud-value">×1.50</span>
      <span ref="hudNormalEl" class="tr-hud-state">{{ $t('desk.remap.normal') }}</span>
      <span ref="hudSlowEl" class="tr-hud-state is-slow" style="display:none">{{ $t('desk.remap.slow') }}</span>
    </div>

    <div class="tr-foot">
      <span>{{ $t('desk.remap.hint') }}</span>
      <span v-if="hiddenCount" class="tr-more">
        {{ $t('desk.remap.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  buildTimeRemapGeometry,
  makeCamera,
  frameState,
  timeScaleAt,
  slowAmount,
  NORMAL_SCALE,
  DROP_INTERVAL
} from '@/utils/timeRemapLayout.js'

export default {
  name: 'deskTimeRemap',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 },
      hoverIndex: -1,
      selectedIndex: -1,
      zoom: 1
    }
  },
  computed: {
    geom() {
      return buildTimeRemapGeometry(this.applicationList, this.size.w, this.size.h)
    },
    view() { return this.geom.view },
    cubes() { return this.geom.cubes },
    appCubes() { return this.geom.cubes.filter((c) => c.isApp) },
    gridLines() { return this.geom.gridLines },
    hiddenCount() { return this.geom.hiddenCount }
  },
  watch: {
    geom() {
      this.hoverIndex = -1
      this.selectedIndex = -1
      this._pulse = null
      this._dropClock = 0 // 重置弹跳计时：列表变化时让方块重新落地
      this.$nextTick(() => {
        this.refreshEls()
        this.paintNow(true)
      })
    }
  },
  created() {
    this._raf = null
    this._lastDraw = 0
    this._wallPhase = 0
    this._worldTime = 0
    this.    _hoverFactor = 1
    this._pointer = { x: 0, y: 0 }
    this._dropClock = 0 // 真实时钟（秒），每 DROP_INTERVAL 归零，驱动周期性重新弹落
    this._pulse = null
    this._launchTimer = null
    this._wireEls = []
    this._billEls = []
    this._gridEls = []
    this._isSlow = false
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
    this.$nextTick(() => {
      this.refreshEls()
      this.paintNow(true)
      this.startLoop()
    })
    this._onVisibility = () => this.onVisibilityChange()
    document.addEventListener('visibilitychange', this._onVisibility)
  },
  beforeDestroy() {
    if (this._ro) this._ro.disconnect()
    if (this._onResize) window.removeEventListener('resize', this._onResize)
    if (this._onVisibility) document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._raf) cancelAnimationFrame(this._raf)
    if (this._launchTimer) clearTimeout(this._launchTimer)
    this._raf = null
    this._launchTimer = null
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
    iconOf(item) {
      return (item && item.icon) || this.fallbackIcon
    },
    shortName(name) {
      const s = String(name || '')
      return s.length > 11 ? s.slice(0, 10) + '…' : s
    },
    wireColor(c) {
      return `hsl(${Math.round(c.hue)}, 92%, 63%)`
    },
    faceColor(c) {
      return `hsla(${Math.round(c.hue)}, 92%, 60%, 0.055)`
    },
    refreshEls() {
      const svg = this.$refs.svgEl
      if (!svg) return
      this._wireEls = Array.prototype.slice.call(svg.querySelectorAll('.tr-wire[data-i]'))
      this._billEls = Array.prototype.slice.call(svg.querySelectorAll('.tr-bill[data-i]'))
      this._gridEls = Array.prototype.slice.call(svg.querySelectorAll('.tr-grid-line'))
    },

    // ---------- 单条 rAF：worldTime 由 timeScale 调制，结果直接写 DOM ----------
    tick(now) {
      this._raf = requestAnimationFrame(this.tick)
      if (this._lastDraw && now - this._lastDraw < 1000 / 30) return
      const dt = this._lastDraw ? Math.min((now - this._lastDraw) / 1000, 0.1) : 0
      this._lastDraw = now
      // 调制器走墙钟时间；被调制的世界时间才驱动相机 / 下落 / 呼吸 / 脉冲
      this._wallPhase += dt
      // 弹跳计时走真实时钟：每 DROP_INTERVAL 秒归零，让方块重新从高空弹落
      this._dropClock += dt
      if (this._dropClock >= DROP_INTERVAL) {
        this._dropClock -= DROP_INTERVAL
        this._pulse = null
      }
      const base = timeScaleAt(this._wallPhase)
      const target = this.hoverIndex >= 0 ? 0.02 : 1
      this._hoverFactor += (target - this._hoverFactor) * Math.min(1, dt * 6)
      const scale = base * this._hoverFactor
      this._worldTime += dt * scale
      this.paintNow(false, scale)
    },
    paintNow(reset, scale) {
      const s = scale == null ? NORMAL_SCALE * this._hoverFactor : scale
      const cam = makeCamera(this._worldTime, this.geom, this.view, {
        zoom: this.zoom,
        yawOffset: this._pointer.x * 0.11,
        pitchOffset: -this._pointer.y * 0.055
      })
      // 弹跳落地用真实时钟，与时间重映射解耦，保证每 30s 都干脆重落一次
      const state = frameState(this.geom, this._worldTime, cam, this.view, this._dropClock)
      const slow = slowAmount(s)

      // 慢放时整片线框从红渐变到青（只作用于线框层，图标颜色保持原样）
      const wires = this.$refs.wiresEl
      if (wires) {
        wires.style.filter = slow > 0.01
          ? `hue-rotate(${(-142 * slow).toFixed(1)}deg) saturate(${(1 + 0.4 * slow).toFixed(2)})`
          : 'none'
      }

      for (let i = 0; i < this._gridEls.length; i++) {
        this._gridEls[i].setAttribute('d', state.grid[i] || '')
      }

      const wireOf = this._wireEls
      for (let i = 0; i < wireOf.length && i < state.cubes.length; i++) {
        const st = state.cubes[i]
        const g = wireOf[i]
        const face = g.children[0]
        const edge = g.children[1]
        if (!face || !edge) continue
        const d = st.visible ? st.edgeD : ''
        edge.setAttribute('d', d)
        face.setAttribute('d', st.visible ? st.faceD : '')
        edge.style.opacity = st.visible ? st.opacity.toFixed(3) : '0'
        face.style.opacity = st.visible ? st.opacity.toFixed(3) : '0'
      }

      const apps = this.appCubes
      const screenByIndex = {}
      for (let i = 0; i < state.cubes.length; i++) {
        const st = state.cubes[i]
        if (st.isApp) screenByIndex[st.index] = st
      }
      for (let i = 0; i < this._billEls.length; i++) {
        const el = this._billEls[i]
        const c = apps[i]
        const st = c ? screenByIndex[c.index] : null
        if (!st || !st.visible) {
          el.style.display = 'none'
          continue
        }
        el.style.display = ''
        el.setAttribute('transform',
          `translate(${st.x.toFixed(1)} ${st.y.toFixed(1)}) scale(${st.k.toFixed(3)})`)
        el.style.opacity = st.opacity.toFixed(3)
      }

      // 点击脉冲：一圈从图标位置扩散的亮环，走世界时间，慢放时也会被拉长
      const pulseEl = this.$refs.pulseEl
      if (pulseEl) {
        if (this._pulse) {
          const p = (this._worldTime - this._pulse.t0) / 0.75
          const st = screenByIndex[this._pulse.index]
          if (p >= 1 || !st || !st.visible) {
            this._pulse = null
            pulseEl.style.opacity = '0'
          } else {
            pulseEl.setAttribute('cx', st.x.toFixed(1))
            pulseEl.setAttribute('cy', st.y.toFixed(1))
            pulseEl.setAttribute('r', (18 + 66 * p).toFixed(1))
            pulseEl.style.opacity = (1 - p).toFixed(3)
          }
        } else if (reset) {
          pulseEl.style.opacity = '0'
        }
      }

      this.paintHud(s, slow)
    },
    paintHud(scale, slow) {
      const val = this.$refs.hudScaleEl
      const normal = this.$refs.hudNormalEl
      const slowEl = this.$refs.hudSlowEl
      const hud = this.$refs.hudEl
      const isSlow = slow > 0.45
      if (val) val.textContent = '×' + scale.toFixed(2)
      if (normal) normal.style.display = isSlow ? 'none' : ''
      if (slowEl) slowEl.style.display = isSlow ? '' : 'none'
      if (hud && isSlow !== this._isSlow) {
        hud.classList.toggle('is-slow', isSlow)
        this._isSlow = isSlow
      }
    },
    startLoop() {
      if (this._raf || document.hidden) return
      this._lastDraw = 0
      this._raf = requestAnimationFrame(this.tick)
    },
    onVisibilityChange() {
      if (document.hidden) {
        if (this._raf) cancelAnimationFrame(this._raf)
        this._raf = null
        this._lastDraw = 0
      } else {
        this.startLoop()
      }
    },

    // ---------- 交互 ----------
    onEnter(index) {
      this.hoverIndex = index // 悬停 = 手动进入子弹时间
    },
    onLeave(index) {
      if (this.hoverIndex === index) this.hoverIndex = -1
    },
    onClick(c) {
      this.selectedIndex = c.index
      this._pulse = { index: c.index, t0: this._worldTime }
      const app = c.item
      if (!app) return
      if (this._launchTimer) clearTimeout(this._launchTimer)
      this._launchTimer = setTimeout(() => {
        this._launchTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onDblClick() {
      if (this._launchTimer) {
        clearTimeout(this._launchTimer)
        this._launchTimer = null
      }
    },
    onPointerMove(e) {
      const box = this.$refs.boxEl
      if (!box) return
      const r = box.getBoundingClientRect()
      if (!r.width || !r.height) return
      this._pointer.x = (e.clientX - r.left) / r.width - 0.5
      this._pointer.y = (e.clientY - r.top) / r.height - 0.5
    },
    onPointerLeave() {
      this._pointer.x = 0
      this._pointer.y = 0
    },
    onWheel(e) {
      const d = Math.sign(e.deltaY) * 0.08
      this.zoom = Math.max(0.72, Math.min(1.5, this.zoom + d))
    }
  }
}
</script>

<style lang="less" scoped>
.tr-box {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: rgba(255, 240, 235, 0.86);
  user-select: none;
  position: relative;

  .tr-svg {
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }

  // 外壳透明：地面只有淡格线，不铺底、不画外围边框
  .tr-grid-line {
    fill: none;
    stroke: rgba(190, 200, 230, 0.13);
    stroke-width: 0.8;
    pointer-events: none;
  }
  .tr-wires {
    pointer-events: none;
    transition: filter 180ms linear;
  }
  .tr-face {
    fill-opacity: 1;
    stroke-width: 0.8;
    stroke-opacity: 0.35;
  }
  .tr-edge {
    fill: none;
    stroke-width: 1.35;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }

  .tr-bill {
    cursor: pointer;
    will-change: transform;
    .tr-hit { fill: transparent; }
    .tr-plate {
      fill: rgba(12, 10, 22, 0.62);
      stroke: rgba(255, 214, 208, 0.68);
      stroke-width: 1.2;
      transition: fill 160ms ease, stroke 160ms ease;
    }
    .tr-icon { pointer-events: none; }
    .tr-name {
      display: none;
      fill: #fff;
      font-size: 12px;
      font-weight: 600;
      paint-order: stroke;
      stroke: rgba(8, 6, 16, 0.85);
      stroke-width: 3px;
      stroke-linejoin: round;
      pointer-events: none;
    }
    &:hover, &.selected {
      .tr-plate {
        fill: rgba(46, 16, 26, 0.86);
        stroke: #ffd8c8;
      }
      .tr-name { display: block; }
    }
    &.selected .tr-plate { stroke-width: 2; }
  }

  .tr-pulse {
    fill: none;
    stroke: #ffd2b8;
    stroke-width: 2;
    opacity: 0;
    pointer-events: none;
  }

  .tr-hud {
    position: absolute;
    top: 6px;
    left: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    letter-spacing: 0.08em;
    color: rgba(255, 214, 208, 0.62);
    pointer-events: none;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
    &.is-slow { color: rgba(150, 232, 255, 0.9); }
    .tr-hud-title { font-weight: 700; }
    .tr-hud-value {
      font-variant-numeric: tabular-nums;
      font-size: 13px;
      font-weight: 700;
      color: #ffd9c9;
    }
    &.is-slow .tr-hud-value { color: #9ce8ff; }
  }

  .tr-foot {
    flex: 0 0 auto;
    display: flex;
    justify-content: center;
    gap: 14px;
    padding: 2px 0 6px;
    font-size: 11px;
    color: rgba(255, 226, 220, 0.58);
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.7);
    pointer-events: none;
  }
}
</style>
