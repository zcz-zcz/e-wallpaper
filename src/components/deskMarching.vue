<template>
  <div
    ref="boxEl"
    class="march-box"
    @pointermove="onPointerMove"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
    @dblclick="onDblClick"
  >
    <canvas ref="canvasEl" class="march-canvas"></canvas>

    <!-- 图标走 DOM，保证真实图片清晰；每帧由 rAF 直写 transform，不经 Vue patch -->
    <div
      v-for="n in nodes"
      :key="'march-' + n.key"
      :data-i="n.index"
      class="march-node"
      :style="nodeStyle(n)"
    >
      <img
        :src="iconOf(n.item)"
        :alt="nameOf(n.item)"
        draggable="false"
        @error="onIconError"
      >
    </div>

    <div ref="labelEl" class="march-label"></div>

    <div class="march-foot">
      <span>{{ $t('desk.marching.hint') }}</span>
      <span v-if="hiddenCount" class="march-more">
        {{ $t('desk.marching.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  createMarchingState,
  stepMarching,
  sampleField,
  contourSegments,
  hitTest,
  MARCH_CONSTANTS
} from '@/utils/marchingLayout.js'
import { getMusicPulse } from '@/utils/musicPulse.js'

// 三条等值线：外晕 / 主轮廓 / 内核，颜色由外到内渐亮
const STROKES = [
  { color: 'rgba(120, 200, 255, 0.22)', width: 1 },
  { color: 'rgba(178, 158, 255, 0.55)', width: 1.4 },
  { color: 'rgba(255, 206, 236, 0.78)', width: 2.2 }
]

export default {
  name: 'deskMarching',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return { size: { w: 0, h: 0 } }
  },
  computed: {
    state() {
      return createMarchingState(this.applicationList, this.size.w, this.size.h)
    },
    nodes() {
      return this.state.movers.map((m) => ({ index: m.index, key: m.key, item: m.item }))
    },
    hiddenCount() { return this.state.hiddenCount }
  },
  watch: {
    state() {
      this.$nextTick(() => {
        this.setupCanvas()
        this.refreshEls()
      })
    }
  },
  created() {
    this._raf = null
    this._lastNow = 0
    this._ctx = null
    this._dpr = 1
    this._nodeEls = []
    this._hoverIndex = -1
    this._pointer = null
    this._clickTimer = null
    this._downAt = null
    this._isStopped = false
  },
  mounted() {
    this.measure()
    this.setupCanvas()
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.measure())
      if (this.$refs.boxEl) this._ro.observe(this.$refs.boxEl)
    } else {
      this._onResize = () => this.measure()
      window.addEventListener('resize', this._onResize)
    }
    this.$nextTick(() => {
      this.refreshEls()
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
    if (this._clickTimer) clearTimeout(this._clickTimer)
    this._raf = null
    this._clickTimer = null
    this._isStopped = true
  },
  methods: {
    iconOf(item) { return (item && item.icon) || this.fallbackIcon },
    nameOf(item) { return (item && item.name) || '' },
    measure() {
      const el = this.$refs.boxEl
      if (!el) return
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (w < 40 || h < 40) return
      if (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2) return
      this.size = { w, h }
    },
    setupCanvas() {
      const cv = this.$refs.canvasEl
      if (!cv) return
      const w = this.state.w
      const h = this.state.h
      const dpr = Math.min(1.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1)
      this._dpr = dpr
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'
      cv.style.height = h + 'px'
      this._ctx = cv.getContext('2d')
      if (this._ctx) this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    },
    refreshEls() {
      const box = this.$refs.boxEl
      this._nodeEls = box
        ? Array.prototype.slice.call(box.querySelectorAll('.march-node[data-i]'))
        : []
    },
    nodeStyle(n) {
      const m = this.state.movers[n.index]
      const s = this.state.iconSize
      return {
        width: s + 'px',
        height: s + 'px',
        transform: `translate3d(${m ? m.x : 0}px, ${m ? m.y : 0}px, 0) translate(-50%, -50%)`
      }
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.marchFallback === '1' || !this.fallbackIcon) return
      el.dataset.marchFallback = '1'
      el.src = this.fallbackIcon
    },
    localPoint(e) {
      const box = this.$refs.boxEl
      if (!box || !e) return { x: -9999, y: -9999 }
      const r = box.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    },
    onPointerDown(e) {
      const p = this.localPoint(e)
      this._downAt = { x: p.x, y: p.y, t: Date.now() }
    },
    onPointerMove(e) {
      this._pointer = this.localPoint(e)
      this._hoverIndex = hitTest(this.state, this._pointer.x, this._pointer.y)
    },
    onPointerUp(e) {
      const down = this._downAt
      this._downAt = null
      if (!down) return
      const p = this.localPoint(e)
      const moved = Math.hypot(p.x - down.x, p.y - down.y)
      if (moved > 6 || Date.now() - down.t > 600) return
      const i = hitTest(this.state, p.x, p.y)
      if (i < 0) return
      const app = this.state.movers[i] && this.state.movers[i].item
      if (!app) return
      if (this._clickTimer) clearTimeout(this._clickTimer)
      this._clickTimer = setTimeout(() => {
        this._clickTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onPointerLeave() { this._pointer = null; this._hoverIndex = -1 },
    onDblClick() {
      if (this._clickTimer) {
        clearTimeout(this._clickTimer)
        this._clickTimer = null
      }
    },
    hiddenNow() {
      return typeof document !== 'undefined' && !!document.hidden
    },
    tick(now) {
      this._raf = requestAnimationFrame(this.tick)
      const dt = this._lastNow ? (now - this._lastNow) / 1000 : 1 / 30
      this._lastNow = now
      const state = this.state
      // 每帧按最后指针位置重算命中：图标漂进/漂出静止的鼠标也会自动锁定/解锁
      if (this._pointer) {
        this._hoverIndex = hitTest(state, this._pointer.x, this._pointer.y)
      }
      // 共享单例，不进 data：音乐强度每帧变化不应触发 Vue patch
      const pulse = getMusicPulse().level
      stepMarching(state, dt, pulse, this._hoverIndex)
      // 30fps：每帧只推进一次场采样，三条等值线复用同一份场
      sampleField(state)
      this.paint(state, pulse)
    },
    startLoop() {
      if (this._raf || this.hiddenNow() || this._isStopped) return
      this._lastNow = 0
      this._raf = requestAnimationFrame(this.tick)
    },
    onVisibilityChange() {
      if (this.hiddenNow()) {
        if (this._raf) cancelAnimationFrame(this._raf)
        this._raf = null
      } else {
        this.startLoop()
      }
    },
    paint(state, pulse) {
      const ctx = this._ctx
      if (!ctx) return
      const w = state.w
      const h = state.h
      const beat = Math.max(0, Math.min(1, Number(pulse) || 0))
      ctx.clearRect(0, 0, w, h)

      // 每个 metaball 一层极淡的径向光晕，让等值线看起来有体积；
      // 音乐低频强时略微变亮、扩散，等值线同时外扩，形成呼吸感。
      for (const m of state.movers) {
        const reach = m.r * (1.8 + beat * 0.18)
        const grad = ctx.createRadialGradient(m.x, m.y, m.r * 0.2, m.x, m.y, reach)
        grad.addColorStop(0, `hsla(${m.hue}, 92%, 72%, ${0.16 + beat * 0.1})`)
        grad.addColorStop(1, `hsla(${m.hue}, 92%, 72%, 0)`)
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(m.x, m.y, reach, 0, Math.PI * 2)
        ctx.fill()
      }

      // marching squares：每条等值线一次 beginPath，批量 stroke
      const levels = state.isoLevels
      for (let k = 0; k < levels.length; k++) {
        const segs = contourSegments(state, levels[k] * (1 - beat * 0.1))
        if (!segs.length) continue
        ctx.beginPath()
        for (let i = 0; i < segs.length; i += 4) {
          ctx.moveTo(segs[i], segs[i + 1])
          ctx.lineTo(segs[i + 2], segs[i + 3])
        }
        ctx.strokeStyle = STROKES[k % STROKES.length].color
        ctx.lineWidth = STROKES[k % STROKES.length].width
        ctx.lineCap = 'round'
        ctx.stroke()
      }

      // DOM 图标：只写 transform，不触发 Vue patch
      const s = state.iconSize
      for (let n = 0; n < this._nodeEls.length; n++) {
        const el = this._nodeEls[n]
        const i = Number(el.getAttribute('data-i'))
        const m = state.movers[i]
        if (!m) continue
        el.style.transform =
          `translate3d(${(m.x - s / 2).toFixed(2)}px, ${(m.y - s / 2).toFixed(2)}px, 0)`
      }

      const label = this.$refs.labelEl
      if (label) {
        const m = state.movers[this._hoverIndex]
        if (m && m.item) {
          label.textContent = this.nameOf(m.item)
          label.style.opacity = '1'
          label.style.transform =
            `translate3d(${m.x.toFixed(2)}px, ${(m.y - s / 2 - 10).toFixed(2)}px, 0) translate(-50%, -100%)`
        } else {
          label.style.opacity = '0'
        }
      }
    }
  }
}
</script>

<style lang="less" scoped>
.march-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
  touch-action: none;

  .march-canvas {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
  }

  .march-node {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    will-change: transform;
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      pointer-events: none;
      filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.42));
    }
  }

  .march-label {
    position: absolute;
    left: 0;
    top: 0;
    max-width: 220px;
    padding: 4px 9px;
    border-radius: 7px;
    background: rgba(12, 10, 32, 0.86);
    border: 1px solid rgba(255, 255, 255, 0.38);
    color: #fff;
    font-size: 12px;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.15s;
    will-change: transform;
  }

  .march-foot {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 12px 10px;
    font-size: 11px;
    color: rgba(242, 238, 233, 0.58);
    pointer-events: none;
    .march-more { color: rgba(255, 196, 160, 0.8); }
  }
}
</style>
