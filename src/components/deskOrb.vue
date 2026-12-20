<template>
  <div
    ref="boxEl"
    class="orb-box"
    @mousemove="onPointerMove"
    @mouseenter="onPointerEnter"
    @mouseleave="onPointerLeave"
  >
    <div ref="cardEl" class="orb-card" :class="{ 'is-hover': hovered }" :style="cardStyle">
      <!-- 内嵌白色玻璃层：原作 .ux-glass，inset + 超大右上角圆角 -->
      <div class="orb-glass"></div>

      <!-- 左侧信息区（对应原作卡片标题 / 说明） -->
      <div class="orb-info" :style="infoStyle">
        <div class="orb-title">{{ $t('desk.orb.title') }}</div>
        <div class="orb-sub">{{ $t('desk.orb.sub') }}</div>
      </div>

      <!-- 5 层严格同心玻璃圆：容器内居中定位，天然共用同一个圆心 -->
      <div class="orb-orbit" :style="orbitStyle">
        <div
          v-for="r in rings"
          :key="r.key"
          class="orb-ring"
          :style="ringStyle(r)"
        ></div>
        <div class="orb-core" :style="coreStyle">
          <span class="orb-core-mark">◈</span>
        </div>
      </div>

      <!-- 应用图标：白色圆形玻璃按钮，沿各层圆周分布 -->
      <div
        v-for="node in nodes"
        :key="node.key"
        class="orb-app"
        :class="{ 'is-active': hoverIndex === node.appIndex }"
        :style="nodeStyle(node)"
        :title="nameOf(node)"
        @mouseenter="hoverIndex = node.appIndex"
        @mouseleave="hoverIndex = -1"
        @click.stop="$emit('launch', appOf(node))"
      >
        <img
          class="orb-app-icon"
          :src="iconOf(node)"
          :alt="nameOf(node)"
          draggable="false"
          @error="onIconError"
        >
        <span class="orb-app-name">{{ nameOf(node) }}</span>
      </div>

      <!-- 底部信息条 -->
      <div class="orb-foot">
        <span class="orb-count">{{ total }} {{ $t('desk.orb.apps') }}</span>
        <span class="orb-hint-text">{{ $t('desk.orb.hint') }}</span>
        <span v-if="hiddenCount" class="orb-more">
          {{ $t('desk.orb.more', { count: hiddenCount }) }}
        </span>
      </div>
    </div>
  </div>
</template>

<script>
import { buildOrbGeometry } from '@/utils/orbLayout.js'

