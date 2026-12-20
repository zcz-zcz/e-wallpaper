<template>
  <div
    ref="boxEl"
    class="glass-box"
    @mousemove="onPointerMove"
    @mouseleave="onPointerLeave"
    @click="onClick"
    @dblclick="onDblClick"
  >
    <!-- three.js 的 canvas 由 JS 创建并挂到这里（v-show 而不是 v-if：上下文丢失时不销毁节点） -->
    <div ref="stageEl" class="glass-stage" v-show="webglOk"></div>

    <!-- WebGL 不可用 / 上下文丢失时的 CSS 3D 降级：图标与单击启动完全保留 -->
    <div v-if="!webglOk" class="glass-fallback">
      <div
        class="glass-fallback-board"
        :style="{ gridTemplateColumns: 'repeat(' + layout.cols + ', 1fr)' }"
      >
        <div
          v-for="t in layout.tiles"
          :key="'fb-' + t.key"
          class="glass-fallback-tile"
          :data-i="t.index"
          :class="{ hover: hoverIndex === t.index, selected: selectedIndex === t.index }"
        >
          <img :src="iconOf(t.item)" alt="" @error="onIconError">
          <span :title="t.item && t.item.name">{{ shortName(t.item && t.item.name) }}</span>
        </div>
      </div>
    </div>

    <!-- 悬停 / 选中应用名：水平 billboard，不跟着面板倾斜 -->
    <div v-if="activeName" class="glass-tag">{{ activeName }}</div>

    <div class="glass-foot">
      <span>{{ $t('desk.glass.hint') }}</span>
      <span v-if="!webglOk" class="glass-warn">{{ $t('desk.glass.fallback') }}</span>
      <span v-else-if="hiddenCount" class="glass-more">
        {{ $t('desk.glass.more', { count: hiddenCount }) }}
      </span>
    </div>
  </div>
</template>

<script>
import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  MeshBasicMaterial,
  CanvasTexture,
  Raycaster,
  Vector2,
  Vector3,
  DoubleSide,
  SRGBColorSpace,
  LinearFilter
} from 'three'
import { buildGlassLayout } from '@/utils/glassLayout.js'

/**
 * 液态玻璃（Liquid Glass）质感：参照 jeantimex/glass-effect-webgpu 的 WGSL 实现，
 * 在 GLSL 里复刻它的核心——圆角 SDF 分出「平坦中心 / 厚 bezel 边框」，边框按
 * 凸透镜剖面 + Snell 定律把背景沿法线横向位移，R/G/B 三通道位移不同产生色散，
 * 再叠一层只在特定方向出现的细 rim 高光；中心几乎全透，只留极淡乳白。
 * 单击时折射量被挤压并扩散一圈涟漪，对应原作的 spring 液态交互。
 *
 * 刻意不用 MeshPhysicalMaterial 的 transmission：three 的透射会另起一次场景
 * 渲染去采样「Scene 里的不透明物体」，而本组件 canvas 是透明背景、背后是另一层
 * 壁纸窗口，采样不到任何东西，玻璃反而会显得发空，还多一次全场景 render。
 *
 * 同理，原作靠 sample_background_blurred(displaced_pixel) 采样真实背景纹理来做
 * 折射，这里同样拿不到背景（WebGL 无法采样自己身后的窗口，canvas 又是矩形，
 * 加 CSS backdrop-filter 会把圆角板外的空白一起糊掉）。因此用一个确定性的
 * 「程序化背景场」代替：中频 valueNoise 结构，位移后三通道分开采样即可出现
 * 彩边与明暗扭曲。折射场的噪声是静态的，只有整体漂移随 uTime 缓慢变化且用
 * sin（uTime=0 时漂移为 0），悬停冻结归零不会闪一下。
 */
