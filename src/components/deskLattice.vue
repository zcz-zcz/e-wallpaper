<template>
  <div
    ref="boxEl"
    class="lattice-box"
    :class="{ 'is-waving': waving }"
    @pointermove="onPointerMove"
    @pointerleave="onPointerLeave"
  >
    <div class="lattice-view" :style="viewStyle">
      <svg
        ref="svgEl"
        class="lattice-svg"
        :viewBox="'0 0 ' + view.w + ' ' + view.h"
        preserveAspectRatio="xMidYMid meet"
        xmlns="http://www.w3.org/2000/svg"
        @click="onSvgClick"
      >
        <!-- 地板：整片晶格坐落的平面，露出的地砖线强化「lattice」感 -->
        <g class="floor">
          <path :d="floor" class="floor-face"></path>
          <path
            v-for="(line, k) in floorGrid"
            :key="'grid-' + k"
            :d="linePath(line)"
            class="floor-line"
          ></path>
        </g>

        <!-- 地面投影：方块抬起时阴影放大变淡，让周期波动有真实的离地感 -->
        <g class="shadows">
          <ellipse
            v-for="(c, i) in cubes"
            :key="'shadow-' + c.key"
            :data-i="i"
            :cx="c.cx"
            :cy="c.cy + grid.ch"
            :rx="shadowRx"
            :ry="shadowRy"
            class="cube-shadow"
          ></ellipse>
        </g>

        <!-- 每个立方体 = 一个桌面应用；按深度顺序绘制（远 → 近） -->
        <g
          v-for="(c, i) in cubes"
          :key="'cube-' + c.key"
          :data-i="i"
          class="cube"
          :class="{ hover: hoverIndex === c.index, selected: selectedIndex === c.index }"
          @mouseenter="hoverIndex = c.index"
          @mouseleave="hoverIndex = -1"
          @click="onCubeClick(c)"
          @dblclick="onCubeDblClick"
        >
          <title>{{ c.item && c.item.name }}</title>
          <path :d="c.rightPath" class="face right" :fill="c.colors.right"></path>
          <path :d="c.leftPath" class="face left" :fill="c.colors.left"></path>
          <path :d="c.topPath" class="face top" :fill="c.colors.top"></path>
          <path :d="c.iconPlate" class="icon-plate"></path>
          <image
            :href="iconOf(c.item)"
            x="0"
            y="0"
            :width="iconSize"
            :height="iconSize"
            :transform="c.iconMatrix"
            preserveAspectRatio="xMidYMid meet"
            class="cube-icon"
          ></image>
        </g>

        <!-- 点击脉冲：从选中方块顶面扩散一圈菱形光波 -->
        <polygon
          v-if="pulseCube"
          :key="pulseKey"
          :points="polyPoints(pulseCube.top)"
          class="cube-pulse"
        ></polygon>

        <!-- 悬浮 / 选中标签：水平 billboard，不跟着顶面变形，保证名字可读 -->
        <g v-if="activeCube" class="cube-tag">
          <rect
            :x="activeCube.cx - tagWidth / 2"
            :y="activeCube.cy - 46"
            :width="tagWidth"
            height="22"
            rx="6"
          ></rect>
          <text :x="activeCube.cx" :y="activeCube.cy - 35" text-anchor="middle">
            {{ shortName(activeCube.item && activeCube.item.name) }}
          </text>
        </g>
      </svg>
    </div>

    <div class="lattice-foot">
      <span>{{ $t('desk.lattice.hint') }}</span>
      <span v-if="hiddenCount" class="lattice-more">
        {{ $t('desk.lattice.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  buildLatticeGeometry,
  waveFrame,
  ICON_SIZE
} from '@/utils/latticeLayout.js'
import { getSettings, APP_SETTINGS_CHANGED } from '@/utils/appSettings.js'

export default {
  name: 'deskLattice',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 },
      iconSize: ICON_SIZE,
      hoverIndex: -1,
      selectedIndex: -1,
      pulseKey: 0,
      pulseIndex: -1,
      tiltX: 0,
      tiltY: 0,
      waving: false
    }
  },
  computed: {
    geom() {
      return buildLatticeGeometry(this.applicationList, this.size.w, this.size.h)
    },
    view() { return this.geom.view },
    grid() { return this.geom.grid },
    floor() { return this.geom.floor },
    floorGrid() { return this.geom.floorGrid },
    cubes() { return this.geom.cubes },
    hiddenCount() { return this.geom.hiddenCount },
    shadowRx() { return this.grid.wt * 0.74 },
    shadowRy() { return this.grid.ht * 0.74 },
    activeCube() {
      const i = this.hoverIndex >= 0 ? this.hoverIndex : this.selectedIndex
      return i < 0 ? null : this.cubes.find(c => c.index === i) || null
    },
    pulseCube() {
      return this.pulseIndex < 0
        ? null
        : this.cubes.find(c => c.index === this.pulseIndex) || null
    },
    tagWidth() {
      const s = this.shortName(this.activeCube && this.activeCube.item && this.activeCube.item.name)
      return Math.max(64, s.length * 12 + 18)
    },
    viewStyle() {
      // 轻微视差：鼠标靠近边缘时整片晶格跟着倾斜，像参考 notebook 里可旋转的 3D 场景
      return {
        transform: `perspective(1100px) rotateX(${this.tiltX}deg) rotateY(${this.tiltY}deg)`
      }
    }
  },
  watch: {
    geom() {
      this.hoverIndex = -1
      this.selectedIndex = -1
      this.pulseIndex = -1
      // 方块节点被重建后，缓存的 DOM 引用要跟着刷新；新节点没有 inline 状态，天然归零
      this.$nextTick(() => {
        this.refreshWaveTargets()
        if (!this.waving) this.paintFrame(null)
      })
    },
    hoverIndex(value) {
      // 鼠标落到方块上：波动立即复位并暂停；移开方块：撤掉 9px 抬起，延时恢复
      if (value >= 0) {
        this.pauseWaveForHover()
      } else {
        this.queueWaveResume()
        if (!this.waving) this.paintFrame(null)
      }
    }
  },
  created() {
    const s = getSettings()
    this.rafId = null
    this._launchTimer = null
    // 波动相关状态都放实例字段：每帧改 DOM，不触发 Vue 重渲染
    this._waveRaf = null
    this._waveTimer = null
    this._resumeTimer = null
    this._hoverPaused = false
    this._cubeEls = []
    this._shadowEls = []
    this._waveEnabled = s.latticeWaveEnabled !== false
    this._waveInterval = Number(s.latticeWaveInterval) || 7
  },
  mounted() {
    this.measure()
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.measure())
      if (this.$refs.svgEl) this._ro.observe(this.$refs.svgEl)
    } else {
      this._onResize = () => this.measure()
      window.addEventListener('resize', this._onResize)
    }
    this.$nextTick(this.refreshWaveTargets)
    this._onSettingsChanged = (e) => this.onSettingsChange(e)
    this._onVisibility = () => this.onVisibilityChange()
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    document.addEventListener('visibilitychange', this._onVisibility)
    // 挂载后先来一次短延迟的波动，让用户切到该布局时立刻看到效果
    this.scheduleWave(Math.min(1400, this._waveInterval * 500))
  },
  beforeDestroy() {
    if (this._ro) this._ro.disconnect()
    if (this._onResize) window.removeEventListener('resize', this._onResize)
    if (this.rafId) cancelAnimationFrame(this.rafId)
    if (this._onSettingsChanged) {
      window.removeEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    }
    if (this._onVisibility) document.removeEventListener('visibilitychange', this._onVisibility)
    this.stopWave()
    if (this._waveTimer) clearTimeout(this._waveTimer)
    if (this._resumeTimer) clearTimeout(this._resumeTimer)
    if (this._launchTimer) clearTimeout(this._launchTimer)
    this._waveTimer = null
    this._resumeTimer = null
    this._launchTimer = null
  },
  methods: {
    measure() {
      const el = this.$refs.svgEl
      if (!el) return
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (w < 40 || h < 40) return
      if (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2) return
      this.size = { w, h }
    },
    iconOf(item) {
      return (item && item.icon) || this.fallbackIcon
    },
    shortName(name) {
      const s = String(name || '')
      return s.length > 12 ? s.slice(0, 11) + '…' : s
    },
    linePath(line) {
      return `M ${line[0][0]} ${line[0][1]} L ${line[1][0]} ${line[1][1]}`
    },
    polyPoints(points) {
      return points.map(p => `${p[0]},${p[1]}`).join(' ')
    },
    onCubeClick(cube) {
      this.selectedIndex = cube.index
      this.pulseIndex = cube.index
      this.pulseKey++ // 重建脉冲元素，让 CSS 动画重新播放
      const app = cube.item
      if (!app) return
      if (this._launchTimer) clearTimeout(this._launchTimer)
      this._launchTimer = setTimeout(() => {
        this._launchTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onCubeDblClick() {
      if (this._launchTimer) {
        clearTimeout(this._launchTimer)
        this._launchTimer = null
      }
    },
    onPointerMove(e) {
      const el = this.$refs.boxEl
      if (!el || this.rafId) return
      const rect = el.getBoundingClientRect()
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null
        this.tiltY = Math.round(nx * 800) / 100
        this.tiltX = Math.round(-ny * 600) / 100
      })
    },
    onPointerLeave() {
      this.tiltX = 0
      this.tiltY = 0
    },

    // ---------- 周期性波动 ----------
    hiddenNow() {
      return typeof document !== 'undefined' && !!document.hidden
    },
    refreshWaveTargets() {
      const svg = this.$refs.svgEl
      if (!svg) {
        this._cubeEls = []
        this._shadowEls = []
        return
      }
      this._cubeEls = Array.prototype.slice.call(svg.querySelectorAll('.cube[data-i]'))
      this._shadowEls = Array.prototype.slice.call(svg.querySelectorAll('.cube-shadow[data-i]'))
    },
    /** 直接写 DOM：一次 rAF 只更新 CSS 变量 / transform，不触发 Vue patch。 */
    paintFrame(frame) {
      const cubes = this.cubes
      const glows = frame && frame.glows
      const lifts = frame && frame.lifts
      for (let n = 0; n < this._cubeEls.length; n++) {
        const el = this._cubeEls[n]
        const i = Number(el.getAttribute('data-i'))
        const cube = cubes[i]
        const lift = lifts && isFinite(lifts[i]) ? lifts[i] : 0
        const k = glows && isFinite(glows[i]) ? glows[i] : 0
        const hover = cube && this.hoverIndex === cube.index ? 9 : 0
        el.style.transform = `translateY(${(-lift - hover).toFixed(2)}px)`
        if (k > 0.001) {
          el.style.setProperty('--wave-glow', (1 + k * 0.24).toFixed(3))
        } else {
          // 交给 CSS 的 hover / selected 规则，避免常态下把高亮吃掉
          el.style.removeProperty('--wave-glow')
        }
      }
      for (let n = 0; n < this._shadowEls.length; n++) {
        const el = this._shadowEls[n]
        const i = Number(el.getAttribute('data-i'))
        const k = glows && isFinite(glows[i]) ? glows[i] : 0
        el.style.opacity = (1 - k * 0.45).toFixed(3)
        el.style.transform = `scale(${(1 + k * 0.3).toFixed(3)})`
      }
    },
    runWave() {
      if (!this._waveEnabled || this._hoverPaused || this.hoverIndex >= 0 || this.hiddenNow()) return
      if (this._waveRaf) cancelAnimationFrame(this._waveRaf)
      this.refreshWaveTargets()
      this.waving = true
      const start = performance.now()
      const tick = (now) => {
        const frame = waveFrame(this.cubes, now - start, { wt: this.geom.grid.wt })
        this.paintFrame(frame)
        if (!frame.done) {
          this._waveRaf = requestAnimationFrame(tick)
        } else {
          this._waveRaf = null
          this.waving = false
          this.paintFrame(null)
        }
      }
      this._waveRaf = requestAnimationFrame(tick)
    },
    scheduleWave(delay) {
      if (this._waveTimer) clearTimeout(this._waveTimer)
      this._waveTimer = null
      // 悬停方块期间冻结排程，避免设置变更 / 窗口可见性等路径偷偷重启动画
      if (!this._waveEnabled || this._hoverPaused || this.hiddenNow()) return
      const intervalMs = Math.max(3, Number(this._waveInterval) || 7) * 1000
      const ms = delay == null ? intervalMs : Math.max(600, delay)
      this._waveTimer = setTimeout(() => {
        this._waveTimer = null
        this.runWave()
        this.scheduleWave()
      }, ms)
    },
    stopWave() {
      if (this._waveRaf) cancelAnimationFrame(this._waveRaf)
      this._waveRaf = null
      this.waving = false
      this.paintFrame(null)
    },
    /** 鼠标落到方块上：取消本轮 rAF 与后续排程，把所有方块的波动状态复位。 */
    pauseWaveForHover() {
      if (this._resumeTimer) clearTimeout(this._resumeTimer)
      if (this._waveTimer) clearTimeout(this._waveTimer)
      this._resumeTimer = null
      this._waveTimer = null
      this._hoverPaused = true
      // stopWave() 里的 paintFrame(null) 会保留当前 hover 方块自身的 9px 抬起
      this.stopWave()
    },
    /** 移开方块后延时恢复：短延时用于吞掉「方块 A → 方块 B」之间的 mouseleave。 */
    queueWaveResume() {
      if (this._resumeTimer) clearTimeout(this._resumeTimer)
      this._resumeTimer = setTimeout(() => {
        this._resumeTimer = null
        if (this.hoverIndex >= 0) return
        // 即使此刻窗口不可见也要解除暂停，否则可见时 scheduleWave 会被标志挡住、再无恢复入口
        this._hoverPaused = false
        if (this.hiddenNow()) return
        // 稍等一下再起一轮，避免鼠标刚离开就突然跳动；之后回到正常间隔
        this.scheduleWave(Math.min(1200, Math.max(3, this._waveInterval) * 500))
      }, 140)
    },
    onSettingsChange(e) {
      const s = (e && e.detail) || getSettings()
      const enabled = s.latticeWaveEnabled !== false
      const interval = Number(s.latticeWaveInterval) || 7
      const changed = enabled !== this._waveEnabled || interval !== this._waveInterval
      this._waveEnabled = enabled
      this._waveInterval = interval
      if (!changed) return
      if (!enabled) this.stopWave()
      // 刚打开 / 改了间隔时给一次短延迟的可见反馈，之后按新间隔循环
      this.scheduleWave(enabled ? Math.min(900, interval * 500) : 0)
    },
    onVisibilityChange() {
      if (this.hiddenNow()) {
        if (this._waveTimer) clearTimeout(this._waveTimer)
        this._waveTimer = null
        this.stopWave()
      } else {
        // 隐藏期间鼠标可能已经移开但没派发 mouseleave，兜底解除悬停暂停
        if (this.hoverIndex < 0) this._hoverPaused = false
        this.scheduleWave()
      }
    },
    onSvgClick(e) {
      if (!this._waveEnabled || this._hoverPaused || this.hoverIndex >= 0) return
      const target = e && e.target
      if (target && target.closest && target.closest('.cube')) return
      // 点空白处可以提前触发一次，并重新计时，避免紧接着又自动来一次
      this.runWave()
      this.scheduleWave()
    }
  }
}
</script>

