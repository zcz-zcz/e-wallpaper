/**
 * With Love · 壁纸版（音乐律动）
 *
 * 参照 pehaa 的 CodePen「With Love」重制：
 * https://codepen.io/pehaa/pen/wvPgboY
 * 原作是 Three.js + GSAP + esm.sh，音乐由 pen 自带的 ukulele.mp3 驱动。
 *
 * 本壁纸的改造点：
 *   1) 零外链：three 由本地依赖 esbuild 打进 bundle；GLB（Poly Heart, Quaternius, CC0）
 *      以 base64 内嵌；心形贴图与 matcap 用 Canvas 程序生成，不再下载 pen 的远程贴图。
 *   2) 音乐来源换成应用内播放器：宿主把低频强度以 `wallpapermusic` 事件推进来
 *      （detail = { level, bass, playing }），不再自播放音频。
 *   3) 没有音乐时保持缓慢自转/漂移（原作的静息态），有音乐时镜头环绕加快、
 *      粒子推进加速、心模型转得更快，并随低频轻微胀缩。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/* global __HEART_GLB_B64__ */

const BG_COLOR = 0x16000a
const DPR_MAX = 1.5
const FRAME_MS = 33 // 30fps

// 构图：镜头略拉远 + 主体下移，让开心脏区上方的桌面图标带
const CAM_Z = 5.4
const STAGE_Y = -0.5
// 中央立体心往空腔下部挪，避开桌面图标簇（默认布局图标落在屏高 37%~54%）
const MODEL_Y = -0.85

const HEART_COUNT = 1500
const SNOW_COUNT = 550

// ---------------------------------------------------------------------------
// 程序生成贴图
// ---------------------------------------------------------------------------

// 心形贴图（替代 pen 的 heart.png）：白心 + 柔和边缘，供心雨采样
function makeHeartTexture(size = 96) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  const k = size / 100
  g.scale(k, k)
  g.fillStyle = '#ffffff'
  g.shadowColor = 'rgba(255,255,255,0.85)'
  g.shadowBlur = 5
  g.beginPath()
  g.moveTo(50, 88)
  g.bezierCurveTo(20, 64, 4, 44, 4, 28)
  g.bezierCurveTo(4, 12, 16, 4, 28, 4)
  g.bezierCurveTo(38, 4, 46, 10, 50, 18)
  g.bezierCurveTo(54, 10, 62, 4, 72, 4)
  g.bezierCurveTo(84, 4, 96, 12, 96, 28)
  g.bezierCurveTo(96, 44, 80, 64, 50, 88)
  g.closePath()
  g.fill()
  const tex = new THREE.CanvasTexture(canvas)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  return tex
}

// matcap（替代 pen 的 3.png）：左上高光的粉红球面，直接当作法线查表色
function makeMatcapTexture(size = 192) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  const r = size / 2

  g.fillStyle = '#1c0309'
  g.fillRect(0, 0, size, size)

  const base = g.createRadialGradient(r * 0.74, r * 0.68, r * 0.04, r, r * 1.02, r * 1.12)
  base.addColorStop(0, '#fff6f2')
  base.addColorStop(0.16, '#ffcada')
  base.addColorStop(0.42, '#ff7ba6')
  base.addColorStop(0.7, '#c23c6a')
  base.addColorStop(0.88, '#5a0e22')
  base.addColorStop(1, '#16000a')
  g.fillStyle = base
  g.beginPath()
  g.arc(r, r, r, 0, Math.PI * 2)
  g.fill()

  const shine = g.createRadialGradient(r * 0.64, r * 0.54, 0, r * 0.64, r * 0.54, r * 0.34)
  shine.addColorStop(0, 'rgba(255,255,255,0.95)')
  shine.addColorStop(0.35, 'rgba(255,214,226,0.42)')
  shine.addColorStop(1, 'rgba(255,150,182,0)')
  g.fillStyle = shine
  g.beginPath()
  g.arc(r, r, r, 0, Math.PI * 2)
  g.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  return tex
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64)
  const len = bin.length
  const buf = new Uint8Array(len)
  for (let i = 0; i < len; i++) buf[i] = bin.charCodeAt(i)
  return buf.buffer
}

// ---------------------------------------------------------------------------
// 着色器（沿用原作 GLSL，仅补一个 uPulse 让低频能推动粒子尺寸）
// ---------------------------------------------------------------------------