const GLASS_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const GLASS_FRAG = `
varying vec2 vUv;
uniform float uTime;
uniform float uHover;
uniform float uPulse;
uniform float uAlpha;
uniform float uAspect;
uniform float uRadius;
uniform float uBezel;
uniform vec3 uTint;
uniform vec2 uLight;

// 对齐参考作品 WebGPU 版的默认值：折射率 1.5、色散 0.2*0.4、高光角 PI/3
const float ETA = 0.6666667;          // 1 / 1.5
const float GLASS_THICKNESS = 0.30;   // 厚度，归一化到短边
const float CHROMA = 0.08;
const float SPEC_ANGLE = 1.0472;
const float SPEC_WIDTH = 0.013;
const float SPEC_BLUR = 0.030;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
// 外法线：折射位移与方向性高光都要用（原作对 SDF 做有限差分）
vec2 sdNormal(vec2 p, vec2 b, float r) {
  float e = 0.002;
  vec2 g = vec2(
    sdRoundBox(p + vec2(e, 0.0), b, r) - sdRoundBox(p - vec2(e, 0.0), b, r),
    sdRoundBox(p + vec2(0.0, e), b, r) - sdRoundBox(p - vec2(0.0, e), b, r)
  );
  float len = length(g);
  return len > 0.00001 ? g / len : vec2(0.0, 1.0);
}
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// 程序化「背景场」：canvas 透明、背后是另一层壁纸窗口，WebGL 采样不到真实背景，
// 用中频结构代替；折射位移后 R/G/B 分开采样就会出现彩边与明暗扭曲。
vec3 backgroundField(vec2 uv) {
  float a = valueNoise(uv * 5.0 + vec2(1.7, 4.2));
  float b = valueNoise(uv * 13.0 + vec2(8.3, 2.1));
  float c = valueNoise(uv * 31.0 + vec2(3.1, 9.6));
  float l = a * 0.55 + b * 0.32 + c * 0.13;
  return vec3(l, l * 0.94 + 0.03, l * 0.88 + 0.07);
}
// 凸透镜表面剖面（原作默认 convex circle）：sqrt(1 - (1-x)^2)，x 是 bezel 深度
float surfaceHeight(float x) {
  float t = clamp(1.0 - x, 0.0, 1.0);
  return sqrt(max(0.0, 1.0 - t * t));
}
float surfaceDerivative(float x) {
  float d = 0.004;
  float x1 = max(x - d, 0.0);
  float x2 = min(x + d, 1.0);
  return (surfaceHeight(x2) - surfaceHeight(x1)) / max(x2 - x1, 0.000001);
}
// Snell 折射：沿剖面法线算出的横向位移，越靠轮廓越大、中心为 0
float snellDisplacement(float t, float bezelPx) {
  float h = surfaceHeight(t);
  float der = surfaceDerivative(t);
  float mag = sqrt(der * der + 1.0);
  float nx = -der / mag;
  float ny = -1.0 / mag;
  float dotNI = ny;
  float k = 1.0 - ETA * ETA * (1.0 - dotNI * dotNI);
  if (k < 0.0) return 0.0;
  float ks = sqrt(k);
  float rx = -(ETA * dotNI + ks) * nx;
  float ry = ETA - (ETA * dotNI + ks) * ny;
  if (abs(ry) < 0.001) return 0.0;
  return rx * (h * bezelPx + GLASS_THICKNESS) / ry;
}
// 方向性 rim 高光：只在法线与光方向接近的一侧出现（原作 calculate_specular）
float rimSpecular(float edgeDist, vec2 dir, float angle, float width, float blur) {
  vec2 sd = vec2(cos(angle), sin(angle));
  vec2 n = vec2(dir.x, -dir.y);
  float dp = abs(dot(n, sd));
  float taper = mix(0.08, 1.0, dp * dp);
  float rimW = max(width * taper, 0.001);
  float ext = rimW + blur * taper;
  if (edgeDist > ext) return 0.0;
  float t = clamp(edgeDist / rimW, 0.0, 1.0);
  float rc = sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
  float fade = 1.0 - smoothstep(rimW, ext, edgeDist);
  float inten = dp * rc * fade;
  return inten * inten;
}

void main() {
  vec2 box = vec2(uAspect, 1.0) * 0.5;
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  float d = sdRoundBox(p, box, uRadius);
  float shape = 1.0 - smoothstep(-0.006, 0.006, d);
  if (shape <= 0.001) discard;

  // 分区：轮廓往内 bezelPx 是「厚玻璃边框」，再往里是几乎全透的平坦中心
  float edgeDist = max(-d, 0.0);
  float bezelPx = max(uBezel, 0.02);
  float bezelT = clamp(edgeDist / bezelPx, 0.0, 1.0);
  float bezelMask = 1.0 - smoothstep(0.0, 1.0, bezelT);
  vec2 dir = sdNormal(p, box, uRadius);
  vec2 uvScale = vec2(1.0 / uAspect, 1.0);

  // 液态按压：单击时折射被挤出去一点，并扩散一圈折射涟漪（对应 spring 形变）
  float press = clamp(uPulse, 0.0, 1.0);
  float ripple = 0.0;
  if (press > 0.001) {
    float r = length(p / vec2(uAspect, 1.0));
    // 别用 pow(x, 2.0)：x 可能为负，GLSL 对负底数的 pow 结果未定义（会得到 NaN）
    float dr = (r - (1.0 - press) * 0.62) * 7.0;
    ripple = exp(-dr * dr) * press;
  }

  float disp = snellDisplacement(bezelT, bezelPx);
  disp = clamp(disp * (1.0 + press * 0.30 + ripple * 0.55), -bezelPx * 0.8, bezelPx * 0.8);
  float chroma = disp * CHROMA;

  // 背景场缓慢漂移；两个分量都用 sin，uTime 冻结归零时漂移为 0，不会闪一下
  vec2 drift = vec2(sin(uTime * 0.18), sin(uTime * 0.13)) * 0.012;
  vec2 base = vUv - dir * disp * uvScale;
  vec3 fieldR = backgroundField(base + dir * chroma * uvScale + drift);
  vec3 fieldG = backgroundField(base + drift);
  vec3 fieldB = backgroundField(base - dir * chroma * uvScale + drift);
  vec3 refr = clamp(vec3(fieldR.r, fieldG.g, fieldB.b), 0.0, 1.0);
  float refrLuma = dot(refr, vec3(0.299, 0.587, 0.114));

  // 中心：几乎全透的清玻璃，只留极淡乳白与一点点磨砂，保证图标可读
  // 通透度微调：底色更接近纯白、tint 权重压到 0.14，磨砂与折射扰动同步减弱
  float grain = hash21(floor(vUv * vec2(360.0, 360.0))) - 0.5;
  float clarity = clamp(uHover, 0.0, 1.0);
  vec3 centerTint = mix(vec3(0.94, 0.97, 1.0), uTint, 0.14);
  vec3 col = centerTint * (0.90 + (refrLuma - 0.5) * 0.035 + grain * 0.012 + clarity * 0.04);

  // bezel：折射场 + 一侧亮一侧暗的厚度感 + 三通道色散
  // 基准色提亮、实色混合比例降到 0.72，让厚边框看起来更薄、更透
  float bezelLight = dot(dir, normalize(vec2(0.55, 0.83)));
  vec3 chromaCol = mix(vec3(refrLuma), refr, 1.0 + 2.2 * bezelMask);
  vec3 bezelCol = mix(vec3(0.80, 0.86, 0.96), clamp(chromaCol, 0.0, 1.0), 0.58);
  bezelCol *= 0.74 + 0.46 * (0.5 + 0.5 * bezelLight);
  col = mix(col, bezelCol, bezelMask * 0.72);

  // 方向性高光：主亮弧随鼠标微调角度，对侧留一条很弱的补光，整圈一条极细亮线
  float angle = SPEC_ANGLE + (uLight.x - 0.5) * 0.7 + (uLight.y - 0.5) * 0.25;
  float spec = rimSpecular(edgeDist, dir, angle, SPEC_WIDTH + clarity * 0.004, SPEC_BLUR);
  float specBack = rimSpecular(edgeDist, dir, angle + 3.14159, SPEC_WIDTH * 0.6, SPEC_BLUR * 0.7) * 0.30;
  float hairline = 1.0 - smoothstep(0.0, 0.0045, edgeDist);
  col = mix(col, vec3(1.0), clamp(spec * 0.86 + specBack + hairline * 0.20, 0.0, 1.0));
  col += vec3(0.80, 0.90, 1.0) * ripple * 0.08;

  // 中心极透、厚边框略实 —— 这是液态玻璃与均匀磨砂最大的区别
  // 整体透明度再调高约三成：底衬 / bezel / 高光各项都减淡，但保留亮弧轮廓
  float a = uAlpha * shape * (
      0.055
    + bezelMask * 0.50
    + spec * 0.34 + specBack * 0.14 + hairline * 0.16
    + clarity * 0.035
    + ripple * 0.09
  );
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`

