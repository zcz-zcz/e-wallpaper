<template>
  <div class="wallpaper" :class="{ 'transition-flip': transitionName === 'bg-flip' }">
    <!--
      背景切换过渡：whole-layer keyed by wallpaper identity。切换壁纸时旧层与新层同时存在
      （默认 simultaneous 模式、两层 absolute 重叠），由 CSS 产生淡入淡出 / 滑动 / 缩放等效果。
      video 自身的 :key="videoKey" 保留在层内，暂停恢复重建不会触发壁纸过渡。
    -->
    <transition :name="transitionName">
      <div class="wp-layer" v-if="currentItem" :key="wallpaperKey">
        <!--
          视频在下载完成前不渲染 <video>：
          此时 currentItem.path 还是相对路径（打包后文件不在本地），
          渲染出来会是一条加载失败的空视频，反而像坏掉。
          下载浮层（.wp-download）已经给出了进度与失败提示。
        -->
        <video
          v-if="currentItem.type === 'video' && videoReady"
          :key="videoKey"
          ref="video"
          :src="resolveSrc(currentItem.path)"
          height="100%"
          width="100%"
          autoplay
          loop
          :muted="settings.wallpaperMuted"
          playsinline
          :controls="false"
          preload="auto"
          disablepictureinpicture
          disableremoteplayback
          class="media"
        ></video>
        <img
          v-else-if="currentItem.type === 'image'"
          :src="resolveSrc(currentItem.path)"
          class="img-bg"
          alt=""
        />
        <!--
          html 壁纸使用 <webview> 而非 <iframe>：
          主窗口 nodeIntegration=true，若用 iframe 加载任意网页会继承 Node 权限造成 RCE。
          webview 单独进程 + nodeintegration=false + sandbox 可彻底隔离。
        -->
        <webview
          v-else-if="currentItem.type === 'html'"
          ref="webview"
          class="my-webview"
          :src="htmlSrc"
          nodeintegration="false"
          sandbox
          webpreferences="contextIsolation=true"
          :partition="currentItem && currentItem.source === 'we' ? 'wallpaper-we' : 'wallpaper-local'"
          @did-finish-load="onWebviewReady"
          @will-navigate="onWebviewWillNavigate"
          @new-window="onWebviewNewWindow"
        ></webview>
      </div>
    </transition>

    <!--
      视频壁纸按需下载提示：
      安装包不再内置 4K 视频（原本 140MB+），首次选中时从远程下载。
      下载期间显示进度，失败给出可读提示，而不是白屏。
    -->
    <div v-if="videoDownloading || videoDownloadError" class="wp-download">
      <div class="wp-download-card">
        <template v-if="videoDownloading">
          <div class="wp-download-title">正在下载壁纸素材</div>
          <div class="wp-download-name">{{ videoDownloadName }}</div>
          <div class="wp-download-bar">
            <div class="wp-download-fill" :style="{ width: Math.round(videoDownloadProgress * 100) + '%' }"></div>
          </div>
          <div class="wp-download-pct">{{ Math.round(videoDownloadProgress * 100) }}%</div>
        </template>
        <template v-else>
          <div class="wp-download-title">壁纸素材下载失败</div>
          <div class="wp-download-name">{{ videoDownloadError }}</div>
          <div class="wp-download-hint">可在「设置 → 背景」重新选择该壁纸重试</div>
        </template>
      </div>
    </div>
  </div>
</template>

<script>
import {
  APP_SETTINGS_CHANGED,
  WALLPAPER_COMMAND,
  DEFAULT_SETTINGS,
  PERF_MOUSE_INTERVAL,
  BG_TRANSITIONS,
  getSettings,
  updateSettings,
  setRuntimePaused,
  emitWallpaperCommand
} from '@/utils/appSettings.js'
import { dedupeBgList } from '@/utils/bgList.js'
import { subscribeMusicPulse, getMusicPulse } from '@/utils/musicPulse.js'

