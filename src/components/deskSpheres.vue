<template>
  <div
    ref="boxEl"
    class="spheres-box"
    @pointermove="onPointerMove"
    @pointerleave="onPointerLeave"
  >
    <!-- 中心大球 + 地面光晕（纯装饰，对应原作的中心球体） -->
    <div class="sphere-core" :style="coreStyle">
      <div class="sphere-core-glow"></div>
      <div class="sphere-core-mark">{{ $t('desk.spheres.core') }}</div>
    </div>

    <!-- 应用小球：3D 位置投影成屏幕坐标，rAF 内直写 transform，不触发 Vue patch -->
    <div
      v-for="node in renderNodes"
      :key="node.key"
      :ref="el => setBallEl(node.appIndex, el)"
      class="sphere-ball"
      :class="{ 'is-active': hoverIndex === node.appIndex }"
      :style="ballStyle(node)"
      :title="nameOf(node)"
      @mouseenter="hoverIndex = node.appIndex"
      @mouseleave="hoverIndex = -1"
      @click.stop="onBallClick(node)"
    >
      <span class="sphere-ball-shine"></span>
      <img
        class="sphere-ball-icon"
        :src="iconOf(node)"
        :alt="nameOf(node)"
        draggable="false"
        @error="onIconError"
      >
      <span class="sphere-ball-name">{{ nameOf(node) }}</span>
    </div>

    <!-- 底部信息条 -->
    <div class="sphere-foot">
      <span class="sphere-count">{{ total }} {{ $t('desk.spheres.apps') }}</span>
      <span class="sphere-hint-text">{{ $t('desk.spheres.hint') }}</span>
      <span v-if="hiddenCount" class="sphere-more">
        {{ $t('desk.spheres.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import { createSpheresState, stepSpheres, projectSpheres, SPHERE_PALETTE } from '@/utils/spheresLayout.js'

export default {
  name: 'deskSpheres',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      renderNodes: [],       // 每帧投影结果（直接驱动模板 key 列表）
      hoverIndex: -1,
      total: 0,
      hiddenCount: 0
    }
  },
  computed: {
    coreStyle() {
      return { background: SPHERE_PALETTE.core }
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
    this.ctx = null
    this.rafId = null
    this.lastTime = 0
    this.ballEls = []          // appIndex -> DOM，rAF 内直写 style
    this.pointer = null        // 世界坐标目标点
    this.lastPointerAt = 0
    this._pendingBuild = false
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
    if (this._leaveTimer) { clearTimeout(this._leaveTimer); this._leaveTimer = null }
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
      const app = this.appOf(node)
      return app.name || ''
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.fallback === '1') return
      el.dataset.fallback = '1'
      el.src = this.fallbackIcon
    },
    onBallClick(node) {
      this.$emit('launch', this.appOf(node))
    },
    // 指针位置（画框局部坐标）→ 世界坐标目标点（画框中心为原点）
    onPointerMove(e) {
      if (document.hidden || !this.state) return
      const rect = this.$refs.boxEl.getBoundingClientRect()
      const px = (e.clientX - rect.left) - this.state.cx
      const py = (e.clientY - rect.top) - this.state.cy
      const s = this.state
      this.pointer = {
        x: Math.max(-s.spread.x, Math.min(s.spread.x, px * 0.9)),
        y: Math.max(-s.spread.y, Math.min(s.spread.y, py * 0.9)),
        z: s.spread.z * 0.25
      }
      this.lastPointerAt = Date.now()
    },
    onPointerLeave() {
      // 指针离开后 400ms 放弃目标，回到自主漂浮
      clearTimeout(this._leaveTimer)
      this._leaveTimer = setTimeout(() => { this.pointer = null }, 400)
    },
    ballStyle(node) {
      return {
        background: node.color,
        width: node.size + 'px',
        height: node.size + 'px',
        transform: `translate3d(${node.x - node.size / 2}px, ${node.y - node.size / 2}px, 0)`,
        opacity: node.opacity,
        zIndex: this.hoverIndex === node.appIndex ? 9999 : node.zIndex
      }
    },
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.state = createSpheresState(this.applicationList, w, h)
      // 列表 key 变了才重建 DOM；否则复用元素，只更新几何
      const keys = this.state.nodes.map(n => n.key).join('|')
      if (keys !== this._lastKeys) {
        this._lastKeys = keys
        this.ballEls = []
        this.renderNodes = projectSpheres(this.state)
        this.total = this.state.total
        this.hiddenCount = this.state.hiddenCount
      }
      this.startLoop()
    },
    startLoop() {
      if (this.rafId != null || !this.state) return
      this.lastTime = 0
      this.rafId = requestAnimationFrame(this._tick)
    },
    stopLoop() {
      if (this.rafId != null) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      this.lastTime = 0
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      const dt = this.lastTime ? Math.min(0.05, (now - this.lastTime) / 1000) : 0
      this.lastTime = now
      if (!this.state || document.hidden) return
      // 鼠标静止超过 1.2s 也回到自主漂浮
      const target = (this.pointer && Date.now() - this.lastPointerAt < 1200) ? this.pointer : null
      stepSpheres(this.state, dt, target)
      const projected = projectSpheres(this.state)
      // 每帧只写 DOM style，不 set renderNodes（避免 Vue patch 开销）
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i]
        const el = this.ballEls[p.appIndex]
        if (!el) continue
        el.style.width = p.size + 'px'
        el.style.height = p.size + 'px'
        el.style.transform = `translate3d(${p.x - p.size / 2}px, ${p.y - p.size / 2}px, 0)`
        el.style.opacity = p.opacity
        // hover 球始终置顶，保证名称标签不被相邻球盖住
        el.style.zIndex = this.hoverIndex === p.appIndex ? 9999 : p.zIndex
      }
    }
  }
}
</script>

