# 音乐驱动壁纸链路

> 适用范围：从音频解码到屏幕像素，把「正在播的歌」变成壁纸的律动参数。
> 首个落地壁纸：`public/love-heart.html`（With Love 心之律动）。
> 相关文件：`src/utils/musicPulse.js`、`src/components/mPlay.vue`、`src/components/wallpaper.vue`、`scripts/wallpaper-src/love-heart.js`。

---

## 1. 为什么需要这条链路

网页壁纸跑在独立的 `<webview>` 里（独立 partition、`localmedia://` 协议），它**拿不到播放器的 `<audio>`，也拿不到 `AudioContext`**。跨进程边界能过去的只有两样东西：

- 宿主用 `executeJavaScript` 往页面里派发的 DOM 事件；
- 事件 `detail` 里那几个 `number` / `boolean`。

所以整条链路的设计原则是：**频谱只在播放器进程里算一次，算完压成 4 个标量，剩下全部交给壁纸自己插值。** 不要把 `Uint8Array` 频谱搬过去——128 个字节 × 每秒十余次跨进程注入，收益为零。

## 2. 链路总览

```
┌─ 渲染进程：mPlay.vue ────────────────────────────────────────┐
│                                                              │
│  <audio src="blob:...">   ──createMediaElementSource──┐      │
│        │                                              ▼      │
│        └──(原生出声)── destination          AnalyserNode      │
│                                              fftSize 256      │
│                                              smoothing 0.7    │
│                                                   │          │
│                                    getByteFrequencyData()    │
│                                                   │          │
│                              30fps 循环 (VIZ_FRAME_MS=32)     │
│                                                   │          │
│                              updateMusicPulse()  ← 算 4 个量  │
└───────────────────────────────────────────────────┼──────────┘
                                                    │
                                        setMusicPulse()
                                                    ▼
┌─ 单例：musicPulse.js ────────────────────────────────────────┐
│  state = { level, bass, beat, isPlaying }   ← 同一个对象引用  │
│  listeners: Set<fn>     emit() 每帧广播，单个订阅者异常被吞    │
└───────────────────────────────────┬──────────────────────────┘
                                    │ subscribeMusicPulse
                                    ▼
┌─ 渲染进程：wallpaper.vue ────────────────────────────────────┐
│  forwardMusicPulse(st)                                       │
│    · paused?              → 丢弃                             │
│    · currentItem ≠ html?  → 丢弃                             │
│    · 距上次 < 90ms?       → 丢弃   （≈11fps）                 │
│    · key 与上次相同?      → 丢弃   （静息全 0 时不空转 IPC）   │
│    · 否则 executeJavaScript(dispatch CustomEvent)            │
└───────────────────────────────────┬──────────────────────────┘
                                    │  跨 partition
                                    ▼
┌─ 壁纸 webview：public/<name>.html ──────────────────────────┐
│  window.addEventListener('wallpapermusic', e => { ... })     │
│    · 存 target，不直接用（宿主帧率 ≠ 壁纸帧率）                │
│    · 本地插值：快起慢落，自己再补一层平滑                      │
│    · 映射到 uniform / 镜头 / CSS 变量                        │
└──────────────────────────────────────────────────────────────┘
```

同时在宿主进程内，还有 5 个「桌面布局」直接 `getMusicPulse()` 读同一个单例（见 §7），它们不经过 webview 桥。

## 3. 信号定义

四个标量，全部 0~1。

| 字段 | 类型 | 含义 | 计算方式 | 特性 |
|---|---|---|---|---|
| `level` | 0~1 | **主律动强度**，平滑后的低频能量 | `bass` 去死区后 ×2.2，再做非对称平滑 | 响曲里长期贴 1，适合驱动"持续"类动画 |
| `bass` | 0~1 | 原始低频均值，未平滑 | 低频 10 个 bin 的均值 / 255 | 抖动大，一般只用来算 `beat` |
| `beat` | 0~1 | **击拍包络**，鼓点位置的信号 | 低频上升沿 `rise×8`，每帧 ×0.86 衰减 | `level` 饱和时唯一还能看出鼓点的量，驱动"脉冲"类动画 |
| `isPlaying` | bool | 是否正在播放 | 播放器状态 | `false` 时 `level`/`bass`/`beat` 一律归 0 |

**为什么必须有 `beat`：** 慢歌或压缩过的流行曲，`level` 会长时间停在 1（区间被顶满），此时镜头速度、粒子尺寸都不再变化，壁纸看起来"死"了。`beat` 只吃低频的**上升沿**，衰减常数决定了它是一串尖峰而不是一个平台，所以缩放、闪光、镜头前压这类"每一拍动一下"的效果必须挂在 `beat` 上。

