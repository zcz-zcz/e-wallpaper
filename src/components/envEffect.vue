<template>
  <!--
    桌面环境效果覆盖层：透明全屏 canvas。pointer-events:none 保证不拦截任何点击 / 悬停。
    默认 z-index:1 高于壁纸（deep:-1 / lite:0）、低于桌面图标容器（.desk-box z-index:2）。
    环绕箭头态(.above-icons)提到 z-index:3，盖在桌面图标之上以免箭头被图标遮挡；
    放大镜仍留在图标下方（采样壁纸像素，放上面会出现「显示背景的圆圈遮挡图标」）。
    两者都远低于顶栏(2024)、音乐律动(1999)、设置弹窗(2000+)与文件面板(3001)。
  -->
  <div class="env-effect-root" :class="{ 'above-icons': rootAboveIcons }">
    <!-- 自主粒子（雨/雪/闪电/樱花）与鼠标跟随（涟漪/放大镜）分两层，可同时开启 -->
    <canvas
      v-show="ambientVisible"
      ref="canvas"
      class="env-effect-canvas"
    ></canvas>
    <canvas
      v-show="mouseVisible"
      ref="mouseCanvas"
      class="env-effect-canvas"
    ></canvas>
  </div>
</template>

<script>
import { APP_SETTINGS_CHANGED, PLAYBACK_CHANGED, getSettings, getRuntimePaused } from '@/utils/appSettings.js'
import { createEnvEffect } from '@/utils/envEffects.js'

const FRAME_MS = 1000 / 30        // 自主粒子（雨/雪/闪电/樱花）30fps：与壁纸 / 音乐律动错峰，不抢 GPU
const FRAME_MS_MOUSE = 1000 / 60  // 鼠标跟随（涟漪/放大镜）60fps：位置需跟手，33ms 一帧会有明显拖拽感
const MOUSE_TYPES = ['ripple', 'lens', 'arrows']
const MAX_DPR = 1.5               // 像素比上限，控制全屏 clearRect 的填充量