<style lang="less" scoped>
.spheres-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 18px;
  // 外壳透明：只放中心大球与小球，不铺底色，壁透出来
  background: radial-gradient(ellipse at 50% 62%, rgba(120, 150, 200, 0.10) 0%, rgba(0, 0, 0, 0) 62%);
  cursor: default;
}

// 中心大球：对应原作半径 5 的受体球，加 3D 高光和柔光晕
.sphere-core {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 19%;
  aspect-ratio: 1 / 1;
  max-width: 180px;
  min-width: 70px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  container-type: inline-size;
  box-shadow:
    inset -8px -10px 26px rgba(30, 50, 80, 0.35),
    inset 6px 8px 20px rgba(255, 255, 255, 0.75),
    0 16px 44px rgba(10, 30, 60, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  .sphere-core-glow {
    position: absolute;
    inset: -42%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(150, 190, 235, 0.22) 0%, rgba(150, 190, 235, 0) 66%);
    filter: blur(8px);
  }
  .sphere-core-mark {
    position: relative;
    // 字号随大球直径缩放（cqw = 容器宽度的 1%），保证文字始终落在球面内
    font-size: clamp(7px, 12cqw, 15px);
    font-weight: 700;
    letter-spacing: 0.3px;
    white-space: nowrap;
    color: rgba(60, 82, 110, 0.72);
    text-shadow: 0 1px 1px rgba(255, 255, 255, 0.7);
  }
}

// 应用小球：径向渐变模拟球体高光，图标居中贴在球面
.sphere-ball {
  position: absolute;
  left: 0;
  top: 0;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    inset -2px -3px 7px rgba(0, 0, 0, 0.18),
    inset 2px 3px 7px rgba(255, 255, 255, 0.5),
    0 5px 12px rgba(8, 26, 54, 0.28);
  cursor: pointer;
  will-change: transform, width, height, opacity;
  &:hover, &.is-active {
    box-shadow:
      inset -2px -3px 7px rgba(0, 0, 0, 0.12),
      inset 2px 3px 8px rgba(255, 255, 255, 0.7),
      0 0 0 2px rgba(255, 255, 255, 0.85),
      0 8px 20px rgba(8, 26, 54, 0.4);
    .sphere-ball-icon { transform: scale(1.18); }
    .sphere-ball-name {
      opacity: 1;
      transform: translate(-50%, 0) scale(1);
    }
  }
  .sphere-ball-shine {
    position: absolute;
    left: 16%;
    top: 12%;
    width: 34%;
    height: 26%;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.55);
    filter: blur(1px);
    pointer-events: none;
  }
  .sphere-ball-icon {
    position: relative;
    width: 58%;
    height: 58%;
    object-fit: contain;
    border-radius: 20%;
    transition: transform 0.18s ease;
    pointer-events: none;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.22));
  }
  .sphere-ball-name {
    position: absolute;
    left: 50%;
    top: calc(100% + 4px);
    transform: translate(-50%, -4px) scale(0.92);
    transform-origin: top center;
    max-width: 110px;
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(16, 26, 44, 0.86);
    color: #eaf1ff;
    font-size: 11px;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s ease, transform 0.18s ease;
    z-index: 5;
  }
}

.sphere-foot {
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
  .sphere-count { color: #eaf1ff; font-weight: 600; }
  .sphere-hint-text { color: rgba(224, 236, 255, 0.72); }
  .sphere-more { color: #f0b4b6; }
}
</style>