### 3.1 采样与数值细节（`mPlay.vue` `updateMusicPulse`）

```js
const n = Math.min(12, Math.max(4, Math.floor(bufferLength / 12)))  // fftSize 256 → bufferLength 128 → n = 10
let sum = 0
for (let i = 1; i <= n; i++) sum += dataArray[i] || 0   // 从 bin 1 开始，跳过 DC 分量
bass = sum / (n * 255)

const target = Math.min(1, Math.max(0, (bass - 0.06) * 2.2))  // 0.06 死区滤掉底噪，×2.2 让正常音量打满
level = prev + (target - prev) * (target > prev ? 0.5 : 0.14) // 快起(0.5) 慢落(0.14)

const rise = bass > prevBass ? bass - prevBass : 0
beat = Math.max(beat * 0.86, Math.min(1, rise * 8))           // 取"上一帧衰减值"与"本帧新尖峰"的较大者
```

三个参数的作用：

- **`fftSize = 256`** → 128 个 bin，前 10 个覆盖约 0~1.7kHz（44.1k 采样），正好是底鼓 + 贝斯的主要能量区。
- **`smoothingTimeConstant = 0.7`**（不是默认 0.8）：可视化降到 30fps 后，0.82 这种按 60fps 调的系数会让频谱响应慢一倍、看起来发"钝"，近似按 `0.82² ≈ 0.67` 补偿到 0.7。
- **`×2.2` + `-0.06`**：让正常音量的曲子 `level` 能真正打到 1，同时静音/底噪时保持在 0，壁纸不会无音乐自嗨。

## 4. 第一层：音频源必须同源（踩过的坑）

`localmedia://` 相对渲染页面是**跨域源**。一旦把跨源 `<audio>` 接入 Web Audio（`createMediaElementSource`），Chromium 会因为 taint 把整张图的输出清零——**既没声，也没频谱**。

修复方式（`mPlay.vue` `setCurrentSrc`）：

1. 主进程 `readAudioFile(path)` 读出字节；
2. 渲染端 `new Blob([buffer], { type: mime })` → `URL.createObjectURL(blob)`；
3. `<audio>` 用这个 `blob:` URL，**同源 blob 永不 taint**，既正常出声，也能拿到真实频谱。

`audioGraphReady` 之前有一道硬门：`if (!this._srcIsSameOrigin) return`。IPC 读取失败时会回退到 `localmedia://` 原生源，那条路径**只出声、不接 Web Audio**，否则会静音。

音频图是并联的，分析器不能抢走声音：

```
_mediaElemSource ──┬──> analyser      (可视化)
                   └──> destination   (扬声器)
```

`createMediaElementSource` 一个元素只能调一次，所以用 `_mediaElemSource` 缓存、跨曲目复用；切歌只换 `<audio>` 的 `src`，图不重建。

## 5. 第二层：30fps 循环（`startVisualizer` 的 `draw`）

这个 rAF 循环身兼三职，**不要为音乐链路单独再开一个循环**：

1. 采样 + `updateMusicPulse()` ← 音乐链路；
2. 面板内小频谱（`this.visible` 时）；
3. 桌面右上角可视化（`deskVisible` 时，含 HTML 效果 iframe 分支）。

关键行为：

- **节流到 30fps**：`if (now - lastDraw < VIZ_FRAME_MS) return`，`VIZ_FRAME_MS = 32`。固定节奏比 60fps 掉到 20fps 更平滑，也把主线程让给音频。
- **`document.hidden` 时彻底停绘**：`lastDraw = now; return`，可见后自动恢复。这里 `document.hidden` 是**主窗口**，可靠；桌面层 `<webview>` 内部的 `document.hidden` 不可靠（见 §9）。
- **律动显示关掉但音乐在播，循环必须继续跑**：`syncVisualizer()` 的判断是 `deskVisible ? 开始 : isPlaying ? 开始 : 停止`。也就是说哪怕用户把可视化全关了，只要在放歌，`updateMusicPulse` 仍每帧执行，只跳过画布操作（`if (!deskVisible && !visible) return` 放在 `updateMusicPulse` **之后**）。桌面布局和壁纸的律动不能因为"关掉那个频谱动画"而一起死掉。

## 6. 第三层：`musicPulse` 单例

`src/utils/musicPulse.js` 是一个刻意极简的模块级单例。