export default {
  name: 'deskOrb',
  props: {
    // 桌面快捷方式列表：{ name, path, icon, isUrl, target, source }
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      geo: null,
      hovered: false,
      hoverIndex: -1,
      view: { w: 0, h: 0 }
    }
  },
  computed: {
    card() { return (this.geo && this.geo.card) || { x: 0, y: 0, w: 1, h: 1, radius: 40 } },
    center() { return (this.geo && this.geo.center) || { cx: 0, cy: 0, r: 0 } },
    rings() { return (this.geo && this.geo.rings) || [] },
    nodes() { return (this.geo && this.geo.nodes) || [] },
    hiddenCount() { return this.geo ? this.geo.hiddenCount : 0 },
    total() { return this.geo ? this.geo.total : 0 },
    cardStyle() {
      const c = this.card
      return {
        left: c.x + 'px',
        top: c.y + 'px',
        width: c.w + 'px',
        height: c.h + 'px',
        borderRadius: c.radius + 'px'
      }
    },
    infoStyle() {
      const i = this.geo && this.geo.info
      if (!i) return {}
      return { left: i.x + 'px', top: i.y + 'px', width: i.w + 'px' }
    },
    orbitStyle() {
      const c = this.center
      const d = c.r * 2
      return {
        left: (c.cx - c.r) + 'px',
        top: (c.cy - c.r) + 'px',
        width: d + 'px',
        height: d + 'px'
      }
    },
    coreStyle() {
      const c = this.center
      // 核心徽标比早期版本收小，给最内圈的放大图标让出空间
      const s = Math.max(24, c.r * 0.26)
      return { width: s + 'px', height: s + 'px', fontSize: Math.max(13, s * 0.42) + 'px' }
    }
  },
  mounted() {
    this.rebuild()
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.rebuild())
      this._ro.observe(this.$refs.boxEl)
    } else {
      this._onResize = () => this.rebuild()
      window.addEventListener('resize', this._onResize)
    }
  },
  beforeDestroy() {
    if (this._ro) this._ro.disconnect()
    if (this._onResize) window.removeEventListener('resize', this._onResize)
    if (this._raf) cancelAnimationFrame(this._raf)
    this.clearTilt()
  },
  methods: {
    rebuild() {
      const el = this.$refs.boxEl
      if (!el) return
      const w = el.clientWidth || window.innerWidth
      const h = el.clientHeight || window.innerHeight
      if (w < 2 || h < 2) return
      this.geo = buildOrbGeometry(this.applicationList, w, h)
      this.view = { w, h }
    },
    ringStyle(r) {
      const d = r.r * 2
      return {
        width: d + 'px',
        height: d + 'px',
        // 原作 .ux-circle 就是纯半透明色 + blur；这里去掉 backdrop-filter（性能），
        // 层叠深度改由内阴影 + 投影表达，也避免与卡片渐变叠加出软件渲染色带。
        background: `rgba(0, 249, 203, ${r.alpha})`,
        boxShadow: `-10px 10px 24px rgba(6, 60, 40, ${0.16 + r.index * 0.03}), inset 0 1px 0 rgba(255,255,255,${0.2 + r.index * 0.06})`,
        '--expand': r.expand,
        '--delay': r.delay + 's',
        zIndex: r.index + 1
      }
    },
    nodeStyle(node) {
      return {
        left: node.x + 'px',
        top: node.y + 'px',
        width: node.size + 'px',
        height: node.size + 'px',
        '--delay': node.delay + 's'
      }
    },
    appOf(node) { return this.applicationList[node.appIndex] || null },
    nameOf(node) {
      const a = this.appOf(node)
      return a ? (a.name || '') : ''
    },
    iconOf(node) {
      const a = this.appOf(node)
      return (a && a.icon) || this.fallbackIcon
    },
    onIconError(e) {
      if (this.fallbackIcon && e.target.src !== this.fallbackIcon) e.target.src = this.fallbackIcon
    },
    // 鼠标移入：整卡 3D 倾斜 + 各同心层依次浮起（CSS 负责，这里只切状态）
    onPointerEnter() {
      this.hovered = true
    },
    onPointerLeave() {
      this.hovered = false
      this.hoverIndex = -1
      this.clearTilt()
    },
    // 跟随鼠标的视差倾斜：单条 rAF 直写 CSS 变量，不触发 Vue 每帧 patch
    onPointerMove(e) {
      if (document.hidden) return
      if (this._pending) return
      this._pending = true
      const nx = e.clientX
      const ny = e.clientY
      this._raf = requestAnimationFrame(() => {
        this._pending = false
        const el = this.$refs.boxEl
        const card = this.$refs.cardEl
        if (!el || !card) return
        // 鼠标停在某个图标上时冻结整卡倾角：rotateX/rotateY 是卡片级变换，
        // 继续跟随会让其余图标一起位移（实测最大 24px），看起来像整片图标在偏移。
        // 只冻结变换，高光仍随鼠标移动，保留「活」的手感。
        if (this.hoverIndex >= 0) return
        const rect = el.getBoundingClientRect()
        const x = (nx - rect.left) / rect.width - 0.5
        const y = (ny - rect.top) / rect.height - 0.5
        const rx = Math.max(-1, Math.min(1, -y * 2))
        const ry = Math.max(-1, Math.min(1, x * 2))
        // 参照 CodePen robin-dela/jVddbq「3D card」：
        // 1) 各层视差反向平移（--px/--py 由子元素按自身深度放大）
        // 2) 方向性线性高光：角度取鼠标相对卡片中心的方向，亮度随 Y 变化
        card.style.setProperty('--rx', (rx * 9).toFixed(2) + 'deg')
        card.style.setProperty('--ry', (ry * 11).toFixed(2) + 'deg')
        card.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%')
        card.style.setProperty('--my', ((y + 0.5) * 100).toFixed(1) + '%')
        card.style.setProperty('--px', (-x * 2).toFixed(3))
        card.style.setProperty('--py', (-y * 2).toFixed(3))
        const shineAngle = Math.atan2(y, x) * 180 / Math.PI - 90
        card.style.setProperty('--shineAngle', shineAngle.toFixed(1) + 'deg')
        card.style.setProperty('--shineAlpha', (0.18 + (y + 0.5) * 0.36).toFixed(3))
      })
    },
    clearTilt() {
      const card = this.$refs.cardEl
      if (!card) return
      card.style.setProperty('--rx', '0deg')
      card.style.setProperty('--ry', '0deg')
      card.style.setProperty('--mx', '50%')
      card.style.setProperty('--my', '50%')
      card.style.setProperty('--px', '0')
      card.style.setProperty('--py', '0')
      card.style.setProperty('--shineAngle', '135deg')
      card.style.setProperty('--shineAlpha', '0.24')
    }
  },
  watch: {
    applicationList: {
      handler() { this.rebuild() },
      deep: false
    }
  }
}
</script>