export default {
  name: 'wallpaper',
  components: {},
  props: {},
  data() {
    return {
      currentItem: null,
      settings: { ...DEFAULT_SETTINGS },
      paused: false,
      // 重建 <video> 用的 key：暂停过久会释放解码器，恢复时靠它让 :src 重新绑定
      videoKey: 0,
      // 供 html 壁纸使用的天气快照（与顶栏同源，主进程有缓存）
      weather: null,
      weatherTimer: null,
      _lastMouseFwd: 0,
      // 视频壁纸按需下载状态（安装包不含 4K 视频）
      videoDownloading: false,
      videoDownloadProgress: 0,
      videoDownloadName: '',
      videoDownloadError: '',
      // 视频资源是否已就绪（本地已有 / 下载完成）；未就绪时不渲染 <video>
      videoReady: true
    }
  },
  computed: {
    // <webview> 初始 about:blank，相对路径无法解析，需基于当前页面拼成绝对地址。
    // 本地绝对路径一律走 localmedia:// 的 /we/ 目录映射形式（主进程已支持）：
    // 把「目录」编码成一段、「文件名」作为路径末段，webview 里的相对资源
    // （src="assets/x.png"）才能解析到同一目录下——整条路径编码成单段则做不到。
    // 导入的 Wallpaper Engine 网页壁纸、用户手工添加的本地 html 都因此受益。
    htmlSrc() {
      if (!this.currentItem || this.currentItem.type !== 'html' || !this.currentItem.path) return ''
      const normalized = String(this.currentItem.path).replace(/\\/g, '/')
      let abs = normalized
      // 相对路径（bgList 里的 ./xxx.html）先解析成绝对路径：
      // 打包后渲染页是 file://，可直接取 pathname；开发态是 vite dev server，
      // 保持 http 地址（主进程仅对回环地址放行）。
      if (!/^[a-zA-Z]:\//.test(normalized) && !normalized.startsWith('/')) {
        try {
          const u = new URL(normalized, window.location.href)
          if (u.protocol === 'file:') {
            let p = decodeURIComponent(u.pathname)
            if (/^\/[a-zA-Z]:\//.test(p)) p = p.slice(1)
            abs = p
          } else {
            return u.href
          }
        } catch (e) {
          return normalized
        }
      }
      const idx = abs.lastIndexOf('/')
      if (idx <= 0) return abs
      // 壁纸 session 禁用了 file://，本地 html 一律走 localmedia:// 的目录映射形式：
      // 把「目录」编码成一段、「文件名」作为路径末段，webview 里的相对资源
      // （src="assets/x.png"）才能解析到同一目录下——整条路径编码成单段则做不到。
      // 导入的 Wallpaper Engine 网页壁纸走 /sandbox/（主进程限定 userData/imported-we），
      // 手工添加的本地 html 仍走 /we/；两个 webview 分区各自只放行自己的前缀。
      const dir = abs.slice(0, idx)
      const file = abs.slice(idx + 1)
      const prefix = this.currentItem.source === 'we' ? 'sandbox' : 'we'
      return 'localmedia://localhost/' + prefix + '/' + encodeURIComponent(dir) + '/' + encodeURIComponent(file)
    },
      // 壁纸层唯一标识：切换任意壁纸（含同类型不同路径）都换 key，触发过渡
    wallpaperKey() {
      const it = this.currentItem
      return it ? (it.type || '') + '|' + (it.path || '') : ''
    },
    // 过渡动画名：none 用一个没有 CSS 动画的名字，即时切换；其余走对应的 CSS 过渡
    transitionName() {
      const t = this.settings.bgTransition || 'fade'
      return BG_TRANSITIONS.indexOf(t) >= 0 ? 'bg-' + t : 'bg-none'
    },
    // 性能档位决定向 webview 注入鼠标事件的节流间隔（ms）
    mouseInterval() {
      return PERF_MOUSE_INTERVAL[this.settings.performanceMode] || PERF_MOUSE_INTERVAL.balanced
    }
  },
  watch: {
    // 切换壁纸后 <video>/<webview> 会重建，需把音量/静音/暂停状态重新套到新元素上
    currentItem() {
      this.$nextTick(() => {
        this.applyAll()
        this.pushWeather()
      })
    },
    settings: {
      handler() {
        this.$nextTick(() => {
          this.applyAll()
          this.syncWeather()
        })
      },
      deep: true
    }
  },
  created() {
    this.settings = getSettings()
    this.getSrc()
    this.syncWeather()
    // 设置面板切换/删除背景时实时刷新壁纸（用箭头函数绑定 this）
    this._onBgChanged = () => this.getSrc()
    window.addEventListener('bg-changed', this._onBgChanged)

    // 轻体验下窗口对命中测试透明，普通 DOM 鼠标事件收不到；用 helper 全局轮询回传的
    // wallpaper-mousemove 事件，把光标坐标注入 <webview> 内，供网页壁纸做鼠标交互。
    this._onWpMouse = (e) => {
      const d = (e && e.detail) || {}
      if (this.currentItem && this.currentItem.type === 'html' && d.x != null && d.y != null) {
        this.forwardMouse(d.x, d.y)
      }
    }
    window.addEventListener('wallpaper-mousemove', this._onWpMouse)

    // 鼠标左键按下/抬起（helper 用 GetAsyncKeyState 检测边沿）——供网页壁纸做点击特效
    this._onWpDown = (e) => this.forwardButton('wallpapermousedown', e)
    this._onWpUp = (e) => this.forwardButton('wallpapermouseup', e)
    window.addEventListener('wallpaper-mousedown', this._onWpDown)
    window.addEventListener('wallpaper-mouseup', this._onWpUp)

    // 音乐律动：订阅播放器的低频强度，节流后注入 <webview>（见 forwardMusicPulse）
    this._unsubPulse = subscribeMusicPulse((st) => this.forwardMusicPulse(st))

    // 设置变化（设置面板 / 快捷键静音）实时生效
    this._onSettingsChanged = (e) => {
      this.settings = (e && e.detail) || getSettings()
    }
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)

    // 统一命令通道：托盘、全局快捷键、设置面板、电源事件都发到这里
    this._onCommand = (e) => {
      const cmd = (e && e.detail && e.detail.cmd) || ''
      if (cmd === 'pause') this.setPaused(true)
      else if (cmd === 'resume') this.setPaused(false)
      else if (cmd === 'toggle-pause') this.setPaused(!this.paused)
      else if (cmd === 'toggle-mute') {
        updateSettings(this.mydb, { wallpaperMuted: !this.settings.wallpaperMuted })
      } else if (cmd === 'refresh') {
        this.getSrc()
        this.$nextTick(() => this.applyAll())
      }
    }
    window.addEventListener(WALLPAPER_COMMAND, this._onCommand)

    // 视频壁纸下载进度（主进程在下载过程中持续回报）
    this._onAssetProgress = (e) => {
      const d = (e && e.detail) || {}
      if (typeof d.progress === 'number') this.videoDownloadProgress = d.progress
    }
    window.electronAPI.ipc.on('video-asset-progress', this._onAssetProgress)
  },
  mounted() {
    this.$nextTick(() => this.applyAll())
  },
  beforeDestroy() {
    const listeners = [
      ['bg-changed', this._onBgChanged],
      ['wallpaper-mousemove', this._onWpMouse],
      ['wallpaper-mousedown', this._onWpDown],
      ['wallpaper-mouseup', this._onWpUp],
      [APP_SETTINGS_CHANGED, this._onSettingsChanged],
      [WALLPAPER_COMMAND, this._onCommand]
    ]
    listeners.forEach(([name, fn]) => {
      if (fn) window.removeEventListener(name, fn)
    })
    // ipc.on 注册的监听要单独摘掉，否则组件重建会累积
    if (this._onAssetProgress) {
      try { window.electronAPI.ipc.removeListener('video-asset-progress', this._onAssetProgress) } catch (_e) { /* ignore */ }
      this._onAssetProgress = null
    }
    // 取消律动订阅（播放器的 30fps 循环会一直 emit，不摘会持续给已销毁的 webview 注入）
    if (this._unsubPulse) {
      this._unsubPulse()
      this._unsubPulse = null
    }
    clearTimeout(this._releaseTimer)
    if (this.weatherTimer) {
      clearInterval(this.weatherTimer)
      this.weatherTimer = null
    }
    // 组件销毁前显式释放视频解码器，避免旧 <video> 的缓冲滞留在渲染进程内存里
    const v = this.$refs.video
    if (v) {
      try {
        v.pause()
        v.removeAttribute('src')
        v.load()
      } catch (e) { /* ignore */ }
    }
  },
  methods: {
    // 把光标局部坐标注入 <webview> 内部：dispatch 一个自定义事件，网页壁纸可监听
    // 'wallpapermousemove' 实现随鼠标交互。按性能档位节流，避免频繁 executeJavaScript。
    forwardMouse(x, y) {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now())
      if (now - this._lastMouseFwd < this.mouseInterval) return
      this._lastMouseFwd = now
      const js = this.buildMouseEventJs('wallpapermousemove', x, y, '')
      this.injectToWebview(js)
    },
    // 左键按下/抬起转发：网页壁纸监听 'wallpapermousedown' / 'wallpapermouseup'
    forwardButton(name, e) {
      if (!this.settings.mouseClickEnabled) return
      if (!this.currentItem || this.currentItem.type !== 'html') return
      const d = (e && e.detail) || {}
      const js = this.buildMouseEventJs(name, d.x || 0, d.y || 0, "button:'left',")
      this.injectToWebview(js)
    },
    buildMouseEventJs(name, x, y, extra) {
      const nx = Number(x) || 0
      const ny = Number(y) || 0
      return (
        "try{window.dispatchEvent(new CustomEvent('" + name +
        "',{detail:{" + extra + "x:" + nx + ",y:" + ny + "}}))}catch(e){}"
      )
    },
    // 音乐律动桥：把播放器的低频强度注入 <webview>，网页壁纸监听 'wallpapermusic'
    // detail = { level, bass, beat, playing }，数值均为 0~1。
    // 90ms 一次（约 11fps）足够驱动缓动，又不至于让 executeJavaScript 成为负担；
    // 数值没变（典型是静息时全 0）就不重复注入，避免长期空转 IPC。
    forwardMusicPulse(st) {
      if (!st) return
      if (this.paused) return
      if (!this.currentItem || this.currentItem.type !== 'html') return
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now())
      if (now - (this._lastPulseFwd || 0) < 90) return
      const level = Math.round((Number(st.level) || 0) * 1000) / 1000
      const bass = Math.round((Number(st.bass) || 0) * 1000) / 1000
      const beat = Math.round((Number(st.beat) || 0) * 1000) / 1000
      const playing = !!st.isPlaying
      const key = level + '|' + bass + '|' + beat + '|' + (playing ? 1 : 0)
      if (key === this._lastPulseSent) return
      this._lastPulseFwd = now
      this._lastPulseSent = key
      const js =
        "try{window.dispatchEvent(new CustomEvent('wallpapermusic',{detail:{level:" +
        level + ",bass:" + bass + ",beat:" + beat + ",playing:" + playing + "}}))}catch(e){}"
      this.injectToWebview(js)
    },
    injectToWebview(js) {
      const wv = this.$refs.webview
      if (!wv || typeof wv.executeJavaScript !== 'function') return
      try {
        wv.executeJavaScript(js)
      } catch (e) {
        /* webview 尚未加载完成时忽略 */
      }
    },
    // webview 加载完成后补发一次状态：首次注入太早会被丢掉，网页壁纸靠它拿初始天气
    onWebviewReady() {
      this.$nextTick(() => {
        this.applyAll()
        this.pushWeather()
        // 新页面从零开始，把当前律动状态补一帧：切壁纸时若正在放音乐，
        // 不能因为「数值没变」被去重逻辑跳过
        this._lastPulseSent = ''
        this._lastPulseFwd = 0
        this.forwardMusicPulse(getMusicPulse())
      })
    },
    // 网页壁纸禁止导航到外部页面 / 弹新窗；主进程 webRequest 还会再拦一层网络请求
    onWebviewWillNavigate(e) {
      const url = (e && e.url) || ''
      if (!url || url === 'about:blank') return
      const prefix = this.currentItem && this.currentItem.source === 'we'
        ? 'localmedia://localhost/sandbox/'
        : 'localmedia://localhost/we/'
      if (!url.startsWith(prefix) && e && typeof e.preventDefault === 'function') e.preventDefault()
    },
    onWebviewNewWindow(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault()
    },
    // 与顶栏同源的天气：只在开关打开时请求，主进程已有 geo/weather 缓存，30 分钟低频刷新
    syncWeather() {
      const s = this.settings || getSettings()
      const enabled = s.weatherEnabled !== false
      const api = window.electronAPI
      const sig = [enabled, s.weatherCity || '', !!s.weatherAutoLocate].join('|')
      if (!enabled || !api || typeof api.getWeather !== 'function') {
        if (this.weatherTimer) {
          clearInterval(this.weatherTimer)
          this.weatherTimer = null
        }
        this.weather = null
        this._weatherSig = sig
        this.pushWeather()
        return
      }
      if (sig === this._weatherSig && this.weatherTimer) return
      this._weatherSig = sig
      this.loadWeather()
      if (!this.weatherTimer) this.weatherTimer = setInterval(this.loadWeather, 30 * 60 * 1000)
    },
    async loadWeather() {
      const api = window.electronAPI
      if (!api || typeof api.getWeather !== 'function') return
      const seq = (this._weatherSeq || 0) + 1
      this._weatherSeq = seq
      const s = this.settings || getSettings()
      let payload = { city: s.weatherCity || '北京' }
      if (s.weatherAutoLocate && typeof api.getCurrentLocation === 'function') {
        let loc = null
        try {
          loc = await api.getCurrentLocation(false)
        } catch (e) {
          loc = null
        }
        if (seq !== this._weatherSeq || s.weatherEnabled === false) return
        if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
          payload = { city: loc.city || payload.city, lat: loc.lat, lon: loc.lon }
        }
      }
      try {
        const data = await api.getWeather(payload)
        if (seq !== this._weatherSeq || (this.settings || s).weatherEnabled === false) return
        this.weather = data || null
        this.pushWeather()
      } catch (e) {
        // 离线 / 接口故障：静默保留上次结果，不打扰壁纸体验
      }
    },
    seasonOfMonth(m) {
      if (m >= 3 && m <= 5) return 'spring'
      if (m >= 6 && m <= 8) return 'summer'
      if (m >= 9 && m <= 11) return 'autumn'
      return 'winter'
    },
    // 把天气与当前季度注入 html 壁纸；转义 < 避免任何意外脚本闭合
    pushWeather() {
      if (!this.currentItem || this.currentItem.type !== 'html') return
      const payload = {
        weather: this.weather || null,
        season: this.seasonOfMonth(new Date().getMonth() + 1)
      }
      const json = JSON.stringify(payload).replace(/</g, '\\u003c')
      this.injectToWebview(
        "try{window.dispatchEvent(new CustomEvent('wallpaperweather',{detail:" + json + "}))}catch(e){}"
      )
    },
    // 音量 / 静音 / 播放状态一次性套到当前媒体元素上
    applyAll() {
      this.applyMediaSettings()
      this.applyPlayback()
    },
    applyMediaSettings() {
      const v = this.$refs.video
      if (v) {
        try {
          v.muted = !!this.settings.wallpaperMuted
          v.volume = Math.max(0, Math.min(1, (Number(this.settings.wallpaperVolume) || 0) / 100))
        } catch (e) {
          /* ignore */
        }
      }
      const wv = this.$refs.webview
      if (wv && typeof wv.setAudioMuted === 'function') {
        try {
          wv.setAudioMuted(!!this.settings.wallpaperMuted)
        } catch (e) {
          /* ignore */
        }
      }
    },
    setPaused(value) {
      const next = !!value
      const wasPaused = this.paused
      this.paused = next
      setRuntimePaused(next)
      this.applyPlayback()

      clearTimeout(this._releaseTimer)
      if (next) {
        const v = this.$refs.video
        this._pausedAt = v ? (v.currentTime || 0) : 0
        // 暂停 1.5s 后才真正释放解码器与缓冲：4K/60fps 视频的解码缓冲是内存大头，
        // 单纯 pause() 并不会释放。延迟是避免「暂停一下立刻恢复」反复重载黑屏。
        this._releaseTimer = setTimeout(() => {
          if (!this.paused) return
          const el = this.$refs.video
          if (!el) return
          try {
            el.removeAttribute('src')
            el.load()
            this._released = true
          } catch (e) { /* ignore */ }
        }, 1500)
      } else if (wasPaused && this._released) {
        // 重建 <video> 让 :src 重新绑定，autoplay 会自动续播
        this._released = false
        this.videoKey += 1
        this.$nextTick(() => {
          const el = this.$refs.video
          if (!el) return
          const seek = () => {
            try { el.currentTime = this._pausedAt || 0 } catch (e) { /* ignore */ }
            el.removeEventListener('loadedmetadata', seek)
          }
          el.addEventListener('loadedmetadata', seek)
          this.applyMediaSettings()
        })
      }
    },
    applyPlayback() {
      const v = this.$refs.video
      if (v) {
        try {
          if (this.paused) {
            v.pause()
          } else {
            const p = v.play()
            if (p && typeof p.catch === 'function') p.catch(() => {})
          }
        } catch (e) {
          /* ignore */
        }
      }
      // 网页壁纸：发暂停/恢复事件，由壁纸自行决定是否暂停动画
      this.injectToWebview(
        "try{window.dispatchEvent(new CustomEvent('" +
          (this.paused ? 'wallpaperpause' : 'wallpaperresume') +
          "'))}catch(e){}"
      )
    },
    getSrc() {
      const bgList = dedupeBgList(this.mydb('sysConfig').get('bgList').value() || [])
      const next = bgList.find(item => item.checked) || null
      // 切换壁纸时清掉「暂停释放」状态，避免新元素沿用一个被置空的 src
      if (next !== this.currentItem) {
        clearTimeout(this._releaseTimer)
        this._released = false
        this.videoKey += 1
        // 换壁纸：先复位视频就绪状态与下载提示，等 resolveVideoSource 给出结论
        this.videoReady = true
        this.videoDownloading = false
        this.videoDownloadError = ''
        this.videoDownloadProgress = 0
      }
      this.currentItem = next
      this.resolveVideoSource(next)
    },
    // 视频壁纸按需下载：
    // 打包后安装包不再内置 4K 视频，选中时先问主进程本地有没有；
    // 没有就下载到 userData/wallpapers/，下载期间显示进度提示。
    // 开发态（app 未打包）下 public/video/ 里有完整视频，直接用本地文件即可。
    async resolveVideoSource(item) {
      if (!item || item.type !== 'video' || !item.path) return
      // 已经是绝对路径（用户手动添加的本地视频 / 已下载完成）→ 直接用
      const p = String(item.path).replace(/\\/g, '/')
      if (/^[a-zA-Z]:\//.test(p) || p.startsWith('/')) {
        this.videoReady = true
        return
      }

      // 开发态：本地 public/video/ 有原始视频，无需下载
      try {
        const dev = await window.electronAPI.resolveVideoAsset(item.path)
        if (dev && dev.ok && dev.needDownload && dev.localDevPath) {
          this.currentItem = { ...item, path: dev.localDevPath }
          this.videoReady = true
          this.videoDownloading = false
          return
        }
      } catch (_e) { /* 继续走下载流程 */ }

      // 未就绪：先隐藏 video，避免渲染出加载失败的空视频
      this.videoReady = false
      this.videoDownloading = true
      this.videoDownloadProgress = 0
      this.videoDownloadName = item.name || ''
      try {
        const res = await window.electronAPI.resolveVideoAsset(item.path)
        if (!res || !res.ok) {
          this.videoDownloadError = '资源不可用'
          return
        }
        if (!res.needDownload) {
          // 已下载：换成落地后的绝对路径
          this.currentItem = { ...item, path: res.path }
          this.videoReady = true
          this.videoDownloading = false
          return
        }
        // 需要下载
        const dl = await window.electronAPI.downloadVideoAsset(item.path)
        if (dl && dl.ok) {
          this.currentItem = { ...item, path: dl.path }
          this.videoReady = true
          this.videoDownloadError = ''
        } else {
          this.videoDownloadError = (dl && dl.reason) || '下载失败'
        }
      } catch (e) {
        this.videoDownloadError = String((e && e.message) || e)
      } finally {
        this.videoDownloading = false
      }
    },
    // 把本地绝对路径转换为同域 localmedia:// URL（避免渲染进程跨域访问 file:// 被拦截）；
    // 相对路径（如 ./video/..）与 http(s) 网址保持原样。
    resolveSrc(p) {
      if (!p) return ''
      const normalized = p.replace(/\\/g, '/')
      if (/^[a-zA-Z]:\//.test(normalized) || normalized.startsWith('/')) {
        return 'localmedia://localhost/' + encodeURIComponent(normalized)
      }
      return p
    },
    // 供外部（如设置面板）直接触发命令，保持唯一通道
    command(cmd) {
      emitWallpaperCommand(cmd)
    }
  }
}
</script>