const HEART_VERT = `
#define M_PI 3.1415926535897932384626433832795
uniform float uTime;
uniform float uSize;
attribute float aScale;
attribute vec3 aColor;
attribute float random;
attribute float random1;
attribute float aSpeed;
varying vec3 vColor;
varying vec2 vUv;

void main() {
  float sign = 2.0 * (step(random, 0.5) - 0.5);
  float t = sign * mod(-uTime * aSpeed * 0.005 + 10.0 * aSpeed * aSpeed, M_PI);
  float a = pow(t, 2.0) * pow((t - sign * M_PI), 2.0);
  float radius = 0.14;
  vec3 myOffset;
  myOffset = vec3(radius * 16.0 * pow(sin(t), 2.0) * sin(t), radius * (13.0 * cos(t) - 5.0 * cos(2.0 * t) - 2.0 * cos(3.0 * t) - cos(4.0 * t)), .15 * (a * (random1 - .5)) * sin(abs(10.0 * (sin(.2 * uTime + .2 * random))) * t));
  vec4 modelPosition = modelMatrix * vec4(myOffset.xyz, 1.0);
  vec4 viewPosition = viewMatrix * modelPosition;
  viewPosition.xyz += position * aScale * uSize * pow(a, .5) * .5;
  gl_Position = projectionMatrix * viewPosition;
  vColor = aColor;
  vUv = uv;
}
`

const HEART_FRAG = `
varying vec3 vColor;
varying vec2 vUv;

void main() {
  vec2 uv = vUv;
  vec3 color = vColor;
  float strength = distance(uv, vec2(0.5));
  strength *= 2.0;
  strength = 1.0 - strength;
  gl_FragColor = vec4(strength * color, 1.0);
}
`

const SNOW_VERT = `
#define M_PI 3.1415926535897932384626433832795
uniform float uTime;
uniform float uSize;
attribute float aScale;
attribute vec3 aColor;
attribute float phi;
attribute float random;
attribute float random1;
varying vec3 vColor;
varying vec2 vUv;

void main() {
  float t = 0.01 * uTime + 12.0;
  float angle = phi;
  t = mod((-uTime + 100.0) * 0.06 * random1 + random * 2.0 * M_PI, 2.0 * M_PI);
  vec3 myOffset = vec3(5.85 * cos(angle * (t)), 2.0 * (t - M_PI), 3.0 * sin(angle * (t) / t));
  vec4 modelPosition = modelMatrix * vec4(myOffset, 1.0);
  vec4 viewPosition = viewMatrix * modelPosition;
  viewPosition.xyz += position * aScale * uSize;
  gl_Position = projectionMatrix * viewPosition;
  vColor = aColor;
  vUv = uv;
}
`

const SNOW_FRAG = `
uniform sampler2D uTex;
varying vec3 vColor;
varying vec2 vUv;

void main() {
  vec2 uv = vUv;
  vec3 color = vColor;
  float strength = distance(uv, vec2(0.5, .65));
  strength *= 2.0;
  strength = 1.0 - strength;
  vec3 texture = texture2D(uTex, uv).rgb;
  gl_FragColor = vec4(texture * color * (strength + .3), 1.);
}
`

// 弹性入场（替代 GSAP 的 Elastic.easeOut）
function elasticOut(x) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const p = 0.35
  return Math.pow(2, -10 * x) * Math.sin(((x - p / 4) * (2 * Math.PI)) / p) + 1
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

