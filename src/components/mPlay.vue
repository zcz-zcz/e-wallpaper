<template>
  <div>
    <!-- 桌面级律动可视化：固定在右上角，可配置是否显示/透明度/大小，停止时是否隐藏 -->
    <div
      class="mplay-desk-visual"
      v-show="deskVisible"
      :style="{ opacity: visualizer.opacity, width: deskPx + 'px', height: deskPx + 'px' }"
    >
      <canvas ref="deskCanvas" v-show="!isHtmlEffect"></canvas>
      <!-- HTML 自定义效果：独立 iframe 承载，避免动态 import JS 的 CSP / 协议限制 -->
      <iframe
        v-if="isHtmlEffect"
        :key="htmlEffectSrc"
        ref="effectFrame"
        class="mplay-effect-frame"
        :src="htmlEffectSrc"
        :style="{ width: deskPx + 'px', height: deskPx + 'px' }"
        frameborder="0"
        scrolling="no"
        @load="onFrameLoad"
      ></iframe>
    </div>

    <div class="mplay" v-show="visible">
      <div class="mplay-panel">
      <!-- 头部 -->
      <div class="mplay-header">
        <span class="mplay-title"><i class="el-icon-headset"></i> {{ $t('player.title') }}</span>
        <i class="el-icon-close mplay-close" @click="togglePanel"></i>
      </div>

      <!-- 文件夹选择 -->
      <div class="mplay-folder">
        <el-button size="small" type="primary" icon="el-icon-folder" @click="selectFolder">
          {{ tracks.length ? $t('player.changeFolder') : $t('player.chooseFolder') }}
        </el-button>
        <span class="mplay-folder-path" :title="folder">{{ folder || $t('player.noFolder') }}</span>
      </div>

      <!-- 当前播放 + 可视化 -->
      <div class="mplay-now">
        <canvas ref="canvas" class="mplay-canvas" width="320" height="64"></canvas>
        <div class="mplay-now-name" :title="currentName">{{ currentName || $t('player.notPlaying') }}</div>
      </div>

      <!-- 进度 + 控制 -->
      <div class="mplay-controls">
        <div class="mplay-time">{{ formatTime(currentTime) }} / {{ formatTime(duration) }}</div>
        <el-slider
          class="mplay-seek"
          :value="duration ? (currentTime / duration) * 100 : 0"
          :show-tooltip="false"
          @change="onSeek"
        ></el-slider>
        <div class="mplay-btns">
          <i class="el-icon-d-arrow-left mplay-btn" @click="prev" :title="$t('player.prev')"></i>
          <i
            :class="isPlaying ? 'el-icon-video-pause' : 'el-icon-video-play'"
            class="mplay-btn mplay-btn-play"
            @click="togglePlay"
            :title="$t('player.playPause')"
          ></i>
          <i class="el-icon-d-arrow-right mplay-btn" @click="next" :title="$t('player.next')"></i>
          <div class="mplay-volume">
            <i class="el-icon-bell"></i>
            <el-slider
              class="mplay-volume-slider"
              :value="volume * 100"
              :show-tooltip="false"
              @input="onVolume"
            ></el-slider>
          </div>
          <i
            :class="loop === 'one' ? 'el-icon-refresh' : 'el-icon-refresh-left'"
            class="mplay-btn"
            @click="toggleLoop"
            :title="loop === 'one' ? $t('player.loopOne') : $t('player.loopAll')"
          ></i>
        </div>
      </div>

      <!-- 律动效果配置：效果文件在「设置 → 律动」里切换，这里只调显示参数 -->
      <div class="mplay-viz">
        <div class="mviz-head" @click="showVizSettings = !showVizSettings">
          <span><i class="el-icon-magic-stick"></i> {{ $t('player.vizTitle') }}</span>
          <i :class="showVizSettings ? 'el-icon-arrow-up' : 'el-icon-arrow-down'"></i>
        </div>
        <div v-show="showVizSettings" class="mviz-body">
          <div class="mviz-row">
            <span class="mviz-label">{{ $t('player.vizShow') }}</span>
            <el-switch v-model="visualizer.show" @change="applyViz" active-color="#409EFF"></el-switch>
          </div>
          <div class="mviz-row">
            <span class="mviz-label">{{ $t('player.vizOpacity', { value: Math.round(visualizer.opacity * 100) }) }}</span>
            <el-slider
              class="mviz-slider"
              :value="Math.round(visualizer.opacity * 100)"
              :min="10"
              :max="100"
              :show-tooltip="false"
              @input="onVizOpacity"
              @change="applyViz"
            ></el-slider>
          </div>
          <div class="mviz-row">
            <span class="mviz-label">{{ $t('player.vizSize', { value: visualizer.size }) }}</span>
            <el-slider
              class="mviz-slider"
              :value="visualizer.size"
              :min="20"
              :max="100"
              :show-tooltip="false"
              @input="onVizSize"
              @change="applyViz"
            ></el-slider>
          </div>
          <div class="mviz-row">
            <span class="mviz-label">{{ $t('player.vizHide') }}</span>
            <el-switch v-model="visualizer.hideWhenStopped" @change="applyViz" active-color="#409EFF"></el-switch>
          </div>
          <div class="mviz-row mviz-row-col">
            <span class="mviz-label">{{ $t('player.vizCurrent') }}</span>
            <span class="mviz-effect" :title="currentEffectPath || currentEffectName">{{ currentEffectName }}</span>
          </div>
          <div class="mviz-tip">{{ $t('player.vizTip') }}</div>
        </div>
      </div>

      <!-- 播放列表 -->
      <div class="mplay-list">
        <div v-if="!tracks.length" class="mplay-empty">{{ $t('player.empty') }}</div>
        <div
          v-for="(track, index) in tracks"
          :key="track.path"
          class="mplay-list-item"
          :class="{ active: index === currentIndex && tracks.length }"
          @click="playTrack(index)"
          :title="track.name"
        >
          <i :class="index === currentIndex && isPlaying ? 'el-icon-video-play' : 'el-icon-headset'"></i>
          <span class="mplay-list-name">{{ index + 1 }}. {{ track.name }}</span>
          <i
            class="el-icon-close mplay-list-del"
            @click.stop="removeTrack(index)"
            :title="$t('common.remove')"
          ></i>
        </div>
      </div>
    </div>

    <!-- 隐藏的音频元素：所有播放都通过它，借助 localmedia:// 协议加载本地文件 -->
    <audio
      ref="audio"
      style="display:none"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoadedMetadata"
      @ended="onEnded"
      @play="onPlay"
      @pause="onPause"
      @error="onError"
    ></audio>
  </div>
  </div>