export default {
  name: 'EnvEffect',
  data() {
    return {
      ambientVisible: false,
      mouseVisible: false,
      // 环绕箭头需盖在桌面图标之上；放大镜必须留在图标下方（采样壁纸像素，放上面会遮住图标）
      rootAboveIcons: false
    }
  },
  created() {
    // 两层效果各自独立：环境效果 30fps，鼠标跟随 60fps，共用一条 rAF
    this.layers = {
      ambient: { type: 'off', effect: null, ctx: null, lastDraw: 0, lastTime: 0, frameMs: FRAME_MS },
      mouse: { type: 'off', effect: null, ctx: null, lastDraw: 0, lastTime: 0, frameMs: FRAME_MS_MOUSE }
    }
    this.hidden = false
    this.paused = false
    this.rafId = null
    this.cssW = 0
    this.cssH = 0
    this.dpr = 1
    // 鼠标跟随状态（涟漪 / 放大镜 / 环绕箭头）：helper 转发坐标 + 原生事件兜底
    // iconBox 仅环绕箭头用：光标下的桌面应用图标中心与尺寸（见 pickIconBox）。
    this.mouse = { x: 0, y: 0, active: false, down: false, source: null, iconBox: null }
    this.iconProbeAt = 0
    this._wpSourceEl = null    // 放大镜的壁纸元素缓存，避免每帧 querySelector
    this.lastMouseAt = 0      // 任意来源的最后活动时间（用于 2.5s 静止失活判定）
    this.lastHelperAt = 0     // 仅 helper 事件的最后时间（用于判定 lite 模式是否由 helper 驱动）
    // 统一时钟：单条 rAF 同时驱动所有效果，按 dt 推进，切效果不新建循环
    this._tick = this._tick.bind(this)
    const s = getSettings()
    this.applyTypes(s.envEffect, s.mouseEffect)
  },
  mounted() {
    this._onSettings = (e) => {
      const s = (e && e.detail) || getSettings()
      this.applyTypes(s.envEffect, s.mouseEffect)
    }
    this._onPlayback = (e) => {
      this.paused = !!(e && e.detail && e.detail.paused)
    }
    this._onVisibility = () => {
      this.hidden = document.hidden
    }
    this._onResize = () => this.resize()
    // 鼠标跟随事件：轻体验下窗口对命中测试透明，普通 DOM 鼠标事件收不到，
    // 用 helper 全局轮询回传的 wallpaper-mousemove/down/up（与 wallpaper.vue 同源）；
    // 沉浸窗口下这些事件可能不来，再叠加原生 mousemove/down/up 兜底。
    this._onWpMouse = (e) => {
      const d = (e && e.detail) || {}
      if (d.x == null || d.y == null) return
      this.lastHelperAt = Date.now()
      this.updateMouse(d.x, d.y)
    }
    this._onWpDown = (e) => {
      const d = (e && e.detail) || {}
      if (d.x != null && d.y != null) {
        this.lastHelperAt = Date.now()
        this.updateMouse(d.x, d.y)
      }
      this.mouse.down = true
    }
    this._onWpUp = () => { this.mouse.down = false }
    this._onNativeMouse = (e) => {
      // 轻体验（lite）下窗口命中测试透明，helper 全局轮询在驱动（16~100ms）；
      // 沉浸式（deep）下 helper 不挂载、不发坐标，只能靠原生 mousemove（实时）。
      // 关键：判断依据必须是「helper 是否活跃」(lastHelperAt)，绝不能用 lastMouseAt——
      // 后者会被原生事件自己刷新，导致原生事件把自己锁死 1.5s（每 1.5s 才跟随一次）。
      // 阈值 300ms > helper 最慢轮询间隔(100ms)，能可靠区分两种模式；
      // 且只在 helper 沉默时才让原生接管，避免 lite 下不可信的原生坐标(恒 0)打架。
      if (Date.now() - this.lastHelperAt < 300) return
      this.updateMouse(e.clientX, e.clientY)
    }
    this._onNativeDown = (e) => {
      this._onNativeMouse(e)
      this.mouse.down = true
    }
    this._onNativeUp = () => { this.mouse.down = false }
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettings)
    window.addEventListener(PLAYBACK_CHANGED, this._onPlayback)
    document.addEventListener('visibilitychange', this._onVisibility)
    window.addEventListener('resize', this._onResize)
    window.addEventListener('wallpaper-mousemove', this._onWpMouse)
    window.addEventListener('wallpaper-mousedown', this._onWpDown)
    window.addEventListener('wallpaper-mouseup', this._onWpUp)
    window.addEventListener('mousemove', this._onNativeMouse)
    window.addEventListener('mousedown', this._onNativeDown)
    window.addEventListener('mouseup', this._onNativeUp)
    this.hidden = document.hidden
    this.paused = getRuntimePaused()
    // 画布尺寸需要在挂载后（有真实布局）测量
    this.resize()
    this.startLoop()
  },
  beforeDestroy() {
    window.removeEventListener(APP_SETTINGS_CHANGED, this._onSettings)
    window.removeEventListener(PLAYBACK_CHANGED, this._onPlayback)
    document.removeEventListener('visibilitychange', this._onVisibility)
    window.removeEventListener('resize', this._onResize)
    window.removeEventListener('wallpaper-mousemove', this._onWpMouse)
    window.removeEventListener('wallpaper-mousedown', this._onWpDown)
    window.removeEventListener('wallpaper-mouseup', this._onWpUp)
    window.removeEventListener('mousemove', this._onNativeMouse)
    window.removeEventListener('mousedown', this._onNativeDown)
    window.removeEventListener('mouseup', this._onNativeUp)
    this.stopLoop()
    for (const key of ['ambient', 'mouse']) {
      this.layers[key].effect = null
      this.layers[key].ctx = null
    }
    this._wpSourceEl = null
  },
  methods: {
    /** 更新鼠标位置并标记活跃（每次事件刷新时间戳，静止超时后自动隐藏跟随效果）。 */
    updateMouse(x, y) {
      this.mouse.x = Number(x) || 0
      this.mouse.y = Number(y) || 0
      this.mouse.active = true
      this.lastMouseAt = Date.now()
    },
    /**
     * 取壁纸的 <img>/<video> 供放大镜 drawImage 局部采样。
     * 注意：壁纸在 .background 内；网页壁纸用 <webview>（独立进程、无 DOM 像素），
     * 取不到就返回 null，放大镜自动降级为玻璃透镜外观。
     */
    pickWallpaperSource() {
      if (this.layers.mouse.type !== 'lens') return null
      // 缓存元素引用：每帧做两次 querySelector（.wallpaper + img/video）是纯浪费。
      // 壁纸切换时 Vue keyed transition 会替换元素，isConnected 变 false 自动重新查找。
      let el = this._wpSourceEl
      if (!el || !el.isConnected) {
        const root = document.querySelector('.wallpaper')
        el = root ? root.querySelector('img.img-bg, video.media') : null
        this._wpSourceEl = el
      }
      if (!el) return null
      // 图片/视频尚未加载出尺寸时也不采样，避免 drawImage 抛错
      if (!el.naturalWidth && !el.videoWidth) return null
      return el
    },
    /**
     * 环绕箭头用：命中光标下的桌面应用图标，返回其中心与尺寸 {x,y,w,h}。
     *
     * 关键：不能用 document.elementFromPoint —— 果冻/行进布局把图标节点设为
     * pointer-events:none（命中检测在 JS 里按坐标做），效果画布也是 pointer-events:none，
     * elementFromPoint 会一路穿透，永远拿不到图标；玻璃 WebGL 模式图标画在 canvas 上，
     * 根本没有 DOM 节点。所以改为「几何扫描」：遍历所有布局的图标节点选择器，用
     * getBoundingClientRect 判断光标是否落在节点矩形内，取命中的最小节点。此法与
     * pointer-events 无关，对 16 种布局的 DOM 节点一律有效；玻璃 WebGL 走下面的全局桥。
     * 命中结果按位置节流（见 _tick 的 60ms），避免每帧遍历 DOM。
     */
    pickIconBox(x, y) {
      const desk = document.querySelector('.desk-box')
      if (!desk) return null
      // 所有布局的图标节点：一个选择器覆盖 16 种布局（SVG g / div / img 均可量测矩形）
      const SEL = [
        '.cube', '.port', '.hc-app', '.orb-app', '.iso-cube', '.jelly-node', '.march-node',
        '.glass-fallback-tile', '.tr-bill', '.sphere-ball', '.neighbor-ball', '.gear-node',
        '.shadow-node', '.flycube-node', '.force-node', '.fizz-node'
      ].join(',')
      let nodes
      try { nodes = desk.querySelectorAll(SEL) } catch (_) { nodes = null }
      let best = null
      if (nodes) {
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]
          const r = node.getBoundingClientRect()
          const w = r.width, h = r.height
          // 图标尺寸窗口，排除铺满画框的容器；命中判定用矩形且略微外扩 2px 提升手感
          if (w < 18 || w > 160 || h < 18 || h > 160) continue
          if (x < r.left - 2 || x > r.right + 2 || y < r.top - 2 || y > r.bottom + 2) continue
          const area = w * h
          if (!best || area < best.area) {
            best = { x: r.left + w / 2, y: r.top + h / 2, w, h, area }
          }
        }
      }
      if (best) return { x: best.x, y: best.y, w: best.w, h: best.h }
      // 玻璃 WebGL：图标无 DOM 节点，读布局发布的悬停图标屏幕矩形（见 deskGlass.vue）
      const g = window.__deskGlassIconBox
      if (g && x >= g.left - 2 && x <= g.right + 2 && y >= g.top - 2 && y <= g.bottom + 2) {
        return { x: (g.left + g.right) / 2, y: (g.top + g.bottom) / 2, w: g.right - g.left, h: g.bottom - g.top }
      }
      return null
    },
    /** 环境效果与鼠标跟随效果独立切换，互不影响。 */
    applyTypes(envType, mouseType) {
      this.applyLayer('ambient', envType)
      this.applyLayer('mouse', mouseType)
    },
    applyLayer(name, type) {
      const layer = this.layers[name]
      const next = typeof type === 'string' ? type : 'off'
      if (next === layer.type) return
      layer.type = next
      layer.effect = createEnvEffect(next, this.cssW || window.innerWidth || 1, this.cssH || window.innerHeight || 1)
      if (name === 'ambient') this.ambientVisible = !!layer.effect
      else {
        this.mouseVisible = !!layer.effect
        // 仅环绕箭头提到图标之上；放大镜/涟漪/关闭都留在图标下方
        this.rootAboveIcons = (next === 'arrows')
      }
      layer.frameMs = MOUSE_TYPES.indexOf(next) >= 0 ? FRAME_MS_MOUSE : FRAME_MS
      layer.lastDraw = 0
      layer.lastTime = 0
      // 新效果从干净的一帧开始，避免上一效果残留
      if (layer.ctx && this.cssW && this.cssH) {
        layer.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
        layer.ctx.clearRect(0, 0, this.cssW, this.cssH)
      }
    },
    /** 按 CSS 尺寸 + dpr 重设画布；粒子坐标按比例缩放，切分屏 / 改分辨率不跳变。 */
    resize() {
      const els = [this.$refs.canvas, this.$refs.mouseCanvas]
      if (!els[0] || !els[1]) return
      const w = window.innerWidth || els[0].clientWidth || 1
      const h = window.innerHeight || els[0].clientHeight || 1
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1)
      if (w === this.cssW && h === this.cssH && dpr === this.dpr) return
      this.cssW = w; this.cssH = h; this.dpr = dpr
      const layers = [this.layers.ambient, this.layers.mouse]
      for (let i = 0; i < els.length; i++) {
        const el = els[i]
        el.width = Math.max(1, Math.round(w * dpr))
        el.height = Math.max(1, Math.round(h * dpr))
        el.style.width = w + 'px'
        el.style.height = h + 'px'
        layers[i].ctx = el.getContext('2d')
        if (layers[i].ctx) layers[i].ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        if (layers[i].effect) layers[i].effect.resize(w, h)
      }
    },
    startLoop() {
      if (this.rafId != null) return
      for (const key of ['ambient', 'mouse']) {
        this.layers[key].lastDraw = 0
        this.layers[key].lastTime = 0
      }
      this.rafId = requestAnimationFrame(this._tick)
    },
    stopLoop() {
      if (this.rafId != null) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
    },
    _tick(now) {
      this.rafId = requestAnimationFrame(this._tick)
      // 窗口隐藏 / 壁纸暂停时停绘：既不占 CPU，也避免回来时 dt 巨大导致粒子瞬移
      if (this.hidden || this.paused) {
        for (const key of ['ambient', 'mouse']) {
          this.layers[key].lastDraw = now
          this.layers[key].lastTime = now
        }
        return
      }
      // 鼠标静止超时视为移出，避免透镜 / 柔光点一直停在原地
      if (this.mouse.active && Date.now() - this.lastMouseAt > 2500) this.mouse.active = false
      this.mouse.source = this.pickWallpaperSource()
      // 环绕箭头：命中光标下的应用图标（约 60ms 探测一次，避免每帧遍历 DOM）
      if (this.layers.mouse.type === 'arrows') {
        if (this.mouse.active && now - this.iconProbeAt > 60) {
          this.iconProbeAt = now
          this.mouse.iconBox = this.pickIconBox(this.mouse.x, this.mouse.y)
        }
      } else {
        this.mouse.iconBox = null
      }
      for (const key of ['ambient', 'mouse']) {
        const layer = this.layers[key]
        if (!layer.effect || !layer.ctx || now - layer.lastDraw < layer.frameMs) continue
        // 每层独立 dt：低帧率的环境效果不会因为跳帧而变慢
        const dt = layer.lastTime ? Math.min(0.1, (now - layer.lastTime) / 1000) : 0
        layer.lastTime = now
        layer.lastDraw = now
        layer.ctx.clearRect(0, 0, this.cssW, this.cssH)
        layer.effect.update(dt, this.mouse)
        layer.effect.draw(layer.ctx, this.mouse)
      }
    }
  }
}
</script>

<style scoped>
.env-effect-root {
  position: fixed;
  inset: 0;
  z-index: 1;                 /* 高于壁纸(deep:-1/lite:0)，低于桌面图标(.desk-box:2)与所有面板 */
  pointer-events: none;       /* 关键：绝不拦截桌面图标 / 壁纸的鼠标事件 */
  /* 环绕箭头态：提到桌面图标之上(z-index:3)，避免箭头被图标遮挡；仍低于顶栏(2024)/弹窗(2000+)。
     放大镜态保持 z-index:1——它采样壁纸像素，放图标上方会出现「显示背景的圆圈」遮住图标。 */
  &.above-icons { z-index: 3; }
}
.env-effect-canvas {
  position: absolute;
  inset: 0;
  pointer-events: none;
  width: 100%;
  height: 100%;
}
</style>
