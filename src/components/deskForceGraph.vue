<template>
  <div
    ref="boxEl"
    class="force-box"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <!-- 连线层：canvas 每帧重画（力导向图的边），pointer-events:none 不挡节点 -->
    <canvas ref="edgeCanvas" class="force-edges"></canvas>

    <!-- 节点球：图标浮在球心；位置由 rAF 直写，不触发 Vue patch -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setNodeEl(node.appIndex, el)"
      class="force-node"
      :class="{ 'is-hub': node.isHub }"
      :style="ballStyle(node)"
      :title="nameOf(node)"
      @pointerdown.stop="onNodeDown(node, $event)"
      @mouseenter="onNodeEnter(node)"
      @mouseleave="onNodeLeave(node)"
      @click.stop="onNodeClick(node)"
      @dblclick.stop="onNodeDblClick(node)"
    >
      <img
        class="force-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="force-label">{{ nameOf(node) }}</span>
    </div>

    <div class="force-foot">
      <span class="force-count">{{ total }} {{ $t('desk.forcegraph.apps') }}</span>
      <span class="force-hint">{{ $t('desk.forcegraph.hint') }}</span>
      <span v-if="hiddenCount" class="force-more">
        {{ $t('desk.forcegraph.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  createForceGraphState,
  stepForceGraph,
  projectForceGraph
} from '@/utils/forceGraphLayout.js'
import { getMusicPulse } from '@/utils/musicPulse.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const TAU = Math.PI * 2

export default {
  name: 'deskForceGraph',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      renderNodes: [],
      total: 0,
      hiddenCount: 0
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
    this.nodeEls = []
    this._clickTimer = null
    this._clickTimer2 = null
    // hover/drag 是高频交互：放普通实例属性，避免进 data 触发 Vue patch 与 rAF 直写打架（抖动教训）
    this.hoverIndex = -1
    this.draggingIndex = -1
    this._prevHoverIndex = -1
    this._prevDragIndex = -1
    this._dragStart = null
    this._suppressClick = false
    // 指针捕获必须挂在节点自身：挂父层会把 pointerup/click 重定向到父层，节点 @click 收不到，
    // 表现就是「单击图标打不开应用」。拖动仍能在父层收到冒泡的 pointermove。
    this._captureEl = null
    this._capturePointerId = null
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
    if (this._captureEl && this._capturePointerId !== null) {
      try { this._captureEl.releasePointerCapture(this._capturePointerId) } catch (err) { /* 已自动释放 */ }
    }
    this._captureEl = null
    this._capturePointerId = null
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
    onNodeEnter(node) {
      this.hoverIndex = node.appIndex
      if (this.state && this.state.nodes[node.appIndex]) {
        this.state.nodes[node.appIndex].hovered = true
      }
    },
    onNodeLeave(node) {
      if (this.hoverIndex === node.appIndex) this.hoverIndex = -1
      if (this.state && this.state.nodes[node.appIndex]) {
        this.state.nodes[node.appIndex].hovered = false
      }
    },
    // 单击延迟 220ms：双击时取消待执行的启动，避免双击重复启动应用
    onNodeClick(node) {
      if (this._suppressClick) return
      const app = this.appOf(node)
      if (this._clickTimer) clearTimeout(this._clickTimer)
      this._clickTimer = setTimeout(() => {
        this._clickTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    // 双击仅取消待启动（已无解锁语义），避免双击重复启动应用
    onNodeDblClick() {
      if (this._clickTimer) { clearTimeout(this._clickTimer); this._clickTimer = null }
    },
    onNodeDown(node, e) {
      if (!this.state || !e) return
      const s = this.state
      const n = s.nodes[node.appIndex]
      if (!n) return
      const pos = this.localPoint(e)
      n.x = pos.x
      n.y = pos.y
      n.vx = 0
      n.vy = 0
      n.dragging = true
      s.dragIndex = node.appIndex
      this.draggingIndex = node.appIndex
      this._dragStart = { x: e.clientX, y: e.clientY }
      try {
        const el = this.nodeEls[node.appIndex]
        if (el && el.setPointerCapture) {
          el.setPointerCapture(e.pointerId)
          this._captureEl = el
          this._capturePointerId = e.pointerId
        }
      } catch (err) {
        // 合成事件可能没有活动指针，忽略
      }
    },
    localPoint(e) {
      const s = this.state
      const rect = this.$refs.boxEl.getBoundingClientRect()
      return {
        x: (e.clientX - rect.left) - s.cx,
        y: (e.clientY - rect.top) - s.cy
      }
    },
    onPointerMove(e) {
      const s = this.state
      if (!s || s.dragIndex < 0 || document.hidden) return
      const n = s.nodes[s.dragIndex]
      if (!n) return
      const pos = this.localPoint(e)
      n.x = pos.x
      n.y = pos.y
      n.vx = 0
      n.vy = 0
    },
    onPointerUp(e) {
      const s = this.state
      if (!s || s.dragIndex < 0) return
      const n = s.nodes[s.dragIndex]
      if (n) n.dragging = false
      s.dragIndex = -1
      this.draggingIndex = -1
      try {
        if (this._captureEl && this._captureEl.releasePointerCapture) {
          this._captureEl.releasePointerCapture(
            this._capturePointerId !== null ? this._capturePointerId : (e && e.pointerId)
          )
        }
      } catch (err) {
        // 指针可能已自动释放
      }
      this._captureEl = null
      this._capturePointerId = null
      const start = this._dragStart
      const moved = start && e ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 0
      if (moved > 5) {
        // 拖动只临时移动节点：抑制 click 避免松手误启动，松手后立即恢复受力重排
        this._suppressClick = true
        if (this._clickTimer) { clearTimeout(this._clickTimer); this._clickTimer = null }
        if (this._clickTimer2) clearTimeout(this._clickTimer2)
        this._clickTimer2 = setTimeout(() => { this._suppressClick = false; this._clickTimer2 = null }, 0)
      }
      this._dragStart = null
    },
    ballStyle(node) {
      const n = this.state && this.state.nodes[node.appIndex]
      const x = n ? this.state.cx + n.x : node.x
      const y = n ? this.state.cy + n.y : node.y
      const size = n ? n.r * 2 : node.size
      const fs = clamp(Math.round(size * 0.19), 10, 20)
      return {
        width: size + 'px',
        height: size + 'px',
        background: `radial-gradient(circle at 34% 28%, ${node.color} 0%, ${node.dark} 84%)`,
        transform: `translate3d(${x - size / 2}px, ${y - size / 2}px, 0)`,
        zIndex: Math.round(100 + size),
        '--fs': fs + 'px',
        '--label-color': node.labelColor
      }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.state = createForceGraphState(this.applicationList, w, h)
      // 尺寸变化会重建物理状态，但鼠标可能仍停在原节点上：恢复锚点避免它突然游走
      if (this.hoverIndex >= 0 && this.state.nodes[this.hoverIndex]) {
        this.state.nodes[this.hoverIndex].hovered = true
      }
      // canvas 用 dpr≤1.5，避免高分屏下每帧重画过量像素
      const cv = this.$refs.edgeCanvas
      if (cv) {
        const dpr = clamp(window.devicePixelRatio || 1, 1, 1.5)
        cv.width = Math.round(w * dpr)
        cv.height = Math.round(h * dpr)
        cv.style.width = w + 'px'
        cv.style.height = h + 'px'
        const ctx = cv.getContext('2d')
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.nodeEls = []
        this._prevHoverIndex = -2 // 哨兵：强制下一帧刷新 class
        this._prevDragIndex = -2
        this.renderNodes = projectForceGraph(this.state).nodes
        this.total = this.state.total
        this.hiddenCount = this.state.hiddenCount
      }
      this.startLoop()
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
    // 律动全部落在连线上：低频越强，驻波振幅越大，波纹沿连线流动
    _drawEdges(edges, beat) {
      const cv = this.$refs.edgeCanvas
      if (!cv) return
      const ctx = cv.getContext('2d')
      if (!ctx) return
      const s = this.state
      const { w, h } = s.view
      const b = clamp(Number(beat) || 0, 0, 1)
      const amp = b * 13 * s.scaleRef // 无音乐时振幅 0，连线是直线
      const phaseTime = s.time * 5
      const SEG = 16
      ctx.clearRect(0, 0, w, h)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const lineColor = `rgba(190,212,255,${(0.34 + b * 0.28).toFixed(3)})`
      const lineWidth = 1.2 + b * 0.6
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]
        const dx = e.x2 - e.x1
        const dy = e.y2 - e.y1
        const len = Math.hypot(dx, dy) || 1
        // 法向偏移：两端固定在节点上，中间按 sin(πu) 包络形成驻波
        const nx = -dy / len
        const ny = dx / len
        const phase = (e.seed || 0) * TAU
        ctx.beginPath()
        for (let k = 0; k <= SEG; k++) {
          const u = k / SEG
          const off = amp * Math.sin(Math.PI * u) * Math.sin(u * Math.PI * 3 - phaseTime + phase)
          const px = e.x1 + dx * u + nx * off
          const py = e.y1 + dy * u + ny * off
          if (k === 0) ctx.moveTo(px, py)
          else ctx.lineTo(px, py)
        }
        ctx.strokeStyle = e.hover ? 'rgba(255,255,255,0.82)' : lineColor
        ctx.lineWidth = e.hover ? 2 : lineWidth
        ctx.stroke()
      }
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      // 30fps 节流：壁纸浮层不需要 60fps
      if (now - this.lastFrameAt < 33) return
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      // 共享单例，不进 data：音乐强度每帧变化不应触发 Vue patch
      const beat = getMusicPulse().level
      stepForceGraph(this.state, dt, beat)
      const projected = projectForceGraph(this.state, beat)
      const hv = this.hoverIndex
      const dg = this.draggingIndex

      // hover / drag 的 class 与层叠统一由 rAF 直写（不进响应式 data）
      if (hv !== this._prevHoverIndex || dg !== this._prevDragIndex) {
        const prevH = this._prevHoverIndex
        const prevD = this._prevDragIndex
        if (prevH >= 0 && this.nodeEls[prevH]) this.nodeEls[prevH].classList.remove('is-active')
        if (prevD >= 0 && this.nodeEls[prevD]) this.nodeEls[prevD].classList.remove('is-dragging')
        if (hv >= 0 && this.nodeEls[hv]) this.nodeEls[hv].classList.add('is-active')
        if (dg >= 0 && this.nodeEls[dg]) this.nodeEls[dg].classList.add('is-dragging')
        this._prevHoverIndex = hv
        this._prevDragIndex = dg
      }
      const projectedNodes = projected.nodes
      for (let i = 0; i < projectedNodes.length; i++) {
        const p = projectedNodes[i]
        const el = this.nodeEls[p.appIndex]
        if (!el) continue
        const size = p.size
        el.style.width = size + 'px'
        el.style.height = size + 'px'
        el.style.transform = `translate3d(${p.x - size / 2}px, ${p.y - size / 2}px, 0)`
        el.style.zIndex = hv === p.appIndex ? 9999 : Math.round(100 + size)
        el.style.setProperty('--fs', clamp(Math.round(size * 0.19), 10, 20) + 'px')
        el.style.setProperty('--label-color', p.labelColor)
      }
      this._drawEdges(projected.edges, beat)
    }
  }
}
</script>

<style lang="less" scoped>
.force-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 18px;
  // 外壳透明：只放节点与连线，壁纸直接透出来
  background: radial-gradient(ellipse at 50% 50%, rgba(255, 255, 255, 0.06) 0%, rgba(0, 0, 0, 0) 68%);
  cursor: default;
  touch-action: none;
}

.force-edges {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 1;
  pointer-events: none;
}

.force-node {
  position: absolute;
  left: 0;
  top: 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    inset -3px -4px 10px rgba(0, 0, 0, 0.22),
    inset 3px 4px 10px rgba(255, 255, 255, 0.45),
    0 7px 18px rgba(8, 26, 54, 0.3);
  cursor: grab;
  will-change: transform, width, height;
  transition: box-shadow 0.18s ease;
  &.is-hub {
    box-shadow:
      inset -2px -3px 8px rgba(0, 0, 0, 0.18),
      inset 2px 3px 8px rgba(255, 255, 255, 0.5),
      0 0 0 1px rgba(255, 255, 255, 0.38),
      0 8px 20px rgba(8, 26, 54, 0.34);
    .force-icon { width: 50%; height: 50%; }
  }
  &:hover,
  &.is-active {
    box-shadow:
      inset -3px -4px 10px rgba(0, 0, 0, 0.14),
      inset 3px 4px 12px rgba(255, 255, 255, 0.62),
      0 0 0 2px rgba(255, 255, 255, 0.85),
      0 10px 24px rgba(8, 26, 54, 0.42);
    .force-icon { transform: scale(1.12); }
    .force-label { opacity: 1; }
  }
  &.is-dragging {
    cursor: grabbing;
    box-shadow:
      inset 0 0 16px rgba(255, 255, 255, 0.35),
      0 0 0 3px rgba(255, 255, 255, 0.95),
      0 16px 32px rgba(8, 26, 54, 0.5);
  }
  .force-icon {
    position: relative;
    width: 54%;
    height: 54%;
    object-fit: contain;
    border-radius: 18%;
    transition: transform 0.18s ease;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.22));
    pointer-events: none;
  }
  .force-label {
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: 9%;
    font-size: var(--fs, 12px);
    font-weight: 700;
    line-height: 1.05;
    color: var(--label-color, rgba(20, 30, 50, 0.8));
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 1px 1px rgba(255, 255, 255, 0.5);
    opacity: 0.92;
    pointer-events: none;
  }
}

.force-foot {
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
  .force-count { color: #eaf1ff; font-weight: 600; }
  .force-hint { color: rgba(224, 236, 255, 0.72); }
  .force-more { color: #ffd77a; }
}
</style>