<style lang="less" scoped>
.orb-box {
  position: relative;
  width: 100%;
  height: 100%;
  /* 原作 .ux-parent 的 perspective 放到外壳上，卡片只负责 rotate。
     perspective 越大，倾斜时边角的透视外扩越小：本布局卡片贴着画框（pad 仅短边 2%），
     若沿用原作 ~960px 的近透视，rotateY(11°) 会让右缘外扩 ~60px 被画框 overflow 裁掉，
     看起来像「面板翘起后被遮挡」。放大到 3600px 后倾角不变、立体感保留，但不再越界。 */
  perspective: 3600px;
  perspective-origin: 50% 50%;
  overflow: hidden;
}

.orb-card {
  --rx: 0deg;
  --ry: 0deg;
  --mx: 50%;
  --my: 50%;
  --px: 0;
  --py: 0;
  --shineAngle: 135deg;
  --shineAlpha: 0.24;
  position: absolute;
  overflow: hidden;
  /* 原作 --ux-grad：薄荷 → 亮绿。按用户要求把面板调通透，让壁纸能从卡片下透出来。
     半透明卡必须靠更亮的内描边界定形状；投影相应减淡，否则透底后会显脏。
     不加 backdrop-filter：透明窗口下合成开销高，会引发音乐播放卡顿回归。
     文字可读性改用白色光晕解决（见 .orb-info / .orb-foot）。 */
  background: linear-gradient(135deg, rgba(0, 255, 214, 0.58) 0%, rgba(8, 226, 96, 0.58) 100%);
  box-shadow:
    0 28px 50px rgba(0, 40, 30, 0.28),
    0 0 0 1px rgba(255, 255, 255, 0.34) inset,
    0 0 60px rgba(0, 255, 214, 0.1);
  transform: rotateX(var(--rx)) rotateY(var(--ry));
  transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.55s ease;
  will-change: transform;
  &.is-hover {
    /* 参照原作 .over：阴影拉长即可，不再整卡 scale——放大 2% 会让外围图标中心
       平移 6~12px，看起来像「移入一个图标后其它图标都在偏移」。 */
    transform: rotateX(var(--rx)) rotateY(var(--ry));
    transition: transform 0.18s ease-out, box-shadow 0.55s ease;
    box-shadow:
      0 45px 100px rgba(0, 40, 30, 0.4),
      0 16px 40px rgba(0, 40, 30, 0.34),
      0 0 0 1px rgba(255, 255, 255, 0.46) inset,
      0 0 90px rgba(0, 255, 214, 0.2);
  }
  /* 原作 .atvImg-shine：随鼠标方向旋转的线性高光（角度 --shineAngle、亮度 --shineAlpha），
     叠一层鼠标点径向高光。两层都零依赖、只改 opacity，不引入 backdrop-filter。 */
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background:
      linear-gradient(var(--shineAngle), rgba(255, 255, 255, var(--shineAlpha)) 0%, rgba(255, 255, 255, 0) 80%),
      radial-gradient(circle at var(--mx) var(--my), rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0) 46%);
    opacity: 0;
    transition: opacity 0.45s ease, background 0.18s linear;
  }
  &.is-hover::after { opacity: 1; }
}

