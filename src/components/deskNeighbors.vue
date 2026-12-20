<template>
  <div
    ref="boxEl"
    class="neighbors-box"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <!-- 彩色圆球：半径编码稳定数值、颜色区分「家庭」；rAF 内只写 style，不触发 Vue patch -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setBallEl(node.appIndex, el)"
      class="neighbor-ball"
      :style="ballStyle(node)"
      :title="nameOf(node)"
      @pointerdown.stop="onBallDown(node, $event)"
      @mouseenter="onBallEnter(node)"
      @mouseleave="onBallLeave(node)"
      @click.stop="onBallClick(node)"
    >
      <span class="neighbor-ring"></span>
      <img
        class="neighbor-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="neighbor-label">{{ nameOf(node) }}</span>
    </div>

    <div class="neighbor-foot">
      <span class="neighbor-count">{{ total }} {{ $t('desk.neighbors.apps') }}</span>
      <span class="neighbor-hint">{{ $t('desk.neighbors.hint') }}</span>
      <span v-if="hiddenCount" class="neighbor-more">
        {{ $t('desk.neighbors.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  createNeighborsState,
  stepNeighbors,
  projectNeighbors
} from '@/utils/neighborsLayout.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export default {
  name: 'deskNeighbors',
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
    this.ballEls = []
    // hover/drag 状态刻意放到非响应式实例属性：它们是高频交互，若进 data 会触发
    // Vue 重渲染整组球，:style 用 renderNodes 旧快照写回 DOM（60~70px 瞬跳）——这才是抖动根因。
    // 视觉状态（is-active / is-dragging / zIndex）统一由 rAF 直写 DOM。
    this.hoverIndex = -1
    this.draggingIndex = -1
    this._prevHoverIndex = -1
    this._prevDragIndex = -1
    this._dragStart = null
    this._dragLastAt = 0
    this._suppressClick = false
    // 指针捕获挂在球自身；挂父层会把 click 重定向到父层导致单击打不开应用。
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
    if (this._captureEl && this._capturePointerId !== null) {
      try { this._captureEl.releasePointerCapture(this._capturePointerId) } catch (err) { /* 已自动释放 */ }
    }
    this._captureEl = null
    this._capturePointerId = null
    this.stopLoop()
    this.ballEls = []
    this.state = null
  },
  methods: {
    setBallEl(index, el) {
      if (el) this.ballEls[index] = el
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
    onBallEnter(node) {
      this.hoverIndex = node.appIndex
      // 同步锁定物理锚点：球在鼠标下停住，避免边缘反复进出命中区造成抖动
      if (this.state && this.state.nodes[node.appIndex]) {
        this.state.nodes[node.appIndex].hovered = true
      }
    },
    onBallLeave(node) {
      if (this.hoverIndex === node.appIndex) this.hoverIndex = -1
      if (this.state && this.state.nodes[node.appIndex]) {
        this.state.nodes[node.appIndex].hovered = false
      }
    },
    onBallClick(node) {
      if (this._suppressClick) return
      this.$emit('launch', this.appOf(node))
    },
    // 拖动某个圆球：它成为新的引力核心，其余圆球会向它聚拢
    onBallDown(node, e) {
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
      this._dragLastAt = performance.now()
      try {
        const el = this.ballEls[node.appIndex]
        if (el && el.setPointerCapture) {
          el.setPointerCapture(e.pointerId)
          this._captureEl = el
          this._capturePointerId = e.pointerId
        }
      } catch (err) {
        // 某些合成事件没有活动指针，忽略即可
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
      const now = performance.now()
      const dt = clamp((now - this._dragLastAt) / 1000, 0.008, 0.05)
      n.vx = clamp((pos.x - n.x) / dt, -900, 900)
      n.vy = clamp((pos.y - n.y) / dt, -900, 900)
      n.x = pos.x
      n.y = pos.y
      n.angle += n.spin * dt * 0.4
      this._dragLastAt = now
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
      const moved = start && e
        ? Math.hypot(e.clientX - start.x, e.clientY - start.y)
        : 0
      if (moved > 5) {
        // 拖完不当成点击启动应用；下一个事件循环恢复
        this._suppressClick = true
        if (this._clickTimer) clearTimeout(this._clickTimer)
        this._clickTimer = setTimeout(() => { this._suppressClick = false }, 0)
      }
      this._dragStart = null
    },
    ballStyle(node) {
      const fs = clamp(Math.round(node.size * 0.2), 10, 22)
      // 位置/旋转从实时 state 读，不用 renderNodes 里的旧快照。
      // 这样即使 applicationList 变化等触发偶发重渲染，写回的也是当前位置，不会瞬跳。
      const n = this.state && this.state.nodes[node.appIndex]
      const x = n ? this.state.cx + n.x : node.x
      const y = n ? this.state.cy + n.y : node.y
      const rot = n ? n.angle : node.rotation
      return {
        width: node.size + 'px',
        height: node.size + 'px',
        background: `radial-gradient(circle at 34% 28%, ${node.color} 0%, ${node.dark} 82%)`,
        transform: `translate3d(${x - node.size / 2}px, ${y - node.size / 2}px, 0)`,
        // 层叠统一交给 _tick 里的 DOM 直写（hover 置顶），这里给稳定基线值
        zIndex: Math.round(100 + node.size),
        '--spin': rot + 'deg',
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
      this.state = createNeighborsState(this.applicationList, w, h)
      // 重建会重置 hovered；若鼠标仍停在原球上，恢复锚点避免它突然游走造成抖动
      if (this.hoverIndex >= 0 && this.state.nodes[this.hoverIndex]) {
        this.state.nodes[this.hoverIndex].hovered = true
      }
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.ballEls = []
        // DOM 元素重建，class 缓存失效；用哨兵值强制下一帧重新写 class
        this._prevHoverIndex = -2
        this._prevDragIndex = -2
        this.renderNodes = projectNeighbors(this.state)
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
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      // 30fps 节流：壁纸浮层不需要 60fps，省下的时间留给视频/网页壁纸
      if (now - this.lastFrameAt < 33) return
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      // hover/drag 的 class 与层叠由 rAF 直写 DOM（不再是 Vue 响应式），
      // 只在状态变化时改动相关球，避免每帧 touch 全部节点。
      const hv = this.hoverIndex, dg = this.draggingIndex
      if (hv !== this._prevHoverIndex || dg !== this._prevDragIndex) {
        const prevH = this._prevHoverIndex, prevD = this._prevDragIndex
        if (prevH >= 0 && this.ballEls[prevH]) this.ballEls[prevH].classList.remove('is-active')
        if (prevD >= 0 && this.ballEls[prevD]) this.ballEls[prevD].classList.remove('is-dragging')
        if (hv >= 0 && this.ballEls[hv]) this.ballEls[hv].classList.add('is-active')
        if (dg >= 0 && this.ballEls[dg]) this.ballEls[dg].classList.add('is-dragging')
        this._prevHoverIndex = hv
        this._prevDragIndex = dg
      }

      stepNeighbors(this.state, dt)
      const projected = projectNeighbors(this.state)
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i]
        const el = this.ballEls[p.appIndex]
        if (!el) continue
        el.style.width = p.size + 'px'
        el.style.height = p.size + 'px'
        el.style.transform = `translate3d(${p.x - p.size / 2}px, ${p.y - p.size / 2}px, 0)`
        el.style.zIndex = this.hoverIndex === p.appIndex ? 9999 : Math.round(100 + p.size)
        el.style.setProperty('--spin', p.rotation + 'deg')
        el.style.setProperty('--fs', clamp(Math.round(p.size * 0.2), 10, 22) + 'px')
        el.style.setProperty('--label-color', p.labelColor)
      }
    }
  }
}
</script>

<style lang="less" scoped>
.neighbors-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 18px;
  // 外壳透明：只放彩色圆形，壁纸直接透出来
  background: radial-gradient(ellipse at 50% 50%, rgba(255, 255, 255, 0.08) 0%, rgba(0, 0, 0, 0) 68%);
  cursor: default;
  touch-action: none;
}

