<template>
  <div ref="boxEl" class="fizz-box">
    <!-- 粒子层：canvas 直绘，30fps rAF，不触发 Vue patch -->
    <canvas ref="canvasEl" class="fizz-canvas" aria-hidden="true"></canvas>

    <!-- 两排点阵：每个点即一个应用图标，位置由 rAF 直写 transform -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setNodeEl(node.appIndex, el)"
      class="fizz-node"
      :title="nameOf(node)"
      @mouseenter="onNodeEnter(node)"
      @mouseleave="onNodeLeave(node)"
      @click.stop="onNodeClick(node)"
      @dblclick.stop="onNodeDblClick"
    >
      <span class="fizz-halo"></span>
      <img
        class="fizz-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="fizz-label">{{ nameOf(node) }}</span>
    </div>

    <div class="fizz-foot">
      <span class="fizz-count">{{ total }} {{ $t('desk.fizz.apps') }}</span>
      <span class="fizz-hint">{{ $t('desk.fizz.hint') }}</span>
    </div>
  </div>
</template>

<script>
import {
  createFizzState,
  layoutFizz,
  stepFizz,
  projectFizz
} from '@/utils/fizzLayout.js'
import { getMusicPulse } from '@/utils/musicPulse.js'

export default {
  name: 'deskFizzualizer',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      renderNodes: [],
      total: 0
    }
  },
  watch: {
    applicationList() { this.rebuild() }
  },
  created() {
    this.state = null
    this.rafId = null
    this.lastTime = 0
    this.lastFrameAt = 0
    this.nodeEls = []
    this._clickTimer = null
    this._clickTimer2 = null
    // hover 放普通实例属性，避免进 data 触发 patch 与 rAF 直写打架
    this.hoverIndex = -1
    this._prevHoverIndex = -2
    this._onVisibility = () => {
      if (document.hidden) this.stopLoop()
      else this.startLoop()
    }
  },
  mounted() {
    document.addEventListener('visibilitychange', this._onVisibility)
    this._ro = new ResizeObserver(() => this.rebuild())
    if (this.$refs.boxEl) this._ro.observe(this.$refs.boxEl)
    this.rebuild()
  },
  beforeDestroy() {
    document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._ro) { this._ro.disconnect(); this._ro = null }
    if (this._clickTimer) { clearTimeout(this._clickTimer); this._clickTimer = null }
    if (this._clickTimer2) { clearTimeout(this._clickTimer2); this._clickTimer2 = null }
    this.stopLoop()
    this.nodeEls = []
    this.state = null
  },
  methods: {
    setNodeEl(index, el) {
      if (el) this.nodeEls[index] = el
    },
    appOf(node) {
      return (this.applicationList || [])[node.appIndex] || {}
    },
    iconOf(node) {
      return this.appOf(node).icon || this.fallbackIcon || ''
    },
    nameOf(node) {
      return this.appOf(node).name || ''
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.fallback === '1') return
      el.dataset.fallback = '1'
      el.src = this.fallbackIcon
    },
    onNodeEnter(node) { this.hoverIndex = node.appIndex },
    onNodeLeave(node) {
      if (this.hoverIndex === node.appIndex) this.hoverIndex = -1
    },
    // 单击延迟 220ms：双击时取消待执行的启动，避免双击重复启动应用
    onNodeClick(node) {
      if (this._clickTimer) clearTimeout(this._clickTimer)
      this._clickTimer = setTimeout(() => {
        this._clickTimer = null
        this.$emit('launch', this.appOf(node))
      }, 220)
    },
    onNodeDblClick() {
      if (this._clickTimer) { clearTimeout(this._clickTimer); this._clickTimer = null }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      if (!this.state) this.state = createFizzState(this.applicationList, w, h)
      else layoutFizz(this.state, w, h)
      this._setupCanvas(w, h)
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.nodeEls = []
        this._prevHoverIndex = -2
        this.renderNodes = this.state.nodes.map(n => ({ key: n.key, appIndex: n.appIndex }))
        this.total = this.state.nodes.length
      }
      this.startLoop()
    },
    _setupCanvas(w, h) {
      const cv = this.$refs.canvasEl
      if (!cv) return
      // DPR 上限 1.5，避免高分屏拖拽时填充率爆掉
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      const cw = Math.max(1, Math.round(w * dpr))
      const ch = Math.max(1, Math.round(h * dpr))
      if (cv.width !== cw || cv.height !== ch) {
        cv.width = cw
        cv.height = ch
        cv.style.width = w + 'px'
        cv.style.height = h + 'px'
      }
      if (!this.ctx) this.ctx = cv.getContext('2d')
      if (this.ctx) this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    },
    startLoop() {
      if (this.rafId != null || !this.state) return
      this.lastTime = 0
      this.lastFrameAt = 0
      this.rafId = requestAnimationFrame(this._tick)
    },
    stopLoop() {
      if (this.rafId != null) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      this.lastTime = 0
      this.lastFrameAt = 0
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      if (now - this.lastFrameAt < 33) return // 30fps 节流
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      const pulse = getMusicPulse()
      stepFizz(this.state, dt, pulse.level, pulse.isPlaying)
      const view = projectFizz(this.state)

      // hover 的 class 由 rAF 直写，只在变化时改相关节点
      const hv = this.hoverIndex
      if (hv !== this._prevHoverIndex) {
        if (this._prevHoverIndex >= 0 && this.nodeEls[this._prevHoverIndex]) {
          this.nodeEls[this._prevHoverIndex].classList.remove('is-active')
        }
        if (hv >= 0 && this.nodeEls[hv]) this.nodeEls[hv].classList.add('is-active')
        this._prevHoverIndex = hv
      }

      for (let i = 0; i < view.nodes.length; i++) {
        const p = view.nodes[i]
        const el = this.nodeEls[p.appIndex]
        if (!el) continue
        // 尺寸固定为基准直径，律动缩放交给 transform：避免每帧改宽高触发 layout
        const base = p.r * 2
        if (el._fizzBase !== base) {
          el._fizzBase = base
          el.style.width = base + 'px'
          el.style.height = base + 'px'
        }
        el.style.transform = 'translate3d(' + (p.x - base / 2).toFixed(2) + 'px,' + (p.y - base / 2).toFixed(2) + 'px,0) scale(' + p.scale.toFixed(3) + ')'
        el.style.opacity = p.alpha.toFixed(3)   // 入场淡入由 rAF 直写，不进 Vue patch
        const halo = el.firstElementChild
        if (halo) halo.style.opacity = p.glow.toFixed(3)
        const icon = el.querySelector('.fizz-icon')
        if (icon) icon.style.opacity = (0.42 + 0.58 * p.glow).toFixed(3)
      }

      this._drawParticles(view)
    },
    _drawParticles(view) {
      const ctx = this.ctx
      if (!ctx) return
      const w = this.state.w
      const h = this.state.h
      ctx.clearRect(0, 0, w, h)
      const ps = view.particles
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i]
        const life = p.life / p.maxLife
        const a = Math.min(1, life * p.bright * 1.25)
        ctx.fillStyle = 'rgba(228, 238, 255, ' + a.toFixed(3) + ')'
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * life), 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
}
</script>

