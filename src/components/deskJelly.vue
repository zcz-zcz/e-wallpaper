<template>
  <div
    ref="boxEl"
    class="jelly-box"
    @pointermove="onPointerMove"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
    @dblclick="onDblClick"
  >
    <canvas ref="canvasEl" class="jelly-canvas"></canvas>

    <!-- 图标走 DOM，保证真实图片清晰；每帧由 rAF 直写 transform，不经 Vue patch -->
    <div
      v-for="n in nodes"
      :key="'jelly-' + n.key"
      :data-i="n.index"
      class="jelly-node"
      :style="nodeStyle(n)"
    >
      <img
        :src="iconOf(n.item)"
        :alt="nameOf(n.item)"
        draggable="false"
        @error="onIconError"
      >
    </div>

    <div ref="labelEl" class="jelly-label"></div>

    <div class="jelly-foot">
      <span>{{ $t('desk.jelly.hint') }}</span>
      <span v-if="hiddenCount" class="jelly-more">
        {{ $t('desk.jelly.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  createJellyState,
  stepJelly,
  releaseJelly,
  hitTest,
  ICON_SIZE,
  FRAME_SIZE,
  FRAME_RADIUS
} from '@/utils/jellyLayout.js'

export default {
  name: 'deskJelly',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 }
    }
  },
  computed: {
    state() {
      return createJellyState(this.applicationList, this.size.w, this.size.h)
    },
    nodes() {
      return this.state.blobs.map((b) => ({ index: b.index, key: b.key, item: b.item }))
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
    this._clickTimer = null
    this._downAt = null
    this._isStopped = false
    this._pointer = { x: -9999, y: -9999, down: false }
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
        ? Array.prototype.slice.call(box.querySelectorAll('.jelly-node[data-i]'))
        : []
    },
    nodeStyle(n) {
      const b = this.state.blobs[n.index]
      const x = b ? b.drawX : 0
      const y = b ? b.drawY : 0
      return {
        width: ICON_SIZE + 'px',
        height: ICON_SIZE + 'px',
        transform: `translate3d(${x - ICON_SIZE / 2}px, ${y - ICON_SIZE / 2}px, 0)`
      }
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.jellyFallback === '1' || !this.fallbackIcon) return
      el.dataset.jellyFallback = '1'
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
      this._pointer.x = p.x
      this._pointer.y = p.y
      this._pointer.down = true
      this._downAt = { x: p.x, y: p.y, t: Date.now() }
      // 捕获挂在根层：图标 pointer-events:none，pointerdown 只会落在根层，不会吞掉自身事件
      if (e && e.currentTarget && e.currentTarget.setPointerCapture) {
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch (_err) { /* 已释放 */ }
      }
    },
    onPointerMove(e) {
      const p = this.localPoint(e)
      this._pointer.x = p.x
      this._pointer.y = p.y
      this._hoverIndex = hitTest(this.state, p.x, p.y)
    },
    onPointerUp(e) {
      const p = this.localPoint(e)
      this._pointer.x = p.x
      this._pointer.y = p.y
      this._pointer.down = false
      // 左键抬起（或 pointercancel）立刻解除抓取并回位
      releaseJelly(this.state)
      if (e && e.currentTarget && e.currentTarget.releasePointerCapture) {
        try { e.currentTarget.releasePointerCapture(e.pointerId) } catch (_err) { /* 已自动释放 */ }
      }
      const down = this._downAt
      this._downAt = null
      if (!down) return
      const moved = Math.hypot(p.x - down.x, p.y - down.y)
      // 拖动不启动；只有短距离轻点才算点击
      if (moved > 6 || Date.now() - down.t > 600) return
      const i = hitTest(this.state, p.x, p.y)
      if (i < 0) return
      const app = this.state.blobs[i] && this.state.blobs[i].item
      if (!app) return
      if (this._clickTimer) clearTimeout(this._clickTimer)
      this._clickTimer = setTimeout(() => {
        this._clickTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onPointerLeave() {
      if (this._pointer.down) return // 拖拽中保持目标点，避免果冻突然被拉回
      this._pointer.x = -9999
      this._pointer.y = -9999
      this._hoverIndex = -1
    },
    onDblClick() {
      // 单击已负责启动；双击只取消待启动，避免重复打开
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
      stepJelly(this.state, dt, this._pointer)
      this.paint()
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
    paint() {
      const ctx = this._ctx
      const state = this.state
      if (!ctx || !state) return
      const w = state.w
      const h = state.h
      ctx.clearRect(0, 0, w, h)

      for (const b of state.blobs) {
        if (!b.points || !b.points.length) continue
        // 外框统一固定尺寸 + 圆角；位置 / 倾角仍来自物理状态，保证果冻漂浮与拖拽手感
        const half = FRAME_SIZE / 2
        const r = Math.min(FRAME_RADIUS, half)
        ctx.save()
        ctx.translate(b.drawX, b.drawY)
        ctx.rotate(b.angle)
        ctx.beginPath()
        ctx.moveTo(-half + r, -half)
        ctx.lineTo(half - r, -half)
        ctx.quadraticCurveTo(half, -half, half, -half + r)
        ctx.lineTo(half, half - r)
        ctx.quadraticCurveTo(half, half, half - r, half)
        ctx.lineTo(-half + r, half)
        ctx.quadraticCurveTo(-half, half, -half, half - r)
        ctx.lineTo(-half, -half + r)
        ctx.quadraticCurveTo(-half, -half, -half + r, -half)
        ctx.closePath()
        ctx.fillStyle = `hsla(${b.hue}, 88%, 74%, ${b.index === this._hoverIndex ? 0.56 : 0.38})`
        ctx.strokeStyle = `hsla(${b.hue}, 88%, 60%, ${b.index === this._hoverIndex ? 0.95 : 0.76})`
        ctx.lineWidth = b.index === this._hoverIndex ? 2.2 : 1.5
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }

      // DOM 图标：位置来自实时物理状态，轻微跟着果冻倾斜但限制角度保证可读
      for (let n = 0; n < this._nodeEls.length; n++) {
        const el = this._nodeEls[n]
        const i = Number(el.getAttribute('data-i'))
        const b = state.blobs[i]
        if (!b) continue
        el.style.transform = `translate3d(${(b.drawX - ICON_SIZE / 2).toFixed(2)}px, ${(b.drawY - ICON_SIZE / 2).toFixed(2)}px, 0) rotate(${b.angle.toFixed(3)}rad)`
      }

      const label = this.$refs.labelEl
      if (label) {
        const b = state.blobs[this._hoverIndex]
        if (b && b.item) {
          label.textContent = this.nameOf(b.item)
          label.style.opacity = '1'
          label.style.transform = `translate3d(${b.drawX.toFixed(2)}px, ${(b.drawY - ICON_SIZE / 2 - 12).toFixed(2)}px, 0) translate(-50%, -100%)`
        } else {
          label.style.opacity = '0'
        }
      }
    }
  }
}
</script>

<style lang="less" scoped>
.jelly-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
  touch-action: none;

  .jelly-canvas {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
  }

  .jelly-node {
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

  .jelly-label {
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

  .jelly-foot {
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
    .jelly-more { color: rgba(255, 196, 160, 0.8); }
  }
}
</style>