<style lang="less" scoped>
.wallpaper {
  position: relative;     /* 作为 wp-layer 的定位上下文 */
  width: 100%;
  height: 100%;
  overflow: hidden;       /* 滑动 / 缩放过渡时不让越界部分溢出到屏幕外 */
  background-image: linear-gradient(to left top, rgb(0, 85, 255), rgb(156, 147, 239));

  // 3D 翻页：父层提供透视，两个 .wp-layer 沿左边缘像书页一样绕 Y 轴翻动
  &.transition-flip {
    perspective: 5000px;
    transform-style: preserve-3d;
  }

  // 每一「张」壁纸独占一层，absolute 重叠，才能在切换时新旧共存做过渡
  .wp-layer {
    position: absolute;
    inset: 0;
  }

  // 视频壁纸按需下载的浮层提示
  .wp-download {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 5;
    pointer-events: none;
  }
  .wp-download-card {
    min-width: 240px;
    max-width: 78vw;
    padding: 20px 24px;
    border-radius: 12px;
    background: rgba(16, 22, 38, 0.86);
    border: 0.5px solid rgba(255, 255, 255, 0.14);
    text-align: center;
    color: #fff;
    .wp-download-title {
      font-size: 14px;
      font-weight: 500;
      margin-bottom: 6px;
    }
    .wp-download-name {
      font-size: 12px;
      color: rgba(224, 236, 255, 0.75);
      margin-bottom: 12px;
      word-break: break-all;
    }
    .wp-download-bar {
      height: 4px;
      border-radius: 2px;
      background: rgba(255, 255, 255, 0.16);
      overflow: hidden;
    }
    .wp-download-fill {
      height: 100%;
      border-radius: 2px;
      background: linear-gradient(90deg, #5fd3ff, #7cffd4);
      transition: width 0.2s linear;
    }
    .wp-download-pct {
      margin-top: 8px;
      font-size: 11px;
      color: rgba(224, 236, 255, 0.65);
      font-variant-numeric: tabular-nums;
    }
    .wp-download-hint {
      margin-top: 10px;
      font-size: 11px;
      color: rgba(255, 216, 122, 0.85);
      line-height: 1.5;
    }
  }
  .media {
    object-fit: cover;
    width: 100%;
    height: 100%;
    display: block;
  }
  .img-bg {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .my-webview {
    width: 100%;
    height: 100%;
    border: 0;
    background: transparent;
  }
}

/* ---------------- 背景切换过渡 ----------------
   两层同时存在（Vue transition 默认 simultaneous 模式），都 absolute 铺满；
   进入层 z-index:2 压在离开层 z-index:1 之上，避免滑动 / 擦除时被旧层盖住。
   bg-none 不定义任何动画，切换即时完成。                                  */
.bg-fade-enter-active, .bg-fade-leave-active,
.bg-slide-enter-active, .bg-slide-leave-active,
.bg-zoom-enter-active, .bg-zoom-leave-active,
.bg-blur-enter-active, .bg-blur-leave-active,
.bg-wipe-enter-active, .bg-wipe-leave-active,
.bg-flip-enter-active, .bg-flip-leave-active {
  position: absolute;
  inset: 0;
  will-change: transform, opacity, filter, clip-path;
}
.bg-fade-enter-active, .bg-slide-enter-active, .bg-zoom-enter-active,
.bg-blur-enter-active, .bg-wipe-enter-active, .bg-flip-enter-active { z-index: 2; }
.bg-fade-leave-active, .bg-slide-leave-active, .bg-zoom-leave-active,
.bg-blur-leave-active, .bg-wipe-leave-active, .bg-flip-leave-active { z-index: 1; }

/* 淡入淡出 */
.bg-fade-enter-active, .bg-fade-leave-active { transition: opacity .5s ease; }
.bg-fade-enter, .bg-fade-leave-to { opacity: 0; }

/* 水平滑动：新层从右滑入，旧层向左淡出 */
.bg-slide-enter-active, .bg-slide-leave-active {
  transition: transform .55s cubic-bezier(.22, .61, .36, 1), opacity .55s ease;
}
.bg-slide-enter { transform: translateX(100%); }
.bg-slide-leave-to { transform: translateX(-18%); opacity: .4; }

/* 缩放：新层由略大缩回，旧层轻微放大淡出 */
.bg-zoom-enter-active, .bg-zoom-leave-active {
  transition: transform .55s cubic-bezier(.22, .61, .36, 1), opacity .55s ease;
}
.bg-zoom-enter { transform: scale(1.12); opacity: 0; }
.bg-zoom-leave-to { transform: scale(.96); opacity: 0; }

/* 模糊：新层由虚化变清晰，旧层虚化淡出 */
.bg-blur-enter-active, .bg-blur-leave-active {
  transition: filter .55s ease, opacity .55s ease;
}
.bg-blur-enter { filter: blur(24px); opacity: 0; }
.bg-blur-leave-to { filter: blur(16px); opacity: 0; }

/* 擦除：新层从左向右揭开，旧层同步被左侧遮掉 */
.bg-wipe-enter-active, .bg-wipe-leave-active {
  transition: clip-path .6s ease;
}
.bg-wipe-enter { clip-path: inset(0 100% 0 0); }
.bg-wipe-leave-to { clip-path: inset(0 0 0 100%); }

/* 3D 翻页：参照 CodePen robbue/PomPZo（3D page flip）。
   新页从右侧立起（rotationY 90°）向内翻平，旧页沿同一左边缘向外翻走（-90°），
   父层 perspective 5000px 提供纵深；两层共享左边缘作为书脊，避免中间出现缝隙。 */
.bg-flip-enter-active, .bg-flip-leave-active {
  transform-origin: 0 50%;
  backface-visibility: hidden;
  transform-style: preserve-3d;
}
.bg-flip-enter-active {
  animation: bg-flip-in .9s cubic-bezier(.45, .05, .55, .95) both;
}
.bg-flip-leave-active {
  animation: bg-flip-out .9s cubic-bezier(.45, .05, .55, .95) both;
}
@keyframes bg-flip-in {
  from { transform: translateZ(1px) rotateY(90deg); }
  to   { transform: translateZ(1px) rotateY(0deg); }
}
@keyframes bg-flip-out {
  from { transform: translateZ(0) rotateY(0deg); opacity: 1; }
  to   { transform: translateZ(0) rotateY(-90deg); opacity: .6; }
}

@media (prefers-reduced-motion: reduce) {
  .bg-fade-enter-active, .bg-fade-leave-active,
  .bg-slide-enter-active, .bg-slide-leave-active,
  .bg-zoom-enter-active, .bg-zoom-leave-active,
  .bg-blur-enter-active, .bg-blur-leave-active,
  .bg-wipe-enter-active, .bg-wipe-leave-active,
  .bg-flip-enter-active, .bg-flip-leave-active {
    transition-duration: .01ms !important;
    animation-duration: .01ms !important;
  }
}
</style>