</template>

<script>
import {
  DEFAULT_VISUALIZER,
  BUILTIN_EFFECTS,
  VIZ_CHANGED_EVENT,
  readVisualizer,
  writeVisualizer,
  loadCustomEffectFn,
  findEffect
} from '@/utils/visualizerConfig.js'
import { toLoadableUrl } from '@/utils/localMedia.js'
import { setMusicPulse, resetMusicPulse } from '@/utils/musicPulse.js'

// 桌面律动 + 面板小频谱都跑在透明窗口的合成链路上，60fps 会与壁纸（视频 / WebGL）
// 抢 GPU/CPU，进而拖累 Web Audio 的渲染线程（听感上就是周期性卡顿 / 爆音）。
// 与项目里其它 3D 布局一致，统一压到 30fps。
const VIZ_FRAME_MS = 32
// HTML 自定义效果靠跨进程 postMessage 推频谱，进一步限到 20fps
const VIZ_PUSH_MS = 50

export default {
  name: 'mPlay',
  data() {
    return {
      visible: false,
      folder: '',
      tracks: [],
      currentIndex: -1,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      volume: 0.8,
      loop: 'list', // 'list' | 'one'
      audioCtx: null,
      analyser: null,
      audioGraphReady: false,
      rafId: null,
      _blobUrl: null,        // 当前同域 blob URL（用于切歌时回收）
      _srcIsSameOrigin: false, // 当前 audio.src 是否为同源 blob（决定是否可建 Web Audio 图）
      // 律动效果配置：效果文件由「设置 → 律动」切换，这里只调显示参数
      visualizer: Object.assign({}, DEFAULT_VISUALIZER),
      showVizSettings: false,  // 律动设置面板展开状态
      deskPx: 420,             // 右上角律动画布像素边长（随 size 计算）
      _customEffect: null,     // 已加载的自定义 JS render 函数
      _loadedEffectKey: '',    // 已加载效果的标识（id|path），用于判断是否要重新加载
      _fxState: {},            // 内置效果的平滑状态（每帧复用）
      _frameBuf: null          // HTML 效果每帧推送的降采样频谱缓存
    }
  },
  computed: {
    currentName() {
      if (this.currentIndex < 0 || this.currentIndex >= this.tracks.length) return ''
      return this.tracks[this.currentIndex].name
    },
    // 右上角律动是否应当可见：
    // 1) 总开关 show 关闭 -> 隐藏
    // 2) 勾选了「停止时隐藏」且当前未播放 -> 隐藏
    // 其余情况（含暂停但 hideWhenStopped=false）持续显示（空闲律动）
    deskVisible() {
      if (!this.visualizer.show) return false
      if (this.visualizer.hideWhenStopped && !this.isPlaying) return false
      return true
    },
    // 当前选中的效果（内置效果 / 自定义 JS / 自定义 HTML）
    currentEffect() {
      return findEffect(this.visualizer, this.visualizer.effectId)
    },
    currentEffectName() {
      const e = this.currentEffect
      return this.$tt(e ? e.name : '圆环频谱')
    },
    currentEffectPath() {
      const e = this.currentEffect
      return e && !e.builtin ? e.path : ''
    },
    // HTML 效果走 iframe 自绘，其余走 canvas
    isHtmlEffect() {
      const e = this.currentEffect
      return !!(e && e.kind === 'html')
    },
    htmlEffectSrc() {
      const e = this.currentEffect
      return (e && e.kind === 'html') ? toLoadableUrl(e.path) : ''
    }
  },
  created() {
    // 音乐律动共享强度：普通实例属性，避免 30fps 更新触发 Vue patch
    this._pulse = 0
    // 律动配置统一由「设置 → 律动」维护，这里只负责读取与渲染
    this.visualizer = readVisualizer(this.mydb)
    this.restore()
    // 设置面板改动后实时生效，无需重开播放器
    window.addEventListener(VIZ_CHANGED_EVENT, this.onVisualizerChanged)
  },
  mounted() {
    this.resizeDeskCanvas()
    window.addEventListener('resize', this.resizeDeskCanvas)
    // 按当前选中的效果准备渲染器（内置无需加载；自定义 JS 读取后动态 import）
    this.ensureEffectLoaded()
    // audio 引用此时已就绪：若恢复出播放列表，预载当前曲目源
    if (this.currentIndex >= 0 && this.currentIndex < this.tracks.length) {
      this.setCurrentSrc()
    }
    // 按当前配置决定是否启动律动循环（暂停态也会展示空闲律动）
    this.syncVisualizer()
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.resizeDeskCanvas)
    window.removeEventListener(VIZ_CHANGED_EVENT, this.onVisualizerChanged)
    this.stopVisualizer()
    if (this._blobUrl) {
      try { URL.revokeObjectURL(this._blobUrl) } catch (e) { /* ignore */ }
    }
    if (this.audioCtx) {
      // close 前显式断开节点：避免 MediaElementAudioSourceNode 继续接管 <audio> 输出路由
      try { if (this._mediaElemSource) this._mediaElemSource.disconnect() } catch (e) { /* ignore */ }
      try { if (this.analyser) this.analyser.disconnect() } catch (e) { /* ignore */ }
      this._mediaElemSource = null
      this.analyser = null
      try { this.audioCtx.close() } catch (e) { /* ignore */ }
      this.audioCtx = null
    }
  },
  methods: {
    // 统一创建 AudioContext：音乐播放不需要低延迟交互，显式用 'playback' 让 Web Audio
    // 采用更大的渲染缓冲。默认的 'interactive' 缓冲最小，系统 CPU 一抖动就容易
    // buffer under-run，表现为声音一顿一顿；'playback' 用一点无感的延迟换稳定输出。
    createAudioContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return null
      try {
        return new AudioCtx({ latencyHint: 'playback' })
      } catch (e) {
        // 极老的实现不支持 options 对象，退回默认构造（不能因此让声音消失）
        try { return new AudioCtx() } catch (_e) { return null }
      }
    },
    togglePanel() {
      this.visible = !this.visible
    },
    // 供顶栏「文件」面板调用：打开文件面板时收起音乐面板（仅收起 UI，音乐继续播放），
    // 避免两者都在右上角互相遮挡
    closePanel() {
      this.visible = false
    },
    // 把本地路径转成 localmedia:// 协议 URL（主进程按扩展名鉴权后回传音频流）
    // standard 协议要求 host/path 结构，故用 localhost 作为 host，路径段做 URL 编码
    toMediaUrl(p) {
      const normalized = p.replace(/\\/g, '/')
      return 'localmedia://localhost/' + encodeURIComponent(normalized)
    },
    async selectFolder() {
      if (!window.electronAPI || typeof window.electronAPI.pickMusicFolder !== 'function') {
        this.$toast.error(this.$t('player.toast.envNoFolder'))
        return
      }
      // 必须在 await 之前（用户手势内）创建并 resume AudioContext，否则 IPC 往返后手势丢失 -> 静音
      this.ensureAudioContext()
      const res = await window.electronAPI.pickMusicFolder()
      if (res && !res.canceled && res.tracks && res.tracks.length) {
        this.folder = res.folder
        this.tracks = res.tracks
        this.currentIndex = 0
        this.persist()
        await this.setCurrentSrc()
        this.play()
      } else if (res && res.tracks && res.tracks.length === 0) {
        this.$toast.warning(this.$t('player.toast.noAudio'))
      }
    },
    // 设置当前曲目的音频源。
    // 关键修复：localmedia:// 相对页面是「跨域源」，一旦把 <audio> 接入 Web Audio
    // (createMediaElementSource)，Chromium 会把整张图的输出清零（跨域 taint）-> 既没声又无频谱。
    // 改由主进程 readAudioFile 读取文件字节，渲染端 new Blob([buffer]) 生成「同域 blob: URL」，
    // 同源 blob 永远不会触发 taint：<audio> 正常出声，createMediaElementSource 也能拿到真实频谱。
    // 仅在 IPC 读取失败时才回退到 localmedia:// 原生源（仅出声、不显频谱，且不可接 Web Audio 以免静音）。
    async setCurrentSrc() {
      const audio = this.$refs.audio
      if (!audio || this.currentIndex < 0 || this.currentIndex >= this.tracks.length) return
      const idx = this.currentIndex
      const filePath = this.tracks[idx].path

      let blobUrl = null
      try {
        const res = await window.electronAPI.readAudioFile(filePath)
        if (res && res.buffer) {
          const mime = res.mime || 'audio/mpeg'
          const blob = new Blob([res.buffer], { type: mime })
          blobUrl = URL.createObjectURL(blob)
        }
      } catch (e) {
        console.warn('[mPlay] 读取音频字节失败，尝试 localmedia 兜底:', e)
      }

      // 竞态：异步回来时可能已经切歌，丢弃本次结果（含已生成的 blob）
      if (this.currentIndex !== idx) {
        if (blobUrl) URL.revokeObjectURL(blobUrl)
        return
      }

      const oldBlob = this._blobUrl
      if (blobUrl) {
        this._blobUrl = blobUrl
        this._srcIsSameOrigin = true
        audio.src = blobUrl
      } else if (window.electronAPI && window.electronAPI.pickMusicFolder) {
        // 兜底：localmedia:// 原生播放（跨源，Web Audio 会静音，仅出声不显频谱）
        this._srcIsSameOrigin = false
        this._blobUrl = null
        audio.src = this.toMediaUrl(filePath)
      }
      audio.load()
      // 切到 localmedia 兜底后 _blobUrl 已置空，oldBlob !== null，旧 blob 会被 revoke；
      // 否则旧 blob 的整首音频 ArrayBuffer 会滞留到下次成功加载或组件销毁。
      if (oldBlob && oldBlob !== this._blobUrl) URL.revokeObjectURL(oldBlob)
    },
    async playTrack(index) {
      if (index < 0 || index >= this.tracks.length) return
      if (index === this.currentIndex) {
        this.togglePlay()
        return
      }
      this.ensureAudioContext()
      this.currentIndex = index
      this.persist()
      await this.setCurrentSrc()
      this.play()
    },
    // 在用户手势内调用：提前创建并恢复 AudioContext（仅建上下文，可视化音频图在 onPlay 时构建）。
    // 关键：await 之后用户手势上下文会丢失，必须在 await 之前（手势内）调用，否则 resume 不生效 -> 静音。
    ensureAudioContext() {
      if (!this.audioCtx) this.audioCtx = this.createAudioContext()
      this.resumeAudio()
    },
    // 恢复 AudioContext（自动播放策略下默认 suspended，不恢复则音频图无输出 = 静音）
    resumeAudio() {
      if (this.audioCtx && this.audioCtx.state !== 'running') {
        const p = this.audioCtx.resume()
        if (p && typeof p.catch === 'function') p.catch(() => {})
      }
    },
    play() {
      const audio = this.$refs.audio
      if (!audio || !audio.src) return
      this.ensureAudioContext()
      audio.play().catch((e) => {
        console.error('[mPlay] 播放失败:', e)
        this.$toast.error(this.$t('player.toast.playFailed', { error: e.message || e }))
      })
    },
    pause() {
      const audio = this.$refs.audio
      if (audio) audio.pause()
    },
    togglePlay() {
      if (this.isPlaying) this.pause()
      else this.play()
    },
    async next() {
      if (!this.tracks.length) return
      this.ensureAudioContext()
      this.currentIndex = (this.currentIndex + 1) % this.tracks.length
      this.persist()
      await this.setCurrentSrc()
      this.play()
    },
    async prev() {
      if (!this.tracks.length) return
      this.ensureAudioContext()
      this.currentIndex = (this.currentIndex - 1 + this.tracks.length) % this.tracks.length
      this.persist()
      await this.setCurrentSrc()
      this.play()
    },
    toggleLoop() {
      this.loop = this.loop === 'one' ? 'list' : 'one'
    },
    removeTrack(index) {
      const wasCurrent = index === this.currentIndex
      this.tracks.splice(index, 1)
      if (index < this.currentIndex) this.currentIndex--
      else if (wasCurrent) {
        this.currentIndex = this.tracks.length ? Math.min(this.currentIndex, this.tracks.length - 1) : -1
        this.setCurrentSrc()
      }
      this.persist()
    },
    onSeek(val) {
      const audio = this.$refs.audio
      if (audio && this.duration) {
        audio.currentTime = (val / 100) * this.duration
        // 跳跃后立即回显，不等节流后的下一次 timeupdate
        this.currentTime = audio.currentTime
        this._lastTimeUpdate = performance.now()
      }
    },
    onVolume(val) {
      this.volume = val / 100
      const audio = this.$refs.audio
      if (audio) audio.volume = this.volume
    },
    onTimeUpdate() {
      // timeupdate 约 4 次/秒，每次都会触发整个播放器组件 diff（含播放列表、两个 slider）。
      // 进度显示只需秒级精度，节流到 400ms，避免与频谱绘制挤在同一帧里。
      const now = performance.now()
      if (now - (this._lastTimeUpdate || 0) < 400) return
      this._lastTimeUpdate = now
      const audio = this.$refs.audio
      if (audio) this.currentTime = audio.currentTime
    },
    onLoadedMetadata() {
      const audio = this.$refs.audio
      if (audio) {
        this.duration = audio.duration || 0
        audio.volume = this.volume
      }
    },
    onEnded() {
      if (this.loop === 'one') {
        const audio = this.$refs.audio
        if (audio) {
          audio.currentTime = 0
          this.play()
        }
      } else {
        this.next()
      }
    },
    onPlay() {
      this.isPlaying = true
      // 播放真正开始时构建可视化音频图（createMediaElementSource 接管音频输出）
      this.ensureAudioGraph()
      this.resumeAudio()
      this.syncVisualizer()
    },
    onPause() {
      this.isPlaying = false
      this.syncVisualizer()
    },
    onError(e) {
      console.error('[mPlay] 音频加载错误:', e)
      this.isPlaying = false
      const name = this.currentName
      if (name) this.$toast.error(this.$t('player.toast.cannotPlay', { name }))
    },
    formatTime(sec) {
      if (!sec || isNaN(sec)) return '00:00'
      const m = Math.floor(sec / 60)
      const s = Math.floor(sec % 60)
      return (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s)
    },
    // 懒初始化可视化音频图：把 <audio> 接入 AnalyserNode，并将分析器并联到 destination。
    // 这样声音和分析器都从 Web Audio 取信号（所有网页音频可视化的标准做法），
    // 配合主进程 autoplay-policy 开关令 AudioContext 处于 running，既出声又驱动频谱。
    // 注意：createMediaElementSource 一个元素只能调用一次，故用 _mediaElemSource 缓存、跨曲目复用。
    ensureAudioGraph() {
      if (this.audioGraphReady) return
      // 跨源源（localmedia:// 兜底）接 Web Audio 会被 taint 静音，直接跳过，仅走原生出声
      if (!this._srcIsSameOrigin) return
      const audio = this.$refs.audio
      if (!audio) return
      try {
        if (!this.audioCtx) this.audioCtx = this.createAudioContext()
        if (!this.audioCtx) return
        if (!this.analyser) {
          this.analyser = this.audioCtx.createAnalyser()
          this.analyser.fftSize = 256
          // 可视化降到 30fps 后，原来的 0.82（按 60fps 调的）会让频谱响应慢一倍、
          // 看起来发「钝」；近似按 0.82² ≈ 0.67 补偿，保持原来的跟手程度
          this.analyser.smoothingTimeConstant = 0.7
        }
        if (!this._mediaElemSource) {
          this._mediaElemSource = this.audioCtx.createMediaElementSource(audio)
          // 并联：分析器（可视化） + 扬声器（出声）
          this._mediaElemSource.connect(this.analyser)
          this._mediaElemSource.connect(this.audioCtx.destination)
        }
        this.resumeAudio()
        this.audioGraphReady = true
      } catch (e) {
        console.warn('[mPlay] 音频可视化初始化失败（不影响播放）:', e)
      }
    },
    // 律动循环服务两件事：画右上角律动、给桌面布局供音乐强度。
    // 所以即使律动显示被关掉，只要音乐在播也要保留轻量采样（只算强度不画布）。
    syncVisualizer() {
      if (this.deskVisible) {
        this.resizeDeskCanvas()
        this.startVisualizer()
      } else if (this.isPlaying) {
        this.startVisualizer()
      } else {
        this.stopVisualizer()
      }
    },
    startVisualizer() {
      if (this.rafId) return
      const canvas = this.$refs.canvas
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      const bufferLength = this.analyser ? this.analyser.frequencyBinCount : 128
      const dataArray = new Uint8Array(bufferLength)
      // 原来每帧为 128 根柱子各拼一次 hsl() 字符串，是纯浪费；颜色固定，预生成一次
      const palette = new Array(bufferLength)
      for (let i = 0; i < bufferLength; i++) {
        palette[i] = `hsl(${(i / bufferLength) * 200 + 160}, 80%, 60%)`
      }
      let lastDraw = 0
      const draw = (now) => {
        this.rafId = requestAnimationFrame(draw)
        // 窗口隐藏（最小化 / 壁纸层不可见）时彻底停绘，不空转抢 CPU；可见后自动恢复
        if (document.hidden) { lastDraw = now; return }
        // 30fps 节流：固定节奏比 60fps 掉到 20fps 更平滑，也把主线程让给音频
        if (now - lastDraw < VIZ_FRAME_MS) return
        lastDraw = now
        const t = now / 1000
        if (this.isPlaying && this.analyser) {
          this.analyser.getByteFrequencyData(dataArray)
        } else {
          // 空闲呼吸：音乐停止/未播放时仍缓慢律动（hideWhenStopped=false 时持续展示）
          for (let i = 0; i < bufferLength; i++) {
            const v = 16 + Math.sin(t * 1.4 + i * 0.18) * 9 + Math.sin(t * 0.7 + i * 0.05) * 5
            dataArray[i] = Math.max(0, Math.min(255, v + 8))
          }
        }
        this.updateMusicPulse(dataArray, bufferLength)
        // 律动显示关掉但音乐在播：只更新共享强度，不做任何画布操作
        if (!this.deskVisible && !this.visible) return
        // 面板内小频谱：面板收起时 canvas 虽仍在 DOM 但不可见，跳过整段绘制。
        // 否则它会与桌面律动叠在 backdrop-filter 面板下，每帧触发一次模糊重算。
        if (this.visible) {
          ctx.clearRect(0, 0, canvas.width, canvas.height)
          const barWidth = canvas.width / bufferLength
          for (let i = 0; i < bufferLength; i++) {
            const h = (dataArray[i] / 255) * canvas.height
            ctx.fillStyle = palette[i]
            ctx.fillRect(i * barWidth, canvas.height - h, Math.max(1, barWidth - 1), h)
          }
        }
        // 桌面右上角律动频谱（含自定义效果分支）
        if (this.deskVisible) this.drawDesk(dataArray, bufferLength, t)
      }
      this.rafId = requestAnimationFrame(draw)
    },
    stopVisualizer() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
      // 重置时基，避免停/启之间被算成一帧超大 dt 导致动画突跳
      this._lastDeskT = 0
      this._lastFramePush = 0
      this._pulse = 0
      resetMusicPulse()
      const canvas = this.$refs.canvas
      if (canvas) {
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, canvas.width, canvas.height)
      }
      const desk = this.$refs.deskCanvas
      if (desk) {
        desk.getContext('2d').clearRect(0, 0, desk.width, desk.height)
      }
    },
    // 桌面右上角可视化画布尺寸随窗口与「大小」配置变化（正方形，容器内居中）
    resizeDeskCanvas() {
      const desk = this.$refs.deskCanvas
      if (!desk) return
      const ratio = Math.max(0.2, Math.min(1, (this.visualizer.size || 62) / 100))
      const side = Math.max(200, Math.min(900, Math.min(window.innerWidth, window.innerHeight) * ratio))
      const px = Math.round(side)
      // 赋值 canvas.width/height 会清空并重分配 backing store（最大 900×900），
      // onPlay/onPause 也会触发本方法；尺寸未变时跳过，避免无谓重分配。
      if (desk.width !== px || desk.height !== px) {
        desk.width = px
        desk.height = px
      }
      this.deskPx = px
      // HTML 效果：把新尺寸同步给 iframe
      if (this.isHtmlEffect) {
        this.postToFrame({ type: 'mplay:resize', width: this.deskPx, height: this.deskPx })
      }
    },
  // 低频能量 → 0~1 的音乐强度，快起慢落，供桌面布局做同步律动。
  // 只写共享单例，不进 data：30fps 更新不应触发 Vue 响应式 patch。
  updateMusicPulse(dataArray, bufferLength) {
    let level = 0
    let bass = 0
    if (this.isPlaying && this.analyser) {
      const n = Math.min(12, Math.max(4, Math.floor(bufferLength / 12)))
      let sum = 0
      for (let i = 1; i <= n; i++) sum += dataArray[i] || 0
      bass = sum / (n * 255)
      const target = Math.min(1, Math.max(0, (bass - 0.06) * 2.2))
      const prev = this._pulse || 0
      level = prev + (target - prev) * (target > prev ? 0.5 : 0.14)
    }
    this._pulse = level
    // 击拍包络：只吃低频的“上升沿”，随后慢衰减。level 长期贴 1 时，
    // 它是唯一还能体现出鼓点位置的信号（网页壁纸的缩放/闪光靠它）。
    const prevBass = this._prevBass || 0
    const rise = bass > prevBass ? bass - prevBass : 0
    this._beat = Math.max((this._beat || 0) * 0.86, Math.min(1, rise * 8))
    this._prevBass = bass
    setMusicPulse({ level, bass, beat: this._beat, isPlaying: this.isPlaying })
  },
    // 向 HTML 效果 iframe 发消息（跨源，targetOrigin 用 '*'）
    postToFrame(payload) {
      const frame = this.$refs.effectFrame
      const win = frame && frame.contentWindow
      if (!win) return
      try {
        win.postMessage(payload, '*')
      } catch (e) {
        /* ignore */
      }
    },
    onFrameLoad() {
      // iframe 就绪后先告知尺寸与当前效果路径
      this.postToFrame({
        type: 'mplay:init',
        width: this.deskPx,
        height: this.deskPx,
        effect: this.currentEffectPath
      })
    },
    // 把当前帧的频谱数据推给 HTML 效果（降采样到 48 个值，降低跨源传输开销）
    pushEffectFrame(dataArray, bufferLength, t, dt) {
      const n = 48
      if (!this._frameBuf || this._frameBuf.length !== n) this._frameBuf = new Array(n).fill(0)
      for (let i = 0; i < n; i++) {
        const bin = Math.min(bufferLength - 1, Math.floor(Math.pow(i / n, 1.5) * bufferLength * 0.72))
        this._frameBuf[i] = dataArray[bin] || 0
      }
      this.postToFrame({
        type: 'mplay:frame',
        width: this.deskPx,
        height: this.deskPx,
        time: t,
        isPlaying: this.isPlaying,
        // postMessage 会在调用时同步结构化克隆，无需每次再 slice 分配一个新数组
        data: this._frameBuf,
        dt,
        opacity: this.visualizer.opacity
      })
    },
    // 桌面右上角律动渲染：
    //   HTML 效果 -> 由 iframe 自绘，这里只推送每帧频谱数据
    //   JS 效果   -> 调用用户 render(ctx, env)
    //   内置效果  -> 调用 BUILTIN_EFFECTS[i].render(ctx, env)
    drawDesk(dataArray, bufferLength, t) {
      const desk = this.$refs.deskCanvas
      if (!desk) return
      const effect = this.currentEffect
      // 帧间隔（秒）：内置效果原本按「每帧固定增量」推进，降到 30fps 后动画会慢一半，
      // 改成按 dt 推进后与帧率解耦；自定义效果也能从 env.dt 取到同一时基。
      const dt = Math.min(0.1, Math.max(0.001, t - (this._lastDeskT || t)))
      this._lastDeskT = t

      if (effect && effect.kind === 'html') {
        // 跨进程 postMessage（结构化克隆）很贵，限到 20fps；iframe 自身仍可满帧插值
        const now = t * 1000
        if (now - (this._lastFramePush || 0) >= VIZ_PUSH_MS) {
          this._lastFramePush = now
          this.pushEffectFrame(dataArray, bufferLength, t, dt)
        }
        return
      }

      const S = desk.width
      const ctx = desk.getContext('2d')
      ctx.clearRect(0, 0, S, S)

      const renderFn = (effect && !effect.builtin && effect.kind === 'js')
        ? this._customEffect
        : (effect && effect.render)
      const env = {
        ctx,
        width: S,
        height: S,
        cx: S / 2,
        cy: S / 2,
        time: t,
        dt,
        isPlaying: this.isPlaying,
        analyser: this.analyser,
        dataArray,
        bufferLength,
        config: this.visualizer,
        state: this._fxState
      }

      if (typeof renderFn === 'function') {
        try {
          renderFn(env)
        } catch (e) {
          console.warn('[mPlay] 律动渲染出错（已跳过本帧）:', e)
        }
        return
      }

      // 自定义 JS 加载失败时回退到默认内置效果，避免画面空白
      try {
        BUILTIN_EFFECTS[0].render(env)
      } catch (e) {
        /* ignore */
      }
    },
    // 持久化当前播放列表、进度位置与律动配置（写入 userData/json/music.json）
    persist() {
      try {
        this.mydb('music').assign({
          folder: this.folder,
          tracks: this.tracks,
          currentIndex: this.currentIndex,
          visualizer: this.visualizer
        }).write()
      } catch (e) {
        console.warn('[mPlay] 持久化失败:', e)
      }
    },
    // ------- 律动配置（效果文件由设置面板切换，这里调显示参数） -------
    // 落盘并广播，设置面板/其他实例同步
    applyViz() {
      this.visualizer = writeVisualizer(this.mydb, this.visualizer)
      this.resizeDeskCanvas()
      this.syncVisualizer()
    },
    // 拖动滑块过程中只广播不落盘，保证实时预览又不频繁写文件
    previewViz() {
      writeVisualizer(this.mydb, this.visualizer, { persist: false })
    },
    onVizOpacity(val) {
      this.visualizer.opacity = val / 100
      this.previewViz()
    },
    onVizSize(val) {
      this.visualizer.size = val
      this.resizeDeskCanvas()
      this.previewViz()
    },
    // 设置面板切换效果/改参数后实时应用：更新配置 -> 按需重载渲染器 -> 同步循环
    onVisualizerChanged(e) {
      const next = e && e.detail && typeof e.detail === 'object'
        ? e.detail
        : readVisualizer(this.mydb)
      this.visualizer = Object.assign({}, DEFAULT_VISUALIZER, next)
      this.resizeDeskCanvas()
      this.ensureEffectLoaded()
      this.syncVisualizer()
    },
    // 保证当前效果的渲染器就绪：内置效果无需处理；JS 效果读取后动态 import；
    // HTML 效果由 iframe 自行加载（v-if 绑 effectId，切换即重建）
    ensureEffectLoaded() {
      const effect = this.currentEffect
      const key = effect ? effect.id + '|' + (effect.path || '') : ''
      if (key === this._loadedEffectKey) return
      this._loadedEffectKey = key
      this._customEffect = null
      this._fxState = {}
      if (effect && !effect.builtin && effect.kind === 'js') {
        this.loadCustomEffect(effect.path)
      }
    },
    // 读取并加载自定义律动 JS：主进程读文本 -> 渲染端动态 import 同域 blob 模块
    async loadCustomEffect(path) {
      if (!path) return
      try {
        const fn = await loadCustomEffectFn(path)
        // 竞态保护：加载期间可能已切到别的效果
        if (this.currentEffectPath !== path) return
        this._customEffect = fn
      } catch (e) {
        console.warn('[mPlay] 加载自定义律动异常:', e)
      }
    },
    restore() {
      try {
        const saved = this.mydb('music').value() || {}
        if (saved.tracks && saved.tracks.length) {
          this.folder = saved.folder || ''
          this.tracks = saved.tracks
          this.currentIndex = saved.currentIndex >= 0 && saved.currentIndex < saved.tracks.length
            ? saved.currentIndex
            : 0
          // 实际 setCurrentSrc 放到 mounted（audio 引用就绪后再加载源）
        }
      } catch (e) {
        console.warn('[mPlay] 恢复播放列表失败:', e)
      }
    }
  }
}
</script>