<style lang="less" scoped>
.lattice-box {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: #e8e4ff;
  user-select: none;

  .lattice-view {
    flex: 1 1 auto;
    min-height: 0;
    transform-style: preserve-3d;
    transition: transform 0.14s ease-out;
    will-change: transform;
  }
  .lattice-svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  // 地板只留淡淡的地砖线做等距参照，不再铺深色底 / 描边，
  // 避免整片晶格外围又出现一层带边框的色块（背景直接透出壁纸）
  .floor-face {
    fill: none;
    stroke: none;
  }
  .floor-line {
    fill: none;
    stroke: rgba(154, 138, 214, 0.16);
    stroke-width: 0.8;
  }

  .cube-shadow {
    fill: rgba(4, 3, 18, 0.32);
    transform-box: fill-box;
    transform-origin: center;
    pointer-events: none;
  }

  .cube {
    cursor: pointer;
    transition: transform 0.18s ease-out;
    // hover / selected 的顶面亮度；波动时由 inline --wave-glow 覆盖，结束后自动还原
    &.hover { --wave-glow: 1.14; }
    &.selected { --wave-glow: 1.2; }
    .face {
      stroke: rgba(10, 8, 28, 0.82);
      stroke-width: 1.2;
      stroke-linejoin: round;
      transition: stroke 0.18s, stroke-width 0.18s;
    }
    .top { filter: brightness(var(--wave-glow, 1)); }
    .icon-plate {
      fill: rgba(255, 255, 255, 0.17);
      stroke: rgba(255, 255, 255, 0.34);
      stroke-width: 0.8;
    }
    .cube-icon { pointer-events: none; }
    &:hover .face,
    &.hover .face {
      stroke: rgba(255, 255, 255, 0.78);
      stroke-width: 1.8;
    }
    &.selected .face { stroke: #5fe3c0; }
  }
  // 波动每帧都在写 transform，若保留 180ms 过渡会拖尾发抖
  &.is-waving .cube { transition: none; }

  .cube-pulse {
    fill: none;
    stroke: #5fe3c0;
    stroke-width: 2.6;
    transform-box: fill-box;
    transform-origin: center;
    pointer-events: none;
    animation: lattice-pulse 620ms ease-out forwards;
  }
  @keyframes lattice-pulse {
    0%   { opacity: 0.95; transform: scale(0.72); }
    100% { opacity: 0;   transform: scale(1.85); }
  }

  .cube-tag {
    pointer-events: none;
    rect {
      fill: rgba(12, 10, 32, 0.92);
      stroke: rgba(200, 186, 255, 0.5);
      stroke-width: 1;
    }
    text {
      fill: #fff;
      font-size: 12px;
      // 与 rect 的垂直中心（cy-46 + 22/2 = cy-35）严格对齐；central 让中文也真正居中
      dominant-baseline: central;
    }
  }

  .lattice-foot {
    flex: 0 0 auto;
    padding: 4px 12px 10px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: rgba(232, 228, 255, 0.55);
    .lattice-more { color: rgba(255, 196, 160, 0.8); }
  }
}
</style>