// 板子下方的柔和投影：对齐原作的下偏移 + 大范围低透明度（offsetY 15 / blur 30 / opacity 0.1），
// 只画渐变、不铺任何实色底（外壳保持透明）
const SHADOW_FRAG = `
varying vec2 vUv;
void main() {
  float d = length((vUv - vec2(0.5, 0.45)) * vec2(1.18, 1.42));
  // smoothstep 要求 edge0 < edge1，反着写在 GLSL 里是未定义行为
  float a = (1.0 - smoothstep(0.10, 0.78, d)) * 0.14;
  gl_FragColor = vec4(0.02, 0.03, 0.07, a);
}
`

/** Canvas 2D 圆角矩形路径：不依赖 ctx.roundRect，兼容更旧的 Chromium */
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

export default {
  name: 'deskGlass',
  props: {
    applicationList: { type: Array, default: () => [] },
    fallbackIcon: { type: String, default: '' }
  },
  data() {
    return {
      size: { w: 0, h: 0 },
      webglOk: true,
      hoverIndex: -1,
      selectedIndex: -1
    }
  },
  computed: {
    layout() {
      return buildGlassLayout(this.applicationList, this.size.w, this.size.h)
    },
    hiddenCount() { return this.layout.hiddenCount },
    activeName() {
      const i = this.hoverIndex >= 0 ? this.hoverIndex : this.selectedIndex
      if (i < 0) return ''
      const t = this.layout.tiles.find(x => x.index === i)
      return t ? this.shortName(t.item && t.item.name) : ''
    }
  },
  watch: {
    layout() {
      this.hoverIndex = -1
      this.selectedIndex = -1
      this._pulseIndex = -1
      // 尺寸 / 列表 / 图标变化都要重建几何；用 key 去重，避免与 mounted 的首次构建重复
      this.$nextTick(() => {
        if (!this.webglOk || !this.renderer) return
        if (this._builtKey !== this.layoutKey()) this.rebuildScene()
      })
    },
    hoverIndex(value) {
      // 与其它 3D 布局一致：悬停时把浮动 / 呼吸复位并冻结，移开延时恢复
      if (value >= 0) this.pauseForHover()
      else this.queueResume()
    }
  },
  created() {
    this._raf = null
    this._resumeTimer = null
    this._launchTimer = null
    this._hoverPaused = false
    this._isStopped = false
    this._contextLost = false
    this._lastPaint = 0
    this._pulseIndex = -1
    this._pulseStart = 0
    this._pointerUv = new Vector2(0.5, 0.5)
    this._pointerNdc = new Vector2(0, 0)
    this._pointerInside = false
    this._raycaster = null
    this._tileMeshes = []
    this._tileNodes = []
    this._textureCache = new Map()
    this._builtKey = ''
    this.renderer = null
    this.scene = null
    this.camera = null
    this.root = null
  },
  mounted() {
    this.measure()
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.onResize())
      if (this.$refs.boxEl) this._ro.observe(this.$refs.boxEl)
    } else {
      this._onResize = () => this.onResize()
      window.addEventListener('resize', this._onResize)
    }
    this._onVisibility = () => this.onVisibilityChange()
    document.addEventListener('visibilitychange', this._onVisibility)
    this.$nextTick(() => this.initThree())
  },
  beforeDestroy() {
    this._isStopped = true
    if (window.__deskGlassIconBox) window.__deskGlassIconBox = null
    if (this._ro) this._ro.disconnect()
    if (this._onResize) window.removeEventListener('resize', this._onResize)
    if (this._onVisibility) document.removeEventListener('visibilitychange', this._onVisibility)
    if (this._resumeTimer) clearTimeout(this._resumeTimer)
    if (this._launchTimer) clearTimeout(this._launchTimer)
    this._resumeTimer = null
    this._launchTimer = null
    this.stopLoop(false)
    this.teardownThree(true, true)
  },
  methods: {
    // ---------- 场景构建 / 释放 ----------
    measure() {
      const el = this.$refs.boxEl
      if (!el) return
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      if (w < 40 || h < 40) return
      if (Math.abs(w - this.size.w) < 2 && Math.abs(h - this.size.h) < 2) return
      this.size = { w, h }
    },
    onResize() {
      this.measure()
      if (!this.renderer) return
      const { w, h } = this.size
      if (w < 40 || h < 40) return
      this.renderer.setSize(w, h, false)
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
      this.renderOnce()
    },
    layoutKey() {
      const l = this.layout
      const icons = l.tiles.map((t) => {
        const s = (t.item && t.item.icon) || ''
        return t.key + ':' + s.length + ':' + s.slice(0, 48)
      }).join('|')
      return l.view.w + 'x' + l.view.h + ':' + l.tiles.length + ':' + icons
    },
    initThree() {
      if (this._isStopped || this.renderer) return
      const stage = this.$refs.stageEl
      if (!stage) return
      try {
        this.renderer = new WebGLRenderer({
          alpha: true,
          antialias: true,
          premultipliedAlpha: false
        })
        this.renderer.setClearColor(0x000000, 0)
        this.renderer.outputColorSpace = SRGBColorSpace
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
        const { w, h } = this.size
        this.renderer.setSize(Math.max(w, 40), Math.max(h, 40), false)
        const cv = this.renderer.domElement
        cv.style.width = '100%'
        cv.style.height = '100%'
        cv.style.display = 'block'
        cv.style.outline = 'none'
        this._onContextLost = (e) => this.onContextLost(e)
        this._onContextRestored = () => this.onContextRestored()
        cv.addEventListener('webglcontextlost', this._onContextLost, false)
        cv.addEventListener('webglcontextrestored', this._onContextRestored, false)
        stage.appendChild(cv)
        this.webglOk = true
        this.buildScene()
        this.startLoop()
      } catch (err) {
        console.warn('[deskGlass] WebGL 不可用，降级为 CSS 液态玻璃面板:', err && err.message)
        this.webglOk = false
        this.teardownThree(true, false)
      }
    },
    buildScene() {
      if (!this.renderer) return
      const l = this.layout
      this.scene = new Scene()
      this.camera = new PerspectiveCamera(l.camera.fov, l.view.w / l.view.h, 0.1, 100)
      this.camera.position.set(0, 0, l.camera.z)
      this.root = new Group()
      this.root.rotation.set(l.camera.tilt.x, l.camera.tilt.y, l.camera.tilt.z)
      this.scene.add(this.root)

      // uTime / uLight 是同一个 uniform 对象引用，每帧只写一次即可作用于全部材质
      this._shared = {
        uTime: { value: 0 },
        uLight: { value: new Vector2(0.5, 0.5) }
      }

      // 悬浮投影：只在板子下面一层径向渐变，不画外围边框 / 底色
      const shadowMat = new ShaderMaterial({
        uniforms: {},
        vertexShader: GLASS_VERT,
        fragmentShader: SHADOW_FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide
      })
      const shadow = new Mesh(
        new PlaneGeometry(l.board.w * 1.08, l.board.h * 1.14),
        shadowMat
      )
      shadow.position.set(0, -l.board.h * 0.035, -0.30)
      this.root.add(shadow)
      this._panelNodes = [shadow]

      // 一整块倾斜的液态玻璃主板：只做一圈较淡的厚边框，中心几乎全透，不遮壁纸
      // uAlpha / bezel 一起收小：主板比卡片更透，边框也更薄
      const panel = new Mesh(
        new PlaneGeometry(l.board.w, l.board.h),
        this.makeGlassMaterial(l.tint, l.board.w / l.board.h, l.board.radius, 0.44, 0.09)
      )
      panel.position.z = 0
      this.root.add(panel)
      this._panelNodes.push(panel)

      this._tileNodes = []
      this._tileMeshes = []
      for (const t of l.tiles) {
        const group = new Group()
        group.position.set(t.x, t.y, t.z)
        // 每个应用是一枚独立的液态玻璃片：厚 bezel 折射 + 方向性亮弧，中心留极淡底衬
        const mat = this.makeGlassMaterial(t.tint, t.w / t.h, 0.16, 0.84, 0.18)
        const base = new Mesh(new PlaneGeometry(t.w, t.h), mat)
        base.userData.index = t.index
        group.add(base)

        // 图标 + 名称合成一张 CanvasTexture，贴在玻璃片正面
        const tex = this.getIconTexture(t.item)
        const icon = new Mesh(
          new PlaneGeometry(t.w * 0.94, t.h * 0.94),
          new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
        )
        icon.position.z = 0.012
        group.add(icon)

        this.root.add(group)
        this._tileNodes.push({ tile: t, group, material: mat })
        this._tileMeshes.push(base)
      }
      this._raycaster = new Raycaster()
      this._builtKey = this.layoutKey()
      this.renderOnce()
    },
    /** bezel 是厚边框宽度，归一化到玻璃片的短边（=1.0） */
    makeGlassMaterial(tint, aspect, radius, alpha, bezel) {
      return new ShaderMaterial({
        uniforms: {
          uTime: this._shared.uTime,
          uLight: this._shared.uLight,
          uTint: { value: new Vector3(tint[0], tint[1], tint[2]) },
          uHover: { value: 0 },
          uPulse: { value: 0 },
          uAlpha: { value: alpha },
          uAspect: { value: aspect },
          uRadius: { value: radius },
          uBezel: { value: bezel }
        },
        vertexShader: GLASS_VERT,
        fragmentShader: GLASS_FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide
      })
    },
    /** 图标纹理按 url + 名称缓存，尺寸变化重建场景时不会重复解码图片 */
    getIconTexture(item) {
      const url = this.iconOf(item)
      const name = this.shortName(item && item.name)
      const key = url + '|' + name
      if (this._textureCache.has(key)) return this._textureCache.get(key)

      const cv = document.createElement('canvas')
      cv.width = 192
      cv.height = 224
      const ctx = cv.getContext('2d')
      const tex = new CanvasTexture(cv)
      tex.colorSpace = SRGBColorSpace
      tex.minFilter = LinearFilter
      tex.magFilter = LinearFilter
      tex.generateMipmaps = false
      this._textureCache.set(key, tex)

      const draw = (img) => {
        if (!ctx) return
        ctx.clearRect(0, 0, cv.width, cv.height)
        if (img) {
          const iw = img.naturalWidth || img.width || 64
          const ih = img.naturalHeight || img.height || 64
          const k = Math.min(104 / iw, 104 / ih)
          const w = iw * k
          const h = ih * k
          ctx.shadowColor = 'rgba(6, 10, 28, 0.78)'
          ctx.shadowBlur = 16
          ctx.drawImage(img, (cv.width - w) / 2, 26 + (104 - h) / 2, w, h)
          ctx.shadowBlur = 0
        } else {
          // 图标还没加载 / 加载失败：先画名称首字，不留空白
          const ch = (name || '?').slice(0, 1)
          ctx.font = '600 54px "Microsoft YaHei", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.lineJoin = 'round'
          ctx.lineWidth = 5
          ctx.strokeStyle = 'rgba(6, 10, 26, 0.75)'
          ctx.strokeText(ch, cv.width / 2, 78)
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
          ctx.fillText(ch, cv.width / 2, 78)
        }
        // 液态玻璃中心几乎全透：名称垫一层深色胶囊 + 深色描边，白字才不会糊进壁纸
        ctx.fillStyle = 'rgba(10, 16, 38, 0.42)'
        roundRectPath(ctx, 8, 152, cv.width - 16, 40, 14)
        ctx.fill()
        ctx.font = '600 17px "Microsoft YaHei", "PingFang SC", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 3.5
        ctx.strokeStyle = 'rgba(6, 10, 26, 0.72)'
        ctx.strokeText(name, cv.width / 2, 172, cv.width - 26)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.96)'
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
        ctx.shadowBlur = 5
        ctx.fillText(name, cv.width / 2, 172, cv.width - 26)
        ctx.shadowBlur = 0
        tex.needsUpdate = true
      }
      draw(null)

      const img = new Image()
      img.onload = () => { if (!this._isStopped) draw(img) }
      img.onerror = () => {
        if (!this._isStopped && url !== this.fallbackIcon && this.fallbackIcon) {
          const alt = new Image()
          alt.onload = () => { if (!this._isStopped) draw(alt) }
          alt.src = this.fallbackIcon
        }
      }
      img.src = url
      return tex
    },
    clearScene() {
      const disposeMesh = (obj) => {
        if (obj.geometry) obj.geometry.dispose()
        if (obj.material) obj.material.dispose()
      }
      for (const node of this._tileNodes) {
        node.group.traverse(disposeMesh)
        if (this.root) this.root.remove(node.group)
      }
      for (const node of this._panelNodes || []) {
        disposeMesh(node)
        if (this.root) this.root.remove(node)
      }
      this._tileNodes = []
      this._tileMeshes = []
      this._panelNodes = []
      this._raycaster = null
    },
    rebuildScene() {
      if (!this.renderer || this._isStopped) return
      this.clearScene()
      // 缓存 key 含图标 URL + 名称：图标变化（iconManual、快捷方式更新）会产生新 key，
      // 旧纹理若永不淘汰会持续占用显存 + 192×224 canvas backing store。
      // 按当前布局淘汰不再引用的纹理；尺寸变化重建时 key 不变，缓存收益仍保留。
      const keep = new Set()
      for (const t of this.layout.tiles) {
        keep.add(this.iconOf(t.item) + '|' + this.shortName(t.item && t.item.name))
      }
      for (const [key, tex] of this._textureCache) {
        if (!keep.has(key)) {
          try { tex.dispose() } catch (_e) { /* ignore */ }
          this._textureCache.delete(key)
        }
      }
      this.buildScene()
    },
    /** @param {boolean} removeCanvas 是否把 canvas 从 DOM 摘掉 */
    teardownThree(removeCanvas, forceContextLoss) {
      this.stopLoop(false)
      this.clearScene()
      const cv = this.renderer && this.renderer.domElement
      if (cv) {
        if (this._onContextLost) cv.removeEventListener('webglcontextlost', this._onContextLost)
        if (this._onContextRestored) cv.removeEventListener('webglcontextrestored', this._onContextRestored)
      }
      this._onContextLost = null
      this._onContextRestored = null
      if (this.renderer) {
        this.renderer.dispose()
        // 只有在真正销毁组件时才强制丢上下文：刚 restore 的路径调用会再次触发 lost 死循环
        if (forceContextLoss && typeof this.renderer.forceContextLoss === 'function') {
          this.renderer.forceContextLoss()
        }
      }
      if (removeCanvas && cv && cv.parentNode) cv.parentNode.removeChild(cv)
      this.renderer = null
      this.scene = null
      this.camera = null
      this.root = null
      this._builtKey = ''
      for (const tex of this._textureCache.values()) tex.dispose()
      this._textureCache.clear()
    },
    onContextLost(e) {
      if (e && e.preventDefault) e.preventDefault()
      this._contextLost = true
      this.webglOk = false
      this.stopLoop(false)
    },
    onContextRestored() {
      if (!this._contextLost || this._isStopped) return
      this._contextLost = false
      this.webglOk = true
      this.$nextTick(() => {
        this.teardownThree(true, false)
        this.initThree()
      })
    },

    // ---------- 交互 ----------
    iconOf(item) { return (item && item.icon) || this.fallbackIcon },
    shortName(name) {
      const s = String(name || '')
      return s.length > 12 ? s.slice(0, 11) + '…' : s
    },
    onIconError(e) {
      const el = e && e.target
      if (!el || el.dataset.iconFallback === '1') return
      el.dataset.iconFallback = '1'
      if (this.fallbackIcon) el.src = this.fallbackIcon
    },
    /** 把鼠标事件换算成画布 uv + 射线 NDC；点击也走这里，避免「没动过鼠标就双击」命中中心卡片 */
    setPointerFromEvent(e) {
      const el = (this.webglOk && this.$refs.stageEl) ? this.$refs.stageEl : this.$refs.boxEl
      if (!el || !e) return false
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) return false
      const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      this._pointerUv.set(px, py)
      this._pointerNdc.set(px * 2 - 1, 1 - py * 2)
      this._pointerInside = true
      return true
    },
    onPointerMove(e) {
      this.setPointerFromEvent(e)
      if (!this.webglOk) {
        const node = e.target && e.target.closest
          ? e.target.closest('.glass-fallback-tile[data-i]')
          : null
        this.hoverIndex = node ? Number(node.getAttribute('data-i')) : -1
      }
    },
    onPointerLeave() {
      this._pointerInside = false
      this._pointerUv.set(0.5, 0.5)
      this._pointerNdc.set(0, 0)
      this.hoverIndex = -1
    },
    pickByRay() {
      if (!this._raycaster || !this._tileMeshes.length || !this.camera) return -1
      this.root.updateMatrixWorld()
      this._raycaster.setFromCamera(this._pointerNdc, this.camera)
      const hits = this._raycaster.intersectObjects(this._tileMeshes, false)
      return hits.length ? Number(hits[0].object.userData.index) : -1
    },
    /**
     * 环绕箭头效果用：WebGL 模式的图标画在 canvas 上、没有 DOM 节点可供几何量测，
     * 这里把当前悬停卡片的世界位置投影成屏幕矩形，发布给 envEffect 读取。
     * 只在 hoverIndex 变化时算一次（tick 里按需调用），不额外起循环。
     */
    publishHoverIconBox() {
      const G = window.__deskGlassIconBox
      if (!this.webglOk || this.hoverIndex < 0 || !this.camera || !this.$refs.stageEl || !this._tileNodes) {
        if (G) window.__deskGlassIconBox = null
        return
      }
      const node = this._tileNodes.find(n => n.tile.index === this.hoverIndex)
      if (!node) { window.__deskGlassIconBox = null; return }
      const rect = this.$refs.stageEl.getBoundingClientRect()
      if (!rect.width || !rect.height) { window.__deskGlassIconBox = null; return }
      this.root.updateMatrixWorld()
      const toScreen = (lx, ly) => {
        const v = new Vector3(lx, ly, 0)
        node.group.localToWorld(v)
        v.project(this.camera)
        return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height }
      }
      const t = node.tile
      const c = toScreen(0, 0)
      const ex = toScreen(t.w / 2, 0)
      const ey = toScreen(0, t.h / 2)
      const hw = Math.max(12, Math.abs(ex.x - c.x))
      const hh = Math.max(12, Math.abs(ey.y - c.y))
      window.__deskGlassIconBox = { left: c.x - hw, right: c.x + hw, top: c.y - hh, bottom: c.y + hh }
    },
    pickAt(e) {
      if (this.webglOk) {
        this.setPointerFromEvent(e)
        return this.pickByRay()
      }
      const node = e && e.target && e.target.closest
        ? e.target.closest('.glass-fallback-tile[data-i]')
        : null
      return node ? Number(node.getAttribute('data-i')) : -1
    },
    onClick(e) {
      const i = this.pickAt(e)
      if (i < 0) return
      this.selectedIndex = i
      this._pulseIndex = i
      this._pulseStart = (typeof performance !== 'undefined' ? performance.now() : Date.now())
      if (this.webglOk) this.renderOnce()
      const tile = this.layout.tiles.find(x => x.index === i)
      const app = tile && tile.item
      if (!app) return
      if (this._launchTimer) clearTimeout(this._launchTimer)
      this._launchTimer = setTimeout(() => {
        this._launchTimer = null
        this.$emit('launch', app)
      }, 220)
    },
    onDblClick() {
      // 单击已负责启动；双击只取消待启动，避免重复打开
      if (this._launchTimer) {
        clearTimeout(this._launchTimer)
        this._launchTimer = null
      }
    },

    // ---------- 单条 rAF：直写 three 对象，不触发 Vue patch ----------
    hiddenNow() {
      return typeof document !== 'undefined' && !!document.hidden
    },
    pulseValue(now) {
      if (this._pulseIndex < 0 || !now) return 0
      return Math.max(0, 1 - (now - this._pulseStart) / 620)
    },
    /** now 传 null 表示「复位」：浮动 / 呼吸 / 脉冲归零，只保留悬停卡片自身的抬起 */
    paintFrame(now) {
      if (!this._tileNodes.length) return
      const frozen = now == null || this._hoverPaused
      const t = frozen ? 0 : now / 1000
      this._shared.uTime.value = t
      this._shared.uLight.value.set(this._pointerUv.x, this._pointerUv.y)
      const pulse = frozen ? 0 : this.pulseValue(now)
      for (const node of this._tileNodes) {
        const tile = node.tile
        const isHover = this.hoverIndex === tile.index
        const dy = frozen ? 0 : tile.float * Math.sin(t * 0.7 + tile.phase)
        const scale = frozen ? 1 : 1 + tile.breath * Math.sin(t * 0.9 + tile.phase)
        node.group.position.z = tile.z + (isHover ? 0.30 : dy)
        node.group.scale.setScalar(isHover ? 1.06 : scale)
        node.material.uniforms.uHover.value = isHover ? 1 : 0
        node.material.uniforms.uPulse.value = (!frozen && this._pulseIndex === tile.index) ? pulse : 0
      }
      if (this.root) {
        const tilt = this.layout.camera.tilt
        const px = this._pointerInside ? this._pointerUv.x : 0.5
        const py = this._pointerInside ? this._pointerUv.y : 0.5
        this.root.rotation.x = tilt.x + (0.5 - py) * 0.055
        this.root.rotation.y = tilt.y + (px - 0.5) * 0.075
        this.root.rotation.z = tilt.z
      }
    },
    renderOnce() {
      if (!this.renderer || !this.scene || !this.camera) return
      this.paintFrame(this._hoverPaused ? null : (typeof performance !== 'undefined' ? performance.now() : Date.now()))
      this.renderer.render(this.scene, this.camera)
    },
    tick(now) {
      this._raf = requestAnimationFrame(this.tick)
      // 玻璃质感变化很慢，30fps 足够，避免与壁纸抢 GPU
      if (now - this._lastPaint < 30) return
      this._lastPaint = now
      if (this._pointerInside && this.webglOk) {
        const i = this.pickByRay()
        if (i !== this.hoverIndex) {
          this.hoverIndex = i
          this.publishHoverIconBox()
        }
      } else if (this._prevHoverPublished) {
        this.publishHoverIconBox()   // 清掉失效的图标矩形
      }
      this._prevHoverPublished = this.hoverIndex >= 0 && this.webglOk
      this.paintFrame(now)
      if (this.renderer) this.renderer.render(this.scene, this.camera)
    },
    startLoop() {
      if (this._raf || this._isStopped || this.hiddenNow() || !this.webglOk || !this.renderer) return
      this._raf = requestAnimationFrame(this.tick)
    },
    stopLoop(reset) {
      if (this._raf) cancelAnimationFrame(this._raf)
      this._raf = null
      if (reset !== false && this._tileNodes.length) this.renderOnce()
    },
    /** 悬停：冻结浮动 / 呼吸并立即复位，但保留渲染（折射高光与视差仍跟随鼠标） */
    pauseForHover() {
      if (this._resumeTimer) clearTimeout(this._resumeTimer)
      this._resumeTimer = null
      this._hoverPaused = true
      this.renderOnce()
    },
    queueResume() {
      if (this._resumeTimer) clearTimeout(this._resumeTimer)
      this._resumeTimer = setTimeout(() => {
        this._resumeTimer = null
        if (this.hoverIndex >= 0 || this._isStopped) return
        // 即使窗口不可见也解除冻结，否则恢复可见时没有入口
        this._hoverPaused = false
        this.startLoop()
      }, 140)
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
.glass-box {
  position: relative;
  width: 100%;
  height: 100%;
  color: #f2f6ff;
  user-select: none;
  cursor: default;

  .glass-stage {
    position: absolute;
    inset: 0;
  }
  .glass-fallback {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    perspective: 1000px;
    overflow: hidden;
  }
  .glass-fallback-board {
    display: grid;
    gap: 2.4%;
    grid-auto-rows: minmax(0, 1fr);
    padding: 5% 6%;
    width: 86%;
    max-height: 84%;
    position: relative;
    transform: rotateX(8deg) rotateY(-12deg) rotateZ(-1deg);
    transform-style: preserve-3d;
    border-radius: 22px;
    border: 1px solid rgba(255, 255, 255, 0.46);
    // 液态玻璃：中心几乎全透，靠一圈厚 bevel 的亮边 / 暗边勾出轮廓，不铺乳白底
    // 与 WebGL 版同步调透：底色、模糊与外阴影都减淡，只保留边缘高光
    background: linear-gradient(135deg,
      rgba(255, 255, 255, 0.07),
      rgba(255, 255, 255, 0.012) 46%,
      rgba(176, 206, 255, 0.055));
    box-shadow: 0 24px 66px rgba(4, 8, 28, 0.17),
                inset 0 1px 0 rgba(255, 255, 255, 0.70),
                inset 1px 0 0 rgba(255, 255, 255, 0.28),
                inset -1px 0 0 rgba(118, 166, 228, 0.20),
                inset 0 -1px 0 rgba(118, 166, 228, 0.26),
                inset 0 0 26px rgba(255, 255, 255, 0.03);
    backdrop-filter: blur(2px) saturate(1.08);
    // 别在这里加 overflow:hidden：会让 preserve-3d 退化成 flat，卡片的 translateZ 抬起会失效
    &::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      // 方向性高光 + 极淡冷色散；translateZ(-1px) 保证它在卡片后面（3D 排序，不靠 z-index）
      transform: translateZ(-1px);
      background: linear-gradient(135deg,
        rgba(255, 255, 255, 0.13) 0%,
        rgba(255, 255, 255, 0) 30%,
        rgba(255, 255, 255, 0) 68%,
        rgba(140, 190, 255, 0.10) 100%);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.10),
                  inset 0 0 20px rgba(160, 200, 255, 0.06);
    }
  }
  .glass-fallback-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8%;
    min-height: 0;
    padding: 8% 4%;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.44);
    background: linear-gradient(150deg,
      rgba(255, 255, 255, 0.085),
      rgba(255, 255, 255, 0.018) 48%,
      rgba(170, 205, 255, 0.06));
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72),
                inset 1px 0 0 rgba(255, 255, 255, 0.24),
                inset -1px 0 0 rgba(120, 170, 230, 0.22),
                inset 0 -1px 0 rgba(120, 170, 230, 0.28),
                inset 0 0 16px rgba(255, 255, 255, 0.03),
                0 3px 14px rgba(6, 12, 32, 0.16);
    backdrop-filter: blur(1.5px) saturate(1.1);
    transition: transform 0.18s, background 0.18s, box-shadow 0.18s;
    cursor: pointer;
    img {
      width: 46%;
      max-height: 56%;
      object-fit: contain;
      filter: drop-shadow(0 3px 7px rgba(0, 0, 0, 0.58));
      pointer-events: none;
    }
    span {
      width: 100%;
      font-size: 11px;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      padding: 1px 5px;
      border-radius: 6px;
      color: rgba(255, 255, 255, 0.96);
      background: rgba(10, 16, 38, 0.42);
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
      pointer-events: none;
    }
    &.hover {
      transform: translateZ(26px) scale(1.05);
      border-color: rgba(255, 255, 255, 0.72);
      background: linear-gradient(150deg, rgba(255, 255, 255, 0.18), rgba(190, 220, 255, 0.08));
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.88),
                  inset -1px 0 0 rgba(120, 190, 255, 0.34),
                  inset 0 -1px 0 rgba(180, 140, 255, 0.26),
                  0 8px 22px rgba(6, 12, 32, 0.20);
    }
    &.selected { border-color: rgba(255, 255, 255, 0.86); }
  }

  .glass-tag {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3;
    padding: 4px 12px;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    border-radius: 12px;
    color: #fff;
    background: rgba(12, 14, 34, 0.76);
    border: 1px solid rgba(255, 255, 255, 0.34);
  }

  .glass-foot {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 3;
    padding: 4px 12px 10px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: rgba(242, 246, 255, 0.62);
    pointer-events: none;
    .glass-more { color: rgba(255, 196, 160, 0.8); }
    .glass-warn { color: rgba(255, 214, 140, 0.9); }
  }
}
</style>
