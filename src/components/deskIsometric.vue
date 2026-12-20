<template>
  <div ref="boxEl" class="iso-box">
    <div class="iso-view">
      <svg
        ref="svgEl"
        class="iso-svg"
        :viewBox="'0 0 ' + view.w + ' ' + view.h"
        preserveAspectRatio="xMidYMid meet"
        xmlns="http://www.w3.org/2000/svg"
      >
        <!-- 极淡的等距格线：只作 3D 空间参照，不铺底、不画外围边框（外壳保持透明） -->
        <g class="iso-grid">
          <path
            v-for="(line, k) in gridLines"
            :key="'grid-' + k"
            :d="linePath(line)"
            class="iso-grid-line"
          ></path>
        </g>

        <!-- 每个半透明方块 = 一个桌面应用；按深度顺序绘制（远 → 近） -->
        <g
          v-for="(c, i) in cubes"
          :key="'cube-' + c.key"
          :data-i="i"
          class="iso-cube"
          :class="{ hover: hoverIndex === c.index, selected: selectedIndex === c.index }"
          :style="{ animationDelay: (i * 16) + 'ms' }"
          @mouseenter="onCubeEnter(c)"
          @mouseleave="onCubeLeave"
          @click="onCubeClick(c)"
          @dblclick="onCubeDblClick"
        >
          <title>{{ c.item && c.item.name }}</title>
          <!-- 背面棱：淡虚线，复现原作线框盒子的透视感 -->
          <path :d="c.backPath" class="iso-back" :stroke="c.colors.back"></path>
          <path :d="c.rightPath" class="face right" :fill="c.colors.right" :stroke="c.colors.edge"></path>
          <path :d="c.leftPath" class="face left" :fill="c.colors.left" :stroke="c.colors.edge"></path>
          <path :d="c.topPath" class="face top" :fill="c.colors.top" :stroke="c.colors.edge"></path>
          <path :d="c.iconPlate" class="iso-plate"></path>
          <image
            :href="iconOf(c.item)"
            x="0"
            y="0"
            :width="iconSize"
            :height="iconSize"
            :transform="c.iconMatrix"
            preserveAspectRatio="xMidYMid meet"
            class="iso-icon"
          ></image>
          <!-- 第二层 box：异色线框套在实心半透明方块外面 -->
          <path :d="c.wirePath" class="iso-wire" :stroke="c.colors.wire"></path>
        </g>

        <!-- 单击脉冲：从顶面菱形扩散一圈 -->
        <path
          v-if="pulseCube"
          :key="pulseKey"
          :d="pulseCube.topPath"
          class="iso-pulse"
          :stroke="accent"
        ></path>

        <!-- 悬停 / 选中标签：水平 billboard，不跟着顶面变形 -->
        <g v-if="activeCube" class="iso-tag">
          <rect
            :x="activeCube.cx - tagWidth / 2"
            :y="activeCube.cy - 44"
            :width="tagWidth"
            height="22"
            rx="6"
          ></rect>
          <text :x="activeCube.cx" :y="activeCube.cy - 33" text-anchor="middle">
            {{ shortName(activeCube.item && activeCube.item.name) }}
          </text>
        </g>
      </svg>
    </div>

    <div class="iso-foot">
      <span>{{ $t('desk.isometric.hint') }}</span>
      <span v-if="hiddenCount" class="iso-more">
        {{ $t('desk.isometric.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  buildIsometricGeometry,
  ICON_SIZE
} from '@/utils/isometricLayout.js'

export default {
  name: 'deskIsometric',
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
      pulseIndex: -1
    }
  },
  computed: {
    geom() {
      return buildIsometricGeometry(this.applicationList, this.size.w, this.size.h)
    },
    view() { return this.geom.view },
    gridLines() { return this.geom.gridLines },
    cubes() { return this.geom.cubes },
    hiddenCount() { return this.geom.hiddenCount },
    accent() { return this.geom.palette[2] || '#25ced1' },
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
    }
  },
  watch: {
    geom() {
      this.hoverIndex = -1
      this.selectedIndex = -1
      this.pulseIndex = -1
      this._freezeT = null
      this._lastT = null
      // 节点重建后缓存的 DOM 引用要刷新；新节点没有 inline transform，天然归零
      this.$nextTick(() => {
        this.refreshCubeEls()
        this.paintFrame(null)
      })
    }
  },
  created() {
    this._raf = null
    this._clickTimer = null
    // 悬停只冻结当前方块的相位，其余方块继续呼吸浮动
    this._freezeT = null
    this._lastT = null
    this._isStopped = false
    this._cubeEls = []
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
    this.$nextTick(() => {
      this.refreshCubeEls()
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
    onCubeEnter(cube) {
      // 记录进入瞬间的相位：冻结该方块但保持它当时的位置，不做全局复位，
      // 否则方块会在光标下瞬间跳动，导致 mouseleave / click 丢失。
      this.hoverIndex = cube.index
      this._freezeT = this._lastT
    },
    onCubeLeave() {
      this.hoverIndex = -1
      this._freezeT = null
    },
    onCubeClick(cube) {
      this.selectedIndex = cube.index
      this.pulseIndex = cube.index
      this.pulseKey++ // 重建脉冲元素，让 CSS 动画重新播放
      const app = cube.item
      if (!app) return
      // 单击启动；双击只在 220ms 内取消待启动，避免双击重复打开应用
      if (this._clickTimer) clearTimeout(this._clickTimer)
      this._clickTimer = setTimeout(() => {
        this._clickTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onCubeDblClick() {
      if (this._clickTimer) {
        clearTimeout(this._clickTimer)
        this._clickTimer = null
      }
    },

    // ---------- 呼吸浮动：单条 rAF 直接写 DOM，不触发 Vue patch ----------
    hiddenNow() {
      return typeof document !== 'undefined' && !!document.hidden
    },
    refreshCubeEls() {
      const svg = this.$refs.svgEl
      this._cubeEls = svg
        ? Array.prototype.slice.call(svg.querySelectorAll('.iso-cube[data-i]'))
        : []
    },
    /** now 传 null 表示「复位」：所有方块归零（仅用于几何重建 / 销毁）。 */
    paintFrame(now) {
      const frozen = now == null
      const t = frozen ? 0 : now / 1000
      if (!frozen) this._lastT = t
      const cubes = this.cubes
      const hovered = this.hoverIndex
      const freezeT = this._freezeT
      for (let n = 0; n < this._cubeEls.length; n++) {
        const el = this._cubeEls[n]
        const i = Number(el.getAttribute('data-i'))
        const c = cubes[i]
        if (!c) continue
        // data-i 是几何排序后的数组下标；hoverIndex / selectedIndex 存的是 c.index（生成序号），
        // cubes 已按 depth 重排，两者不相等，比较时必须用 c.index
        const isHovered = hovered === c.index
        // 只有悬停方块取冻结相位；其余方块继续按当前时间呼吸
        const localT = isHovered && freezeT != null ? freezeT : t
        const dy = c.floatPx * Math.sin(localT * 0.7 + c.phase * 1.3)
        const scale = 1 + c.breath * Math.sin(localT * 0.9 + c.phase)
        const lift = isHovered ? -8 : 0
        el.style.transform = `translateY(${(dy + lift).toFixed(2)}px) scale(${scale.toFixed(4)})`
      }
    },
    tick(now) {
      this._raf = requestAnimationFrame(this.tick)
      this.paintFrame(now)
    },
    startLoop() {
      if (this._raf || this.hiddenNow() || this._isStopped) return
      this._raf = requestAnimationFrame(this.tick)
    },
    onVisibilityChange() {
      if (this.hiddenNow()) {
        if (this._raf) cancelAnimationFrame(this._raf)
        this._raf = null
      } else {
        this.startLoop()
      }
    }
  }
}
</script>

<style lang="less" scoped>
.iso-box {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: #f2eee9;
  user-select: none;

  .iso-view {
    flex: 1 1 auto;
    min-height: 0;
  }
  .iso-svg {
    width: 100%;
    height: 100%;
    display: block;
  }

  // 布局外壳保持透明：格线只是空间参照，不铺底色、不画外围边框
  .iso-grid-line {
    fill: none;
    stroke: rgba(150, 138, 190, 0.14);
    stroke-width: 0.7;
    pointer-events: none;
  }

  .iso-cube {
    cursor: pointer;
    // 呼吸 / 浮动由单条 rAF 写 inline transform；scale 以方块自身中心为原点
    transform-box: fill-box;
    transform-origin: center;
    will-change: transform;
    // 入场只动 opacity，不覆盖 rAF 写的 transform
    animation: iso-bloom 420ms ease-out both;
    .face {
      stroke-width: 1.1;
      stroke-linejoin: round;
    }
    .iso-back {
      fill: none;
      stroke-width: 0.9;
      stroke-dasharray: 3 3;
      pointer-events: none;
    }
    .iso-wire {
      fill: none;
      stroke-width: 1.35;
      stroke-linejoin: round;
      pointer-events: none;
      transition: stroke-width 0.18s;
    }
    .iso-plate {
      fill: rgba(255, 255, 255, 0.22);
      stroke: rgba(255, 255, 255, 0.38);
      stroke-width: 0.7;
      pointer-events: none;
    }
    .iso-icon { pointer-events: none; }
    &.hover .face { filter: brightness(1.16); }
    &.hover .iso-wire { stroke-width: 2; }
    &.selected .iso-wire { stroke-width: 2.3; }
  }
  @keyframes iso-bloom {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  .iso-pulse {
    fill: none;
    stroke-width: 2.4;
    transform-box: fill-box;
    transform-origin: center;
    pointer-events: none;
    animation: iso-pulse 620ms ease-out forwards;
  }
  @keyframes iso-pulse {
    0%   { opacity: 0.95; transform: scale(0.7); }
    100% { opacity: 0;   transform: scale(1.9); }
  }

  .iso-tag {
    pointer-events: none;
    rect {
      fill: rgba(12, 10, 32, 0.9);
      stroke: rgba(255, 255, 255, 0.42);
      stroke-width: 1;
    }
    text {
      fill: #fff;
      font-size: 12px;
      // 与 rect 的垂直中心（cy-44 + 22/2 = cy-33）严格对齐；central 让中文也真正居中
      dominant-baseline: central;
    }
  }

  .iso-foot {
    flex: 0 0 auto;
    padding: 4px 12px 10px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: rgba(242, 238, 233, 0.58);
    .iso-more { color: rgba(255, 196, 160, 0.8); }
  }
}
</style>