```js
const state = { level: 0, bass: 0, beat: 0, isPlaying: false }
const listeners = new Set()

export function subscribeMusicPulse(fn) {          // 返回退订闭包
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function setMusicPulse(next) { /* 逐字段 clamp 0~1 */ emit(); return state }
export function getMusicPulse() { return state }   // 读到的是同一引用
export function resetMusicPulse() { /* 全归 0 + emit */ }
```

三个设计决定：

- **不进 Vue `data`**。30fps 逐帧改 4 个字段，进响应式会触发每秒 30 次 patch + 依赖收集，白白吃掉主线程。消费方全部在 rAF 里 `getMusicPulse().level` 读引用，不 watch。
- **`Set` 而非数组**。重复订阅天然去重；退订是闭包，组件 `beforeDestroy` 调一次即摘干净，不留悬挂引用。
- **`emit()` 里 try/catch 逐个包**。单个订阅者抛错不能把播放器主循环带崩。

`setMusicPulse` 逐字段做 `isFinite` + clamp，挡掉 `NaN`（`analyser` 还没就绪时容易出）和越界值。

## 7. 第四层：`wallpaper.vue` 的桥

### 7.1 注入格式

```js
// forwardMusicPulse 里拼出来的字符串
try{window.dispatchEvent(new CustomEvent('wallpapermusic',{detail:{
  level:0.873, bass:0.624, beat:0.412, playing:true
}}))}catch(e){}
```

字段名在宿主侧是 `playing`，在单例里是 `isPlaying`——**壁纸只认 `playing`**，写壁纸时别搞混。

### 7.2 四道闸门

```js
forwardMusicPulse(st) {
  if (!st) return
  if (this.paused) return                                    // ① 壁纸暂停时不注入
  if (!this.currentItem || this.currentItem.type !== 'html') return  // ② 视频/图片壁纸不注入
  if (now - (this._lastPulseFwd || 0) < 90) return            // ③ 90ms 节流 ≈ 11fps
  const key = level + '|' + bass + '|' + beat + '|' + (playing ? 1 : 0)
  if (key === this._lastPulseSent) return                     // ④ 数值未变不重复注入
  ...
}
```

四个数值都 `Math.round(x * 1000) / 1000` 后拼 key。**1000 分位的精度是故意的**：既保证 0.001 级别的变化能过（足够驱动缓动），又让静息时全 0 的状态能稳定命中去重，不会长期空转 `executeJavaScript`。

**90ms 而不是 16ms**：壁纸侧本来就要自己做插值（§8），宿主推 60fps 只是把同样的曲线算两遍，还让 `executeJavaScript` 成为每秒 60 次的跨进程调用。实测 11fps 的输入配合壁纸内的 `0.42/0.09` 插值，肉眼完全看不出台阶。

### 7.3 就绪补帧（必做）

```js
onWebviewReady() {
  this._lastPulseSent = ''   // 清空去重键
  this._lastPulseFwd = 0
  this.forwardMusicPulse(getMusicPulse())
}
```

切壁纸 / 重载页面时，如果正在放歌，`level` 可能几秒都不变——去重逻辑会把这一帧吞掉，新页面就一直停在静息态。所以 `onWebviewReady` 必须清键 + 补推一帧。同样的道理适用于 `wallpaperweather`（`pushWeather()` 也在同处补发）。

### 7.4 生命周期

```js
created()  { this._unsubPulse = subscribeMusicPulse(st => this.forwardMusicPulse(st)) }
beforeDestroy() { this._unsubPulse(); this._unsubPulse = null }
```

播放器的 30fps 循环**不会因为壁纸组件销毁而停**，不摘订阅就会持续往已经销毁的 webview 上 `executeJavaScript`。这是这条链路唯一的强制清理项。

## 8. 第五层：壁纸侧消费

壁纸**不要**直接使用事件里的值，原因：宿主 11fps、壁纸 30fps，直接用会出现 3 帧一档的跳变；而且宿主切换、页面重载时会有一次从 0 到满值的跃变。

标准写法（`scripts/wallpaper-src/love-heart.js`）：

```js
// ① 事件只负责更新"目标值"
window.addEventListener('wallpapermusic', (e) => {
  const d = (e && e.detail) || {}
  if (typeof d.level === 'number') this.music.target = clamp01(d.level)
  if (typeof d.bass  === 'number') this.music.bass   = clamp01(d.bass)
  if (typeof d.beat  === 'number') this.music.beat   = clamp01(d.beat)
  if (typeof d.playing === 'boolean') this.music.playing = d.playing
})

// ② 每帧在本地插值
const target = this.music.playing ? this.music.target : 0
this.music.level += (target - this.music.level) * (target > this.music.level ? 0.42 : 0.09)
const lv = this.music.level

const hostBeat = this.music.playing ? this.music.beat : 0
this.beat = Math.max(this.beat * 0.87, hostBeat)   // 本地衰减 + 宿主峰值取大
const bt = this.beat
```