<style lang="less" scoped>
.mplay-desk-visual {
  /* 右上角：让开 32px 顶栏，右边缘与音乐播放器面板对齐。
     容器宽高由模板内联的 deskPx 指定，内部 canvas / iframe 与容器等大，
     不再铺满全屏 flex 居中，避免律动盖住屏幕中央的桌面应用布局。 */
  position: fixed;
  top: 40px;
  right: 16px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 桌面律动属于壁纸层效果：Element UI 弹窗 / 下拉的 z-index 从 2000 起递增，
     这里必须低于 2000，否则圆环会画在配置弹窗上面（原来的 2023 会盖住设置项）。
     仍高于壁纸(-1)、desk-box 等普通内容，且低于标题栏 / dock(2024) / 播放器(3000)。 */
  z-index: 1999;
  pointer-events: none; /* 不挡任何点击 */
  canvas {
    display: block;
  }
  /* HTML 自定义效果：透明 iframe 覆盖在画布位置 */
  .mplay-effect-frame {
    display: block;
    border: 0;
    background: transparent;
    color-scheme: normal;
  }
}
.mplay {
  position: fixed;
  top: 44px;
  right: 16px;
  z-index: 3000;
  width: 340px;
  .mplay-panel {
    background-color: rgba(30, 30, 36, 0.72);
    backdrop-filter: blur(18px);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 12px;
    padding: 12px;
    color: #eaeaea;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
    user-select: none;
  }
  .mplay-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 10px;
    .mplay-title {
      font-size: 15px;
      font-weight: 600;
      i { margin-right: 6px; color: #409EFF; }
    }
    .mplay-close {
      width: 24px;
      height: 24px;
      line-height: 24px;
      text-align: center;
      border-radius: 50%;
      cursor: pointer;
      font-size: 18px;
      transition: background-color 0.18s, color 0.18s, transform 0.18s;
      &:hover {
        background: rgba(255, 90, 90, 0.85);
        color: #fff;
        transform: rotate(90deg);
      }
    }
  }
  .mplay-folder {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 10px;
    .mplay-folder-path {
      font-size: 12px;
      color: #9aa0a6;
      max-width: 200px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  .mplay-now {
    margin-bottom: 8px;
    .mplay-canvas {
      width: 100%;
      height: 64px;
      background: rgba(0, 0, 0, 0.25);
      border-radius: 8px;
      display: block;
    }
    .mplay-now-name {
      margin-top: 6px;
      font-size: 13px;
      color: #fff;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  .mplay-controls {
    .mplay-time {
      font-size: 12px;
      color: #9aa0a6;
      margin-bottom: 2px;
    }
    .mplay-seek {
      margin: 4px 0 8px;
    }
    .mplay-btns {
      display: flex;
      align-items: center;
      gap: 14px;
      .mplay-btn {
        font-size: 22px;
        cursor: pointer;
        color: #cfd3d8;
        // 光晕用 text-shadow 而非 filter：后者在透明壁纸窗上会触发昂贵的滤镜重绘
        transition: color 0.18s, transform 0.18s;
        &:hover {
          color: #409EFF;
          transform: scale(1.12);
          text-shadow: 0 0 8px rgba(64, 158, 255, 0.6);
        }
        &:active { transform: scale(0.94); }
        &.mplay-btn-play { font-size: 30px; color: #409EFF; }
      }
      .mplay-volume {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: 1;
        i { color: #9aa0a6; }
        .mplay-volume-slider {
          flex: 1;
          margin: 0 4px;
        }
      }
    }
  }
  // 律动效果配置（效果文件切换在设置面板，这里只有显示参数）
  .mplay-viz {
    margin-top: 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.1);
    padding-top: 8px;
    .mviz-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: pointer;
      font-size: 13px;
      color: #cfd3d8;
      user-select: none;
      &:hover { color: #409EFF; }
      i:first-child { margin-right: 6px; }
    }
    .mviz-body {
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .mviz-row {
      display: flex;
      align-items: center;
      gap: 10px;
      .mviz-label {
        font-size: 12px;
        color: #9aa0a6;
        white-space: nowrap;
      }
      .mviz-slider {
        flex: 1;
        margin: 0;
      }
      &.mviz-row-col {
        flex-wrap: wrap;
        .mviz-effect {
          font-size: 12px;
          color: #8fb6ff;
          max-width: 180px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }
    }
    .mviz-tip {
      font-size: 11px;
      color: #6b7077;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  .mplay-list {
    margin-top: 10px;
    max-height: 220px;
    overflow-y: auto;
    .mplay-empty {
      text-align: center;
      color: #9aa0a6;
      font-size: 12px;
      padding: 16px 0;
    }
    .mplay-list-item {
      display: flex;
      align-items: center;
      padding: 7px 8px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 13px;
      color: #d0d3d8;
      &:hover { background: rgba(255, 255, 255, 0.08); }
      &.active {
        background: rgba(64, 158, 255, 0.22);
        color: #fff;
      }
      i:first-child { margin-right: 8px; color: #409EFF; }
      .mplay-list-name {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mplay-list-del {
        opacity: 0;
        color: #9aa0a6;
        &:hover { color: #ff5a5a; }
      }
      &:hover .mplay-list-del { opacity: 1; }
    }
  }
}
</style>