.neighbor-ball {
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
  &:hover, &.is-active {
    box-shadow:
      inset -3px -4px 10px rgba(0, 0, 0, 0.14),
      inset 3px 4px 12px rgba(255, 255, 255, 0.62),
      0 0 0 2px rgba(255, 255, 255, 0.85),
      0 10px 24px rgba(8, 26, 54, 0.42);
    .neighbor-icon { transform: scale(1.12); }
  }
  &.is-dragging {
    cursor: grabbing;
    box-shadow:
      inset 0 0 16px rgba(255, 255, 255, 0.35),
      0 0 0 3px rgba(255, 255, 255, 0.95),
      0 16px 32px rgba(8, 26, 54, 0.5);
  }
  // 旋转的虚线环：对应原作「刚体自转、文字保持正立」
  .neighbor-ring {
    position: absolute;
    inset: 7%;
    border-radius: 50%;
    border: 2px dashed rgba(255, 255, 255, 0.42);
    transform: rotate(var(--spin, 0deg));
    pointer-events: none;
  }
  .neighbor-icon {
    position: relative;
    width: 52%;
    height: 52%;
    object-fit: contain;
    border-radius: 18%;
    transition: transform 0.18s ease;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.22));
    pointer-events: none;
  }
  .neighbor-label {
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: 10%;
    font-size: var(--fs, 12px);
    font-weight: 700;
    line-height: 1.05;
    color: var(--label-color, rgba(20, 30, 50, 0.8));
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 1px 1px rgba(255, 255, 255, 0.5);
    pointer-events: none;
  }
}

.neighbor-foot {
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
  .neighbor-count { color: #eaf1ff; font-weight: 600; }
  .neighbor-hint { color: rgba(224, 236, 255, 0.72); }
  .neighbor-more { color: #ffd77a; }
}
</style>