本地再补一层 `0.42/0.09` 的理由：宿主那次平滑是在 30fps 上按帧算的，跨进程采样有抖动，补一层能把掉帧/interpolation 台阶磨平。`beat` 用"本地衰减 × 0.87 与宿主值取 max"，一是在两帧之间也能维持打击感的尾巴，二是防止宿主某一帧没推上来时视觉上直接塌掉。

### 8.1 love-heart 的映射表

| 目标 | 公式 | 驱动 | 效果 |
|---|---|---|---|
| 心粒子推进 | `heartT += delta * 0.0005 * (1 + lv * 2.2)` | level | 最多加速 3.2 倍 |
| 心雨推进 | `snowT += delta * 0.0004 * (1 + lv * 1.4)` | level | 最多 2.4 倍 |
| 心粒子尺寸 | `uSize = 0.2 * (1 + lv * 0.35 + bt * 0.55)` | level + beat | 静息 0.2 → 峰值 0.374 |
| 心雨尺寸 | `uSize = 0.3 * (1 + lv * 0.25 + bt * 0.2)` | level + beat | 更克制的呼吸 |
| 立体心缩放 | `base * (1 + bt * 0.22)` | beat | 鼓点胀 22% |
| 立体心自转 | `rotation.y -= 0.0005 * delta * (1 + lv * 3.4)` | level | 最多 4.4 倍 |
| 镜头环绕 X | `angle.x += delta * 0.001 * (0.22 + lv * 1.25)` | level | 静息慢漂 → 明显环绕 |
| 镜头环绕 Z | `angle.z += delta * 0.001 * (0.16 + lv * 0.85)` | level | 同上 |
| 镜头 X 振幅 | `sin(angle.x) * (0.55 + lv * 1.5)` | level | 摆幅扩大 |
| 镜头 Z 推拉 | `CAM_Z + cos(angle.z) * (0.18 + lv * 1.05) - bt * 0.12` | level + beat | 鼓点再前压 0.12 |
| 入场弹性 | `entrance += delta / 1200`，`elasticOut` | 无 | 一次性，不随音乐 |

分工原则：**"持续"的量给 `level`，"每一拍"的量给 `beat`。** 心粒子尺寸同时吃两者，是因为尺寸变化既要跟整体强度，也要在鼓点上跳一下——只给 level 就变成缓慢膨胀。

停乐后 `playing = false` → target 归 0 → `0.09` 慢落，约 1 秒回静息态。原作静息态（缓慢自转 + 心雨飘散）就是这条链路的"安全默认值"，任何壁纸都应该在无音乐时好看。

## 9. 宿主内的其它消费方

这 4 个不经过 webview 桥，直接 `getMusicPulse()` 读单例，全部在 rAF 内、全部注释「共享单例，不进 data」。

| 组件 | 读取 | 用途 |
|---|---|---|
| `deskFizzualizer.vue` | `pulse.level`、`pulse.isPlaying` | `stepFizz()`：节点抬升高度、发光强度、粒子发射率 |
| `deskForceGraph.vue` | `.level` | `stepForceGraph()` / `projectForceGraph()`：斥力与边张力随强度变化 |
| `deskMarching.vue` | `.level` | `stepMarching()` + `paint()`：等值线场强度 |
| `utils/fizzLayout.js` | 参数传入 | 布局层本身不读单例，由 `deskFizzualizer` 喂进去 |

## 10. 生命周期与泄漏清单

| 位置 | 必做 | 不做会怎样 |
|---|---|---|
| `mPlay` `stopVisualizer()` | `resetMusicPulse()` | 暂停后单例残留在最后的值，布局停在满幅律动 |
| `mPlay` `beforeDestroy` | `_mediaElemSource.disconnect()` | 音频图挂在 `<audio>` 上，元素不回收 |
| `wallpaper.vue` `beforeDestroy` | `this._unsubPulse()` | 30fps 循环持续向已销毁的 webview 注入 |
| 壁纸页面 | 不摘 `wallpapermusic` 监听也无所谓 | 页面整体销毁，监听随之消失 |
| 任何新消费方 | 不进 Vue `data` | 每秒 30 次响应式 patch |

`stopVisualizer()` 里的 `resetMusicPulse()` 之后 `emit()` 会把 0 推给所有订阅者，壁纸收到 `playing:false` 后自行慢落到静息——所以暂停不需要额外的专用事件。

## 11. 调试

### 11.1 壁纸侧自检