/* 原作 .ux-glass：内嵌白色玻璃层，右上角超大圆角。
   卡片已半透明，这层同步大幅降透，否则会把透出来的壁纸整片洗白，
   「调透」就白做了；只保留一点白纱质感 + 左侧/底部亮边。 */
.orb-glass {
  position: absolute;
  inset: 8px;
  border-radius: inherit;
  border-top-right-radius: 100%;
  background: linear-gradient(0deg, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.3) 100%);
  border-left: 1px solid rgba(255, 255, 255, 0.6);
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
  pointer-events: none;
  transition: background 0.5s ease-in-out;
  z-index: 0;
  .is-hover & { background: linear-gradient(0deg, rgba(255, 255, 255, 0.06) 0%, rgba(255, 255, 255, 0.24) 100%); }
}

.orb-info {
  position: absolute;
  z-index: 6;
  pointer-events: none;
  color: #00663a;
  /* 透底后壁纸明暗不定：白色 4 向描边 + 柔光晕，让深绿字在深/浅壁纸上都读得清，
     又不用给文字加不透明底板（那会把「调透」的效果盖回去）。 */
  .orb-title {
    font-weight: 900;
    font-size: clamp(18px, 2.1vw, 30px);
    letter-spacing: -0.02em;
    text-shadow:
      -1px -1px 0 rgba(255, 255, 255, 0.9), 1px -1px 0 rgba(255, 255, 255, 0.9),
      -1px 1px 0 rgba(255, 255, 255, 0.9), 1px 1px 0 rgba(255, 255, 255, 0.9),
      0 0 12px rgba(255, 255, 255, 0.7);
  }
  .orb-sub {
    margin-top: 12px;
    font-size: clamp(11px, 1.05vw, 15px);
    font-weight: 600;
    line-height: 1.55;
    color: rgba(0, 90, 52, 0.98);
    text-shadow:
      -1px -1px 0 rgba(255, 255, 255, 0.8), 1px -1px 0 rgba(255, 255, 255, 0.8),
      -1px 1px 0 rgba(255, 255, 255, 0.8), 1px 1px 0 rgba(255, 255, 255, 0.8),
      0 0 10px rgba(255, 255, 255, 0.6);
  }
}

/* 同心圆容器：所有层用 left/top 50% + translate(-50%,-50%)，
   圆心严格重合（这是本布局与原作偏心弧的核心差别） */
.orb-orbit {
  position: absolute;
  z-index: 2;
  pointer-events: none;
  .orb-ring {
    position: absolute;
    left: 50%;
    top: 50%;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.46);
    /* --px/--py 来自卡片（鼠标反向归一化 -1~1）；--depth 随层递增，
       复刻原作各 rendered-layer 按 `offsetX * (ly*2.5)` 逐层错开的视差位移。 */
    transform: translate3d(calc(-50% + var(--px) * var(--depth, 0px)), calc(-50% + var(--py) * var(--depth, 0px)), 0) scale(1);
    transition:
      transform 0.5s cubic-bezier(0.22, 1, 0.36, 1),
      filter 0.5s ease-in-out,
      box-shadow 0.5s ease-in-out,
      background 0.5s ease-in-out;
    transition-delay: var(--delay);
  }
  /* 鼠标移入：各层按 --delay 依次外扩 + 提亮，复刻原作 translateZ 依次抬升；
     视差位移在移入期间缩短过渡以跟手（--depth 保持，层间差异不变）。 */
  .is-hover & .orb-ring {
    transform: translate3d(calc(-50% + var(--px) * var(--depth, 0px)), calc(-50% + var(--py) * var(--depth, 0px)), 0) scale(var(--expand));
    filter: brightness(1.14) saturate(1.08);
    transition-duration: 0.16s, 0.5s, 0.5s, 0.5s;
  }
  .orb-core {
    position: absolute;
    left: 50%;
    top: 50%;
    /* 核心层视差最小，形成「近处几乎不动、远处逐层放大位移」的景深 */
    transform: translate3d(calc(-50% + var(--px) * 2px), calc(-50% + var(--py) * 2px), 0);
    display: grid;
    place-content: center;
    border-radius: 50%;
    background: linear-gradient(145deg, rgba(255, 255, 255, 0.95), rgba(220, 255, 244, 0.8));
    border: 1px solid rgba(255, 255, 255, 0.9);
    box-shadow: 0 10px 22px rgba(5, 71, 17, 0.3), 0 0 0 6px rgba(255, 255, 255, 0.14);
    color: #00894d;
    z-index: 9;
    transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.5s ease;
    transition-delay: 0.2s;
    .orb-core-mark { line-height: 1; }
  }
  .is-hover & .orb-core {
    transform: translate3d(calc(-50% + var(--px) * 2px), calc(-50% + var(--py) * 2px), 0) scale(1.12);
    box-shadow: 0 16px 30px rgba(5, 71, 17, 0.36), 0 0 0 10px rgba(255, 255, 255, 0.2);
  }
}

