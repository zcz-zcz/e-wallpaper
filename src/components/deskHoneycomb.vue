<template>
  <div
    ref="boxEl"
    class="honeycomb-box"
    :class="{ 'is-dragging': dragging, 'is-blooming': blooming }"
    tabindex="0"
    @pointerdown="onPointerDown"
    @wheel.prevent="onWheel"
    @keydown="onKeyDown"
  >
    <div ref="stageEl" class="honeycomb-stage">
      <!-- 一个圆形底座 = 一个桌面应用；3 个一行 + 4 个错位一行，按球面距离缩放 -->
      <div
        v-for="(node, i) in nodes"
        :key="node.key"
        class="hc-app"
        :class="{ hover: hoverIndex === i, selected: selectedIndex === i }"
        :style="staticStyle(node)"
        @mouseenter="hoverIndex = i"
        @mouseleave="onAppLeave(i)"
        @click="onAppClick(node)"
        @dblclick="onAppDblClick"
      >
        <span class="hc-disc"></span>
        <img
          :src="iconOf(node.item)"
          class="hc-icon"
          alt=""
          draggable="false"
          @error="onIconError"
        >
        <span v-if="pulseIndex === i" :key="pulseKey" class="hc-pulse"></span>
      </div>

      <!-- 名字标签独立一层，不跟着图标一起缩放，保证可读 -->
      <div v-show="activeIndex >= 0" ref="tagEl" class="hc-tag">
        {{ activeName }}
      </div>
    </div>

    <div class="honeycomb-foot">
      <span>{{ $t('desk.honeycomb.hint') }}</span>
      <span v-if="hiddenCount" class="honeycomb-more">
        {{ $t('desk.honeycomb.more', { count: hiddenCount }) }}
      </span>
      <span v-else class="honeycomb-count">{{ nodes.length }} {{ $t('desk.honeycomb.count') }}</span>
    </div>
  </div>
</template>

<script>
import { buildHoneycombGeometry, clampPan } from '@/utils/honeycombLayout.js'

