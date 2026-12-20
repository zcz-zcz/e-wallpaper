<template>
  <div ref="boxEl" class="gears-box">
    <!-- 啮合齿轮：SVG 齿形旋转、图标与名称固定在轮毂中心保持正立；rAF 内只写 CSS 变量，不触发 Vue patch -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setGearEl(node.appIndex, el)"
      class="gear-node"
      :style="gearStyle(node)"
      :title="nameOf(node)"
      @mouseenter="onGearEnter(node)"
      @mouseleave="onGearLeave(node)"
      @click.stop="onGearClick(node)"
    >
      <svg class="gear-svg" viewBox="-100 -100 200 200" aria-hidden="true">
        <path class="gear-teeth" :d="node.path" :fill="node.color"></path>
        <circle class="gear-hub" r="40" :fill="node.dark"></circle>
        <circle class="gear-hub-rim" r="40" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3"></circle>
      </svg>
      <img
        class="gear-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="gear-label">{{ nameOf(node) }}</span>
    </div>

    <div class="gears-foot">
      <span class="gears-count">{{ total }} {{ $t('desk.gears.apps') }}</span>
      <span class="gears-hint">{{ $t('desk.gears.hint') }}</span>
      <span v-if="hiddenCount" class="gears-more">
        {{ $t('desk.gears.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  createGearsState,
  stepGears,
  projectGears
} from '@/utils/gearsLayout.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

export default {
  name: 'deskGears',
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
    this.gearEls = []
    // hover 是高频交互：放普通实例属性而非 data，避免触发 Vue 重渲染整组齿轮
    // （:style 用 renderNodes 旧快照写回 DOM 会和 rAF 打架，出现瞬跳）。视觉状态由 rAF 直写 DOM。
    this.hoverIndex = -1
    this._prevHoverIndex = -1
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
    this.stopLoop()
    this.gearEls = []
    this.state = null
  },
  methods: {
    setGearEl(index, el) {
      if (el) this.gearEls[index] = el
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
    onGearEnter(node) {
      this.hoverIndex = node.appIndex
    },
    onGearLeave(node) {
      if (this.hoverIndex === node.appIndex) this.hoverIndex = -1
    },
    onGearClick(node) {
      this.$emit('launch', this.appOf(node))
    },
    gearStyle(node) {
      const fs = clamp(Math.round(node.size * 0.16), 9, 14)
      return {
        width: node.size + 'px',
        height: node.size + 'px',
        transform: `translate3d(${node.x - node.size / 2}px, ${node.y - node.size / 2}px, 0)`,
        zIndex: Math.round(100 + node.size),
        '--spin': node.spin + 'deg',
        '--fs': fs + 'px',
        '--label-color': node.text
      }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.state = createGearsState(this.applicationList, w, h)
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.gearEls = []
        // DOM 重建，class 缓存失效；哨兵强制下一帧重写
        this._prevHoverIndex = -2
        this.renderNodes = projectGears(this.state)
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
      if (now - this.lastFrameAt < 33) return // 30fps 节流
      this.lastFrameAt = now
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return

      // hover 的 class 由 rAF 直写，只在变化时改动相关齿轮
      const hv = this.hoverIndex
      if (hv !== this._prevHoverIndex) {
        const prev = this._prevHoverIndex
        if (prev >= 0 && this.gearEls[prev]) this.gearEls[prev].classList.remove('is-active')
        if (hv >= 0 && this.gearEls[hv]) this.gearEls[hv].classList.add('is-active')
        this._prevHoverIndex = hv
      }

      stepGears(this.state, dt)
      const projected = projectGears(this.state)
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i]
        const el = this.gearEls[p.appIndex]
        if (!el) continue
        // 只改旋转角；位置/尺寸在 gearStyle 里是固定值，偶发重渲染写回也不会瞬跳
        el.style.setProperty('--spin', p.spin + 'deg')
        el.style.zIndex = this.hoverIndex === p.appIndex ? 9999 : Math.round(100 + p.size)
      }
    }
  }
}
</script>

<style lang="less" scoped>
.gears-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 18px;
  // 外壳透明，齿轮直接浮在壁纸上
  cursor: default;
}

.gear-node {
  position: absolute;
  left: 0;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  will-change: transform;
  transition: filter 0.18s ease;
  &:hover, &.is-active {
    filter: brightness(1.12) drop-shadow(0 0 10px rgba(255, 255, 255, 0.32));
    .gear-icon { transform: scale(1.1); }
    .gear-label { opacity: 1; transform: translate(-50%, 0); }
  }
  .gear-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    // 齿形绕中心旋转；图标 / 名称是兄弟节点，不受影响，始终正立
    transform: rotate(var(--spin, 0deg));
    will-change: transform;
    filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.3));
    .gear-teeth { transition: fill 0.18s ease; }
    .gear-hub-rim { pointer-events: none; }
  }
  .gear-icon {
    position: relative;
    width: 50%;
    height: 50%;
    object-fit: contain;
    border-radius: 22%;
    transition: transform 0.18s ease;
    pointer-events: none;
  }
  // 名称默认隐藏：原作就是纯齿轮，静态更干净；hover 时在齿轮下方浮出胶囊标签
  .gear-label {
    position: absolute;
    left: 50%;
    top: 100%;
    transform: translate(-50%, -4px);
    max-width: 130px;
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(16, 22, 38, 0.86);
    font-size: var(--fs, 11px);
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
}

.gears-foot {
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
  .gears-count { color: #eaf1ff; font-weight: 600; }
  .gears-hint { color: rgba(224, 236, 255, 0.72); }
  .gears-more { color: #ffd77a; }
}
</style>