给壁纸加 `?debug=1` 把世界对象挂到 `window`（love-heart：`window.__loveWorld`），然后可以在 CDP 里直接看 uniform：

```js
__loveWorld.heartMaterial.uniforms.uSize.value
__loveWorld.music          // { level, target, bass, beat, playing }
__loveWorld.beat
__loveWorld.camera.position.z
```

手动喂帧（**关键**：工具窗口在前台时壁纸 webview 会判遮挡、rAF 全停，采样全是同一个值，会误判成"律动没生效"）：

```js
const w = __loveWorld
for (let i = 0; i < 40; i++) w.loop(performance.now() + i * 33)
```

### 11.2 链路侧自检

在宿主 DevTools 里放一首歌，然后：

```js
// 单例是否在动
const { getMusicPulse } = await import('/src/utils/musicPulse.js')
getMusicPulse()

// 壁纸里是否收到（在 webview 的 DevTools 里）
window.addEventListener('wallpapermusic', e => console.log(e.detail))
```

### 11.3 实测基线

播放 flac，2.6s 内收到 **25 帧 ≈ 11fps**，`level` 1、`bass` 0.6~0.67、`beat` 峰值 0.86。这条基线可以用来判断 90ms 节流有没有被改坏——帧数明显偏离 11fps 就说明闸门参数被动了。

### 11.4 截图

`webview.capturePage()` **拿不到桌面图标**，只能拿到壁纸自身。要判断"律动有没有把主体胀到图标区"，必须用 `Page.captureScreenshot` 截主页面。另外改了 `public/` 之后**必须重启应用**再截图：vite page reload 会让 webview 抛 `UnknownVizError`，主页面截图里 webview 区域会变空白、露出系统壁纸。

## 12. 接入一个新的音乐驱动壁纸

1. **页面**：`public/<name>.html`，单 `<canvas>` 或纯 DOM，`html,body` 100%、`overflow:hidden`，首帧底色避免闪白。
2. **监听**：

```js
window.addEventListener('wallpapermusic', (e) => {
  const d = (e && e.detail) || {}
  /* 只存 target，不要直接用 */
})
```

3. **本地插值**：level 用 `attack 0.4~0.5 / release 0.08~0.1`；beat 用 `max(local*0.86, host)`。
4. **映射**：持续类效果 → `level`；脉冲类效果 → `beat`。**无音乐时必须好看**（静息态是默认画面，不是降级画面）。
5. **性能**：单 rAF、30fps（`FRAME_MS = 33`）、`setPixelRatio(min(dpr, 1.5))`；停绘只跟 `wallpaperpause` / `wallpaperresume`。
6. **调试钩子**：`?debug=1` 挂出可供 CDP 读写的对象 + `loop(t)` 手动喂帧方法。
7. **注册**：`public/json/sysConfig.json` 的 `bgList` 加 `type:'html'` 项 + `public/<name>-thumb.png`（320×180），README 补一段。
8. **不需要改宿主**。链路是通用的，`wallpaper.vue` 对任何 `type === 'html'` 的壁纸都会注入，无需登记。

## 13. 已知坑汇总

| 坑 | 现象 | 解法 |
|---|---|---|
| 跨源 `<audio>` 接 Web Audio | **没声 + 没频谱** | 主进程读字节 → `Blob` → `blob:` 同源 URL |
| 桌面层 webview 的 `document.hidden` | 常为 `true`（窗口被遮挡即误报） | 壁纸停绘只跟 `wallpaperpause/resume`，不看 hidden |
| `level` 在响曲里长期贴 1 | 律动"死"了，看不出鼓点 | 新增 `beat`，吃低频上升沿 + 慢衰减 |
| 直接用事件值 | 11fps 输入 → 3 帧一档的跳变 | 壁纸内本地插值 |
| 去重逻辑吞掉首帧 | 切壁纸后停在静息态 | `onWebviewReady` 清 key + 补推一帧 |
| 律动循环随可视化开关一起停 | 关掉频谱后布局/壁纸不再律动 | 只要 `isPlaying` 就继续跑，只跳过画布绘制 |
| 30fps 下沿用的 0.82 平滑 | 频谱发"钝" | 改 0.7（≈0.82²） |
| 单例进 Vue data | 每秒 30 次响应式 patch | 一律 rAF 里读引用，不 watch |
| 忘了退订 | 组件销毁后持续注入 | `beforeDestroy` 调退订闭包 |
| 遮挡时 rAF 全停 | CDP 采样全是同一个值，误判失效 | 手动 `loop(t)` 喂帧 |
| 改 `public/` 后不重启 | webview `UnknownVizError`、截图空白 | 重启应用再验证 |