export default {
  name: 'deskHoneycomb',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 },
      nodes: [],
      hiddenCount: 0,
      hoverIndex: -1,
      selectedIndex: -1,
      pulseIndex: -1,
      pulseKey: 0,
      dragging: false,
      blooming: true
    }
  },
  computed: {
    activeIndex() {
      return this.hoverIndex >= 0 ? this.hoverIndex : this.selectedIndex
    },
    activeName() {
      const n = this.nodes[this.activeIndex]
      return n ? this.shortName(n.item && n.item.name) : ''
    }
  },
  watch: {
    applicationList() {
      this.hoverIndex = -1
      this.selectedIndex = -1
      this.pulseIndex = -1
      this.rebuild()
    },
    hoverIndex() {
      this.paint()
    },
    selectedIndex() {
      this.paint()
    }
  },
  created() {
    // 非响应式运行时状态：平移目标 / 当前值、DOM 缓存、定时器与动画帧
    this._pan = { x: 0, y: 0 }
    this._panTarget = { x: 0, y: 0 }
    this._baseGeom = null
    this._els = []
    this._drag = null
    this._raf = null
    this._pulseTimer = null
    this._bloomTimer = null
    this._resizeObserver = null
    this._suppressClick = false
    this._launchTimer = null
  },
  mounted() {
    this._onWindowMove = (e) => this.onWindowMove(e)
    this._onWindowUp = (e) => this.onWindowUp(e)
    this._onVisibility = () => this.onVisibilityChange()
    window.addEventListener('pointermove', this._onWindowMove)
    window.addEventListener('pointerup', this._onWindowUp)
    window.addEventListener('pointercancel', this._onWindowUp)
    document.addEventListener('visibilitychange', this._onVisibility)

    if (typeof ResizeObserver !== 'undefined' && this.$refs.boxEl) {
      this._resizeObserver = new ResizeObserver(() => this.measure())
      this._resizeObserver.observe(this.$refs.boxEl)
    }
    this.measure()
    // 入场：图标按到中心的距离由近及远渐显（只动 opacity，transform 始终由 rAF 写）
    this._bloomTimer = setTimeout(() => {
      this.blooming = false
      this._bloomTimer = null
    }, 1100)
  },
  beforeDestroy() {
    window.removeEventListener('pointermove', this._onWindowMove)
    window.removeEventListener('pointerup', this._onWindowUp)
    window.removeEventListener('pointercancel', this._onWindowUp)
    document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._resizeObserver) this._resizeObserver.disconnect()
    if (this._raf) cancelAnimationFrame(this._raf)
    if (this._pulseTimer) clearTimeout(this._pulseTimer)
    if (this._bloomTimer) clearTimeout(this._bloomTimer)
    if (this._launchTimer) clearTimeout(this._launchTimer)
    this._raf = null
    this._els = []
  },
  methods: {
    measure() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      if (!w || !h) return
      if (w === this.size.w && h === this.size.h && this._baseGeom) return
      this.size = { w, h }
      this.rebuild()
    },
    rebuild() {
      if (!this.size.w || !this.size.h) return
      const geom = buildHoneycombGeometry(this.applicationList, this.size.w, this.size.h)
      this._baseGeom = geom
      this.nodes = geom.nodes
      this.hiddenCount = geom.hiddenCount
      this._pan = clampPan(geom, this._pan.x, this._pan.y)
      this._panTarget = { ...this._pan }
      this.$nextTick(() => {
        this._els = Array.prototype.slice.call(
          this.$refs.stageEl ? this.$refs.stageEl.querySelectorAll('.hc-app') : []
        )
        this.paint()
      })
    },
    staticStyle(node) {
      const d = node.diameter
      return {
        width: d + 'px',
        height: d + 'px',
        marginLeft: (-d / 2) + 'px',
        marginTop: (-d / 2) + 'px',
        '--hc-top': node.colorTop,
        '--hc-bottom': node.colorBottom,
        '--hc-delay': node.delay + 'ms'
      }
    },
    iconOf(item) {
      return (item && item.icon) || this.fallbackIcon || ''
    },
    shortName(name) {
      const s = String(name || '')
      return s.length > 18 ? s.slice(0, 17) + '…' : s
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.iconFallback === '1' || !this.fallbackIcon) return
      el.dataset.iconFallback = '1'
      el.src = this.fallbackIcon
    },

    /* ---------- 平移与绘制 ---------- */
    hiddenNow() {
      return typeof document !== 'undefined' && document.hidden
    },
    ensureLoop() {
      if (this._raf || this.hiddenNow()) return
      const tick = () => {
        this._raf = null
        if (this.hiddenNow()) return
        const t = this._panTarget
        const p = this._pan
        if (this.dragging) {
          p.x = t.x
          p.y = t.y
        } else {
          p.x += (t.x - p.x) * 0.24
          p.y += (t.y - p.y) * 0.24
          if (Math.abs(t.x - p.x) < 0.2) p.x = t.x
          if (Math.abs(t.y - p.y) < 0.2) p.y = t.y
        }
        this.paint()
        if (p.x !== t.x || p.y !== t.y) this._raf = requestAnimationFrame(tick)
      }
      this._raf = requestAnimationFrame(tick)
    },
    paint() {
      if (!this._els.length || !this._baseGeom || !this.size.w) return
      const g = buildHoneycombGeometry(this.applicationList, this.size.w, this.size.h, {
        panX: this._pan.x,
        panY: this._pan.y
      })
      g.nodes.forEach((n, i) => {
        const el = this._els[i]
        if (!el) return
        const boost = i === this.hoverIndex ? 1.14 : 1
        const s = n.scale * boost
        el.style.transform = `translate(${n.x}px, ${n.y}px) scale(${s})`
        el.style.opacity = n.opacity
        el.style.visibility = n.opacity > 0 ? 'visible' : 'hidden'
        el.style.zIndex = n.z
        el.style.pointerEvents = n.active ? 'auto' : 'none'
      })
      const idx = this.activeIndex
      const tag = this.$refs.tagEl
      const n = idx >= 0 ? g.nodes[idx] : null
      if (tag && n) {
        const offset = n.diameter * 0.5 * n.scale + 9
        tag.style.transform = `translate(-50%, 0) translate(${n.x}px, ${n.y + offset}px)`
      }
    },
    setPanTarget(x, y) {
      if (!this._baseGeom) return
      const p = clampPan(this._baseGeom, x, y)
      this._panTarget = p
      this.ensureLoop()
    },

    /* ---------- 交互 ---------- */
    onPointerDown(e) {
      if (e.button !== undefined && e.button !== 0) return
      this._drag = {
        x: e.clientX,
        y: e.clientY,
        panX: this._panTarget.x,
        panY: this._panTarget.y,
        moved: false
      }
      this.dragging = true
    },
    onWindowMove(e) {
      if (!this._drag) return
      const dx = e.clientX - this._drag.x
      const dy = e.clientY - this._drag.y
      if (!this._drag.moved && Math.abs(dx) + Math.abs(dy) > 4) this._drag.moved = true
      this.setPanTarget(this._drag.panX + dx, this._drag.panY + dy)
    },
    onWindowUp() {
      if (!this._drag) return
      this._suppressClick = !!this._drag.moved
      this._drag = null
      this.dragging = false
      setTimeout(() => { this._suppressClick = false }, 0)
      this.ensureLoop()
    },
    onWheel(e) {
      // 滚轮向下 → 内容上移；deltaMode 按行/页时折算成像素
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? 120 : 1)
      const delta = e.deltaY * unit
      this.setPanTarget(this._panTarget.x, this._panTarget.y - delta * 0.72)
    },
    onKeyDown(e) {
      const g = this._baseGeom
      if (!g) return
      const step = g.grid.gapY
      const map = {
        ArrowDown: -step, ArrowUp: step,
        PageDown: -step * 3, PageUp: step * 3
      }
      if (Object.prototype.hasOwnProperty.call(map, e.key)) {
        e.preventDefault()
        this.setPanTarget(this._panTarget.x, this._panTarget.y + map[e.key])
      } else if (e.key === 'Home') {
        e.preventDefault()
        this.setPanTarget(0, g.panLimit.max)
      } else if (e.key === 'End') {
        e.preventDefault()
        this.setPanTarget(0, g.panLimit.min)
      } else if (e.key === 'Enter' && this.selectedIndex >= 0) {
        e.preventDefault()
        const n = this.nodes[this.selectedIndex]
        if (n) this.$emit('launch', n.item)
      }
    },
    onAppLeave(i) {
      if (this.hoverIndex === i) this.hoverIndex = -1
    },
    onAppClick(node) {
      if (this._suppressClick) return
      this.selectedIndex = node.index
      this.pulseIndex = node.index
      this.pulseKey += 1
      if (this._pulseTimer) clearTimeout(this._pulseTimer)
      this._pulseTimer = setTimeout(() => {
        this.pulseIndex = -1
        this._pulseTimer = null
      }, 640)
      const app = node.item
      if (!app) return
      if (this._launchTimer) clearTimeout(this._launchTimer)
      this._launchTimer = setTimeout(() => {
        this._launchTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onAppDblClick() {
      if (this._launchTimer) {
        clearTimeout(this._launchTimer)
        this._launchTimer = null
      }
    },
    onVisibilityChange() {
      if (this.hiddenNow()) {
        if (this._raf) cancelAnimationFrame(this._raf)
        this._raf = null
        this.dragging = false
        this._drag = null
      } else {
        this.ensureLoop()
      }
    }
  }
}
</script>

<style lang="less" scoped>
.honeycomb-box {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  outline: none;
  color: #f0ecff;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
  cursor: grab;
  &.is-dragging { cursor: grabbing; }

  .honeycomb-stage {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }

  .hc-app {
    position: absolute;
    left: 50%;
    top: 50%;
    transform-origin: center center;
    border-radius: 50%;
    will-change: transform;
    cursor: pointer;
    // 拖动过程中不要有缓动，滚轮浏览时才靠 rAF 插值产生顺滑位移
    transition: filter 0.18s ease-out, box-shadow 0.18s ease-out;
  }
  .hc-disc {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 26%, var(--hc-top), var(--hc-bottom) 72%);
    box-shadow:
      inset 0 1px 1px rgba(255, 255, 255, 0.42),
      inset 0 -3px 8px rgba(0, 0, 0, 0.24),
      0 6px 18px rgba(4, 3, 18, 0.34);
  }
  .hc-icon {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 62%;
    height: 62%;
    transform: translate(-50%, -50%);
    object-fit: contain;
    border-radius: 22%;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.4));
    pointer-events: none;
  }
  .hc-app.hover,
  .hc-app.selected {
    filter: brightness(1.16);
    .hc-disc {
      box-shadow:
        inset 0 1px 1px rgba(255, 255, 255, 0.5),
        inset 0 -3px 8px rgba(0, 0, 0, 0.22),
        0 0 0 2px rgba(95, 227, 192, 0.72),
        0 8px 24px rgba(4, 3, 18, 0.48);
    }
  }
  .hc-pulse {
    position: absolute;
    inset: -6%;
    border-radius: 50%;
    border: 2px solid rgba(95, 227, 192, 0.85);
    pointer-events: none;
    animation: hc-pulse 620ms ease-out forwards;
  }
  @keyframes hc-pulse {
    from { opacity: 0.9; transform: scale(0.86); }
    to { opacity: 0; transform: scale(1.7); }
  }

  .hc-tag {
    position: absolute;
    left: 50%;
    top: 50%;
    max-width: 180px;
    padding: 3px 10px;
    border-radius: 10px;
    font-size: 12px;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: #fff;
    background: rgba(16, 12, 40, 0.68);
    box-shadow: 0 2px 10px rgba(4, 3, 18, 0.36);
    pointer-events: none;
    z-index: 2000;
  }

  // 入场只做 opacity 渐显：transform 全程由 rAF 写 inline，动画不碰它
  &.is-blooming .hc-app {
    animation: hc-bloom 620ms cubic-bezier(0.2, 0.8, 0.2, 1) var(--hc-delay, 0ms) backwards;
  }
  @keyframes hc-bloom {
    from { opacity: 0; }
  }

  .honeycomb-foot {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    padding: 6px 0 2px;
    font-size: 11px;
    color: rgba(240, 236, 255, 0.72);
    text-shadow: 0 1px 4px rgba(4, 3, 18, 0.75);
    pointer-events: none;
    .honeycomb-more { color: rgba(95, 227, 192, 0.92); }
    .honeycomb-count { color: rgba(200, 186, 255, 0.62); }
  }
}
</style>
