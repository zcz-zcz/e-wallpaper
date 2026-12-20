<template>
  <div ref="boxEl" class="shadows-box">
    <!-- 阴影层：canvas 每帧重画（方块投影 + 光源光晕），pointer-events:none 不挡图标点击 -->
    <canvas ref="canvasEl" class="shadows-canvas"></canvas>

    <!-- 彩色方块：背景/旋转由 rAF 直写 CSS 变量；图标反向旋转保持正立；hover 状态同理直写 class -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setBoxEl(node.appIndex, el)"
      class="shadow-node"
      :style="nodeStyle(node)"
      :title="nameOf(node)"
      @mouseenter="onEnter(node)"
      @mouseleave="onLeave(node)"
      @click.stop="onClick(node)"
    >
      <span class="shadow-face"></span>
      <img
        class="shadow-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="shadow-label">{{ nameOf(node) }}</span>
    </div>

    <div class="shadows-foot">
      <span class="shadows-count">{{ total }} {{ $t('desk.shadows.apps') }}</span>
      <span class="shadows-hint">{{ $t('desk.shadows.hint') }}</span>
    </div>
  </div>
</template>

<script>
import {
  createShadowState,
  stepShadow,
  projectShadow,
  shadowQuads
} from '@/utils/shadowLayout.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export default {
  name: 'deskShadows',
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
    this.boxEls = []
    // hover / 鼠标是高频交互：普通实例属性，不触发 Vue 重渲染（否则 :style 旧快照写回 DOM 会瞬跳）
    this.hoverIndex = -1
    this._shadowAlphas = [] // 每块阴影淡出系数：hover 时只留当前块，避免一堆阴影交错
    this._prevHoverIndex = -1
    this._pointerPending = false
    this._onMouseMove = (e) => {
      if (this._pointerPending || !this.state) return
      this._pointerPending = true
      const cx = e.clientX
      const cy = e.clientY
      requestAnimationFrame(() => {
        this._pointerPending = false
        const el = this.$refs.boxEl
        if (!el || !this.state) return
        const r = el.getBoundingClientRect()
        this.state.light.x = clamp(cx - r.left, 0, r.width)
        this.state.light.y = clamp(cy - r.top, 0, r.height)
      })
    }
    this._onVisibility = () => {
      if (document.hidden) this.stopLoop()
      else this.startLoop()
    }
  },
  mounted() {
    // 壁纸窗口里用 window 级 mousemove 取鼠标（宿主模式 / helper 转发都能收到），再换算到画框坐标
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
    this.boxEls = []
    this.state = null
  },
  methods: {
    setBoxEl(index, el) {
      if (el) this.boxEls[index] = el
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
        zIndex: Math.round(100 + node.size),
        '--spin': node.spin + 'deg',
        '--box-color': node.color
      }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.state = createShadowState(this.applicationList, w, h)
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.boxEls = []
        this._shadowAlphas = new Array(this.state.nodes.length).fill(1)
        this._prevHoverIndex = -2 // 哨兵：强制下一帧重写全部 class
        this.renderNodes = projectShadow(this.state)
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
    _drawShadows() {
      const cv = this.$refs.canvasEl
      if (!cv || !this.state) return
      const ctx = cv.getContext('2d')
      if (!ctx) return
      const { w, h } = this.state.view
      const light = this.state.light
      ctx.clearRect(0, 0, w, h)

      // 每个方块沿背离光源方向投射 1 条渐隐阴影。
      // hover 时只保留当前方块的阴影（其余淡到极弱），避免一堆阴影叠在一起。
      const hv = this.hoverIndex
      for (let i = 0; i < this.state.nodes.length; i++) {
        const n = this.state.nodes[i]
        const targetAlpha = (hv < 0 || hv === i) ? 1 : 0.08
        const cur = this._shadowAlphas[i] == null ? 1 : this._shadowAlphas[i]
        const a = cur + (targetAlpha - cur) * 0.2
        this._shadowAlphas[i] = a
        if (a < 0.02) continue

        const quads = shadowQuads(n, light)
        for (let k = 0; k < quads.length; k++) {
          const q = quads[k]
          ctx.globalAlpha = a
          const g = ctx.createLinearGradient(q.x0, q.y0, q.ex, q.ey)
          // 0 处深、0.12 之后透明 —— 阴影短而柔，非硬长条
          g.addColorStop(0, n.shadow)
          g.addColorStop(0.12, 'transparent')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.moveTo(q.x0, q.y0)
          ctx.lineTo(q.x1, q.y1)
          ctx.lineTo(q.qx, q.qy)
          ctx.lineTo(q.ex, q.ey)
          ctx.closePath()
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1

      // 光源：白色径向光晕 + 中心亮点（复刻原作 renderLight）
      const lg = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, 54)
      lg.addColorStop(0, 'rgba(255,255,255,0.92)')
      lg.addColorStop(0.18, 'rgba(230,240,255,0.42)')
      lg.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = lg
      ctx.beginPath()
      ctx.arc(light.x, light.y, 54, 0, Math.PI * 2)
      ctx.fill()
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      if (now - this.lastFrameAt < 33) return // 30fps 节流
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      // hover class 由 rAF 直写，只在变化时改相关方块
      const hv = this.hoverIndex
      if (hv !== this._prevHoverIndex) {
        const prev = this._prevHoverIndex
        if (prev >= 0 && this.boxEls[prev]) this.boxEls[prev].classList.remove('is-active')
        if (hv >= 0 && this.boxEls[hv]) this.boxEls[hv].classList.add('is-active')
        this._prevHoverIndex = hv
      }

      stepShadow(this.state, dt)
      const projected = projectShadow(this.state)
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i]
        const el = this.boxEls[p.appIndex]
        if (!el) continue
        el.style.transform = `translate3d(${p.x - p.size / 2}px, ${p.y - p.size / 2}px, 0)`
        el.style.setProperty('--spin', p.spin + 'deg')
        el.style.zIndex = this.hoverIndex === p.appIndex ? 9999 : Math.round(100 + p.size)
      }
      this._drawShadows()
    }
  }
}
</script>