class LoveWorld {
  constructor(canvas) {
    this.count = HEART_COUNT
    this.snowCount = SNOW_COUNT

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(BG_COLOR)

    this.stage = new THREE.Group()
    this.stage.position.y = STAGE_Y
    this.scene.add(this.stage)

    this.clock = new THREE.Clock()
    this.last = 0
    this.raf = 0
    this.paused = false

    // 位移/节奏状态的单位与原作一致（uTime 以 ms × 0.0005 推进）
    this.time = { heartT: 0, snowT: 0, delta: 16 }
    this.angle = { x: 0, z: 0 }
    this.music = { level: 0, target: 0, bass: 0, beat: 0, playing: false }
    // 击拍包络的本地副本：宿主约 11fps 推一次，帧间自己衰减才有“一下一下”的打击感
    this.beat = 0
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 }
    this.entrance = 0

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 100)
    this.camera.position.set(0, 0, CAM_Z)
    this.camera.lookAt(0, 0, 0)

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX))
    this.renderer.setSize(window.innerWidth, window.innerHeight)

    this.heartTex = makeHeartTexture()
    this.matcapTex = makeMatcapTexture()

    this.addRibbon()
    this.addSnow()
    this.addModel()

    this.listen()
    this.renderer.render(this.scene, this.camera)
    this.start()
  }

  // 心形粒子带：1500 个面片沿心形参数曲线分布
  addRibbon() {
    this.heartMaterial = new THREE.ShaderMaterial({
      vertexShader: HEART_VERT,
      fragmentShader: HEART_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 0.2 }
      },
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true
    })

    const count = this.count
    const scales = new Float32Array(count)
    const colors = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    const randoms = new Float32Array(count)
    const randoms1 = new Float32Array(count)
    const choices = ['white', 'red', 'pink', 'crimson', 'hotpink', 'green']
    const color = new THREE.Color()

    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      randoms[i] = Math.random()
      randoms1[i] = Math.random()
      scales[i] = Math.random() * 0.35
      color.set(choices[(Math.random() * choices.length) | 0])
      colors[i3] = color.r
      colors[i3 + 1] = color.g
      colors[i3 + 2] = color.b
      speeds[i] = Math.random() * 12.5 * Math.PI
    }

    const geo = this.makeQuadGeometry(count)
    geo.setAttribute('random', new THREE.InstancedBufferAttribute(randoms, 1, false))
    geo.setAttribute('random1', new THREE.InstancedBufferAttribute(randoms1, 1, false))
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1, false))
    geo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speeds, 1, false))
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3, false))

    this.ribbon = new THREE.Mesh(geo, this.heartMaterial)
    this.ribbon.frustumCulled = false
    this.stage.add(this.ribbon)
  }

  // 心雨：550 个心形贴图沿螺旋线飘散
  addSnow() {
    this.snowMaterial = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 0.3 },
        uTex: { value: this.heartTex }
      },
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true
    })

    const count = this.snowCount
    const scales = new Float32Array(count)
    const colors = new Float32Array(count * 3)
    const phis = new Float32Array(count)
    const randoms = new Float32Array(count)
    const randoms1 = new Float32Array(count)
    const choices = ['red', 'pink', 'hotpink', 'green']
    const color = new THREE.Color()

    for (let i = 0; i < count; i++) {
      const i3 = i * 3
      phis[i] = (Math.random() - 0.5) * 10
      randoms[i] = Math.random()
      randoms1[i] = Math.random()
      scales[i] = Math.random() * 0.35
      color.set(choices[(Math.random() * choices.length) | 0])
      colors[i3] = color.r
      colors[i3 + 1] = color.g
      colors[i3 + 2] = color.b
    }

    const geo = this.makeQuadGeometry(count)
    geo.setAttribute('phi', new THREE.InstancedBufferAttribute(phis, 1, false))
    geo.setAttribute('random', new THREE.InstancedBufferAttribute(randoms, 1, false))
    geo.setAttribute('random1', new THREE.InstancedBufferAttribute(randoms1, 1, false))
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1, false))
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3, false))

    this.snow = new THREE.Mesh(geo, this.snowMaterial)
    this.snow.frustumCulled = false
    this.stage.add(this.snow)
  }

  // 复用一张 1×1 面片的 position/uv/index，逐实例属性叠加
  makeQuadGeometry(count) {
    const quad = new THREE.PlaneGeometry(1, 1)
    const geo = new THREE.InstancedBufferGeometry()
    geo.attributes.position = quad.attributes.position
    geo.attributes.uv = quad.attributes.uv
    geo.index = quad.index
    geo.instanceCount = count
    quad.dispose()
    return geo
  }

  // 中央立体心：GLB（CC0）+ matcap 上色
  addModel() {
    const loader = new GLTFLoader()
    try {
      loader.parse(base64ToArrayBuffer(__HEART_GLB_B64__), '', (gltf) => {
        const model = gltf.scene.children[0]
        if (!model) return
        model.material = new THREE.MeshMatcapMaterial({
          matcap: this.matcapTex,
          color: '#ff89ac'
        })
        model.scale.set(0.01, 0.01, 0.01)
        this.model = model
        this.stage.add(model)
      })
    } catch (e) {
      // 模型只是点缀，解析失败也不该让壁纸白屏
      console.warn('[love] glb parse failed', e)
    }
  }

  listen() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth
      const h = window.innerHeight
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_MAX))
      this.renderer.setSize(w, h)
    })

    // 音乐：宿主把播放器的低频强度推进来
    window.addEventListener('wallpapermusic', (e) => {
      const d = (e && e.detail) || {}
      if (typeof d.level === 'number') this.music.target = clamp01(d.level)
      if (typeof d.bass === 'number') this.music.bass = clamp01(d.bass)
      if (typeof d.beat === 'number') this.music.beat = clamp01(d.beat)
      if (typeof d.playing === 'boolean') this.music.playing = d.playing
    })

    // 鼠标视差：与原作 mapRange(±0.2) 同量级
    const onMove = (x, y) => {
      const w = window.innerWidth || 1
      const h = window.innerHeight || 1
      this.pointer.tx = (0.5 - x / w) * 0.4
      this.pointer.ty = (y / h - 0.5) * 0.3
    }
    window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY))
    window.addEventListener('wallpapermousemove', (e) => {
      const d = (e && e.detail) || {}
      if (typeof d.x === 'number' && typeof d.y === 'number') onMove(d.x, d.y)
    })

    window.addEventListener('wallpaperpause', () => { this.paused = true })
    window.addEventListener('wallpaperresume', () => {
      this.paused = false
      this.last = 0
    })
  }

  start() {
    if (this.raf) return
    this.raf = requestAnimationFrame((now) => this.loop(now))
  }

  loop(now) {
    this.raf = requestAnimationFrame((t) => this.loop(t))
    if (this.paused) { this.last = now; return }
    if (now - this.last < FRAME_MS) return
    const delta = Math.min(60, now - this.last)
    this.last = now
    this.time.delta = delta

    // 低频强度：快起慢落（宿主已做一次平滑，这里再补一层，避免掉帧时抖动）
    const target = this.music.playing ? this.music.target : 0
    this.music.level += (target - this.music.level) * (target > this.music.level ? 0.42 : 0.09)
    const lv = this.music.level

    // 击拍：取“宿主峰值”与“本地衰减”的较大值，帧间也能维持打击感
    const hostBeat = this.music.playing ? this.music.beat : 0
    this.beat = Math.max(this.beat * 0.87, hostBeat)
    const bt = this.beat

    // 粒子推进：有音乐时明显加快
    this.time.heartT += delta * 0.0005 * (1 + lv * 2.2)
    this.time.snowT += delta * 0.0004 * (1 + lv * 1.4)
    this.heartMaterial.uniforms.uTime.value = this.time.heartT
    this.heartMaterial.uniforms.uSize.value = 0.2 * (1 + lv * 0.35 + bt * 0.55)
    this.snowMaterial.uniforms.uTime.value = this.time.snowT
    this.snowMaterial.uniforms.uSize.value = 0.3 * (1 + lv * 0.25 + bt * 0.2)

    // 立体心：入场弹性 + 常转 + 随鼓点胀缩
    if (this.model) {
      this.entrance = Math.min(1, this.entrance + delta / 1200)
      const base = 0.01 + (0.35 - 0.01) * elasticOut(this.entrance)
      const s = base * (1 + bt * 0.22)
      this.model.scale.set(s, s, s)
      this.model.position.y = MODEL_Y
      this.model.rotation.y -= 0.0005 * delta * (1 + lv * 3.4)
    }

    // 镜头：静息慢漂，随音乐加快环绕与轻微推拉，鼓点时再往前压一点
    this.angle.x += delta * 0.001 * (0.22 + lv * 1.25)
    this.angle.z += delta * 0.001 * (0.16 + lv * 0.85)
    this.pointer.x += (this.pointer.tx - this.pointer.x) * 0.08
    this.pointer.y += (this.pointer.ty - this.pointer.y) * 0.08
    this.camera.position.x = Math.sin(this.angle.x) * (0.55 + lv * 1.5) + this.pointer.x
    this.camera.position.z = CAM_Z + Math.cos(this.angle.z) * (0.18 + lv * 1.05) - bt * 0.12
    this.camera.position.y = this.pointer.y
    this.camera.lookAt(this.stage.position)

    this.renderer.render(this.scene, this.camera)
  }
}

function boot() {
  const canvas = document.querySelector('canvas.webgl')
  if (!canvas) return
  try {
    const world = new LoveWorld(canvas)
    // 仅 ?debug=1 时挂出句柄，便于在 CDP 里核对律动是否真的推动了 uniform / 镜头
    if (/[?&]debug=1/.test(location.search)) window.__loveWorld = world
  } catch (e) {
    console.error('[love] init failed', e)
  }
}

if (document.readyState === 'complete' || document.readyState === 'interactive') boot()
else document.addEventListener('DOMContentLoaded', boot)