<style lang="less" scoped>
.fizz-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.fizz-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 1;
}
.fizz-node {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 2;
  opacity: 0;   /* 入场动画接管，首帧前不闪现 */
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(176, 208, 255, 0.20);
  border-radius: 50%;
  background: radial-gradient(circle at 50% 26%, rgba(126, 172, 242, 0.20) 0%, rgba(18, 28, 50, 0.46) 74%);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.04), 0 2px 8px rgba(0, 0, 0, 0.28);
  transition: border-color 0.18s ease, background 0.18s ease;
  will-change: transform;
  cursor: pointer;
  .fizz-halo {
    position: absolute;
    inset: -34%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(150, 195, 255, 0.30) 0%, rgba(120, 170, 255, 0.10) 44%, transparent 72%);
    opacity: 0.10;
    pointer-events: none;
  }
  /* 边距：图标只占节点 76%，四周留出呼吸空间（百分比按节点自身尺寸算） */
  .fizz-icon {
    position: absolute;
    left: 12%;
    top: 12%;
    width: 76%;
    height: 76%;
    border-radius: 26%;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
  }
  .fizz-label {
    position: absolute;
    top: calc(100% + 4px);
    left: 50%;
    transform: translateX(-50%);
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    line-height: 1.2;
    color: rgba(232, 240, 255, 0.92);
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
    opacity: 0;
    transition: opacity 0.16s ease;
    pointer-events: none;
  }
  &:hover,
  &.is-active {
    border-color: rgba(186, 220, 255, 0.58);
    background: radial-gradient(circle at 50% 26%, rgba(150, 196, 255, 0.30) 0%, rgba(24, 38, 66, 0.52) 74%);
  }
  &:hover .fizz-label,
  &.is-active .fizz-label { opacity: 1; }
  &.is-active .fizz-halo { opacity: 1 !important; }
}
.fizz-foot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 6px;
  z-index: 3;
  display: flex;
  justify-content: center;
  gap: 14px;
  font-size: 10px;
  letter-spacing: 0.08em;
  color: rgba(215, 226, 245, 0.42);
  pointer-events: none;
}
</style>