<style lang="less" scoped>
.shadows-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  // 外壳透明：方块与阴影直接浮在壁纸上
  cursor: default;
}

.shadows-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
}

.shadow-node {
  position: absolute;
  left: 0;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  will-change: transform;
  .shadow-face {
    position: absolute;
    inset: 0;
    background: var(--box-color, #409eff);
    opacity: 0.82;
    transform: rotate(var(--spin, 0deg));
    border-radius: 8%;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
    will-change: transform;
    transition: opacity 0.18s ease;
  }
  .shadow-icon {
    position: relative;
    z-index: 1;
    width: 54%;
    height: 54%;
    object-fit: contain;
    // 反向旋转抵消方块自转，图标始终正立可读
    transform: rotate(calc(var(--spin, 0deg) * -1));
    filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.45));
    transition: transform 0.18s ease;
    pointer-events: none;
  }
  .shadow-label {
    position: absolute;
    left: 50%;
    top: 100%;
    transform: translate(-50%, -4px);
    max-width: 130px;
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(16, 22, 38, 0.88);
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
  &:hover, &.is-active {
    .shadow-face { opacity: 0.96; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.5), 0 0 16px rgba(255, 255, 255, 0.3); }
    .shadow-icon { transform: rotate(calc(var(--spin, 0deg) * -1)) scale(1.12); }
    .shadow-label { opacity: 1; transform: translate(-50%, 0); }
  }
}

.shadows-foot {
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
  .shadows-count { color: #eaf1ff; font-weight: 600; }
  .shadows-hint { color: rgba(224, 236, 255, 0.72); }
}
</style>