/* 应用按钮：原作 .ux-social-btn 的白色圆形玻璃按钮 */
.orb-app {
  position: absolute;
  z-index: 5;
  /* 不再用 grid + 百分比尺寸：grid 的 auto 轨道会让 img 的百分比退化成
     相对图标固有尺寸，而 place-content 只居中「轨道」、固定尺寸的 item 仍按 start
     对齐，实际表现为「图标偏小且偏左上」。改用 flex 真正双向居中。
     按钮宽高仍完全由几何 node.size 决定，这里不改，圆圈大小保持不变。 */
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 8px 6px -5px rgba(5, 71, 17, 0.45), 0 2px 10px rgba(0, 60, 40, 0.18);
  border: 1px solid rgba(255, 255, 255, 0.9);
  cursor: pointer;
  padding: 0;
  /* 图标位置只由几何决定：不再跟随鼠标做 --px/--py 视差平移。
     移入某个图标时，其余图标必须保持原位，否则看起来像整片图标都在偏移。 */
  transform: translate(-50%, -50%) scale(1);
  transition:
    transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
    box-shadow 0.3s ease-in-out,
    background 0.3s ease,
    border-color 0.3s ease;
  transition-delay: var(--delay);
  .orb-app-icon {
    /* 百分比宽高相对按钮本身（inline 尺寸是 definite），配合父级 flex 严格居中；
       86% 明显大于早期实际显示尺寸；object-fit: contain 保留图标原始比例。 */
    width: 86%;
    height: 86%;
    flex: none;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
  }
  .orb-app-name {
    position: absolute;
    top: calc(100% + 8px);
    left: 50%;
    transform: translateX(-50%) translateY(-4px);
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(6, 30, 24, 0.9);
    color: #eafff7;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease, transform 0.22s ease;
  }
  /* 单个按钮 hover：只有当前图标放大、上浮、显示名称；其余图标保持原位。
     卡片整体的倾斜/高光/同心环视差仍保留，但不作用在图标按钮上。 */
  &.is-active {
    transform: translate(-50%, -50%) translateY(-10px) scale(1.24);
    background: #0f172a;
    border-color: rgba(255, 255, 255, 0.95);
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.55), 0 18px 28px rgba(5, 71, 17, 0.42);
    transition-delay: 0s;
    z-index: 20;
    .orb-app-name { opacity: 1; transform: translateX(-50%) translateY(0); }
  }
  &:active { background: #ffea00; }
}

.orb-foot {
  position: absolute;
  left: 4%;
  right: 4%;
  bottom: 5%;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 14px;
  pointer-events: none;
  font-size: clamp(10px, 0.95vw, 13px);
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #00532f;
  text-shadow:
    -1px -1px 0 rgba(255, 255, 255, 0.8), 1px -1px 0 rgba(255, 255, 255, 0.8),
    -1px 1px 0 rgba(255, 255, 255, 0.8), 1px 1px 0 rgba(255, 255, 255, 0.8);
  .orb-count {
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.9);
    color: #00894d;
    text-shadow: none;
    box-shadow: 0 6px 12px rgba(5, 71, 17, 0.16);
  }
  .orb-hint-text { margin-left: auto; opacity: 0.95; }
  .orb-more { opacity: 0.88; }
}
</style>
