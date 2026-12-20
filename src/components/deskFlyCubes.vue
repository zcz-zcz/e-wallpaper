<template>
  <div ref="boxEl" class="flycubes-box">
    <!-- 球体层：canvas 每帧重画（径向渐变光照 + 深度雾化），pointer-events:none 不挡图标 -->
    <canvas ref="canvasEl" class="flycubes-canvas"></canvas>

    <!-- 应用图标：位置/尺寸/层级由 rAF 直写；hover 状态同理直写 class，不进响应式 -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setIconEl(node.appIndex, el)"
      class="flycube-node"
      :style="nodeStyle(node)"
      :title="nameOf(node)"
      @mouseenter="onEnter(node)"
      @mouseleave="onLeave(node)"
      @click.stop="onClick(node)"
    >
      <img
        class="flycube-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="flycube-label">{{ nameOf(node) }}</span>
    </div>

    <div class="flycubes-foot">
      <span class="flycubes-count">{{ total }} {{ $t('desk.flycubes.apps') }}</span>
      <span class="flycubes-hint">{{ $t('desk.flycubes.hint') }}</span>
    </div>
  </div>
</template>

<script>
import {
  createFlyCubesState,
  stepFlyCubes,
  sphereView,
  projectFlyCubes
} from '@/utils/flyCubesLayout.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export default {
  name: 'deskFlyCubes',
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
    applicationList() {
      this._lastKeys = null
      this.rebuild()
    }
  },
  created() {
    this.state = null
    this.rafId = null
    this.lastTime = 0
    this.lastFrameAt = 0
    this.iconEls = []
    // hover 是高频交互：普通实例属性，不触发 Vue 重渲染（否则 :style 旧快照写回 DOM 会瞬跳）
    this.hoverIndex = -1
    this._prevHoverIndex = -1
    this._pointerPending = false
    // 鼠标移动轻微改变光向量（保留原作 dynamic light 的交互），用 rAF 合并高频事件
    this._onMouseMove = (e) => {
      if (this._pointerPending || !this.state) return
      this._pointerPending = true
      const cx = e.clientX
      const cy = e.clientY
      requestAnimationFrame(() => {
        this._pointerPending = false
        if (!this.state || !this.$refs.boxEl) return
        const r = this.$refs.boxEl.getBoundingClientRect()
        if (!r.width || !r.height) return
        const nx = clamp((cx - r.left) / r.width * 2 - 1, -1, 1)
        const ny = clamp((cy - r.top) / r.height * 2 - 1, -1, 1)
        // 基础光向量 + 鼠标偏移，归一化
        const lx = 0.28 + nx * 0.55
        const ly = -0.45 + ny * 0.55
        const lz = -0.85
        const m = Math.hypot(lx, ly, lz) || 1
        this.state.light.x = lx / m
        this.state.light.y = ly / m
        this.state.light.z = lz / m
      })
    }
    this._onVisibility = () => {
      if (document.hidden) this.stopLoop()
      else this.startLoop()
    }
  },
  mounted() {
    window.addEventListener('mousemove', this._onMouseMove, { passive: true })
    document.addEventListener('visibilitychange', this._onVisibility)
    this._ro = new ResizeObserver(() => this.rebuild())
    if (this.$refs.boxEl) this._ro.observe(this.$refs.boxEl)
    this.rebuild()
  },
  beforeDestroy() {
    window.removeEventListener('mousemove', this._onMouseMove)
    document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._ro) { this._ro.disconnect(); this._ro = null }
    this.stopLoop()
    this.iconEls = []
    this.state = null
  },
  methods: {
    setIconEl(index, el) {
      if (el) this.iconEls[index] = el
    },
    appOf(node) {
      return (this.applicationList || [])[node.appIndex] || {}
    },
    iconOf(node) {
      const app = this.appOf(node)
      return app.icon || this.fallbackIcon || ''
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
    onEnter(node) {
      this.hoverIndex = node.appIndex
    },
    onLeave(node) {
      if (this.hoverIndex === node.appIndex) this.hoverIndex = -1
    },
    onClick(node) {
      this.$emit('launch', this.appOf(node))
    },
    nodeStyle(node) {
      return {
        width: node.size + 'px',
        height: node.size + 'px',
        // 初始位置用快照；rAF 每帧直写 transform 覆盖，避免 hover 时 Vue patch 瞬跳
        transform: `translate3d(${node.x - node.size / 2}px, ${node.y - node.size / 2}px, 0)`,
        zIndex: node.zIndex,
        opacity: node.alpha
      }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.state = createFlyCubesState(this.applicationList, w, h)
      const keys = this.state.cubes.filter(c => c.appIndex >= 0).map(c => c.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.iconEls = []
        this._prevHoverIndex = -2 // 哨兵：强制下一帧重写全部 class
        this.renderNodes = projectFlyCubes(this.state)
        this.total = this.state.total
      }
      this._resizeCanvas(w, h)
      this.startLoop()
    },
    _resizeCanvas(w, h) {
      const cv = this.$refs.canvasEl
      if (!cv) return
      const dpr = Math.min(1.5, window.devicePixelRatio || 1)
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      const ctx = cv.getContext('2d')
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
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
    _drawCubes() {
      const cv = this.$refs.canvasEl
      if (!cv || !this.state) return
      const ctx = cv.getContext('2d')
      if (!ctx) return
      const { w, h } = this.state.view
      ctx.clearRect(0, 0, w, h)

      // 由远及近画：先算每球当前帧的投影与深度，再排序，近处盖住远处
      const drawn = []
      for (let i = 0; i < this.state.cubes.length; i++) {
        const c = this.state.cubes[i]
        drawn.push({ c, p: sphereView(c, this.state) })
      }
      drawn.sort((a, b) => b.p.depth - a.p.depth)

      for (let i = 0; i < drawn.length; i++) {
        const { c, p } = drawn[i]
        const [r, g, b] = c.color
        // hover 的主球提亮，其余保持原明暗
        const boost = (!c.isDecor && this.hoverIndex === c.appIndex) ? 1.22 : 1
        const sh = clamp(p.shade * boost, 0, 1)
        const cr = Math.round(r * sh), cg = Math.round(g * sh), cb = Math.round(b * sh)
        // 径向渐变球体：高光点（偏光源方向）亮 → 球体边缘暗，模拟立体光照
        const g0 = ctx.createRadialGradient(p.hx, p.hy, p.radius * 0.06, p.cx, p.cy, p.radius)
        g0.addColorStop(0, `rgb(${Math.min(255, cr + 70)},${Math.min(255, cg + 70)},${Math.min(255, cb + 70)})`)
        g0.addColorStop(0.45, `rgb(${cr},${cg},${cb})`)
        g0.addColorStop(1, `rgb(${Math.round(cr * 0.42)},${Math.round(cg * 0.42)},${Math.round(cb * 0.42)})`)
        ctx.globalAlpha = c.isDecor ? p.alpha * 0.62 : p.alpha
        ctx.beginPath()
        ctx.arc(p.cx, p.cy, p.radius, 0, Math.PI * 2)
        ctx.closePath()
        ctx.fillStyle = g0
        ctx.fill()
        if (!c.isDecor && this.hoverIndex === c.appIndex) {
          ctx.globalAlpha = p.alpha * 0.9
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      if (now - this.lastFrameAt < 33) return // 30fps 节流
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      // hover class 由 rAF 直写，只在变化时改相关图标
      const hv = this.hoverIndex
      if (hv !== this._prevHoverIndex) {
        const prev = this._prevHoverIndex
        if (prev >= 0 && this.iconEls[prev]) this.iconEls[prev].classList.remove('is-active')
        if (hv >= 0 && this.iconEls[hv]) this.iconEls[hv].classList.add('is-active')
        this._prevHoverIndex = hv
      }

      stepFlyCubes(this.state, dt)
      const projected = projectFlyCubes(this.state)
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i]
        const el = this.iconEls[p.appIndex]
        if (!el) continue
        el.style.transform = `translate3d(${p.x - p.size / 2}px, ${p.y - p.size / 2}px, 0)`
        el.style.width = p.size + 'px'
        el.style.height = p.size + 'px'
        el.style.opacity = p.alpha
        // hover 置顶，避免被近处球体的图标盖住
        el.style.zIndex = this.hoverIndex === p.appIndex ? 9999 : p.zIndex
      }
      this._drawCubes()
    }
  }
}
</script>

<style lang="less" scoped>
.flycubes-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  // 外壳透明：球体与图标直接浮在壁纸上
  cursor: default;
}

.flycubes-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
}

.flycube-node {
  position: absolute;
  left: 0;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  will-change: transform, opacity;
  .flycube-icon {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.6));
    transition: transform 0.18s ease;
    pointer-events: none;
  }
  .flycube-label {
    position: absolute;
    left: 50%;
    top: 100%;
    transform: translate(-50%, -4px);
    max-width: 150px;
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(16, 22, 38, 0.9);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.2;
    color: #fff;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transition: opacity 0.16s ease, transform 0.16s ease;
    pointer-events: none;
  }
  &.is-active {
    .flycube-icon { transform: scale(1.18); }
    .flycube-label { opacity: 1; transform: translate(-50%, 2px); }
  }
}

.flycubes-foot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  font-size: 11px;
  letter-spacing: 0.5px;
  pointer-events: none;
  z-index: 99999;
  .flycubes-count { color: #fff3d6; font-weight: 600; text-shadow: 0 1px 4px #000; }
  .flycubes-hint { color: rgba(224, 236, 255, 0.78); text-shadow: 0 1px 4px #000; }
}
</style>
