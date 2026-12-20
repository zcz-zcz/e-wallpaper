# Wallwhisper · 壁语

基于 Electron + Vue 2.7 的桌面壁纸引擎，支持把自定义**壁纸 / 视频 / 网页**挂到 Windows 桌面背景层。英文主品牌 `Wallwhisper`，中文显示名「壁语」；仓库名、npm 包名与 `appId` 仍为 `e-wallpaper`（技术标识，改名会影响升级链，故保持不变）。

## 运行配置要求

Wallwhisper 是 **Windows 专属的 64 位（x64）桌面应用**，面向普通用户开箱即用：**无需在机器上安装 Python**（helper 所需的 CPython 3.13 已随包内嵌，约 11 MB），运行时**无需联网**（壁纸 / 音乐均为本地资源），也**无需管理员权限**（必须以普通权限运行，原因见「注意事项 4」）。

| 项目 | 最低配置 | 推荐配置 |
|---|---|---|
| 操作系统 | Windows 10 64 位（版本 1809 或更高） | Windows 10 64 位（最新补丁）或 Windows 11 64 位 |
| CPU | 双核 1.3 GHz 以上（Intel 第 4 代 Core / AMD FX 及同等级） | 四核 2.5 GHz 以上（Intel Core i5-8400 / AMD Ryzen 5 2600 及更高） |
| 内存 | 4 GB | 8 GB 及以上；同时开网页壁纸 / 视频壁纸 / 音乐播放器建议 16 GB |
| 显卡 | 支持 DirectX 11 的集成显卡（Intel HD Graphics 4400 及以上），可用 WebGL 1.0 | 支持 WebGL 2.0、硬件 H.264/H.265 解码的较新核显或独显（Intel Iris Xe / AMD Radeon / NVIDIA GTX 系列及以上） |
| 磁盘 | 约 1 GB 可用空间（安装包约 330–360 MB，解压后约 490 MB） | 4 GB 及以上可用空间（预留自定义壁纸、音乐与素材） |
| 显示器 | 1366×768，至少 1 台显示器 | 1920×1080 及以上，支持多显示器 |
| 网络 | 运行时不需要 | 仅下载安装包 / 更新时需要 |

补充说明：

- **WebGL 非必需**：只有 `glass` 布局与个别网页壁纸（如 Rain Window、Orbital Earth）用 WebGL；显卡太旧或上下文丢失时布局自动降级为 CSS 3D 效果，其余十五种布局全程不碰 WebGL。
- **分辨率与性能**：所有动画按 30fps + 像素比上限 1.5 设计，分辨率越高填充量越大；4K 屏上若觉得吃力，可在「设置 → 常规 → 性能档位」切到「省电」，或改用图片壁纸（详见「性能、内存与安装包体积优化」）。
- **视频 / 网页壁纸**：解码质量与音量可视化依赖系统编解码器与声卡驱动，保持系统更新即可；视频壁纸暂停 1.5 秒后会释放解码器，不会一直占着资源。
- **桌面层限制**：远程桌面 / 虚拟机 / 精简壳环境下可能无法挂载到桌面背景层，轻体验会退化为独立无边框窗口（见「注意事项 5」）。

## 两种体验模式
- **沉浸式体验（deep）**：当前全部功能（顶栏、图标、Dock、mPlay、律动等）。
- **轻体验（lite）**：只展示自定义桌面壁纸 / 视频 / 网页，由独立 helper 进程把渲染窗口挂到 Windows 桌面背景层（WorkerW）。

### 顶栏的布局显隐按钮
沉浸式顶栏右侧有一枚眼睛图标（最左侧），点击立即切换桌面应用布局（左侧图标区 `desk-box`）的显示 / 隐藏：显示时图标亮青色，隐藏时压暗，悬浮提示随状态在「隐藏桌面应用布局 / 显示桌面应用布局」间切换。状态写入 `sysConfig.settings.deskVisible`（默认 `true`），重启保持；轻体验模式本来就只显示壁纸，按钮与图标区都不出现。方便临时看清整张壁纸而不改动布局设置。

### 顶栏中间的「已打开应用」
沉浸式顶栏正中间是已打开应用入口：平时显示「已打开应用」及窗口数量角标，点击展开当前**真正带有可见窗口**的应用列表（应用图标 + 窗口标题 + 进程名），点其中一项即把该窗口切到前台；列表头部有刷新按钮。
- **数据源**：主进程 `get-open-apps` 用 PowerShell `Get-Process` 过滤 `MainWindowHandle != 0` 的进程，走临时文件 + UTF-8 无 BOM 链路避免中文窗口标题乱码；排除本应用自身与系统聚合进程，最多 40 项，按进程名 / 标题排序。
- **性能**：**只在下拉展开时采样一次**，不做常驻轮询；应用图标用 `app.getFileIcon` 取小图标后按 exe 路径缓存，重复展开不再解析图标。点击切换走 `activate-app`（user32 `SetForegroundWindow` + `ShowWindow`），`hwnd` 在主进程校验为合法整数以防命令注入。
- 仅沉浸式体验显示；中英文案见 `home.openApps.*`。

### 顶栏右侧的天气

- **自动定位**：默认开启。主进程优先用国内运营商 IP 城市库 [PConline](https://whois.pconline.com.cn/) 拿到**市级城市名**（如「无锡市」），再用 Open-Meteo Geocoding 转成经纬度；该源失败才回退到 [ip-api.com](https://ip-api.com/) / [ipwho.is](https://ipwho.is/) 的国际 IP 库。这样可避免国际库把无锡、常州等城市粗判成南京、上海。这是**网络粗定位**，精度约城市级，不是设备 GPS；设置页实时显示经纬度，可点「重新定位」强制刷新，定位失败自动回退到手动城市。
- **数据源**：[Open-Meteo](https://open-meteo.com/) Forecast API（免费、**无需 API key**，非商业用途每天 10,000 次调用），手动模式下中文 / 英文城市名经其 Geocoding API 转成经纬度；数据许可 **CC BY 4.0**，此处署名。
- **展示**：沉浸式顶栏的时间 / 日期后只显示一个**动画天气图标**（视觉参照 [CodePen · code4food/MeGddV](https://codepen.io/code4food/pen/MeGddV)：晴天旋转光芒、云朵、落雨 / 落雪、雾线与闪电，按 WMO 天气码切换）；城市、温度、天气文案、体感 / 湿度 / 风速 / 今日温度区间和自动定位的经纬度都放在悬浮提示里。WMO 天气码按中英文语言包映射成文案（晴 / 多云 / 雨 / 雷暴 …）。**点击图标可展开天气面板**（面板锚定在该图标正下方居中，左右 / 上下都夹在视口内，随窗口 resize 重新定位）：视觉参照 [CodePen · _Sabine/QzzBve](https://codepen.io/_Sabine/pen/QzzBve)，深紫夜色、月亮与层叠山丘，按当前天气叠加雨滴 / 雪花 / 微光粒子，展示大号温度、今日区间、风速、湿度、未来三天的天气与温度区间，以及随天气变化的中英文短句；点面板外或按 Esc 关闭。面板数据沿用同一次 Open-Meteo 请求（`forecast_days=4`，不会额外增加接口调用），关闭天气或切到轻体验时自动收起。
- **隐私与频率**：主进程用 `net.fetch` 代理请求（绕开 `file://` 的 CORS），定位结果缓存 6 小时、城市→经纬度缓存 24 小时、天气缓存 10 分钟，顶栏每 30 分钟刷新一次；网络失败时静默保留上次结果，不打扰壁纸。**关闭「设置 → 常规 → 天气」后不再发起任何请求**；请求只携带本机公网 IP（由第三方定位服务自行读取）与查询用的城市名 / 经纬度，不上传本地文件或其他信息。
- **配置**：`weatherEnabled`（默认开启）、`weatherAutoLocate`（默认开启，自动定位）、`weatherCity`（默认「北京」，手动模式使用 / 自动定位失败时备用），在「设置 → 常规 → 天气」里修改；轻体验模式不显示也不请求。

### 顶栏日期的日历面板

沉浸式顶栏的**日期可点击**，弹出一张日历卡片，视觉参照 [CodePen · keukenrolletje/mRjvXY](https://codepen.io/keukenrolletje/pen/mRjvXY)：
- **季节装饰**：卡片顶部有一条波浪线，根据当前查看的月份切换装饰图案——冬季雪花、春季花朵、夏季光芒、秋季落叶；月份切换时主题色也跟着变。
- **月份导航**：左右箭头切换上/下月，头部显示完整的月与年；底部「回到今天」一键返回当前月并重新标记今天。
- **日期网格**：标准周一起始的 7 列日历，含上下月的淡化补位日期；今天与选中日都用一条**手绘不规则圆圈**标记（SVG `stroke-dasharray` 逐笔画出），点击任意日期即画圈选中。
- **交互**：点日期文字展开、点面板外或按 Esc 关闭；与天气面板互斥（天气卡在顶部图标下方、日历卡贴右上角，避免重叠）；轻体验模式不显示。纯本地计算，不联网。

## 桌面图标区与工具箱的数据源

沉浸式体验下有两个应用入口，数据源互不影响：

| 区域 | 组件 | 数据源 | 维护方式 |
|---|---|---|---|
| 左侧桌面图标区（desk-box） | `src/components/deskMenu.vue` | Windows 桌面上的 `.lnk` / `.url` 快捷方式 | 自动扫描，改桌面即刷新，无需在设置里添加；图标可被设置里手动配置的图标覆盖 |
| 底部工具箱 Dock（tool-box） | `src/components/dockMenu.vue` | `sysConfig.json` 的 `applicationList` | 设置 → 应用：**默认自动同步桌面快捷方式**，也可编辑、手动添加/删除；同一页可关闭「显示底部应用栏」将其隐藏 |

desk-box 由主进程 `get-desktop-apps` 提供数据（`src/background.js`）：

- 同时扫描**当前用户桌面**与**公共桌面** `%PUBLIC%\Desktop`，按名称排序、同名时用户桌面优先；图标通过 `app.getFileIcon()` 从系统提取，取不到时用内置占位图。
- **图标提取的关键点**：`app.getFileIcon()` 直接对 `.lnk` 取图只会得到「白纸 + 蓝箭头」的通用快捷方式图标（约 766 字节，视觉上等同没有图标）。因此优先解析 `readShortcutLink()` 的 `target`（真实 exe 路径）和 `icon` 字段，对它们取图才能得到 Chrome、VS Code 等应用各自的彩色图标。`.lnk` 自身只作最后兜底。
- `readShortcutLink()` 拿到的 **`target`（应用真实路径）、`args`、`cwd`、`iconPath`** 会一并回传给渲染层，在设置面板里展示；同时保留 `lnkPath`（快捷方式文件本身）。系统特殊快捷方式（回收站、此电脑、控制面板）的 `target` / `icon` 为空，少数 exe 也没有内嵌图标，这几类只能显示通用图标，建议手动指定。
- 用 `fs.watch` 监听桌面目录，新增／删除／重命名快捷方式后 800ms 去抖推送 `desktop-apps-changed`；窗口重新聚焦时再兜底刷一次。**轻体验下 desk-box 不渲染，直接跳过扫描**，切回沉浸式体验时补一次。
- 启动一律用 `shell.openPath()` 打开 **`.lnk` 文件本身**而不是 `target`，这样 ShellExecute 会保留命令行参数、起始目录和「以管理员身份运行」标志。`.url` 解析出 `http(s)` / `ftp` / `mailto` 后走 `openExternal`，其他未知协议一律跳过，不交给 Shell。
- 桌面图标区为**单击启动**（单击同时高亮；双击只取消待启动，不会重复打开）；数量为 0 时显示空状态提示。

### 设置 → 应用

- **默认取桌面快捷方式**：面板首次加载时静默同步一次。由于 `public/json/sysConfig.json` 里原有的 16 个示例应用路径指向开发机、图标是失效的 `./icon/` 相对路径，首次同步会用桌面列表替换这些示例；用户自己添加过的项会保留并标记为「图标手动配置」，不会被系统图标覆盖。之后点「从桌面同步」只做增量合并，按路径去重。
- **新增应用**默认预填第一个桌面快捷方式，可在下拉里另选，选中后自动带出名称、启动路径、真实路径和图标；也可以完全手动填路径。
- **图标可手动配置**：点击应用卡片进入编辑，可选内置图标，或「选择本地图片」（png / jpg / ico / bmp / webp）。主进程 `pick-icon-file` 读图后统一缩放到 128px 并以**内联 dataURL** 写进配置，不依赖外部路径，重装或移动图片也不会失效。手动配置过的图标在后续同步中不会被覆盖。
- **配置的图标会同步到 desk-box**：设置里手动指定的图标按 `lnkPath` / `path` 匹配后覆盖左侧桌面图标区的显示（`HomeView` 的 `mergeDesktopIcons()`）。desk-box 仍以桌面实时扫描为准，所以增删快捷方式自动生效；取消手动图标或删除配置项会自然回退到系统图标。图标加载失败时 `deskMenu.vue` 有内联占位图兜底。只在配置里手动新建、桌面上没有对应快捷方式的应用**不会**出现在 desk-box（tool-box 专属）。
- 列表卡片会显示应用真实路径（没有 `target` 时显示启动路径），鼠标悬停可看完整路径。任何增删改都会广播 `app-list-changed`，`HomeView` 收到后重读配置、重建 Dock（gsap 动画绑定随之刷新），并基于原始扫描结果重贴 desk-box 图标（不重新扫描桌面）。
- 数据层 `src/utils/datastore.js` 的自制 lowdb 兼容链为此补了 `set()`，用于把整个 `applicationList` 数组写回。

### 布局

> 分辨率适配的实测结论、机制说明与回归方法见 **[docs/responsive-audit.md](docs/responsive-audit.md)**（含 6 种视口 × 16 种布局的度量表，以及 `scripts/audit-responsive.mjs` / `scripts/audit-wallpaper-shots.mjs` 两个自动化脚本）。

「设置 → 布局」（一级菜单，与「背景」「应用」同级）以**缩略图卡片网格**展示十六种布局，每张卡片用 GIF 快照预览该布局的动态效果，点击卡片即切换，写入 `sysConfig.settings.deskLayout`（`src/utils/appSettings.js` 的 `DESK_LAYOUTS` 注册可选值，非法值回退默认）。GIF 快照位于 `public/layout-thumbs/<布局>.gif`，设置面板以 `./layout-thumbs/<布局>.gif` 引用（构建时随 public 一起复制到 `out/renderer/layout-thumbs/`）。组件监听 `APP_SETTINGS_CHANGED`，**切换后立即生效**，重启保持；老配置缺字段时自动补 `lattice`。

| 布局 | 说明 |
|---|---|
| `circuit` 集成电路 | `src/components/deskCircuit.vue` + `src/utils/circuitLayout.js`：视觉参照 [CodePen · Circuit Board](https://codepen.io/potassiumrich/pen/aNQKrr) 与内置网页壁纸 `public/circuit-board.html`。深靛蓝细走线铺满画框，**严格 0°/45°/90° 折线 + 四边平行线束 + 横贯长线 + 大量小圆焊盘 + 中心焊盘环**，中央芯片是一块净空；所有线路用 `stroke-dashoffset` **逐条描边生长**，约 24 条走线上叠加纯 CSS 的**持续电流亮段**（无常驻 rAF）；应用图标挂在走线末端焊盘上，跟着自己那条导线接通的时序淡入；画框整体挪到屏幕中心 |
| `lattice` 3D 晶格 | `src/components/deskLattice.vue` + `src/utils/latticeLayout.js`：等距投影的立方体阵列，**每个方块代表一个应用**，图标贴在顶面；画框同样居中 |
| `honeycomb` 球面蜂窝 | `src/components/deskHoneycomb.vue` + `src/utils/honeycombLayout.js`：圆形图标按「3 个一行 + 4 个错位一行」铺开，到中心越远越小，可拖动 / 滚轮浏览；画框同样居中 |
| `isometric` 等距方块 | `src/components/deskIsometric.vue` + `src/utils/isometricLayout.js`：正交等距的 3D 格点空间里散布半透明双层线框方块，三轴尺寸随机、缓慢呼吸浮动，**每个方块代表一个应用**；画框同样居中 |
| `jelly` 软体果冻 | `src/components/deskJelly.vue` + `src/utils/jellyLayout.js`：参照 [CodePen · Jelly](https://codepen.io/dissimulate/pen/dJgMaO) 的质点弹簧软体。每个果冻是 4×4 点阵方块，横 / 纵结构约束 + 对角抗剪切约束维持形状，从上方落入网格槽位后靠惯性过冲、轻轻晃动；按住拖动把半径内质点一起拉走，方块被拉长挤压，松手回弹。半透明彩色果冻方块（固定 66px / 10px 圆角外框，无顶边高光），图标贴在方块中心；松手后平缓归位、图标回正。canvas 画果冻、DOM 承载图标，单击启动。上限 24，单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、外壳透明 |
| `marching` 行进等高线 | `src/components/deskMarching.vue` + `src/utils/marchingLayout.js`：视觉参照 [OpenProcessing · WCCChallenge'25Wk26 "Marching"](https://openprocessing.org/@Project-Somedays/2684907) 的同一主题。一批缓慢行进的 metaball 构成标量场，用 **marching squares** 在三条等值线上抽取轮廓（线性插值 + 16 种格子配置），小球相遇时轮廓融合 / 分离，像不断游走的等高线。每个应用固定在自己光点中心、图标始终正立，悬停显示名称、单击启动。上限 24，网格密度随画框缩放，单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、外壳透明 |
| `glass` 液态玻璃面板 | `src/components/deskGlass.vue` + `src/utils/glassLayout.js`：**唯一使用 three.js / WebGL 的布局**，视觉参照 [Glass Effect WebGPU](https://jeantimex.github.io/glass-effect-webgpu/)：中心几乎全透，质感集中在厚 bezel 的 Snell 折射、R/G/B 色散与方向性细亮弧；一整块带倾角的玻璃主板只留淡边框，每个应用是一枚独立玻璃片；WebGL 不可用时自动降级为 CSS 3D 液态玻璃面板；画框同样居中 |
| `remap` 时间重映射 | `src/components/deskTimeRemap.vue` + `src/utils/timeRemapLayout.js`：视觉参照 [CodePen · Three.js - Time Remap](https://codepen.io/clockmaker/pen/JdJmrP)，透视网格地面 + 线框立方体雨 + 相机绕场旋转；**全局 `timeScale` 周期性慢放/加速**是核心，悬停应用还能手动进入子弹时间；SVG 透视投影实现，不碰 WebGL；画框同样居中 |
| `orb` 同心玻璃 | `src/components/deskOrb.vue` + `src/utils/orbLayout.js`：视觉参照 [CodePen · DepthFold / Orb glass](https://codepen.io/Kan3an/pen/YPpyVWd)。**唯一带玻璃卡片底色的布局**（用户明确要求复刻原作卡片）。原作右上角 5 层 `.ux-circle` 都锚在 `top:0;right:0`、宽高 170→50 且 top/right 各自偏移，是「右上角对齐的偏心扇形弧」；本布局按需求把它们改成**严格同心**（共享 `cx/cy`，半径 5 层等比例递减），应用图标沿各层圆周分布（外圈优先、容量按周长算，上限 48）。保留原作鼠标移入动画并迁移为不依赖 `preserve-3d` 的实现：整卡跟随鼠标做 `rotateX/rotateY` 视差倾斜、5 层玻璃圆按 `0.05s` 递增 delay 依次外扩提亮、圆形应用按钮错峰抬起、单个按钮 hover 放大变深并显示名称；单击启动。鼠标移入效果后又参照 [CodePen · 3D card](https://codepen.io/robin-dela/pen/jVddbq) 增强：为保证倾斜时四角不被画框裁切，外壳透视设为 `3600px`（近透视会让卡片右缘外扩而露出壁纸）；hover 只拉长阴影不再整卡放大。高光改为随鼠标方向旋转的线性渐变叠加鼠标点径向光；后续修复「移入一个图标其它图标跟着偏移」：**图标按钮不做 `--px/--py` 视差、不随整卡统一抬起、鼠标停在图标上时冻结卡片倾角**，同心环仍按 `--delay` 依次外扩提亮，只有被 hover 的图标自身放大变深并显示名称。卡片按需求调成**半透明**（薄荷→亮绿渐变各 `0.58` alpha，壁纸可透出），配套把白色玻璃层降透、内描边加亮、投影减淡、文字改深并加白色描边 + 光晕保证深浅壁纸下都可读；为不与壁纸/音频抢合成，**不叠 `backdrop-filter`**，层叠深度由半透明渐变 + 内阴影 + 投影模拟；画框同样居中 |
| `spheres` 悬浮星球 | `src/components/deskSpheres.vue` + `src/utils/spheresLayout.js`：视觉参照 [CodePen · Spheres](https://codepen.io/soju22/pen/MWyorNd)。中心一颗大球（静态受体），周围散布大小、明暗、颜色各异的小球，**每个小球承载一个应用**（图标贴球面）；小球受「朝向鼠标的引力 + 阻尼」聚拢、彼此排斥、被中心球顶开、被软边界收回，鼠标移开则缓慢自主漂浮。原作用 three.js + cannon.js 跑 3D 物理，这里为满足壁纸性能约束改成**纯 JS 数值积分 + 手写透视投影、DOM transform 直写，零 WebGL 上下文**；球半径随数量自适应（上限 48），颜色复刻原作白→暗红→青绿的 chroma 渐变；鼠标移入小球高亮放大并显示名称、单击启动。画框同样居中、外壳透明 |
| `neighbors` 邻里星球 | `src/components/deskNeighbors.vue` + `src/utils/neighborsLayout.js`：视觉参照 [CodePen · Ages of Neighbors](https://codepen.io/danzen/pen/daJjpr)。一组半径不一的彩色圆形，半径由应用名的稳定散列映射（对应原作「年龄→半径」的 Proportion），颜色分四组对应原作 pink/blue/green/yellow 家庭；零重力下持续受指向重心的引力并彼此碰撞分离，**拖动任意一个圆即可让它成为新的引力核心**，其余圆会围过来（对应原作可拖动的 core body）。原作用 ZIM + Box2D，这里改成纯 JS 2D 数值积分 + 屏幕空间圆分离、DOM transform 直写、零 WebGL；旋转虚线环模拟刚体自转而名称保持正立（对应原作 label 反向阻尼），拖完不会误触发启动。单 rAF 30fps、`document.hidden` 停绘、上限 48，外壳透明、画框同样居中 |
| `gears` 齿轮传动 | `src/components/deskGears.vue` + `src/utils/gearsLayout.js`：视觉参照 [CodePen · Canvas Gear Animation](https://codepen.io/AriTheElk/pen/JbjKzo)（PaintCode 生成）。红 / 黄 / 绿 / 蓝四色齿轮**真实啮合**成一簇，每个应用嵌在一个齿轮的轮毂中心（图标始终正立）。统一模数 `2r/z`，啮合树按「子齿轮中心 = 宿主中心 + 两半径之和」排布并避开同向齿轮咬合；相邻齿轮转向交替、角速度严格按齿数反比（小齿轮转得快），相位按「齿尖对齿谷」对齐。SVG 齿形而非 WebGL，静态只显示齿轮+图标（还原原作），hover 时高亮并在齿轮下方浮出胶囊名称、单击启动。齿轮半径由应用名稳定散列分三档（10/12/16 齿），画框全屏但半径锁定参考值不放大，单 rAF 30fps、`document.hidden` 停绘、上限 48、外壳透明 |
| `shadows` 光影方块 | `src/components/deskShadows.vue` + `src/utils/shadowLayout.js`：视觉参照 [CodePen · Interactive Shadow Boxes](https://codepen.io/r-i-c-h/pen/JjwjOyJ)。一组彩色半透明方块（HSL 色轮按应用序号均分色相）在画框内缓慢漂浮 + 自转，方块穿墙传送（Asteroids 风格）；**一个跟随鼠标的光源**让每个方块沿「背离光源」方向投射长长的渐变阴影，光源默认在画框中心、鼠标移动实时改变阴影方向并带一圈径向光晕。原作用 canvas 画方块+阴影，这里 canvas 只画阴影与光源、DOM 方块承载图标（图标反向自转抵消方块旋转、始终正立），hover 高亮并在方块下方浮出胶囊名称、单击启动。方块大小由稳定散列决定并锁定参考值不随全屏放大，位置/穿墙用真实全屏画框；单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、上限 48、外壳透明 |
| `flycubes` 飞行星球 | `src/components/deskFlyCubes.vue` + `src/utils/flyCubesLayout.js`：视觉参照 [CodePen · Flying Cubes](https://codepen.io/NiklasKnaack/pen/rNgYdZO) 的彩色立体感与动态光照。彩色**圆球**在画框安全区内各自沿椭圆轨道**环绕漂浮**（落点恒在视野内、不飞出屏幕），漂浮范围收拢在画框中部（轨道占安全区 20%–72%），z 轻微呼吸、整体缓慢公转；球体用 canvas **径向渐变**（高光偏光源方向 → 边缘暗）模拟立体光照，配**深度雾化**（远处淡出）。每个应用对应一个主球、图标浮在其中心（统一 52px、全屏，不随远近变化；点击启动），另有一批不带图标的小球做背景层次；鼠标移动轻微改变高光方向。canvas 画球、DOM 承载图标；单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、上限 48、外壳透明 |
| `forcegraph` 引力网络 | `src/components/deskForceGraph.vue` + `src/utils/forceGraphLayout.js`：视觉参照 [AntV G6 · 力导向布局](https://g6.antv.antgroup.com/zh/examples/layout/force-directed/drag-fixed)。手写 2D **力导向图**（不引入 G6）：应用=彩色节点球（图标浮在球心）、节点间有连线，连线弹簧把相邻节点拉到目标距离、多体斥力与碰撞分离避免重叠、弱中心引力防止飘散；拓扑由稳定散列生成（节点 0 为 hub 连全部、相邻节点按散列连成小团）。**拖拽只临时移动节点**，松手后立即恢复受力、由力导向自然重排，没有节点会永久停住；单击启动。canvas 画连线（hover 边白色高亮）、DOM 承载节点；单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、上限 40、外壳透明 |
| `fizzualizer` 气泡律动 | `src/components/deskFizzualizer.vue` + `src/utils/fizzLayout.js`：视觉参照用户提供的 GIF「Fizzualizer 2」——深色底上两排水平点阵，静止时整齐排列，一有声音便向上「嘶嘶」迸出一团粒子云、横向散开再落回重排。布局映射成**两排点阵**：应用均分成上下两排、居中对齐，每个应用是一枚圆形图标瓦片（半径 29*s、圆心距上限 96*s、行距取圆心距的 1.28 倍，图标只占节点 76%、四周留 12% 边距，外面一圈 1px 半透明圆环描边）。圆心距按「律动峰值直径 × 1.20」反推：鼓点峰值时图标会放大到 1.24 倍并叠加横向漂移，这个系数保证**任何一帧相邻图标都不相交**，应用数过多时自动等比缩小图标而不是硬挤重叠。入场时所有点从画面中心稍下方错峰弹出、带回弹与淡入（约 1 秒完成），落位后才开始律动。图标大小也会随音乐鼓点整体膨胀（上限 +24%），低频强度越大胀得越明显，形成「跟着音乐呼吸」的效果。粒子迸发完全由 `getMusicPulse()` 驱动：低频强度决定点的抬升高度、光晕亮度与粒子发射率，快起慢落留有余韵；无音乐时走 5 秒演示包络（蓄势→迸发→回落→静止），保证预览 GIF 与平时也看得到完整动效。粒子用 canvas 直绘（寿命/重力/阻尼），DOM 承载可点击的点阵图标，hover 高亮并浮出名称、单击 220ms 延迟启动、双击取消；单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、上限 48 应用 / 320 粒子、外壳透明 |

**外壳透明**：`HomeView.vue` 的 `.desk-box` / `.desk-box.is-centered` 只负责定位、尺寸与裁剪，除 `orb` 外的十六种布局都不画外围边框或底色，应用图标直接浮在壁纸上；`deskLattice.vue` 的地板也不铺深色底 / 描边（`.floor-face` 为 `fill:none;stroke:none`），只保留淡淡地砖线做等距参照。`honeycomb` 虽然参考手表应用网格，但**不画表壳、不画黑色屏幕**，圆形图标本身就是全部视觉。视觉边界全部由导线、芯片、立方体与圆形图标构成。`isometric` 的地面格线同样只有 `fill:none` 的淡线，原作的纯色背景被去掉，方块直接浮在壁纸上。`glass` 的 WebGLRenderer 用 `alpha: true` + 全透明 clearColor，板子下方只有一层径向渐变投影，**不铺实色底、不画外围边框**。`remap` 原作的纯黑背景 + `THREE.Fog` 被换成「透明画布 + 按深度淡出的线框」，地面格线同样只有 `fill:none` 的淡线，方块与图标直接浮在壁纸上。**`orb` 是唯一例外**：用户明确要求复刻 CodePen 的 Orb glass 卡片，因此它自带一层薄荷绿→亮绿的圆角玻璃卡底色，左侧标题 / 底部信息条、5 层同心玻璃圆与白色圆形应用按钮都在这张卡上；后续又要求「面板透明度降低」，现改为**半透明**（约 `0.58` alpha），壁纸能从卡下透出来，但仍是十六种布局里唯一带卡片底色的。卡片本身不叠 `backdrop-filter`，避免透明窗口下的合成开销；文字靠白色描边而非不透明底板保证可读性。

电路布局细节：

- **全屏可见 / 交互范围、图标大小不变**：所有布局的 `desk-box` 都铺满全屏可用区——`top: 40px`（顶栏 32px + 8px 留白）、`left: 0`、`width: 100vw`、`height: calc(100vh - 136px)`（底部给 Dock 留 96px），不再居中、不再受 `max-width/max-height` 限制。旧设置 `circuitWidth` / `circuitHeight` 仍保留在配置里兼容旧数据，但不再控制画框尺寸、设置面板也已移除对应滑块。**图标/方块/球/卡片的自身大小不会随画框放大**：散布式布局（`neighbors` / `spheres` / `orb`）用固定参考画框（1280×790）锁半径、仅散布范围 `spread` / 环半径 `R` 用真实画框铺开；整体式布局（`lattice` / `isometric` / `glass` / `remap`）用参考画框算全部几何与相机焦距/距离、只把阵列居中到真实全屏画框。`circuit` / `honeycomb` 的图标尺寸本就是固定像素/clamp 封顶，无需额外处理。电路 / 晶格 / 等距方块 / 时间重映射用 `ResizeObserver` 实测容器尺寸生成同尺寸 `viewBox`，蜂窝布局用同一实测尺寸重算几何，液态玻璃面板用实测尺寸更新 `renderer.setSize` 与相机 aspect，都不留白、不滚动。
- **PCB 几何**：集中在纯函数 `buildCircuitGeometry(items, w, h)`（`src/utils/circuitLayout.js`，可单测）。背景走线由四边平行线束（每组 3~4 条，45° 入板 → 垂直段 → 45° 转向 → 沿边段朝中心 → 末段折回）+ 横贯画面的长走线 + 中心 3 圈焊盘环组成，全部严格 0°/45°/90°（相邻拐点 `dx/dy` 只可能是 0 或绝对值相等）。应用端口导线同样走「垂直引出 → 45° 切角 → 继续向外 → 沿边到焊盘」，同边切角统一朝向以保证互不交叉。
- **遮挡就向外翻折**：端口生成后检测焊盘互相压叠、焊盘压线、正交导线交叉（45° 斜段跳过交叉判定，但焊盘压线仍覆盖斜段），冲突端口叠加一档折距，最多迭代 6 轮。每边容量由投影带宽度除以焊盘最小间距（76px）算出，最多 5 个；极小窗口里折距被边缘夹住时，放不下的端口计入隐藏数（宁可少画几个也不让图标挤在一起），超出部分在芯片与底部提示里显示总数。背景装饰走线不参与冲突检测——PCB 上跨层走线本就允许交叉，且端口焊盘画在最上层。
- **描边生长与电流**：每条走线带 `len / delay / dur`，组件用 `stroke-dasharray: var(--len)` + `stroke-dashoffset` 动画让线路在约 3.6s 内逐条「画」出来；小焊盘与应用焊盘按所属走线的时序淡入。约 24 条走线再叠一层 `stroke-dasharray: 20 var(--gap)` 的短亮 dash，用无限 `stroke-dashoffset` 动画沿折线滑动形成持续电流；这两类动画都是**纯 CSS、零常驻 rAF**，窗口隐藏时由 `.is-paused` 统一 `animation-play-state: paused`。布局外壳仍保持透明，线条用偏实的深靛蓝（hot 线为青色）保证深浅壁纸下都能读清。
- **单击端口**：沿「焊盘 → 折点 → 芯片引脚 → 中心」的隐形路径发射带拖尾光粒（30fps 节流 + `SVGPathElement.getPointAtLength()`），抵达中心时芯片扩散一圈脉冲；对应导线、汇流线同步高亮。**单击即启动应用**（220ms 延迟，双击会取消待启动以免重复打开），启动逻辑与各布局共用（`shell.openPath` 打开 `.lnk` 本身）。
- 光粒用原生 DOM 操作，不触发 Vue 每帧重渲染；动画结束即移除节点并停止 rAF，尺寸 / 列表变化（几何重建）或组件销毁时统一清理。
- 十六种布局共用同一个 `applicationList`（桌面实时扫描 + 配置手动图标覆盖），切换布局不会改变数据源。

3D 晶格布局细节（视觉参考 [Observable · 3D Lattice Tiler](https://observablehq.com/@liuyao12/3d-lattice-tiler)）：

- **为什么不用 three.js**：参考页用 WebGL + `PerspectiveCamera` + `MeshPhongMaterial` 画立方格点。壁纸本身可能占用 WebGL，再加一个上下文容易冲突；这里改用 SVG 等距投影复现同样的「斜视角立方体 + 顶面亮 / 两侧暗 + 深色棱线 + 多色铺砌」，**零新依赖**、可用纯函数单测、DOM 事件直接命中方块。**`glass` 是唯一例外**：用户明确要求 three.js 玻璃质感，因此该布局按需创建一个透明 WebGL 上下文，并做像素比上限（1.5）、30fps 节流、窗口隐藏停 rAF、`webglcontextlost` → CSS 3D 降级 / `webglcontextrestored` → 重建、组件销毁时 `dispose()` + `forceContextLoss()`；其余十五种布局始终不碰 WebGL。
- **几何**：纯函数 `buildLatticeGeometry(items, w, h)`（`src/utils/latticeLayout.js`）。`screen(x,z,y) = [ox+(x-z)*wt, oy+(x+z)*ht-y*ch]`，一个应用一个单位立方体，按 `depth = col + row` 从远到近绘制（画家算法）。行列数按画布宽高比自适应，方块半宽夹在 26–82px；窗口太小放不下就逐步减少显示数量（最多 48 个），超出部分记入 `hiddenCount` 并在底部提示。地板 path 保留但完全透明，只画地砖线（不铺底色、不描边），避免晶格外围再出现一层带边框的色块。
- **着色与图标**：沿用参考页的 10 色调色板，按行优先分配并避开左 / 上 / 左上邻居同色；顶面原色、左面 ×0.72、右面 ×0.52（模拟左上方向光），棱线为深紫黑。图标用 `matrix(a b c d e f)` 把正方形贴到顶面内缩的菱形上，底下垫一层半透明底板；应用名只在悬停 / 选中时以水平 billboard 显示，不跟着顶面变形。
- **交互**：悬停方块抬起 9px 并亮边，同时**把波动立即复位并暂停**（取消本轮 rAF 与后续排程，鼠标移开约 140ms 后恢复；从一个方块滑到另一个方块时靠这段延时吞掉中间的 `mouseleave`，不会闪一下）；单击高亮 + 从顶面扩散一圈菱形脉冲并**启动应用**（220ms 延迟，双击取消待启动；十六种布局共用 `launchApp`，`.lnk` 一律 `shell.openPath` 打开快捷方式本身）。鼠标在画框内移动时整片晶格做 ±4°/±3° 的透视视差（`requestAnimationFrame` 节流），移出归位。
- **周期波动**：纯函数 `waveFrame(cubes, elapsed, opts)`（同样在 `latticeLayout.js`）。每个方块的局部相位 `u = (elapsed - depth * 96ms) / 640ms`，在 0..1 内用 `sin²(πu)` 抬起再落回；`depth = col + row` 让波沿对角线由远到近扫过，幅度按方块半宽缩放并夹在 12–34px。同时顶面随波提亮、地面椭圆阴影放大变淡，形成离地感。`deskLattice.vue` 用 `setTimeout` 链每 `latticeWaveInterval` 秒触发一轮、每轮用一条 rAF 直接写 DOM（CSS 变量 / transform，**不触发 Vue 每帧 patch**）；波动期间临时关掉 `transform` 过渡以免拖尾，悬停抬升与波动叠加在同一条 DOM 通道里。点击晶格空白处可提前触发一次并重新计时。
- 开关与间隔写在 `settings.latticeWaveEnabled` / `latticeWaveInterval`（默认开、7 秒，间隔 3–30 秒可调，仅 `lattice` 布局显示）；窗口隐藏（`visibilitychange`）、关闭开关、或**悬停方块**时都会取消定时并停止 rAF，条件解除后重新计时。悬停期间的复位走 `paintFrame(null)`，只保留当前 hover 方块自身的 9px 抬起，其余方块的抬升 / 顶面提亮 / 阴影全部回基准；`runWave` / `scheduleWave` / 点击空白触发都会检查 `_hoverPaused`，不会被设置变更、窗口可见性等路径绕过。尺寸 / 应用列表变化（几何重建）时清掉悬停、选中与脉冲状态并刷新 DOM 缓存；组件销毁时断开 `ResizeObserver`、设置 / 可见性监听，取消未执行的 rAF 与定时器。

球面蜂窝布局细节（视觉参考 [CodePen · Watch Apps · Reactive CSS](https://codepen.io/Maseone/pen/01a17e27-5d00-70df-9b4b-fd7582fe5a22)）：

- **参考与取舍**：原作是 Apple Watch 应用网格，用 Reactive CSS 运行时（`sibling-index()` / `pow()` / `hypot()`）在纯 CSS 里算球面缩放，配表壳、黑色屏幕与数码表冠。这里只借「3 + 4 错位蜂窝 + 球面透视 + 拖动浏览」，**不引入运行时、不画表壳 / 黑底**（沿用外壳透明约定），并把几何抽成纯函数便于单测。
- **几何**：`buildHoneycombGeometry(items, w, h, { panX, panY })`（`src/utils/honeycombLayout.js`）。每 7 个应用一组两行：前 3 个按 `x=(j-1)*gapX` 居中，后 4 个按 `x=(j-4.5)*gapX` 错开半格；行号 `row=2*floor(i/7)+four`，行距 `0.872*gapX`，圆直径 `0.795*gapX`（与参考 78:68:62 同比例）。默认把第 3 行放在中心（应用少时退化为第 2 行），上方两行、下方若干行依次缩小，与参考 pen 的初始视图一致。到画框中心的椭圆距离 `e=hypot(x/rx, y/ry)` 决定 `shrink=clamp((e/1.2)^4)`、`scale=(1-shrink)*(1+0.16*focus)`，中心最大 1.16×、边缘迅速缩到 0；缩小的图标同时按 `k=-0.59*gapX*shrink/dist` 向中心收拢，避免小图标贴着画框边缘。
- **浏览**：拖动 / 滚轮 / 方向键 / PageUp·PageDown / Home·End 改变 `panX/panY`，`clampPan()` 把平移夹在「首行到末行都能滚到中心」的范围内。平移用**单条 rAF 缓动 + 直接写 DOM**（transform / opacity / z-index），不触发 Vue 每帧 patch；窗口隐藏时停 rAF，尺寸变化用 `ResizeObserver` 重算。最多 48 个应用，超出计入 `hiddenCount`。
- **交互**：圆形底座用 HSL 径向渐变（色相按序号错开 47°），中间贴真实应用图标；悬停放大 1.14× 并显示独立名字标签（不跟着缩放）、单击高亮 + 扩散脉冲并**启动应用**（220ms 延迟，双击取消待启动；`launchApp` 与其它布局共用）。入场按到中心的距离由近及远渐显，动画只动 `opacity`，不覆盖 rAF 写的 `transform`。

等距方块布局细节（视觉参考 [OpenProcessing · genuary2025-01-05 / Isometric Art](https://openprocessing.org/@Senbaku/2500532)）：

- **参考与取舍**：原作是 p5.js WEBGL，`ortho()` 正交投影（无灭点）+ `rotateX(-35) rotateY(45)`，在 10×10×10 格点里按约 10% 概率画一个 box：三轴尺寸各自 `random(0.3, 1)`、半透明随机色填充 + 异色描边，外面再套一层 `noFill()` 的异色线框 box；`randomSeed` 固定形态，只让尺寸随 `t += 0.2` 正弦脉动。这里只借「正交等距 + 稀疏悬浮方块群 + 柔和调色板 + 双层线框 + 缓慢呼吸」，**不引入 WebGL 上下文**、**不画原作的纯色背景**（沿用外壳透明约定），并把几何抽成纯函数便于单测。每个方块承载一个应用，格点密度按数量自适应到约 1/4 ~ 1/3，而不是原作的 10%。
- **几何**：`buildIsometricGeometry(items, w, h)`（`src/utils/isometricLayout.js`）。`screen(x,y,z) = [ox+(x-y)*U, oy+(x+y)*U*0.58-z*U*1.06]`，`HT=0.58` 接近 `rotateX(-35°)` 的俯视角；`U` 同时受宽 / 高约束（夹 15–74px）。格点空间 `gn×gn×gh` 按数量自适应，用确定性 hash 打乱全部格点后**按屏幕投影距离**贪心选点（等距投影沿 `(1,1,2*HT/CH)` 方向会退化，3D 里相距很远的格点可能投影到同一点，只用 3D 距离会让 48 个应用时图标糊成一团；阈值 1.6→0 逐级放宽保证选够），保证方块不贴在一起；三轴尺寸各自 0.42–0.92 单位随机，因此是扁的 / 高的 / 近正方的长方体混排。按 `depth = gx+gy+0.5*gz` 画家排序，最多 48 个，超出计入 `hiddenCount`。
- **着色与线框**：调色板摘自原作 tab2（6 组柔和配色，按应用数量确定性选一组）；方块三面用同一填充色（顶面原色 / 左面 ×0.76 / 右面 ×0.58）+ 0.38–0.72 随机透明度，描边与外层线框各取调色板里另一色，背面三条棱用淡虚线，复现「实心 box 套线框 box」的双层玻璃感。图标用 `matrix(a b c d e f)` 贴到顶面内缩菱形，底下垫半透明底板；名字只在悬停 / 选中时以水平 billboard 显示。
- **呼吸与交互**：`deskIsometric.vue` 用**单条常驻 rAF 直接写 DOM**（`translateY` + `scale`，不触发 Vue patch），每个方块相位 / 幅度由 hash 决定，缓慢上下浮动 + 3.5%–8.5% 缩放呼吸；窗口隐藏（`visibilitychange`）时停 rAF，尺寸变化用 `ResizeObserver` 重算。悬停时**只冻结当前方块的呼吸相位**并抬起 -8px，其余方块继续按各自相位浮动（不再全局暂停 / 复位）；单击高亮 + 顶面菱形扩散脉冲并**直接启动应用**（220ms 延迟，双击取消待启动，`launchApp` 共用）。入场 bloom 只动 `opacity`，不覆盖 rAF 写的 `transform`。

软体果冻布局细节（视觉参考 [CodePen · Jelly](https://codepen.io/dissimulate/pen/dJgMaO)）：

- **参考与取舍**：原作用 canvas + 自写质点弹簧画 4 个 8×8 ~ 14×14 点阵方块，受重力下落、撞墙回弹，鼠标按住把半径内的质点整组拖走，方块因此拉长 / 挤压 / 旋转，松手后抖动复原。这里保留「半透明果冻块 + 距离约束 + 鼠标拖拽形变 + 松手回弹」的核心手感，但按桌面可用性做了两点收敛：**每个果冻承载一个应用、最多 24 个**（点阵缩到 4×4，约束求解量可控）；**去掉持续重力堆积**，改成每个质点由弱弹簧回到自己的网格槽位——初始位置从上方落入，靠惯性自然过冲 / 抖动 settles 成整齐网格，之后拖动只形变被抓的果冻、松手弹回，不会把图标堆到屏幕底部。
- **物理**：纯函数集中在 `src/utils/jellyLayout.js`。Verlet 积分 + 5 轮距离约束松弛（横 / 纵 `UNIT=20`、对角 `UNIT*√2` 抗剪切，刚度 0.85 / 0.28），速度衰减 0.92、归位弹簧 0.016；槽位自身做 ±3px 正弦呼吸避免完全静止。拖拽半径 64px，按住时给半径内质点记录「质点 → 鼠标」偏移并每帧朝目标拉动，松手清空偏移后由弹簧拉回。软边界 clamp 到画框内并衰减沿墙速度；旋转角由顶边两端点算出并限幅 ±0.6rad 保证图标可读，**拖拽时跟随形变，松手后按固定速率平滑回正到 0**（不再跟随约束松弛的瞬时夹角在 ±0.6 限幅间跳变、残留歪斜）。600 帧 + 拖拽 / 释放压力验证无 NaN、不越界、质心回到槽位误差 <4px。
- **绘制与交互**：`deskJelly.vue` 用单条 30fps rAF 推进物理并直写 DOM：canvas 画固定 66px、10px 圆角的方块外框（无顶边高光横线），所有果冻外框尺寸一致；位置与倾角仍来自物理状态，半透明 HSL 填充（hover 加亮）+ 同色描边；DOM 图标每帧只写 `transform`，不触发 Vue patch。左键抬起调用 `releaseJelly()` 清空抓取偏移并给质点朝槽位的初速度，同时温和提高归位刚度 / 阻尼（1.2s 窗口，刚度 0.038 / 阻尼 0.8，初速度上限 8px/帧），方块约 1.5s 回到原位、倾角约 2s 内平滑归零；拖过 6px 视为拖拽不启动；轻点在 `hitTest` 命中的果冻上按 220ms 延迟启动（`launchApp` 共用），双击取消待启动；悬停用独立标签元素直显名称。dpr 上限 1.5、`document.hidden` 停 rAF、尺寸变化用 `ResizeObserver` 重建画布与 DOM 缓存、组件销毁清理定时器与 rAF。

液态玻璃面板布局细节（`three@0.170.0`，十六种布局里唯一使用 WebGL 的；视觉参照 [Glass Effect WebGPU](https://jeantimex.github.io/glass-effect-webgpu/)）：

- **按需加载**：`deskMenu.vue` 把 `deskGlass` 注册成 Vue 异步组件（`() => import('@/components/deskGlass.vue')`），Vite 会把 three + 组件拆成独立 chunk（约 820KB JS + 3KB CSS），**只有切到 `glass` 布局时才下载和解析**；主 bundle 因此从 5.70MB 回到 4.88MB，其它十五种布局不付这笔成本。已用独立 Electron 进程验证 `file://` 页面可以动态 `import()` 同目录 ESM chunk。
- **液态玻璃怎么做出来的**：参考作是 WebGPU + WGSL，这里按其算法在 GLSL 里复刻。圆角矩形 SDF 把每片玻璃分成「平坦中心 / 厚 bezel 边框」（`uBezel` 是边框宽度，归一化到短边）；边框按凸透镜剖面 `sqrt(1-(1-x)^2)` 求法线、用 **Snell 定律**（`ETA = 1/1.5`）算出横向折射位移，越靠轮廓越大、中心为 0；R/G/B 三通道用 `disp ∓ chroma` 分开采样，边缘因此出现彩边。方向性 `rimSpecular()` 对齐原作 `calculate_specular`：只在法线与光方向（默认 `PI/3`，随鼠标微调）接近的一侧出现细亮弧，对侧留一条很弱的补光，整圈再补一条极细亮线。中心**几乎全透**（`uAlpha` 只乘 0.055），只留极淡乳白与细颗粒，壁纸直接透出；边框略实（0.50），一侧亮一侧暗做出玻璃厚度。主板 `uAlpha=0.44 / uBezel=0.09` 只当淡框，每张卡片 `0.84 / 0.18` 才是完整玻璃片。**通透度微调**：底衬 0.09→0.055、bezel 0.66→0.50、高光各项同步减淡，中心 tint 权重 22%→14%、基色提亮、bezel 基准色提亮且实色混合 0.84→0.72，投影 0.20→0.14；整体约再透明三成，亮弧轮廓仍保留。原作的 spring 液态按压在这里用 `uPulse` 实现：单击瞬间折射量被挤出去并扩散一圈折射涟漪，而不是画一圈柔光环。`uTime` / `uLight` 是**共享 uniform 对象引用**，每帧只写一次就作用于全部材质；折射场噪声是静态的，整体漂移用 `sin(uTime)`（`uTime=0` 时漂移为 0），悬停冻结归零不会闪一下。
- **为什么用程序化背景场 / 自定义 shader**：原作靠 `sample_background_blurred(displaced_pixel)` 采样真实背景纹理来做折射，本布局拿不到背景 —— canvas 是**透明背景**、背后是另一层壁纸窗口，WebGL 采样不到自己身后的窗口内容；canvas 又是矩形，加 CSS `backdrop-filter` 会把圆角板外的空白一起糊掉。因此用确定性的 `backgroundField()`（三层中频 `valueNoise`）代替背景，位移后三通道分开采样即可得到明暗扭曲与彩边。同理也不用 `MeshPhysicalMaterial.transmission`：three 会另起一次场景渲染去采样「Scene 里的不透明物体」，这里采样结果为空、玻璃发空，还多一次全场景 render。GLSL 里避开 `pow(负数, 2.0)` 与反序 `smoothstep`（两者都是未定义行为），并已用独立 Electron 进程真实编译验证。
- **几何**：`buildGlassLayout(items, w, h)`（`src/utils/glassLayout.js`，纯函数可单测）。世界单位把大板宽度固定为 `BOARD_W = 10`，板高按画框比例夹在 3.6–9.2；`FOV=38°`、固定倾角 `TILT={x:-0.145, y:-0.205, z:-0.018}`，相机 z 由「倾斜 + 20% 留白后整块板仍在视锥内」反算。应用按 `ceil(sqrt(n*boardW/boardH))` 列自适应排布（最多 8 列），每个应用一枚略竖的独立液态玻璃片（宽高比 1.16），尺寸同时受行 / 列格约束，最多 48 个，超出计入 `hiddenCount`。相位 / 浮动幅度 / 极淡冷暖 tint 由确定性 hash 给出，重建时不会乱跳。
- **图标**：`getIconTexture()` 把真实应用图标 + 中文名称画进一张 192×224 的 `CanvasTexture`，按 `url + 名称` 缓存，尺寸变化重建场景时不会重复解码；加载失败先画名称首字占位，再回退 `fallbackIcon`。图标贴在玻璃片正面（`MeshBasicMaterial` + `transparent`），不做 3D 厚度以免放大 32×32 系统图标的糊边。**玻璃中心几乎全透**，所以名称垫了一层深色圆角胶囊（0.42）+ 深色描边（先 `strokeText` 再 `fillText`），图标投影也加深，白字才不会糊进壁纸；降级 DOM 里的名称同样加深色半透明底。
- **交互**：`Raycaster` 命中小卡片（点击也用事件坐标重算 NDC，避免「没动过鼠标就双击」误启动中心应用）；悬停卡片抬起 0.30 世界单位并放大 1.06×，同时**复位并冻结**所有卡片的浮动 / 呼吸 / 脉冲，移开约 140ms 后恢复，但折射高光与视差仍跟随鼠标；单击高亮 + 一圈液态折射涟漪并**启动应用**（220ms 延迟，双击取消待启动；`launchApp` 与其它布局共用），鼠标移动让整块板在 ±3°/±4° 内视差摆动。名字在画框顶部以水平 billboard 显示，不跟着面板倾斜。
- **性能与生命周期**：只在选中该布局时创建 renderer（`alpha:true`、像素比上限 1.5、30fps 节流），`document.hidden` 时停 rAF；`ResizeObserver` 更新 `setSize` / aspect 并按 `layoutKey()` 去重重建几何；销毁时断开观察器与事件、取消 rAF、`dispose()` 全部 geometry / material / texture，最后 `renderer.dispose()` + `forceContextLoss()`。
- **WebGL 降级**：壁纸可能占用 WebGL 上下文，因此监听 `webglcontextlost` / `webglcontextrestored`；创建失败或上下文丢失时切到 `glass-fallback` —— 纯 CSS 的 `rotateX/rotateY` 倾斜液态玻璃板（近乎透明的底 + 多层 `inset` 亮边 / 暗边造厚 bevel + 方向性高光渐变 + 柔和外投影，通透度与 WebGL 版同步调高：底色 / 边框 / 外阴影减淡，`backdrop-filter` 从 `blur(4px)` 收到 `blur(2px)`、卡片 `blur(3px)`→`blur(1.5px)`）+ 网格玻璃片图标，hover / 单击启动全部保留。高光层用 `translateZ(-1px)` 压到卡片后面，**不要给 `.glass-fallback-board` 加 `overflow:hidden`**：那会让 `preserve-3d` 退化成 flat，卡片的 `translateZ(26px)` 抬起会失效。上下文恢复后重建 renderer 与场景。降级状态会在画框底部显示提示（`desk.glass.fallback`）。

时间重映射布局细节（视觉参考 [CodePen · Three.js - Time Remap](https://codepen.io/clockmaker/pen/JdJmrP)）：

- **参考与取舍**：原作是 three.js r71 + TweenMax，把 1500 个红色 `EdgesHelper` 线框立方体随机撒在 20000×20000 的网格上，各自用 3~5 秒 `Bounce.easeOut` 从 y=8000 弹跳落地；相机在半径 1000 的圆上从 135° 绕到 0°、y: 0→400、`lookAt.y`: 500→0，镜头从仰看「方块雨」变成俯看网格地面；最后用另一条 `TimelineMax` 改写主 timeline 的 `timeScale`（1.5 → 0.01 定格 5 秒 → 1.5），整个世界忽快忽慢，这才是标题里的 Time Remap。这里保留「线框立方体雨 + 透视网格 + 相机绕行 + 全局慢放」四件事，**去掉纯黑底 / fog 底雾**（沿用外壳透明约定）、**不新建 WebGL 上下文**，改用 SVG 透视投影 + 纯函数几何，应用图标以 billboard 常驻可读。
- **几何**：`buildTimeRemapGeometry(items, w, h)`（`src/utils/timeRemapLayout.js`）。世界 y 向上、地面 y=0、格距 `STEP=120`；`pickCells()` 用确定性 hash 洗牌后按 2D 距离贪心选点（阈值 1.8→0 逐级放宽），保证最多 48 个应用不挤在一起，另有 64 个不带应用的远景装饰线框盒复现原作的密集感。`solveRadius()` 在 8 个典型 yaw 下反算相机半径，让所有应用方块都落在画框 84% 内，避免宽画框挤成一小团 / 窄画框切掉边角。相机 `C=(R·cos(yaw), camY, R·sin(yaw))` → `lookAt(0, lookY, 0)`，`focal=(h/2)/tan(fov/2)`，`fov=45°`，用标准 lookAt 基向量做透视除法；地面格线先按近平面裁剪再投影，不会横穿屏幕。
- **Time Remap 怎么落地**：`timeScaleAt(wallSeconds)` 复刻原作曲线，但为桌面可用性做了两处收敛：定格倍率 `0.01 → 0.04`、定格时长 `5s → 3.2s`（0.8s 正常 1.5× → 1.2s Expo 降速 → 3.2s 定格 → 1.2s 升速 → 1.2s 正常，周期 7.6s），否则画面长时间完全静止像卡死；**前 4.5s 墙钟为预热期，恒 1.5×**，让方块全部落地、相机绕到位之后才开始慢放，避免第一次慢放把图标冻在半空。**关键**：调制器走墙钟时间，被调制的 `worldTime` 才驱动相机、下落、呼吸与点击脉冲 —— 若调制器也用 worldTime，慢放会把自己锁死、永远回不到正常速度。慢放时线框层整体做 `hue-rotate(-142°)` 从红渐变到蓝青（图标层不受影响），左上角 HUD 显示实时倍率与 `NORMAL / SLOW-MO`。
- **动画与交互**：`deskTimeRemap.vue` 用**单条 30fps rAF 直接写 DOM**（path 的 `d` / opacity、billboard 的 `transform`、HUD 文本），不触发 Vue 每帧 patch；窗口隐藏停 rAF，尺寸变化用 `ResizeObserver` 重算。入场所有方块按各自延迟（0–0.5s）与时长（1.8–3s 世界时间）从 `2.4R` 高空 `easeBounceOut()` 弹跳落地（原作是 `8R` / 3–5s，但它有 1500 个方块才显得密，这里只有 112 个，压低高度才能让「方块雨」落在视野里），相机 3.5 秒内从仰视转到俯视，之后做缓慢正弦绕行；相机初始 `lookY=0.3R / camY=0.08R`（原作 0.5R / 0），地面网格从第一帧就在下半屏可见。鼠标移动让视角在 ±6° 内视差摆动，滚轮缩放 0.72–1.5×。**悬停任意应用方块 = 手动进入子弹时间**（倍率平滑压到 0.02，移开恢复），沿用了其它 3D 布局「悬停暂停动画」的交互习惯；单击高亮 + 扩散亮环（走 worldTime，慢放时也会被拉长并显示名称）并**启动应用**（220ms 延迟，双击取消待启动；`launchApp` 与十六种布局共用）。

悬浮星球布局细节（视觉参考 [CodePen · Spheres](https://codepen.io/soju22/pen/MWyorNd)）：

- **参考与取舍**：原作 three.js + cannon.js：中心一颗静态大球，200 个 `InstancedMesh` 小球（半径 0.25–1）随机散布在 ±40 的立方空间，颜色取 `chroma.scale([white, #c5777c, #437b7f])`；每帧对每个物理体施加「朝向鼠标射线点、恒定 0.5、clamp 到 ±0.5」的自定义引力，`linearDamping=0.1`，靠真实刚体碰撞避免重叠，配双聚光灯与阴影。这里只借「中心大球 + 大小/颜色各异的小球群 + 朝鼠标聚拢」三件事，**不引入 three.js / cannon.js**（壁纸可能占用 WebGL，且刚体引擎过重），改成纯 JS 数值积分 + 手写透视投影 + DOM `transform` 直写；每个小球承载一个应用（原作是纯装饰球），上限 48。
- **几何与物理**：纯函数集中在 `src/utils/spheresLayout.js`。`createSpheresState(items,w,h)` 用黄金角螺旋 + 确定性 hash 初始化每个球的 3D 位置 / 半径 / 颜色 / 质量，刷新不跳变；球半径随数量自适应（`short*(0.078-0.0009n)`，夹 6–34px），大球更难被推动。`stepSpheres(state,dt,target)` 每步按 `加速度 = (目标-位置)*PULL - 速度*DRAG + 低频正弦漂移`，再叠加 O(n²) 的线性惩罚排斥（避免全挤到光标一点）、中心球法线顶开、软边界拉回，**全部按 dt 推进**（组件 clamp 到 0.05s），无鼠标时目标绕中心缓慢游走。`projectSpheres(state)` 用 `scale = camZ/(camZ-z)` 做透视除法，输出屏幕坐标 / 直径 / 归一化深度透明度 / zIndex，近大远小、近亮远暗。
- **渲染与交互**：`deskSpheres.vue` 用 `ResizeObserver` 实测画框尺寸重建几何，单条 30fps rAF 每帧只写球的 `width/height/transform/opacity/zIndex`（不触发 Vue patch），`document.hidden` 停绘。球用径向渐变 + 内高光模拟 3D 球体，图标居中贴球面；指针在画框内移动映射成世界目标点吸引小球、静止 1.2s 后回归自主漂浮；悬停球高亮放大并显示独立名称标签，单击启动（`launchApp` 与十六种布局共用）。外壳透明，只留一层极淡的中心径向光晕，不铺底色、不画边框。

邻里星球布局细节（视觉参考 [CodePen · Ages of Neighbors](https://codepen.io/danzen/pen/daJjpr)）：

- **参考与取舍**：原作用 ZIM 10 + Box2D 跑 2D 刚体：每个「家庭成员」是一个彩色圆，半径由年龄经 `Proportion(min,max → minRadius,maxRadius)` 映射，零重力、无边界，每帧施加朝向舞台中心的力；标签反向抵消刚体旋转保持正立；可以拖一个 core body 让其余圆围过来。这里只借「半径编码数值 + 四色分组 + 向心聚拢 + 可拖核心 + 正立标签」五件事，**不引入 ZIM / Box2D**（额外 3 个 CDN 脚本、刚体引擎过重），改成纯 JS 2D 积分 + 屏幕空间圆分离 + DOM transform 直写，上限 48。
- **几何与物理**：纯函数集中在 `src/utils/neighborsLayout.js`。`createNeighborsState(items,w,h)` 用 FNV-1a 把应用名/路径映射成 16–78 的「年龄值」，再按 `Proportion` 换成 14–72px 半径（随画框短边缩放）；四组颜色对应原作 pink/blue/green/yellow，用另一路散列选家庭。初始位置由黄金角 + hash 散布在椭圆云里，**预跑 45 步物理**让首帧就是聚拢后的稳定画面。`stepNeighbors(state,dt)` 每步 `加速度 = (核心-位置)*PULL*质量因子 - 速度*DRAG + 低频漂移`，大圆响应更慢；近邻线性惩罚排斥 + 4 轮 Jacobi 圆分离保证投影后互不遮挡；拖动中的圆视为锁定，只移动对方，手感像推积木。
- **渲染与交互**：`deskNeighbors.vue` 用 `ResizeObserver` 实测尺寸重建，单条 rAF 按 **30fps 节流**每帧只写 `width/height/transform/zIndex` 与 `--spin/--fs/--label-color` CSS 变量（不触发 Vue patch），`document.hidden` 停绘，`beforeDestroy` 清监听 / rAF / 定时器。虚线环随 `--spin` 自转而应用名与图标始终正立，复刻原作标签反向阻尼的观感；`pointerdown` 拖球时该球成为新的引力核心， pointer capture 保证移出画框仍能拖，移动超过 5px 抑制 click 避免误启动；单击启动仍走共用的 `launchApp`。外壳透明、不铺底色、不画边框。

齿轮传动布局细节（视觉参考 [CodePen · Canvas Gear Animation](https://codepen.io/AriTheElk/pen/JbjKzo)）：

- **参考与取舍**：原作由 PaintCode 3 生成，四色（红 `#eb3931` / 黄 `#f5b43d` / 绿 `#00a157` / 蓝 `#357ee4`）齿轮以 `setInterval(25ms)` 整体匀速旋转，齿轮间只是摆放在互相咬合的位置、并无真实传动约束。这里保留「四色 + 齿形 + 相互啮合 + 持续旋转」的观感，但补上原作没有的**真实啮合约束**：统一模数、反向传动、转速按齿数反比、啮合相位对齐，使整簇看起来像一套真的齿轮系。
- **啮合几何**：纯函数集中在 `src/utils/gearsLayout.js`。`MODULE = 2r/z`，齿数分三档 `10/12/16`（参考画框半径 `40/48/64px`），根齿轮固定 16 齿放正中。啮合树从根出发：每个新齿轮遍历所有已放齿轮当宿主，候选角 16 个，取「宿主中心 + 半径和」处且与别的齿轮不重叠、不与**同向齿轮**处于咬合距离（否则真实齿轮会卡死）的位置，打分偏好靠近中心让簇紧凑居中；画框放不下则计入 `hiddenCount` 不硬塞。角速度 `ω_child = -ω_host · z_host / z_child`（符号翻转即相邻反向，大小按齿数反比），相位用 `alignPhase` 让宿主齿尖对子齿轮齿谷。齿轮半径由应用名 FNV-1a 稳定散列选档、用固定参考画框锁定（画框全屏也不放大），`spread` 用真实画框居中。
- **渲染与交互**：`deskGears.vue` 用 SVG `<path>` 画梯形齿（每齿 4 点直线连接，`gearPath(z)` 一次生成），轮毂是两层圆，应用图标叠在中心且**不随齿旋转**（始终正立）。单条 rAF 30fps 每帧只 `stepGears(dt)` 推进时间、写各齿轮的 `--spin` 与 `zIndex`（不触发 Vue patch），`document.hidden` 停绘，`beforeDestroy` 清监听 / rAF；hover 状态放普通实例属性、class 由 rAF 直写（避免 `:style` 旧快照与 rAF 打架的瞬跳）。静态只显示齿轮 + 图标（还原原作、避免文字挤在齿上），hover 时高亮并在齿轮下方浮出胶囊名称，单击启动走共用的 `launchApp`。外壳透明、不铺底色、不画边框。

光影方块布局细节（视觉参考 [CodePen · Interactive Shadow Boxes](https://codepen.io/r-i-c-h/pen/JjwjOyJ)）：

- **参考与取舍**：原作用 canvas 画 20 个彩色方块，方块缓慢漂浮 + 自转、穿墙传送，一个鼠标跟随的光源让每块沿背离方向投射 2000px 的渐变阴影。这里保留「彩色半透明方块 + 漂浮自转 + 鼠标光源 + 动态长阴影」的完整观感，但把方块数量改成应用数（上限 48）、把方块中心换成应用图标，让色相按应用序号在色轮上均分（原作随机色相）；并把漂移区收窄到画框中心（四周留白 16–18%，碰壁反弹而非满屏乱跑），每块只投一条背光阴影（原作 4 条放射状叠起来显得阴影很多）。
- **几何**：纯函数集中在 `src/utils/shadowLayout.js`。每个方块由应用名的稳定 FNV-1a 散列决定大小（参考画框 44–76px）、初始位置（撒在收窄后的漂移区内）、速度与转向、自转速率，切走再切回不跳变；`stepShadow(dt)` 推进位置/自转并在漂移区边界反弹（速度约为原速 0.7 倍，区域收窄后更舒缓）；`shadowQuads(node, light)` 取「外法线最背离光源」的一条边沿背离方向延长 SHADOW_LENGTH，得到单个阴影四边形——鼠标移入带动光源时不再出现多条阴影交错。方块大小锁定参考画框（全屏不放大）、位置/漂移区用真实全屏画框。
- **渲染与交互**：`deskShadows.vue` 用一层透明 canvas 画阴影（单个四边形一个线性渐变、近深远无，复刻原作）与光源径向光晕（dpr≤1.5），DOM 方块承载图标（用 `rotate(calc(var(--spin) * -1))` 反向抵消方块自转、图标始终正立）。`window` 级 `mousemove` 换算到画框坐标写入 `state.light`（用 rAF 合并高频事件），宿主模式/helper 转发的鼠标都能收到；单条 rAF 30fps 每帧推进物理、直写各方块的 `transform`/`--spin`/`zIndex` 并重画 canvas（不触发 Vue patch），`document.hidden` 停绘，`beforeDestroy` 清监听 / rAF / ResizeObserver；hover 状态放普通实例属性、class 由 rAF 直写避免瞬跳；hover 时只保留当前方块的阴影、其余平滑淡到极弱（避免鼠标移入时多个阴影叠成一片），离开后恢复全部。单击启动走共用的 `launchApp`。外壳透明、不铺底色、不画边框。

飞行星球布局细节（内部值仍为 `flycubes`，视觉参考 [CodePen · Flying Cubes with backface culling and dynamic light](https://codepen.io/NiklasKnaack/pen/rNgYdZO)）：

- **参考与取舍**：视觉参考原作 [CodePen · Flying Cubes](https://codepen.io/NiklasKnaack/pen/rNgYdZO) 的彩色立体感与动态光照。原作用原生 Canvas 2D 手写 3D 画约 512 个立方体沿 Z 轴飞成隧道。这里改为**「每个应用一个彩色圆球（图标浮在球心）在画框安全区内各自沿椭圆轨道环绕漂浮 + 一批无图标小球做背景层次」**，主球数量等于应用数（上限 48）。原作的飞行穿屏会周期性飞出图标，这里改为轨道环绕（落点恒在视野内、绝不飞出屏幕），z 仅轻微呼吸提供明暗/远近层次；按反馈把方块改为圆球、漂浮范围收拢到画框中部。原作靠鼠标左右键加速/减速/反转、右键拖光源，这里改为鼠标移动轻微改变高光方向（壁纸场景不接管左右键）。
- **几何**：纯函数集中在 `src/utils/flyCubesLayout.js`。`createFlyCubesState` 用应用名的稳定 FNV-1a 散列决定**屏幕安全区内的椭圆轨道**（半径 = 画框半宽/半高减 `size+18` margin 后取 **20%–72%**，漂浮范围收拢在中部、落点恒在画框内）、初始相位、z 呼吸基准/幅度、颜色（复刻原作 13 色）、公转方向与速率、自转速率与方向；主球 z 基准 320–1820、装饰 900–3500，呼吸幅度 ≤140px（透视 scale<1，落点不会被放大出框）。`stepFlyCubes(dt)` 推进各球轨道角 + z 呼吸 + 自转，**不朝相机飞行/回卷**（6000 帧压力验证三种画框尺寸：球 0 次飞出、12/12 恒在视野）。`sphereView(cube, state)` 先把屏幕轨道落点反算成世界坐标、透视投影得球心与半径，高光点按光向量 `(light.x, light.y)` 方向偏离球心 0.34R、整体明暗由 `-light.z` 决定、按深度做雾化 alpha（透明底）；球体不用背面剔除（凸球面永远只看到正面）。`projectFlyCubes` 输出图标落点：位置取球心、尺寸**统一为 52px（全屏，预览按 scaleRef 等比约 22px）、不再随透视缩放**（否则远球图标被压小、大小悬殊）、层级按深度。球半径锁参考画框 1280×790（真实全屏 scale=1、小预览等比缩小）。
- **渲染与交互**：`deskFlyCubes.vue` 用一层透明 canvas 由远及近画各球（每个 `createRadialGradient`：高光点提亮 +70 → 球面本色 → 边缘压暗到 42%，dpr≤1.5；hover 的主球整体提亮 1.22 倍并加白色描边），DOM 图标承载应用（hover 放大 1.18 倍并浮出胶囊名称，单击启动走共用的 `launchApp`）。`window` 级 `mousemove` 映射成归一化光向量写入 `state.light`（rAF 合并高频事件，宿主/helper 转发鼠标都能收到，实时改变球面高光方向）；单条 rAF 30fps 每帧推进物理、直写图标 `transform`/`width`/`height`/`opacity`/`zIndex` 并重画 canvas（不触发 Vue patch），`document.hidden` 停绘，`beforeDestroy` 清监听 / rAF / ResizeObserver；hover 状态放普通实例属性、class 由 rAF 直写避免瞬跳。上限 48、外壳透明、不铺底色、不画边框。

引力网络布局细节（视觉参考 [AntV G6 · 力导向布局](https://g6.antv.antgroup.com/zh/examples/layout/force-directed/drag-fixed)）：

- **参考与取舍**：原作是 G6 的 d3-force 力导向图示例：10 个节点、12 条边，`link: { distance: 100, strength: 2 }` + `collide: { radius: 40 }`，配合 `drag-element-force` 的 `fixed: true`——拖动节点后它就停在新位置、不再被力推走。这里保留「力导向网状排布 + 拖拽」的观感，但按反馈**去掉拖拽固定效果**：拖动只临时挪动节点，松手即恢复受力、由力导向自然重排，没有任何节点会永久停住；也**不引入 G6**（体积大、要 DOM 容器、与壁纸层的事件转发冲突），改为手写 2D 积分 + 屏幕空间圆分离；每个节点承载一个应用（原作只有数字标签），列表里已有的「此电脑」作为中心（不再额外插入虚拟节点），中心用强回中弹簧固定在画框中心，上限 40（力导向 O(n²)，再多会拖慢壁纸）。
- **几何与拓扑**：纯函数集中在 `src/utils/forceGraphLayout.js`。`createForceGraphState` 用 FNV-1a 稳定散列决定节点半径（锁参考画框 1280×790，全屏不放大）、颜色（四组）、相位与拓扑；`buildEdges` 按反馈改为**纯星形拓扑**：列表里已有的「此电脑」节点向其它每个应用放射一条边，应用之间不连任何边（已去掉相邻小团与 i↔i+3 跨接边；没找到「此电脑」时退化用第一个应用当中心）。`stepForceGraph(dt)` 组合四类力：连线弹簧（目标距离 ≈146×scaleRef，每条边 0.82–1.24 倍微调）、多体斥力（`CHARGE·r₁²r₂²/d²`，仅 3.2 倍弹簧距离内生效）、弱中心引力 + 低频游走、边界回拉；积分后做 4 轮屏幕空间圆分离（拖动/悬停节点当临时锚点、只移动对方），4000 帧压力验证 0 越界、最小中心距 ≥1.12×半径和。创建时预跑 100 步，首帧就是整理好的网络。
- **交互与渲染**：`deskForceGraph.vue` 用一层透明 canvas 画连线（普通边 `rgba(190,212,255,0.34)`，hover 边白色高亮），DOM 节点球承载应用图标，径向渐变 + 内阴影模拟立体球。**拖拽只临时移动节点**：按住拖动时该节点是锚点，松手立即恢复受力、被其余节点挤回自然排布，不再有金色描边 / 角标或双击解锁；单击启动走共用 `launchApp`（单击延迟 220ms、双击时取消，避免重复启动）。拖动超过 5px 抑制点击，拖拽 / 悬停节点是临时物理锚点（不进响应式 data，class 与层叠由 rAF 直写，避免瞬跳）。**音乐律动只作用于连线**：`getMusicPulse().level` 驱动每条连线的驻波振幅（低频越强波纹越大、沿连线流动，两端固定在节点上），节点物理与尺寸不再随拍张开或胀缩。单 rAF 30fps、`document.hidden` 停绘、dpr≤1.5、ResizeObserver 重建、`beforeDestroy` 全量清理；外壳透明、不铺底色、不画边框。

## 常规设置与交互接口

「设置 → 常规」提供参数型配置，写入 `userData/json/sysConfig.json` 的 `settings` 字段；旧配置缺字段时会自动补默认值，升级不影响已有数据。

| 分组 | 项目 | 说明 |
|---|---|---|
| 界面 | 界面语言 | 简体中文 / English，切换后立即生效并写入本地设置（见「多语言」） |
| 应用 | 显示底部应用栏 | `dockVisible` 默认 `true`；关闭后隐藏底部 Dock，应用仍可在「设置 → 应用」里管理；轻体验模式始终隐藏 |
| 背景 | 自动切换 / 切换间隔 / 切换过渡 | 在「设置 → 背景」页配置；自动切换只对收藏进列表的背景生效，过渡动画对所有切换生效（见「背景自动切换与收藏」「背景切换过渡效果」） |
| 布局 | 布局 / 周期波动 | `deskLayout` 切换集成电路 / 3D 晶格（默认） / 球面蜂窝 / 等距方块 / 软体果冻 / 液态玻璃面板 / 时间重映射 / 同心玻璃 / 悬浮星球 / 邻里星球 / 齿轮传动 / 光影方块 / 飞行星球 / 引力网络；画框铺满全屏可用区、图标大小固定（旧 `circuitWidth`/`circuitHeight` 保留兼容但已无滑块）；周期波动开关与间隔（3–30 秒）仅在 3D 晶格出现（见「布局」） |
| 桌面环境效果 | 雨 / 雪 / 闪电 / 樱花 / 涟漪 / 放大镜 / 关闭 | `envEffect` 在任意壁纸上叠加轻量特效；涟漪与放大镜跟随鼠标，在「设置 → 常规 → 桌面环境效果」切换（顶栏入口已移除）（见「桌面环境效果」） |
| 播放与声音 | 壁纸音量 / 静音 / 暂停 | 同时作用于视频与网页壁纸；默认静音 |
| 交互 | 鼠标点击转发 | 轻体验下把左键按下 / 抬起注入网页壁纸 |
| 交互 | 性能档位 | 高流畅 / 均衡 / 省电，同时控制鼠标事件转发与 helper 轮询频率（见「性能与体积优化」） |
| 视觉效果 | 弹窗动效 | `dialogMotionEnabled` 默认 `true`：设置 / 确认弹窗与背景右键菜单在「弹性缩放、下方滑入、左侧滑入、3D 翻转、模糊聚焦、弹跳、粒子爆炸、彩虹飘带」8 种效果中随机切换，每次打开设置面板换一种、同一次会话内保持一致；关闭后瞬时出现，系统「减少动态效果」也会自动禁用（见下方说明） |
| 视觉效果 | 新开应用反馈 | `windowFeedbackEnabled` 默认 `true`：前台切换到其他应用时，在新窗口边缘画一圈 240ms 光晕（见下方说明） |
| 电源 | 电池供电时暂停 / 休眠唤醒后恢复 | 由 `powerMonitor` 的 `on-battery` / `on-ac` / `resume` 驱动 |
| 快捷键 | 启用快捷键总开关 | 关闭后释放所有全局热键 |

配置弹窗固定在视口高度 72%（`top: 8vh`），用 flex 把标题栏和内容区分开：`HomeView.vue` 里 `.el-dialog.setting-dialog` 是 `overflow:hidden` 的 flex 列，`.el-dialog__body` 用 `flex:1 + min-height:0 + border-box` 夹在面板内；`setting.vue` 里 `.setting` 占满 body，右侧 `.setting-main` 是唯一滚动容器（左侧菜单列固定），滚动条为常显细条。**不要再给 body 写 `height: calc(100% - 54px)`**：Element UI 的 body 是 content-box，默认上下 padding 会把它撑出面板约 60px，最后一组设置会画到面板外。

### 新开应用反馈（窗口入场光晕）

`wallpaper-helper/foreground-watcher.py` 用 ctypes 每 120ms 只读查询 `GetForegroundWindow`，用 `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)` 取目标窗口的**可见边框**，以 JSON 行协议回报主进程。`src/main/windowFeedback.js` 过滤本应用窗口与桌面/任务栏、按 HWND 做 1.2 秒去重后，在自己创建的透明置顶 `BrowserWindow` 里播放 240ms 的缩放描边光晕。

安全边界：**不调用 `SetWindowPos` / `SetLayeredWindowAttributes` 改动其他应用的窗口**，不抢焦点（`showInactive()` + `focusable:false`）、不拦截鼠标（`setIgnoreMouseEvents(true)`）、不进任务栏。因此不会与对方窗口的动画打架，也不会因对方进程卡住而拖慢本应用。系统「减少动态效果」开启时光晕缩到近乎瞬时。

watcher 随开关按需启停，关闭后子进程立即退出；仅在 Windows 上生效，找不到内置 Python 时静默降级（其余功能不受影响）。它只做只读查询，别把它和负责壁纸挂载的 `wallpaper-helper` 主进程混为一谈——两者是独立进程，轻/沉浸式体验下都可用。

### 弹窗动效（8 套随机）

`src/utils/appSettings.js` 的 `randomizeDialogMotion()` 在每次打开设置面板时抽一套，写到 `document.documentElement.dataset.dialogMotion`；`setting.vue` 的全局样式用 `html[data-dialog-motion=...]` 定义 `--ww-dialog-enter/leave/--ww-menu-from`，由统一规则 `animation: var(--ww-dialog-enter)` 消费，因此主弹窗、内部弹窗、`$confirm` 与右键菜单在同一轮里保持一致。避免连续两次抽到同一套；关闭开关（或系统「减少动态效果」）后全部瞬时出现。

其中两套花哨效果额外由 `src/components/dialogFx.vue` 渲染（挂在 `App.vue`）：
- **粒子爆炸**：110 个彩色粒子按视口半径向外喷射（带拖尾火花）+ 冲击环扩散 + 中心闪光，860ms；弹窗本体同步从 30% 缩放炸开。
- **彩虹飘带**：7 条 HSL 渐变正弦彩带横向扫过视口中部，940ms；弹窗本体带倾斜滑入。

canvas 固定全屏、`z-index:9999`、`pointer-events:none`，只在抽中这两套时显示，单 rAF 播放、播完 `clearRect` 并隐藏；`document.hidden`、resize 与组件销毁都会成对清理，不影响设置页交互，也不常驻定时器。

全局快捷键（系统托盘里也有对应菜单项）：

| 快捷键 | 功能 |
|---|---|
| `Ctrl+Alt+P` | 暂停 / 继续壁纸 |
| `Ctrl+Alt+N` | 切换下一张壁纸 |
| `Ctrl+Alt+M` | 壁纸静音切换 |
| `Ctrl+Alt+L` | 切换轻体验 / 沉浸式体验 |

### 网页壁纸可监听的自定义事件

轻体验下窗口对命中测试透明，DOM 原生鼠标事件收不到，由 helper 全局轮询转发。网页壁纸在自己的页面里监听：

| 事件 | detail | 说明 |
|---|---|---|
| `wallpapermousemove` | `{x, y}` | 光标在窗口内的局部坐标（按性能档位节流） |
| `wallpapermousedown` / `wallpapermouseup` | `{x, y, button:'left'}` | 左键按下 / 抬起边沿 |
| `wallpaperpause` / `wallpaperresume` | 无 | 壁纸被暂停 / 恢复 |
| `wallpaperweather` | `{weather, season}` | 天气与季度快照：webview 就绪时补发一次，之后随刷新与设置变更更新 |

```js
window.addEventListener('wallpapermousemove', e => { /* e.detail.x / e.detail.y */ })
window.addEventListener('wallpapermousedown', e => { /* 点击特效 */ })
window.addEventListener('wallpaperpause', () => { /* 停止动画 */ })
```

> 暂停状态是运行时状态，不写盘，重启后总是恢复播放；其余设置会持久化。

### 内置网页背景示例


另有两张 Canvas 2D 单文件网页壁纸，同样零外部依赖、注册在 `bgList` 并配好 320×180 缩略图：`public/lighthouse.html`（夜空 / 海面 / 旋转灯塔光束）与 `public/circuit-board.html`（参照 CodePen potassiumrich/aNQKrr「Circuit Board」重制：深色 PCB 走线 + 焊盘 + 中央芯片，逐条描边生长后转为持续电流脉冲，程序化自适应任意分辨率），分别是第一、第二张网页壁纸。两者都遵循上面的自定义事件契约；Circuit Board 在描边结束后把静态层烘焙到离屏 canvas，30fps 下只重绘脉冲与少量呼吸焊盘，长期挂桌面也不吃 CPU。

`public/html/particle-trails/particle-trails.html` 是第三张网页壁纸，参照 CodePen Jeremboo/ENVaMY「_ Particle Trails _」1:1 重制（灵感来自 inconvergent.net/shepherding-random-numbers）：深靛蓝 `#031927` 底，1000 个粒子从中心半径 50 的圆上出发，每帧注入 `[-1,1]` 随机力、超阈值后乘 `0.9` 阻尼，画布不清除而累积出丝状拖尾轨迹。壁纸化改造：30fps + dpr≤1.5、窗口隐藏 / 暂停停绘、点击重新播撒粒子，并加极淡轨迹淡出（`FADE_ALPHA=0.002`）避免原作永久累积在长期挂桌面时过曝成全白，同时修正了原作 `testBorder()` 传参导致的越界不回绕 bug。


`public/moon-river.html` 是第四张网页壁纸，视觉参照 [CodePen toshiya-marukubo/pen/PoZazJL](https://codepen.io/toshiya-marukubo/pen/PoZazJL)「#97 in 2020 / Moon River」：青绿到深紫的夜空渐变、画面上方发光月亮、水面中央由小圆点横向拉伸成的扇形光带、底部四分之一处不断上浮的白色微光。原作 `moonRiver.js` 逐帧 `clearRect` 后重画，这里改为单条 rAF 30fps + dpr≤1.5、按 `dt` 推进角度 / 上浮 / 生命值（帧率变化不影响速度），粒子数量随画框面积自适应（80–500），`wallpaperpause` / `visibilitychange` 停绘，`wallpapermousemove` 与原生 `mousemove` 做轻微月位 / 光带视差；天空渐变由 CSS 承担、canvas 只画发光体，完全自包含无外链。已注册为 `bgList` 的 `type:'html'` 项（`Moon River 月河`），缩略图 `public/moon-river-thumb.png`（320×180）。

`public/traveler.html` 是第五张网页壁纸，1:1 参照 [CodePen jjperezaguinaga/pen/DZxRmb](https://codepen.io/jjperezaguinaga/pen/DZxRmb)「Become a Traveler Today · SVG Animation」：米白径向渐变底、中心彩色同心圆环徽章与 `BECOME A TRAVELER TODAY` 字样，环绕比萨斜塔 / 大本钟 / 金门大桥 / 悉尼歌剧院 / 泰姬陵 / 风车 / 热气球等世界地标，两架飞机沿弧线绕圈飞行、云朵上下浮动、风车旋转、内圈逐层反向转。原作是 Adobe Illustrator 导出的 400×400 SVG + 纯 CSS `@keyframes`（无 JS 逻辑），这里保留完整矢量图形、去掉 Google Fonts 外链改用系统窄体字，动画改为单条 rAF 30fps + `dt` 驱动逐组写 SVG `transform`（原作周期：飞机 60s / 地标 240s / 地球 360s / 内圈 12–24s / 云 3s / 风车 2s），`wallpaperpause` / `visibilitychange` 停绘、`wallpaperresume` 续跑，`wallpapermousemove` 做轻微视差；完全自包含零外链。已注册为 `bgList` 的 `type:'html'` 项（`Become a Traveler 环游世界`），缩略图 `public/traveler-thumb.png`（320×180）。

`public/spinning-city.html` 是第六张网页壁纸，参照 [CodePen magalhaespaulo/pen/OyQeQv](https://codepen.io/magalhaespaulo/pen/OyQeQv)「SVG Animation with Scale, Rotation and Draggable」：米色 `#E6E3D3` 底、800×800 扁平矢量「环形城市」插画——中心棕色路面 + 橙 / 青同心圆轨道静止，外围 21 组青绿 / 橙色 / 金色建筑绕中心每 30s 反转一圈，另有钟表（1s/圈）、两架飞机（18s / 14s）、两个热气球（30s / 26s）与云朵（40s 往复）。原作用 GSAP `TimelineLite` + `Draggable`（入场弹性展开 / 错峰弹出，之后可拖拽旋转整个画面），这里去掉 GSAP 依赖与作者署名，改为单条 rAF 30fps + `dt` 驱动：开场约 2s 先整幅旋转 -26°→0 + 缩放 0.78→1 + 淡入，再轨道弹性展开、建筑错峰弹出、天空元素依次入场；常驻旋转中**飞机 / 热气球只在圆环上半圈（185°~355°）来回巡游**（两架飞机统一顺时针**完整环绕**圆环，半径 350 高于建筑最外沿 ~330，机头始终朝切线方向；热气球仍在半径 348~358 的上半弧 yoyo 往返，整体再轻微上抬），云朵仍绕圆环中心 40s 往复；城市反转与钟表快转按原作 `transformOrigin` 复刻。飞行物单独放在 `#city` 之后的 `#flyers` 图层（云留在 `#sky`），不会被建筑盖住。**棕色轨道环上按下拖动可旋转整幅画面**（`pointerdown/move/up` + `setPointerCapture`，角度差绕圆环中心、松手带惯性衰减，只响应半径 190~245 的环带，不拦截中间空白），鼠标跟随另有轻微视差（平移 ±10px / 旋转 ±1.2°）。只写 SVG `transform` 属性、**不叠加 CSS `transform-origin`**（否则中心被推偏）。`wallpaperpause` / `visibilitychange` 停绘、`wallpaperresume` 续跑；`?skip=1` 跳过开场、`?t=N` 直接定位到第 N 秒（供缩略图与验证使用）。完全自包含零外链。已注册为 `bgList` 的 `type:'html'` 项（`Spinning City 旋转城市`），缩略图 `public/spinning-city-thumb.png`（320×180）。

`public/globe-tour.html` 是第七张网页壁纸，参照 [CodePen chrislaskey/pen/jqabBQ](https://codepen.io/chrislaskey/pen/jqabBQ)「Transparent 3D World Map in D3.js with SVG」：米白渐变底上的立体地球仪，背面国家浅灰、正面国家深灰、经纬网若隐若现，依次沿大圆旋转到每个国家并把当前国家标红。原作依赖 D3 + TopoJSON 且从 S3 拉取 `world-110m.json`，这里把 **176 个国家和地区**（原始地图数据 177 个；台湾是中国领土的一部分，其边界已并入中国、不单独列出；首版过滤条件误把首环点数少的国家整国丢弃，漏掉了美国、印度尼西亚、丹麦、塞浦路斯、巴勒斯坦等 18 个，已修正后全部补回，美国排在第 2 位约 1.5s 就会转到）边界解码 / 降精度后**内嵌进单文件**，用自写的球面正交投影（`clon/clat` 球心 + 3D 向量 slerp 大圆插值 + 地平线 `z=0` 二分裁剪）替代 D3 的 `geoOrthographic` / `geoPath`，完全自包含零外链。每国停留 0.25s、旋转 1.25s，单条 rAF 30fps + `dt` 推进，**按住地球拖动可手动旋转**（左右改经度、上下改纬度并限幅 ±80°，实时高亮离球心最近的国家，暂停自动巡游 6s 后从当前视角继续）；`wallpaperpause` / `visibilitychange` 停绘、`wallpaperresume` 续跑，`wallpapermousemove` 做轻微视差（拖拽时停用）；`?t=N` 用固定步长跑一遍状态机直接定位到第 N 秒，`?lon=&lat=` 可指定球心（缩略图与验证用）。已注册为 `bgList` 的 `type:'html'` 项（`Globe Tour 透明地球仪`），缩略图 `public/globe-tour-thumb.png`（320×180）。

`public/neural-net.html` 是第八张网页壁纸，参照 [CodePen leimapapa/pen/WNQvLMq](https://codepen.io/leimapapa/pen/WNQvLMq)「Neural Network Visualization (animated SVG)」：深黑底上一个由 **305 条神经元描边路径 + 79 个胞体节点 + 46 段轴突 + 10 个带旋转矩阵的细胞核**组成的「脑形电路图」，描边用 `stroke-dasharray` 从全长收缩到 0 实现「生长」，节点 / 细胞核做透明度呼吸，轴突段明暗交替。**配色沿用原作的昼夜互补色机制**：`setColors()` 按当前小时取一组基色，再用 `complimentary(x)=255-|x-127.5|`、`complimentary2(x)=255-|x-63.75|`、`complimentary3(x)=255-|x-191.25|` 三个逐通道反相函数，派生「路径 / 节点 / 细胞核」三档线色——逐通道反相会把基色的色相翻到补色方向，因此**夜间基色偏冷蓝紫 → 线色互补成品红 + 黄绿，白天基色偏暖橙褐 → 线色互补成绿 + 天蓝 + 暖橙**，两态冷暖对立。昼夜因子 7:00~17:00 为满值白天、两端各用 2 小时余弦过渡；因桌面图标文字是白色，**背景始终压暗到 3%~6% 明度**（不照搬原作的白底），只让线色与底色的互补关系原样还原。基色另有 140 秒周期的小幅摆动，避免长时间静止。artwork 路径数据内嵌进单文件（约 86KB，零外链）。背景另加一层 canvas 信号场：节点按抖动网格分簇、每节点连 4 个最近邻形成细密网状星云，**中心区域自动淡出**不与主体争夺注意力，沿线有跑动的信号光点（预渲染精灵图，随配色重建）。单条 rAF 30fps + `dt` 驱动，440 个 SVG 元素**只在计算值变化时才写样式**；`wallpaperpause` / `visibilitychange` 停绘、`wallpaperresume` 续跑，`wallpapermousemove` 与原生 `mousemove` 做轻微视差；`?t=N` 直接定位到第 N 秒、`?hour=N` 强制指定小时（供缩略图与昼夜验证使用）。已注册为 `bgList` 的 `type:'html'` 项（`Neural Network 神经网络`），缩略图 `public/neural-net-thumb.png`（320×180）。

`public/debut-mandala.html` 是第九张网页壁纸，参照 [CodePen taiwei426/pen/EVqMaX](https://codepen.io/taiwei426/pen/EVqMaX)「Animated SVG - Dribbble Debut」：深蓝紫 45° 斜向渐变底上，一个由**城市地标剪影**（摩天楼、塔吊、棕榈树、纪念碑、桥梁、缆车、云朵等）层层环绕而成的粉红曼陀罗——原作把建筑拆成 4 个图层，中心是洋红实心圆盘 + 描边环 + 虚线点阵环，`Layer_2` 浅粉 `#EE9EB2` 逆时针 50s、`Layer_3` 玫红 `#EC5F8B` 顺时针 40s、`Layer_4` 洋红 `#D2386A` 逆时针 20s，三层反向旋转产生视差层次，`Layer_1` 中心盘静止。**按要求删除了全部文字**（原作中心的标题和外圈环形文字），只保留图形；SVG 图形内嵌进单文件（约 129KB，零外链），去掉 jQuery 与「click to stop」按钮。壁纸化改造：单条 rAF 30fps + `dt` 驱动三层匀速旋转（方向与周期沿用原作），曼陀罗随视口尺寸放大居中（`max(高×1.06, 宽×0.62)`），渐变底铺满全屏；`wallpaperpause` / `visibilitychange` 停绘、`wallpaperresume` 续跑，`wallpapermousemove` 与原生 `mousemove` 做轻微视差；`?t=N` 直接定位到第 N 秒（供缩略图与验证使用）。已注册为 `bgList` 的 `type:'html'` 项（`Debut Mandala 城市曼陀罗`），缩略图 `public/debut-mandala-thumb.png`（320×180）。

`public/dandelion.html` 是第十张网页壁纸，参照 [CodePen · Dandelion](https://codepen.io/editor/cliffpyles/pen/01a21e9d-6378-701a-94e8-4b1d03220c34)（Cliff Pyles，MIT 授权）：金色夕照与虚化草地上，一朵每颗种子颜色都不同的蒲公英，只随微风轻轻摇曳，种子不脱落。原作是 20 个 Three.js / TSL 模块组成的 CodePen Project；这里用 esbuild 把原作模块连同 `three@0.187.0` 打成单文件 `public/dandelion/bundle.js`（857KB，运行时零外链），样式放 `public/dandelion/style.css`，MIT 授权与改造说明见 `public/dandelion/LICENSE.txt`。壁纸化改造：移除麦克风采样、手势拖拽、吹气/复生按钮与说明文字，并去掉自动吹气与复生定时器，蒲公英始终完整（仅保留原作的茎秆摆动与风场抖动）；渲染限 30fps、DPR≤1.5、每颗种子 96 根绒毛，`document.hidden` 时停 `setAnimationLoop`。已注册为 `bgList` 的 `type:'html'` 项（`Dandelion 蒲公英`），缩略图 `public/dandelion-thumb.png`（320×180）。

`public/rain-window.html` 是第十一张网页壁纸，视觉参考 [Shadertoy · Realistic rain shader](https://www.shadertoy.com/view/7XtSD7)（anAccount，CC-BY-NC-SA-4.0）：深蓝紫夜空下的城市天际线，窗口灯光虚化成暖黄 / 冷白 / 红 / 青的散景圆斑，湿路面把灯光拉成倒影，雨丝斜落，玻璃上密布大小水珠并折射出背后的灯光。原作授权含 NC 条款且单像素要多次采样整个场景，**这里是独立实现、没有复制原作代码**：WebGL2 单文件（零外链），自建球冠水珠高度场 + 法线梯度、斯涅尔折射与菲涅尔边缘、简化色散、两层疏朗散景 / 三层天际线 / 双车道车灯 / 湿路面镜像 / 两层运动模糊雨丝（散景按层递减命中率并收小半径，避免光点过密盖过水珠）；水珠内只做一次场景采样，红蓝通道用法线倾角做廉价色边近似。壁纸化改造：去掉交互与参数面板，固定雨量 0.65 / 雾度 0.45，鼠标移动只做轻微视差；单条 rAF 限 30fps，内部降采样到 0.85 倍且宽度上限 1400px（背景本身虚化，肉眼无差），`document.hidden` 与 `wallpaperpause` 停绘、`wallpaperresume` 恢复，`wallpapermousemove` 与原生 `mousemove` 双通道。已注册为 `bgList` 的 `type:'html'` 项（`Rain Window 雨夜窗景`），缩略图 `public/rain-window-thumb.png`（320×180）。

`public/orbital-earth.html` 是第十二张网页壁纸，视觉参考 [Shadertoy · OrbitalFlight](https://www.shadertoy.com/view/s3yXzw)（Patrice Terrier，CC-BY-NC-SA-4.0）：从近地轨道俯瞰地球的弧形边缘，左侧日出把大气层染成暖橙到冷蓝的渐变，右侧夜面亮起城市灯火与局部极光，上方星空偶有流星。原作授权含 NC 条款且用 72 步云塔 raymarch + 56 步极光 raymarch（壁纸常驻跑不动），**这里是独立实现、没有复制原作代码**：WebGL2 单文件（零外链），球面求交 + 程序化噪声，海陆 / 层云 / 积云用笛卡尔投影 `(n.x, n.z)` 采样（避免地平线附近的球面角度压缩把噪声拉成竖纹），城市灯 / 极光 / 星空 / 流星共用像素自适应的稀疏点光。壁纸化：去掉音乐脉冲与全部交互，鼠标只做轻微视差；单条 rAF 限 30fps，内部降采样到 0.85 倍且宽度上限 1400px，`document.hidden` 与 `wallpaperpause` 停绘、`wallpaperresume` 恢复，`wallpapermousemove` 与原生 `mousemove` 双通道。已注册为 `bgList` 的 `type:'html'` 项（`Orbital Earth 轨道地球`），缩略图 `public/orbital-earth-thumb.png`（320×180）。



`public/fire-line.html` 是第十三张网页壁纸，按用户提供的参考图实现：纯黑画面中央一堆**中间高、两侧低**的山丘形火焰，中央火柱最高、向两侧逐级矮下去直至熄灭，最下沿是炽白高光，向上碎成参差细火舌、舌间留暗隔，中央一根灰色烟柱从火焰上部升起、在顶部散开，火星稀疏上飘，整体带暗角。**独立实现**：WebGL2 单文件（零外链）；用「圆顶包络 `dome = pow(1 - smoothstep(0.04,0.62,|x|), 1.55)` 乘到火焰高度场上（再乘一层低频噪声让左右不完全对称）+ 沿 x 的三层噪声（含高频锯齿决定顶边参差）+ 纵向拉伸的高频丝缕噪声（横向频率高、纵向频率低 → 细长火舌）+ 上升滚动的湍流」构成火体，上半段再乘一层脱离噪声让小火团飘散；底边炽白高光与中央 `exp(-距离)` 热区都乘同一个 `dome`，所以亮带和热区自然收在火堆范围内；烟用 3 层 fbm 加同频噪声挖出内部暗丝，靠近火焰处偏暖、高处冷灰；火星为两层不同尺度的网格 + 随机相位。最后 `1-exp(-col*1.30)` 指数曝光 + 暗角。壁纸化：鼠标只做极弱的横向扰动，单条 rAF 限 30fps，内部降采样到 0.85 倍且宽度上限 1400px，`document.hidden` 与 `wallpaperpause` 停绘、`wallpaperresume` 恢复，`wallpapermousemove` 与原生 `mousemove` 双通道。已注册为 `bgList` 的 `type:'html'` 项（`Fire Line 火线`），缩略图 `public/fire-line-thumb.png`（320×180）。

`public/glowing-marbles.html` 是第十四张网页壁纸，视觉参考 [CodePen · Glowing Marbles](https://codepen.io/krautgti/pen/vYReorP)（@krautgti）：纯黑背景上密排的深灰环形管阵列，3 颗粉色光球对准各自环的中心孔、从洞里升起又落回，用点光把附近环的内壁与顶面染成粉紫，长焦俯视让阵列向远处压缩。原作用 Three.js + GSAP 生成 10×10 的 ExtrudeGeometry 环阵并逐帧渲染，依赖外链脚本；**这里是独立实现、没有复制原作代码**：WebGL2 单 pass raymarching（零外链），用 domain repetition 把空间折进单个 cell、以「圆角矩形截面的旋转体 SDF」解析出整片环阵，光球与环做 SDF union 并按材质 ID 区分自发光球与受光环；球心对齐环心（cell 间距 12.6），行程压到 `y=-6→4`，球半径 2 小于洞半径 4，因此沉下时整颗没入洞中只透出粉色光，升起时球底刚贴环顶面、下半部被环的前沿遮住；每颗球还溅起 14 颗液滴（SDF union，材质 ID 3 单独着色成带高光的水珠）：跟着球的上升相位走抛物线从洞口向外飞、各滴相位错开高低不一，球沉回洞里时一同消失，只在球附近局部求交以省开销；相机照搬原作 (150,200,400) / FOV 6° 的长焦俯视。光照复刻原作参数关系：极弱环境光（0.03）+ 上方聚光软阴影 + 3 颗 `0xf82c91` 点光（decay 1、距离 cutoff 随动画从 6 放大到 18），再叠 AO 压暗环缝，`pow(1/2.2)` 输出。壁纸化：鼠标只做极弱的相机视差，单条 rAF 限 30fps，内部降采样到 0.85 倍且宽度上限 1400px，`document.hidden` 与 `wallpaperpause` 停绘、`wallpaperresume` 恢复，`wallpapermousemove` 与原生 `mousemove` 双通道。已注册为 `bgList` 的 `type:'html'` 项（`Glowing Marbles 发光弹珠`），`public/seasons-clock.html` 是第十五张网页壁纸，视觉参照 [CodePen · Seasons](https://codepen.io/Ayush-gggg/pen/OJrKMpB)（Ayush Bhagat）：一枚居中的金属仪表盘——上半是圆角窗口里的雪山湖泊插画，下半是白色刻度盘、六个天气图标、电源键与一块温度屏。原作靠 CSS/SVG 切换六种场景（晴 / 落日 / 夜晚 / 多云 / 雨雷 / 雪），本壁纸的改造：**①零外链**——去掉 Google / CDN 字体（温度屏改用本机 Bahnschrift / Consolas 等宽字体），全屏 `feTurbulence` 噪点改成 200×200 可平铺的 data-URI 噪点贴图（避免按视口尺寸反复栅格化），页面不发起任何请求；**②默认场景按「当前天气 + 当前时刻」自动选**——雪 / 雨夹雪 → 雪景，雨 / 毛毛雨 / 阵雨 / 冻雨 → 雨景，阴 / 雾 → 多云，雷暴 / 冰雹 → 雨景并保留放电动画（普通降雨挂 `.no-strike`，只下雨不打雷）；晴 / 局部多云 / 未知天气再按月份估算的日出日落时刻切换 白天（太阳）/ 落日（日落后一小时内）/ 夜晚（月亮星空），每 10 分钟复核一次，跨过阈值自动换景；**③屏幕上的温度是真实气温**——宿主 `wallpaperweather` 事件把 `temperature`（摄氏度）推过来，温度屏用 1.6s 缓动滚到新数值，默认 `°C`，`°F` 按钮可切换；天气关闭 / 离线时只按时间选景、温度显示 `--°C`；**④上电与暂停**——加载后自动 `power-on`（点亮屏幕 + 扫光），表盘可点击循环换景（真机上鼠标事件到不了壁纸，只保留直接点击兜底，不接宿主的 `wallpapermousedown` 转发以免桌面任意点击误触），`wallpaperpause` 时整机 `animation-play-state: paused`；设备直径取 `min(960px, 92vw, 88vh)`。已注册为 `bgList` 的 `type:'html'` 项（`Seasons Clock 季节天气钟`），缩略图 `public/seasons-clock-thumb.png`（320×180）。

`public/weather-crystal.html` 是第十六张网页壁纸，原创设计（天气联动契约沿用 seasons-clock）：画面中央一枚玻璃水晶球放在金属托环上，球里是一个跟着真实天气走的微缩世界——天空、日月、云层、远山、雪地、针叶树，外加球内的雪片 / 雨丝 / 雷雨闪电。**①场景映射**：雪 / 雨夹雪 → 雪景（雪岭、树梢落雪、飘雪），雨 / 毛毛雨 / 阵雨 → 雨景，雷暴 / 冰雹 → 雷雨（更暗的天空 + 随机闪电，1.4~4.2 秒一次的闪白衰减），阴 / 雾 → 多云（日月被云遮住，只留天光），晴 / 局部多云再按月份估算的日出日落切 白天（暖阳）/ 落日（低垂的橙金太阳）/ 夜晚（月亮 + 星空），每分钟复核一次，跨过阈值自动换景；**②真实温度**：宿主 `wallpaperweather` 推来的摄氏度用 1.1s 缓动滚到球下的铭牌上，默认 `°C`、点球体切 `°F`，并显示天气文案与城市、当分钟的时刻；天气关闭 / 离线时只按时间选景、温度显示 `--`；**③质感**：球内用 Canvas 2D 画（山脊由「均匀铺开的三角峰 + 缓坡基线」生成，雪景在山脊描一层白线当积雪、树梢单独点雪），球外用 CSS 叠主高光、边缘折射亮环、底部接触光，托环用 SVG 渐变描边并压在球体后半圈，球体嵌在环里；背景是随场景变色的深色渐变 + 球后晕光 + 平铺噪点（data-URI，不用全屏 `feTurbulence`）；**④性能与规范**：单条 rAF 限 30fps、dpr ≤ 1.5、`document.hidden` / `wallpaperpause` 停绘并加 `is-paused` 暂停 CSS 动画，`resize` 重算球径（`min(54.5vh, 40vw, 720px)`）与地形；鼠标视差走 `wallpapermousemove`（只做 ±11px 的山体位移，不做点击命中）；⑤页面零外链，`?demo=day|sunset|night|cloudy|rain|snow|storm&t=21&k=clear` 只用于截图 / 预览，不影响真实联动。已注册为 `bgList` 的 `type:'html'` 项（`Weather Crystal 天气水晶球`），缩略图 `public/weather-crystal-thumb.png`（320×180）。

`public/bongo-cat.html` 是第十七张网页壁纸，参照 carolineartz 的 CodePen「Bongo Cat Codes #2 - Jamming」重制（Bongo Cat 形象原作者 @StrayRogue / @DitzyFlama）。原作是 Pug + SCSS + TypeScript 三件套，依赖 GSAP、DrawSVGPlugin（CodePen 会员插件）与 lodash；本壁纸把 Pug 编译成静态 SVG（153 个图元：56 path / 40 line / 17 polygon / 6 polyline）、SCSS 展开为扁平 CSS，并**用 CSS keyframes + 少量 JS 等价重写三组动画**，因此零外链、零第三方库，霓虹描边风格与配色（`--bg` / `--green` / `--pink` / `--blue` / `--orange` / `--cyan`）与原作一致。**①爪子敲击**：`.paw-left .up` + `.paw-right .down` 同相、另两只反相，0.25s 的 `steps(1)` 闪烁（对应原作 0.4s 周期 × `timeScale(1.6)`）；**②终端代码描边**：26 条 `line` 各自用 `getTotalLength()` 设 `stroke-dasharray`，错开 0.1s 依次从 0 画满，2.6s 一轮循环（替代 DrawSVG 的 `drawSVG:"0%"` + `stagger`）；**③音符飘散**：原型 8 个 `.note` 各克隆两份得 24 个，洗牌后按 5s/24 均匀铺开 `animation-delay`，每轮 `animationiteration` 重随机描边色（8 色池）、旋转（±50° 起手、再 ±20~30°）、横向 ±40~60、纵向上飘 200~220（SVG 用户单位），40% 处淡出、其余时间隐形，复刻原作「随机起飞 + 上飘消失」。**④桌面适配**：原作是 80vw×80vh 的海报构图，直接搬会撞上桌面图标区，因此缩到 `min(37vh×2.207, 92vw)` × 37vh 并留 8vh 下边距，落在图标网格下方的空白带；`overflow:visible` 保留音符飞出取景框的效果。**⑤暂停**：只跟随宿主派的 `wallpaperpause` / `wallpaperresume` 切 `.is-paused` 暂停 CSS 动画——桌面层 webview 的 `document.hidden` 会因窗口被其他窗口遮挡而误报 `true`，若据此停绘壁纸会永久静止（页面真正隐藏时浏览器本来就会节流 CSS 动画）。`?thumb=1` 把主体放大到 94vw×92vh，用于生成 320×180 缩略图。已注册为 `bgList` 的 `type:'html'` 项（`Bongo Cat 敲代码的猫`），缩略图 `public/bongo-cat-thumb.png`。

`public/city-illustration.html` 是第十八张网页壁纸，参照 lisilinhart 的 CodePen「City Illustration」重制。原作是 React 15 + GSAP + jQuery.parallax：一整幅 SVG 线条城市（`viewBox 0 0 1031.41 441.18`，94 个图元 / 8 个可填色分组 / 4 个带 `data-depth` 的视差层），点击建筑会把 `.bg-fill` 填色。本壁纸把 JSX 转成静态 SVG（`className`→`class`、驼峰属性转 kebab、剥掉 `ref` / `onClick`），**React / jQuery / GSAP 三件套全部去掉**，零外链、零第三方库。**①昼夜改版**：原作是浅灰底 + 深色线稿，桌面图标是彩色 + 白字标签，浅底会让标签读不出来，因此默认做成黄昏夜景（深蓝紫渐变 + 地平线暖光），线稿统一用 CSS 覆盖 presentation attribute 换成暖白（`rgba(228,233,246,.56)`），`?demo=day` 可切回原作的浅底深线；`?demo=night` 更暗、`?demo=dusk` 为默认。**②三组动画**：摩天轮 `.wheel-rotor` 绕轮毂中心（视图坐标 `968.91, 327.15`，`transform-box:view-box`）96s 匀速旋转，对应原作 GSAP 的 100s 线性无限旋转；热气球子元素 13s 上下浮动；星点按索引错开相位闪烁。**③建筑灯火**：原作靠点击触发填色，桌面层所有点击是全局的、做坐标命中会误触，因此改成 0.65~1.9s 随机间隔点亮 1~2 栋、保持 2.8~5.4s 后熄灭的循环，`transition:opacity 900ms` 淡入淡出并带 `drop-shadow` 暖光。**④视差**：`wallpapermousemove`（+ 原生 `mousemove`）把光标位置换算成全局 CSS 变量 `--px/--py`（±13~26px），各层按 `data-depth`（0.05/0.08/0.3/0.5）取不同位移，由 `.layer` 的 `transition:transform 460ms` 平滑——**这里没有 rAF**：桌面层 webview 的 `document.hidden` 常为真，帧循环会被停掉，纯事件 + CSS 过渡才可靠。**⑤构图**：城市带高 `min(54vh, 41vw)`、居中、下边距 5vh，建筑位于 57%~81% 屏高，正好落在桌面图标区（约 37%~50%）下方的空白带；插画自带的地平线在两端有圆头线端，故隐藏 `#floor` 改用贯穿整屏的 `.ground-line`。暂停只跟随 `wallpaperpause` / `wallpaperresume` 切 `is-paused` 暂停 CSS 动画。`?thumb=1` 把城市带放大到 74vh 用于生成 320×180 缩略图。已注册为 `bgList` 的 `type:'html'` 项（`City Illustration 线条城市`），缩略图 `public/city-illustration-thumb.png`。

`public/love-heart.html` 是第十九张网页壁纸，参照 pehaa 的 CodePen「With Love」重制，**也是第一张随音乐律动的网页壁纸**。原作是 Three.js + GSAP（走 esm.sh），自带 `ukulele.mp3`、远程 heart.png / heart.glb / 3.png，点击音符按钮后由曲子的频谱驱动镜头环绕。本壁纸把「音源」换成应用内播放器，其余视觉结构照搬。**①零外链**：three 0.135 → 本地 0.170，由 esbuild 打成 IIFE（`public/love-heart/bundle.js`，560KB）；GLB 是 Poly Pizza 的 Poly Heart（Quaternius，CC0，13KB）以 base64 内嵌，避开自定义协议下的 fetch 限制；心雨贴图与 matcap 全部用 Canvas 程序生成（心形贝塞尔路径 + 球面径向渐变），不再引用 pen 的远程贴图；源码在 `scripts/wallpaper-src/love-heart.js`，构建命令 `node scripts/build-love-heart.js`。**②音乐通道**：新增宿主 → 壁纸的 `wallpapermusic` 事件（`detail = {level, bass, beat, playing}`，全部 0~1），由 `wallpaper.vue` 订阅 `musicPulse` 单例后节流 90ms（约 11fps）注入 webview——静息时数值不变就不重复注入，避免长期空转 `executeJavaScript`；`musicPulse` 因此补了订阅/退订与 `beat` 字段，`mPlay` 的 30fps 循环里用低频**上升沿**生成击拍包络（`level` 在响曲里长期贴 1，只有击拍还能看出鼓点）。**③律动映射**：粒子推进速度 ×(1+2.2·level)、心粒子尺寸随 level 与 beat 涨、中央立体心随 beat 胀 22% 且转得更快、镜头环绕与推拉随 level 加快并在鼓点上再前压一点；停乐后全部回落到静息慢漂（原作静息态）。**④构图**：心形粒子带 `CAM_Z=5.4` + 主体下移 `STAGE_Y=-0.5`，让桌面图标正好落在心形空腔里；中央立体心单独下移到 `MODEL_Y=-0.85`，避开 37%~54% 屏高的图标簇。**⑤性能**：单 rAF 限 30fps、dpr ≤ 1.5、只用 `wallpaperpause/resume` 停绘（桌面层 webview 的 `document.hidden` 不可靠）；`?debug=1` 挂出 `window.__loveWorld` 便于核验。已注册为 `bgList` 的 `type:'html'` 项（`With Love 心之律动`），缩略图 `public/love-heart-thumb.png`（320×180）。



`public/pylon-terrain.html` 是第二十张网页壁纸，也是第二张音乐律动壁纸，参照 [CodePen · shubniggurath / YPGerem](https://codepen.io/shubniggurath/pen/YPGerem)「Pylon Terrain」重制。原作用 three.js WebGPU + TSL：`30×30` 的圆形柱阵，GPU compute 按 3D simplex noise 算每根柱子的高度与余弦调色板颜色，再叠 GTAO、bloom、雾和方向光。本壁纸**独立实现、没有复制原作代码**，改成 **WebGL2 单文件（零外链、零第三方库）**：`30×30` 圆形盘内约 700 根圆柱用一次 `drawElementsInstanced` 画完；柱子的高度与颜色由 CPU 侧的确定性 value-noise/fbm 预生成并存进实例缓冲，shader 只做高度缩放、光照、边缘光和距离雾；地面用一张三角带，雾色与背景统一为 `#07080e`。**①静息态**：柱阵缓慢起伏（时间只推进波纹相位），暗场 + 冷青边缘光 + 暖棕顶帽，保留原作的"夜色音柱地形"观感。**②律动映射**：沿用 `wallpapermusic{level,bass,beat,playing}`——`level` 把柱高放大到 1.58 倍并让相机前压、`bass` 让柱半径微胀并增强青色 Rim Light 与地面中心辉光、`beat` 驱动一圈沿半径传播的 sine 冲击波（柱高瞬时起伏）与击拍闪光，相机在鼓点上做轻微抖动；停播后全部回落到静息高度。**③性能**：单条 rAF 限 30fps、dpr ≤ 1.5、`wallpaperpause` / `wallpaperresume` 与 `document.hidden` 停绘；图标/柱体大小不随窗口放大，只改相机与画布分辨率。`?thumb=1` 用更近的相机出 320×180 缩略图、`?demo=1` 循环模拟律动、`?debug=1` 挂 `window.__pylon.setMusic()`。已注册为 `bgList` 的 `type:'html'` 项（`Pylon Terrain 音律柱阵`），缩略图 `public/pylon-terrain-thumb.png`（320×180）。

`public/holiday-lights.html` 是第二十一张网页壁纸，参照 [CodePen · Holiday Lights](https://codepen.io/shubniggurath/pen/01a251be-dca1-7b6a-96b4-388e251cd587)（Liam Egan）重制。原作是 CodePen Projects 多文件结构（`wtc-gl` + GLSL compute 粒子层）：暮紫 → 藕粉 → 暖橙的竖向渐变夜空，460 颗带色差边缘与镜头灰尘质感的散景圆盘从底部升起，256 颗带四芒星光的星点闪烁，鼠标视差把两层拉开。**独立实现、没有复制原作代码**：改成 **WebGL2 单文件（零外链、零第三方库）**，CPU 更新粒子状态并打包成 10 float/instance 的实例缓冲（位置 / 生命 / 随机种子），一个共用 program 用 `uType` 切 bokeh 与 sparkle 两套顶点/片元分支，一次全屏三角形画渐变、两次 `drawArraysInstanced` 画粒子，加法混合。保留了原作的核心参数：调色板 `#3a2e55/#86697f/#e3b58c`、光斑尺寸 `0.022~0.07` 短边比例、焦深 `0.44 ± 0.16` 游走、边缘软度、色差环、暖冷光斑按高度混合、星点 `0.5~2px` 核心 + 四芒星与斜向短芒。音乐是额外加成：沿用 `wallpapermusic{level,bass,beat,playing}`——`level` 提速上升并提亮暖光、`bass` 放大光斑并加深底部辉光、`beat` 给一次上涌、放大光斑与星点并临时提高四芒星概率；静息/停播时回到原作的常态缓升。鼠标走 `wallpapermousemove` + 原生 `pointermove` 双通道，按深度做视差；单 rAF 30fps、dpr ≤ 1.5，`wallpaperpause/resume` 与页面隐藏停绘。`?thumb=1` 关闭视差出 320×180 缩略图、`?demo=1` 模拟律动、`?debug=1` 挂 `window.__holiday.setMusic()`。已注册为 `bgList` 的 `type:'html'` 项（`Holiday Lights 节日光斑`），缩略图 `public/holiday-lights-thumb.png`（320×180）。

`public/watching-wall.html` 是第二十二张网页壁纸，参照 [CodePen · The Watching Wall](https://codepen.io/editor/Maseone/pen/01a2030d-1c3d-7e52-b9f3-72616213c0c5)（Paul / Maseone）重制。原作是 CodePen Projects 三文件结构（`index.html` / `style.css` / `script.js`），画面是一整面红色肉壁，上面密密麻麻嵌着蓝虹膜的眼睛，虹膜会跟着指针转；点击后按距点击点的距离依次眨眼、换虹膜颜色、放大瞳孔。原作依赖 `@reactivecss/core`（`state()` / `mouse()` / `set()` / `when()` 等扩展语法）、一张远程 `pattern-v7.webp` 底图和 Google 字体。**独立实现、没有复制原作代码或贴图**：改成 **单文件 Canvas 2D（零外链、零第三方库）**，用抖动网格 + 空隙补小眼程序化生成整面眼睛，分层绘制：

- **静态层**（离屏只画一次）：红底 `#c8141b` + 随机暗斑 + 58 条宽肉条 + 每只眼的眼眶（椭圆径向眼窝阴影 → 上睑一道中间深两端收的折痕 + 浅色睑阜高光 → 下方一道极浅的痕 → 眼角 2~3 条碎褶）+ 杏仁形眼白（米色 `#ecd4bd`、上缘阴影、血丝、外圈眼窝压暗、投影）。眼眶刻意不画成同心环或放射肉须，避免"套一圈管子"的观感。
- **动态层**（每帧重绘）：6 套调色板预渲染成 192px 虹膜 sprite（径向渐变 + 88 条放射纹理 + 外环），按眼绘制虹膜（半径 0.86r，几乎填满开口、只在眼角留米色窄条）、随 `bass/beat` 缩放的瞳孔、奶油高光；上睑重线（中间厚、两端收进眼角）+ 11 根锥形睫毛（分段递减线宽、根部压在睑缘、越靠眼角越外倒、梢部朝外翻）；眨眼时用背景同色肉壁压下盖住眼白，只留一条下缘黑线，睫毛跟着下沉并淡出。
- **交互**：`wallpapermousemove` + 原生 `mousemove` 双通道，每只眼按方向偏移虹膜（垂直方向收窄，避免顶出眼白）；点击（`wallpapermousedown` / `pointerdown`）触发按距离 / 1.7px·ms⁻¹ 延迟的波浪眨眼，并让虹膜颜色按同样延迟从点击点向外扩散，6 套颜色循环（蓝 / 绿 / 琥珀 / 紫 / 红 / 乳白）。
- **音乐加成**：沿用 `wallpapermusic{level,bass,beat,playing}`——`bass` 放大瞳孔、`beat` 给一次虹膜提亮脉冲，静息时回到常态；不额外触发眨眼，避免和点击动画打架。
- **性能**：双 canvas 分层，静态层只在 resize 时重建；单 rAF 限 30fps、dpr ≤ 1.5；鼠标偏移收敛、眨眼与颜色扩散结束后停绘，`wallpaperpause/resume` 冻结。`?thumb=1` 用更小的眼睛网格出 320×180 缩略图、`?demo=1` 模拟律动、`?debug=1` 挂 `window.__wall.setMusic()` / `palette()`。
- 已注册为 `bgList` 的 `type:'html'` 项（`Watching Wall 千眼之墙`），缩略图 `public/watching-wall-thumb.png`（320×180）。

`public/skinned-muse.html` 是第二十三张网页壁纸，也是**第一张 three.js 骨骼蒙皮（2D skeletal skinning）壁纸**——一个验证「用 three 做会看鼠标、会眨眼、随音乐律动的 2D 角色」可行性的最小 demo。原型的两张角色贴图 / 眼睛 / 高光全部由 Canvas 2D 在运行时程序化绘制，没有引用任何外部图片。**①构建**：源码 `E:/tmp/skin-demo.src.js`（不进仓库），用 esbuild 把 three@0.170 按用到的类 tree-shake 后打成 IIFE 内联进单文件（成品约 484KB，零外链、零第三方运行时请求），外壳是纯 CSS 径向渐变夜空 + 噪点。这里沿用 dandelion / love-heart 已经验证过的路线——壁纸是 file:// 自定义协议加载，不能运行时 import，必须在构建期把 three 内联。**②蒙皮**：一张 `PlaneGeometry(3.2, 4.0, 40, 40)` 角色贴图绑 `root → spine → neck → head → hairTop` 五根骨骼，按顶点 y 分段平滑分配 `skinIndex/skinWeight`（下半身归 root/spine、脸归 neck/head、头顶归 hairTop）；`SkinnedMesh.bind(new Skeleton(...))` 完成绑定。**③交互**：`wallpapermousemove` + 原生 `mousemove` 双通道把光标归一化到 ±1，驱动 `head.rotation.y/x` 转头（±0.42rad）、瞳孔在眼白内偏移（±0.04，并限制高光跟着瞳孔一起动）、`hairTop` 带惯性摆动；两颗眼睛是挂在 head 骨骼下的独立 Group（白 / 虹膜 / 瞳孔 / 双高光），因此转头时自动跟随。点击（`pointerdown`）触发眨眼。**④眨眼**：把眼睛 Group 的 `scale.y` 在 190ms 内按 `sin` 压到 0.05 再弹回，定时 2.4~5.2s 随机一次，`beat > 0.55` 时也补一次（带 260ms 去抖）。**⑤音乐加成**：沿用 `wallpapermusic{level,bass,beat,playing}`——`level` 驱动脊柱呼吸缩放与背光强度、`bass` 加头部摆动幅度与背光半径、`beat` 触发眨眼与背光脉冲，静息时回到常态轻微起伏；160 颗加法混合的缓慢上浮粒子做氛围。**⑥性能**：单 rAF 限 30fps、dpr ≤ 1.5、`wallpaperpause/resume` 与 `document.hidden` 停绘；`?thumb=1` 拉近相机出 320×180 缩略图、`?demo=1` 循环模拟律动、`?debug=1` 挂 `window.__skin.setMusic()/look()/blink()`。已注册为 `bgList` 的 `type:'html'` 项（`Skinned Muse 蒙皮少女`），缩略图 `public/skinned-muse-thumb.png`（320×180）。

> 音乐驱动链路的完整说明（信号定义、四道闸门、插值参数、映射表、生命周期清单、调试方法与接入步骤）见 **[docs/music-driven-wallpaper.md](docs/music-driven-wallpaper.md)**。宿主侧通用，新增音乐律动壁纸不需要改宿主代码。

## 导入 Wallpaper Engine 壁纸

「设置 → 背景」页分类标签右侧的「导入 WE 壁纸」按钮，可直接复用 Steam 上 Wallpaper Engine 已有的壁纸库，无需逐个重新添加。

- **用法**：点击按钮 → 选择 WE 的壁纸根目录（订阅壁纸通常在 `steamapps\workshop\content\431960`，内置壁纸在 `wallpaper_engine\projects\defaultprojects`）→ 主进程广度优先扫描其中的 `project.json`，把可渲染项批量加入 `bgList`。可按 `name+path` 去重，重复项不覆盖已有壁纸的选中 / 收藏状态。
- **支持的类型**：读取 `project.json` 的 `type` 与 `file` 字段。`video` / `image` / `web` 分别映射为本应用的视频 / 图片 / 网页壁纸，`preview` 作为缩略图（不存在则用默认图标）。
- **不支持的类型**：`scene`（WE 专有的粒子 / 3D / SceneScript 场景）无法在本应用渲染，会被跳过并在结果提示里计入「跳过」；目录穿越（`../`）与不在协议白名单内的扩展名也会被跳过。单次最多导入 500 项，扫描深度限 3 层。
- **网页壁纸资源**：导入的 `web` 类壁纸其 `index.html` 可能引用同目录的图片 / CSS / JS。`localmedia://` 协议新增了 `/we/<编码目录>/<相对路径>` 映射形式（`background.js`），`wallpaper.vue` 的 `htmlSrc` 对本地绝对路径统一改用该形式，使相对资源能正确解析到壁纸自身目录；路径做了目录穿越校验。手工添加的本地 html 壁纸同样受益。

## 背景自动切换与收藏

「设置 → 背景」页顶部是自动切换开关与间隔（10 秒 ~ 30 分钟，默认 60 秒）。在任意背景卡片上**右键**可「加入自动切换列表 / 从自动切换列表移除」以及「删除」——删除入口已从卡片右上角的图标移进右键菜单。收藏的背景显示金色星标与内描边，与蓝色「当前壁纸」选中框可以同时出现，互不遮挡。

- **数据**：`bgList[*].favorite` 标记是否进入自动切换列表；`sysConfig.settings.autoSwitchEnabled` / `autoSwitchInterval` 保存开关与间隔。旧配置缺字段按默认值补齐，`dedupeBgList()` 会把重复项里的收藏态继承到保留项。
- **轮播**：`HomeView.vue` 的 `autoSwitchWallpaper()` 只遍历 `favorite` 项，按列表顺序取当前壁纸的下一张；少于 2 张时静默跳过。定时器独立于轻体验的 `startTimers()`，因此轻体验下也会继续切换；手动切壁纸会重置倒计时，设置变更会按新间隔重启。
- **删除兜底**：删掉正在使用的壁纸时会自动补一张（优先取收藏列表里的第一张），避免留下空白桌面。

## 背景切换过渡效果

在「设置 → 背景」页的自动切换区下方可选择切换壁纸时的过渡动画：`无` / `淡入淡出`(默认) / `水平滑动` / `缩放` / `模糊` / `擦除` / `3D 翻页`。手动点击、自动轮播、快捷键切换都走同一套过渡，设置即时生效并写入 `sysConfig.settings.bgTransition`。

- **实现**：`wallpaper.vue` 用 `<transition :name="transitionName">` 包住一个以「类型+路径」为 key 的 `.wp-layer` 层，切换时新旧两层 absolute 重叠、同时播放 CSS 过渡（进入层 `z-index:2`、离开层 `z-index:1`）。`none` 对应无 CSS 动画，即时切换；`flip` 在父层加 `perspective:5000px`，两层以左边缘为书脊，新页从 `rotateY(90deg)` 翻入、旧页翻到 `rotateY(-90deg)` 退场（参照 [CodePen · 3D page flip](https://codepen.io/robbue/pen/PomPZo)），用 CSS `animation` 而非 rAF 驱动。
- **兼容**：`video` 元素自身的 `:key="videoKey"` 保留在层内，暂停释放解码器后的重建不会误触发壁纸过渡；网页壁纸（`<webview>`）同样参与过渡。`prefers-reduced-motion` 下过渡时长被压到近乎瞬时。

## 桌面环境效果

在任意壁纸（图片 / 视频 / 网页）之上叠加一层轻量特效：

- **自主粒子**：**雨**（斜落雨丝 + 落地涟漪）、**雪**（缓慢飘落 + 正弦横摆）、**闪电**（间歇枝状闪电 + 全屏泛白）、**樱花**（粉色花瓣旋转飘落）。
- **鼠标跟随**：**涟漪**（光标划过沿路径撒扩散水波环，按下生成更强双环）、**放大镜**（跟随光标的圆形透镜，按 `object-fit:cover` 映射真实放大壁纸局部，按下额外放大；网页壁纸取不到像素时降级为玻璃透镜 + 准星）。静止 2.5 秒后跟随光标自动隐去。
- **入口**：顶栏环境效果图标的下拉菜单，或「设置 → 常规 → 桌面环境效果」下拉；两处联动即时生效并写入 `sysConfig.settings.envEffect`（默认 `off`）。
- **实现**：`src/components/envEffect.vue` 是一张透明全屏 canvas，`z-index:1` 夹在壁纸（deep `-1` / lite `0`）与桌面图标 / UI 之间，`pointer-events:none` 不拦截任何鼠标事件。鼠标坐标来自 helper 转发的 `wallpaper-mousemove/down/up`（轻体验下命中测试透明，收不到原生事件），沉浸窗口下以原生 `mousemove/down/up` 兜底。六种效果的纯绘制逻辑在 `src/utils/envEffects.js`，统一 `{ resize, update(dt, mouse), draw(ctx, mouse) }` 接口——前四种忽略 `mouse`，后两种依赖 `mouse = { x, y, active, down, source }`。放大镜只用 `drawImage` 画壁纸像素、不读回，因此 canvas 被跨域源污染也不影响显示；网页壁纸（`<webview>` 独立进程）无像素源则走降级外观。
- **性能**：单条 rAF 统一驱动，30fps 节流、按真实 `dt` 推进（与帧率解耦）；`document.hidden` 或壁纸暂停时停绘；dpr 上限 1.5 控制全屏填充量；粒子数封顶、离屏即回收。与壁纸 / 音乐律动使用同一套省电约定，长期挂桌面不叠加负担。

## 多语言（i18n）

内置**简体中文（默认）**与 **English**，在「设置 → 常规 → 界面语言」切换，立即生效、无需重启；选择写入 `sysConfig.settings.language`，老配置缺字段时自动补 `zh-CN`。覆盖设置面板、控制条、播放器、系统托盘菜单、文件对话框标题与右下角通知，Element UI 内置文案同步切换。

实现不引入新依赖：

| 文件 | 职责 |
|---|---|
| `src/locales/zh-CN.js`、`en-US.js` | 扁平字典，key 用 `模块.子项` 命名，`{name}` / `{value}` / `{error}` 是占位符 |
| `src/locales/index.js` | `translate()`（缺 key 回退中文，中文也缺则返回 key 本身）、`translateText()`（中文原文反查）、`normalizeLocale()`、`SUPPORTED_LOCALES` |
| `src/utils/i18n.js` | 渲染层响应式封装：`Vue.observable` 持有当前语言，注册 `$t` / `$tt` / `$locale` / `$setLocale` / `$locales`；同步 Element UI locale 并通过 `settings-language` IPC 通知主进程 |
| `src/utils/toast.js` | 通知文本统一过 `autoTranslate()`，给遗留的中文提示兜底 |

用法约定：

- 组件模板 / JS 用 `$t('key', { name: '...' })`；主进程（托盘、文件对话框）用纯函数 `translate(locale, 'key')`。
- 内置模型名、内置律动效果名与描述在数据层仍存中文原名（要兼容已有存档），显示处用 `$tt(name)` 反查翻译；用户自定义名称、路径、歌曲名一律原样显示。
- 切换语言会重建设置面板，因为 Element UI 的内置文案不是响应式的；`setting.vue` 记住当前分组，重建后不会跳回第一页。
- 主进程的托盘语言由渲染层启动时与每次切换时同步；Steam/离线等无渲染层场景下托盘保持默认中文。

**新增一门语言**：复制 `en-US.js` 改值 → 在 `messages` 里挂上并在 `SUPPORTED_LOCALES` 加一项即可，组件无需改动。新增文案请同时补两个字典，维护时保持两份字典的 key 对齐。

## 应用图标

深靛蓝圆角底 + 细线窗格 + 薄荷／淡紫／珊瑚三色流动光带，光带朝右下的白色光点弯折，呼应「壁纸会回应鼠标」的交互意象。不含任何文字，四角为真透明。

| 文件 | 用途 |
|---|---|
| `public/512x512.png` | `electron-builder.yml` 的 `win.icon`，决定安装包 / exe / 开始菜单图标 |
| `public/favicon.ico` | 窗口 favicon（`index.html`）与系统托盘（`background.js` 的 `Tray`），含 16/24/32/48/64/128/256 七种尺寸 |
| `public/favicon.png` | `npm run electron:generate-icons` 的输入源 |
| `build/branding/icon-master.png` | 主图留档，仅作素材，不进安装包 |
| `build/branding/icon-clean-1024.png` | 1024 透明底成品 |
| `build/branding/preview.png` | 256 → 16px 多尺寸预览 |
| `build/branding/build_icons.py` | 派生脚本 |

图标由 `build/branding/build_icons.py` 合成：从主图中**只裁取窗口内部的光带**（避开生成图自带的水印、横线和边缘杂点），底图渐变、圆角、窗格、光点全部用 Pillow 程序化绘制，因此各尺寸边缘干净。16/24/32px 帧改用光带特写（去掉细窗格线），保证任务栏尺寸下仍可辨认。旧的小鸡图标备份在 `build/branding/legacy/`。

**更换图标**：替换 `build/branding/icon-master.png`（1024×1024）→ 运行 `python build/branding/build_icons.py`（需 `pip install Pillow`）→ 重新 `npm run electron:build`。脚本纯本地运行，不依赖图像生成服务。

## 开发与构建环境要求

> 以上「运行配置要求」面向安装好的终端用户；本节面向从源码开发 / 打包的开发者（终端用户无需安装下列任何东西）。

- Node.js ≥ 18（开发机当前使用 v22）
- npm
- Windows（壁纸挂载依赖 Windows 桌面层）
- 可选：编译 C++ helper 需要 MinGW-w64（见下文）

> 壁纸挂载所需的 **Python 运行时已随工程打包在 `wallpaper-helper/runtime/`**，**无需在用户机器上安装 Python**。

## 安装依赖
```bash
npm install
```

## 启动开发模式
```bash
npm run electron:serve
```
等价 `electron-vite dev`，启动 Electron 主进程 + 渲染进程并带热重载。

首次启动时 Vite 要编译整个模块图，主窗口会先隐藏，由 `src/main/splash.js` 立即显示一个独立加载窗口（旋转环 + 「壁语 / 正在准备你的桌面…」）。页面 load 完成、或 8 秒兜底到时后，加载窗口淡出，主窗口接管；`index.html` 内还有一份内联 loading，覆盖 splash 关闭但 Vue 尚未挂载的间隙，所以冷启动全程不会露出黑屏。应用退出时加载窗口会被销毁。打包版加载的是静态资源，不显示 splash。

> 若启动时报 `Error: listen EACCES: permission denied ::1:5173`，是 Vite 默认把 `localhost` 解析到 IPv6 回环 `::1` 而系统拒绝绑定所致；`electron.vite.config.mjs` 的 `renderer.server.host` 已固定为 `127.0.0.1`（仅 IPv4 回环），无需改动。另注意：本机若设置了 `ELECTRON_RUN_AS_NODE=1`，Electron 会被退化成纯 Node，`require('electron')` 拿不到 `ipcMain`，需在干净环境下启动。

> 只想预览网页部分（不含 Electron / 壁纸挂载）可用：
> ```bash
> npm run serve      # vue-cli-service serve
> ```

## 打包构建
```bash
npm run electron:build
```
等价 `electron-vite build && electron-builder --config electron-builder.yml`，产物输出到 `dist_electron/`（含安装包 exe）。

### Microsoft Store 构建

```bash
# 1) 先在 Partner Center 预留应用，拿到 Product identity 三项值
# 2) 把 electron-builder.store.yml 里的三处 REPLACE_* 换成真实值
npm run electron:build:store
```

配置继承 `electron-builder.yml`，只把出包目标切成 `appx`（x64），输出到 `dist_electron_store/`。产物里的 `.appx` 直接上传 Partner Center；本地侧载测试需要先用与 `publisher` 匹配的证书签名。商店包无需本地代码签名，Store 会在提交时重新签名。

> 当前锁定的 `electron-builder@26.18.0` 稳定版还没有 `msix` target（官方 MSIX 文档对应 27.x alpha），所以商店包走稳定的 `appx` 目标；Partner Center 同样接受。若将来升到 27.x 并回归测试通过，可把配置里的 `appx:` 改成 `msix:`、目标改成 `msix`，即可产出 `.msixupload`。

商店包通过 `extraMetadata.buildTarget=store` 打进包内 `package.json`，主进程 `autoUpdate.js` 读到后完全关闭 `electron-updater`，更新交由 Microsoft Store 负责；源码态可用 `WALLPAPER_STORE=1` 模拟这一行为。图标资源在 `public/appx/`（由 `public/512x512.png` 生成）。

可选：
```bash
npm run electron:generate-icons   # 由 public/favicon.png 生成各尺寸图标
```

## 壁纸挂载 Helper 说明
轻体验模式把渲染窗口挂到桌面背景层，这项工作由一个**独立 helper 进程**完成（Electron 只负责渲染）：
- 优先级：先找 `wallpaper-helper/wallpaper-helper.exe`（C++ 编译版）；找不到则回退到 `wallpaper-helper/wallpaper-helper.py`（Python 版）。
- **Python 运行时已内嵌**：`wallpaper-helper/runtime/python.exe` 是随工程打包的 CPython 3.13 副本，桥接层（`src/main/wallpaperBridge.js`）优先使用它，因此打包后的程序也不需要用户机器上有 Python。

### （可选）自行编译 C++ helper（走 exe 路径，性能更好）
```bash
winget install BrechtSanders.WinLibs.POSIX.UCRT
wallpaper-helper\build.bat
```
`build.bat` 会自动在 `C:\Program Files\WinLibs` 等位置定位 g++。编译出的 `wallpaper-helper.exe` 会被桥接层优先使用。

## 性能、内存与安装包体积优化

### 安装包体积

优化前基线：安装包 **841 MB**（exe 名随 `productName` 变化，现为 `Wallwhisper Setup 0.1.0.exe`），`resources/app.asar` 798 MB，`resources/wallpaper-helper` 73 MB。

| 措施 | 效果 | 说明 |
|---|---|---|
| 内置视频重编码 | `public/video` 491 → 212 MB | 16 段 mp4 用 `libx264 -crf 26 -preset veryfast` 重编码，**保持原分辨率、帧率与音轨**，加 `+faststart`；Butterfly 135→27 MB、DINO 50→9 MB |
| 零引用素材清理 | −**236 MB**（另 `Dock PNGS/`、`ICO/` 由打包排除） | 已从仓库**物理删除**：`public/image/`（121 MB，从未进 `bgList`）与 5 段未加入 `bgList` 的视频及其 png 海报（115 MB）；`electron-builder.yml` 的 `files` 仍排除 `Dock PNGS/`、`ICO/` |
| Python runtime 精简 | 73 → **11 MB** | 删掉第三方包 / 测试库 / 头文件 / 静态库 / SSL·SQLite 相关 DLL；标准库压成 `runtime/python313.zip`，利用 CPython 的 zipimport 直接从 zip 导入 |
| **4K 视频改为按需下载** | −**91 MB** | 安装包不再内置 11 段 4K 视频，改带**资源清单**（`public/video-assets.json`）；用户首次选中某视频壁纸时由主进程下载到 `userData/wallpapers/`，之后走本地文件。缩略图（.jpg，每张几百 KB）仍随包分发，设置页照常显示 |
| **Electron 语言包裁剪** | −**48 MB** | `win.electronLanguages: [zh-CN, en-US]`，去掉默认自带的 55 个 `.pak`（界面本身只提供中英文） |
| **three.js / core-js 冗余裁剪** | −约 9 MB | three 只被 glass 布局用且已由 Vite 打进独立 chunk，运行时不再 require 源码；core-js 的 `full/stable/es/actual/features/stage/web/proposals` 是同一批 polyfill 的重复副本，只留 `modules` + `internals` |

**结果（本机实打打包验证）**：安装包 **230 MB → 132 MB**（−98 MB，降幅 43%），`resources/app.asar` **156 → 59 MB**，`win-unpacked/locales` **49 → 1.2 MB**。

> **视频按需下载的工作方式**：
> - 资源清单在 `src/utils/videoAssets.js`（含每个视频的真实字节数，用于下载后校验完整性），构建产物 `public/video-assets.json` 随包分发，便于核对线上资源是否齐全；`node scripts/gen-video-manifest.js` 可重新生成（会自动用本地文件校正 size）。
> - **发布前需先把 11 段视频上传到 CDN**，并把 `videoAssets.js` 的 `BASE_URL`（或打包时的 `WALLPAPER_ASSET_BASE` 环境变量）指向真实地址。清单里的 `url` 字段由 `BASE_URL + encodeURIComponent(file)` 拼出，含空格的文件名会自动转义。
> - 下载走主进程 `net.fetch`（绕 CORS），先写 `.part` 再改名；大小不符会删掉半成品，不会留下坏视频；同一资源并发请求复用同一个 Promise。
> - 开发态（未打包）不下载：主进程直接返回 `public/video/` 里的原始路径。
> - 「设置 → 常规 → 壁纸素材」可查看已下载数量与占用，并一键清理（清理后再次选用会自动重新下载）。

> **源码素材没有删除**：`public/` 里的原始视频、图片素材都还在仓库里，只是不随安装包发布；开发模式（`electron:serve`）始终能读到全部素材。想恢复某个素材进包，删掉 `electron-builder.yml` 里对应的 `!` 排除行即可；需要原始画质可 `git checkout -- public/video/`。
> Live2D 功能已整体移除（含 `src/components/live2D.vue`、Pixi 依赖、`public/live2D/` 约 69 MB 模型资源与 Cubism 运行时脚本），上方体积基线数据为移除前实测，移除后 `app.asar` 会更小。
> Python runtime 的 `Lib/` 目录已合并进 `python313.zip`，**必须与 `python.exe` 同级**；已实测把整个 runtime 移到任意目录后 `sys.prefix` 会自动跟随、helper 的 `ready/pong` 正常。若需重建最小 runtime，从 CPython 3.13 Windows 安装包拷贝 `python.exe` / `python313.dll` / `DLLs/_ctypes.pyd` 等，再把标准库 `.py` 打成 `python313.zip` 即可。

### 自动更新

基于 `electron-updater`（6.8.11），**只在打包版生效**，开发态点「检查更新」会提示"开发模式下不检查更新"。

- **发布源**：默认通用 provider（`electron-builder.yml` 的 `publish.provider: generic`），更新包放到 `publish.url` 指向的 HTTP 目录即可（需含 `latest.yml`、安装包与 `.blockmap`）。也可在运行时用 `WALLPAPER_UPDATE_FEED` 环境变量覆盖（`autoUpdate.js` 会 `setFeedURL`）。
- **交互策略**：**不自动下载、不自动重启**。用户点「检查更新」→ 发现新版本才下载 → 下载完成后提示，用户择机点「重启并安装」。避免正在使用的壁纸被中途打断。
- **状态同步**：主进程维护 `checking / available / downloading / progress / downloaded / error` 状态，通过 `update-status` 事件推给渲染层；设置页「常规 → 应用更新」展示当前版本、检查按钮、下载进度条与结果提示。
- **退出即装**：`autoInstallOnAppQuit = true`，用户没点「重启并安装」但直接退出应用时，已下载的更新会在下次启动时自动装上。
- **相关文件**：`src/main/autoUpdate.js`（主进程逻辑）、`src/preload.js`（`checkUpdate` / `downloadUpdate` / `installUpdate` / `updateState`）、`src/components/setting.vue`（设置页入口与文案）。

### 运行时性能与内存

| 位置 | 优化 |
|---|---|
| `src/components/wallpaper.vue` | 暂停 1.5s 后 `removeAttribute('src') + load()` **释放视频解码器与缓冲**（单纯 `pause()` 不释放）；恢复时重建 `<video>` 并回到暂停位置；组件销毁前显式释放；加 `disablepictureinpicture` / `disableremoteplayback` |
| `wallpaper-helper/wallpaper-helper.py` | 新增 `{"cmd":"perf","interval":<秒>}`；性能档位映射到鼠标轮询间隔（高 16ms / 均衡 24ms / 省电 100ms），未挂载时空转放宽到 200ms；设置变化经 `settings-perf` IPC 下发，helper 重启后自动补发 |
| 视频码率 | 从 3–14 Mbps 降到约 2–3 Mbps，**解码 CPU/GPU 与缓冲内存同步下降**（体积与性能双赢） |

性能档位在「设置 → 常规」切换，会同时作用于网页壁纸鼠标事件注入节流与 helper 轮询频率。

## 注意事项

> **产品名已统一为 `Wallwhisper · 壁语`**（历史：小鸡桌面 → e-wallpaper → Wallwhisper）。`electron-builder.yml` 与 `package.json` 的 `productName`、安装包/exe 文件名、开始菜单、窗口标题、托盘提示与两套语言包都已同步；仓库目录、npm 包名 `e-wallpaper` 和 `appId: com.ewallpaper.app` 作为技术标识保持不变，避免破坏已安装用户的升级链。注意 Electron 的 `userData` 目录依赖 `productName`（Windows 上是 `%APPDATA%\<productName>`），所以 `background.js` 用 `LEGACY_USER_DATA_NAMES = ['e-wallpaper', '小鸡桌面']` 按「由新到旧」依次迁移：启动时把各旧目录 `json` 里目标目录缺失的文件补过去，**只补不覆盖、也不删除旧目录**。顺序不能颠倒，否则先写入的旧配置会让较新的配置被跳过。确认升级无误后旧目录可手动删除。

1. **内嵌 Python 运行时已精简到约 11 MB**（`wallpaper-helper/runtime/`）。它是生成产物，含 `python.exe` / `python313.dll` / `python313.zip`（标准库）/ 必要 `.pyd`，**不含 site-packages 与头文件**；不要往里面手工装包，也不要删 `python313.zip`。精简后体积已可接受，**建议随仓库一起提交**——否则别人克隆代码后会因缺少 Python 运行时导致轻体验挂载失败。
2. **打包配置勿删**：`electron-builder.yml` 已通过 `extraResources` 把 `wallpaper-helper/` 整目录（含 `runtime/`）打进安装包的 `resources`。若误删该配置，打包后的程序会因找不到 Python 而回退失败（仍可作为独立无边框窗口运行，只是不嵌进桌面背景）。
3. **受限环境构建**：在启用应用控制（WDAC）的沙箱里，`electron-vite build` 处理原生 `.node` 可能被拦截，需要放开沙箱（如以 `dangerouslyDisableSandbox` 方式运行构建命令）才能编过；普通开发机一般不受影响。
4. **权限（重要）**：`electron-builder.yml` 的 `requestedExecutionLevel` 为 `asInvoker`（普通用户权限）。**切勿改成 `highestAvailable` / `requireAdministrator`**：轻体验要把渲染窗口挂到桌面背景层（WorkerW），该操作本身是普通用户即可完成的；若程序被提权运行（完整性级别高于 Explorer），Windows 的 UIPI 会直接拒绝 `SetParent` 跨级别调用，导致挂载失败——表现就是窗口仍是全屏顶层窗口，**把桌面图标和底部任务栏都盖住**。即使用「以管理员身份运行」启动也会触发同样问题，请用普通双击方式打开。
5. **桌面层依赖**：壁纸挂载依赖真实 Windows 桌面（Progman → 发 0x052C 分裂出 WorkerW）。在远程桌面 / 某些精简壳环境下可能无法挂载；此时轻体验仍可作为独立无边框窗口运行。
6. **模式切换**：在「设置 → 模式」中切换；桥接层会在切换时自动 detach / attach 窗口。
7. **构建报 "Cannot find module '.../dist/index.js'"**：这是 `npm install` 在受限网络下被中断 / 部分解包，导致若干包的编译产物（`.js`）缺失所致（与 `package.json 的 main 入口找不到` 同类）。修复方法：删除报错对应的 `node_modules/<pkg>` 目录后再 `npm install`，或整体 `rm -rf node_modules package-lock.json && npm install`。本项目曾修复过该问题（重装了缺失的 `agent-base`、`http-proxy-agent`、`type-fest` 等）。正常网络下一次性 `npm install` 即可避免。
8. **构建报 "EBUSY: resource busy or locked, unlink '.../dist_electron/win-unpacked.tmp/resources/default_app.asar'"**：这是上一次构建异常中断后，残留的 `dist_electron/win-unpacked.tmp` 目录被锁住，导致新一轮构建在清理/写入时无法 `unlink`。**注意：此错在重启电脑后依然存在，因为重启只结束进程、不会删除磁盘上的残留目录，且锁往往来自实时杀毒软件（Windows Defender）正在扫描 `default_app.asar`**。修复方法（按优先级）：
   - **(最有效) 给项目目录加杀毒软件排除项**，避免 Defender / 第三方杀软在构建时锁文件。管理员 PowerShell 执行：
     ```powershell
     Add-MpPreference -ExclusionPath "E:\myProject\e-wallpaper"
     # 如仍报错，再排除 node_modules 与 electron-builder 缓存：
     Add-MpPreference -ExclusionPath "E:\myProject\e-wallpaper\node_modules"
     Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\electron-builder-cache"
     ```
     或临时关闭“实时防护”完成构建后再打开。
   - **删除残留目录**：在资源管理器里手动删除 `E:\myProject\e-wallpaper\dist_electron`（以及任何 `dist_build_*`），再重新构建。本仓库的 `npm run electron:build` 已内置 `prebuild:clean` 步骤，会在构建前先清掉 `dist_electron`，正常情况下无需手动删。
   - **确认磁盘类型**：`E:\` 若是移动硬盘 / U 盘 / 网络映射盘，文件锁更易触发 EBUSY，建议把工程放到本地 NTFS 盘（如 `C:\`）。
   - **临时绕过（不删旧目录也能出包）**：把输出指到一个新目录再打 `dir` 包，例如 `npx electron-builder --win dir --x64 -c.directories.output=dist_build_tmp --publish never`（本沙箱环境因受“受保护删除”机制限制无法删除 `dist_electron`，曾用此方式成功出包，产物在 `dist_build_*/win-unpacked/` 下，且 `wallpaper-helper/runtime/python.exe` 已正确打入）。

9. **轻体验下桌面图标 / 底部任务栏被盖住**：常见三种根因，按出现频率排列：

   - **根因一（最隐蔽，已修复）：helper 在 `attach` 时崩溃**。早期版本 helper 的调试打印行对 `wintypes.HWND` 句柄误用了 `&` / `int()` 运算，导致只要系统里能找到桌面背景层（真实桌面必然能找到），helper 就 `TypeError` 崩溃、进程直接退出。Electron 主进程收不到 `attached` 事件、只收到 `exit`，于是回报 `mounted:false` 且**无任何错误码**——表现就是「有壁纸、控制条一直显示、没有错误码、图标任务栏被盖住」。本项目已修复（`parse_hwnd` 改为返回整数、`hwndHex` 仍是十六进制字符串传给 helper；调试打印改用 `int()` 安全转换），手动跑 helper 已能稳定输出 `ready/pong/attached`。

   - **根因二：fullscreen 窗口的特殊顶层层级**（已修复）。窗口创建时是 `fullscreen:true`，而 Windows 的 fullscreen 窗口属于特殊顶层窗口，即便 `SetParent` 到背景层并 `SetWindowPos(HWND_BOTTOM)` 也压不下去，会盖住图标/任务栏。进轻体验前 `wallpaperBridge.setMode('lite')` 会先 `win.setFullScreen(false)` 把窗口变回普通窗口、等待 250ms 样式稳定后再挂载；helper 同步把窗口设为 `WS_CHILD`、去掉 `WS_POPUP`、清掉 `WS_EX_TOPMOST`，确保真正嵌进背景层之下。

   - **根因三：程序被提权运行**（见注意事项 4）。右键「以管理员身份运行」或 `requestedExecutionLevel: highestAvailable` 都会因 UIPI 拒绝 `SetParent`。**改为普通双击启动、且 `requestedExecutionLevel: asInvoker`**（本项目已改为此值）即可。

   - **错误码定位**：helper 回传 `no-workerw`（无真实桌面层，多见于远程桌面/精简壳/沙箱）、`setparent-failed`、`no-monitor`、`no-hwnd`。主进程控制台与 `wallpaper-status.error` 字段可见；`setMode('lite')` 的失败兜底（no-helper / no-python / spawn-failed / no-ready / mount-timeout）也会透传。
   - **隐藏了桌面图标**：经典 WorkerW 查找算法会找不到 `SHELLDLL_DefView`，helper 已加兜底（直接取 Progman 下的 WorkerW）。

10. **窗口"隐藏"与动效暂停的行为边界**（排查过一轮，结论如下，避免误判为 bug）：

   | 场景 | `document.visibilityState` | rAF |
   |---|---|---|
   | 窗口前台 / 失焦但可见（被别的窗口压住） | `visible` | 正常（约 60fps） |
   | 被全屏置顶窗口**完全遮挡** | `visible` | 正常（Windows 默认不做原生遮挡计算，也不会误判） |
   | 轻体验（窗口 `SetParent` 到 WorkerW） | `visible` | 正常（约 59fps） |
   | 「显示桌面」来回切换 | `visible` | 正常 |
   | **窗口被最小化**（点最小化 / Win+↓ / 外部 `ShowWindow`） | `hidden` | **0**（Chromium 主动停帧，符合预期） |

   也就是说，只有**真正的 minimized** 才会让渲染层停摆——此时桌面看起来"冻住"其实是窗口已经不在屏幕上了。恢复窗口后所有动效会自动继续（`visibilitychange` 监听齐全）。启动时 `show()` 本身就会把最小化恢复，`finishStartup()` 里另有一次 `restore()` 兜底（覆盖个别桌面/远程会话）。

   为了在最小化后能找回窗口，托盘菜单顶部有「显示壁语窗口」，左键单击托盘图标也会直接唤回。排查此类问题的开关：`WALLPAPER_STARTUP_TRACE=1` 启动会打印窗口可见性状态与 `show/minimize/restore/focus` 事件时间线。

11. **`foreground-watcher.py` 孤儿进程**（已修复）：主进程被强杀时，Windows 上 stdin 的写端可能被后续进程继承，脚本读不到 EOF 会一直每 120ms 轮询。现在启动时传入 `--parent-pid`，脚本每 2s 判活一次，父进程消失即 `os._exit(0)`（实测 2.4s 内退出）。

## 授权激活

采用**离线签名激活码 + 永久授权 + 多席位**：验签完全在本机完成，运行时不联网、不上传设备信息。开发态（`app.isPackaged === false`）自动视为已授权，源码运行无需输码；打包版未激活时会出现全屏激活引导，激活后才能进入应用。

### 密钥与发码

```bash
# 1) 首次生成 Ed25519 密钥对（只需一次）
node scripts/gen-license-keys.mjs
#   私钥 scripts/license-private.pem —— 仅发行方持有，已加入 .gitignore，不进安装包
#   公钥 src/main/licenseKeys.js   —— 编译进主进程，随包发布

# 2) 签发激活码（--seats 默认 3；--expires 不填即永久）
node scripts/gen-license.mjs --id WW-2026-0001 --name "客户名" --email a@b.com --seats 3
# 批量写文件：追加 --out license-codes.txt
```

激活码格式：`WW1-<base64url(payload)>.<base64url(签名)>`。payload 含授权编号、名称、席位、签发时间与到期时间；签名对象是 payload 的 **base64url 原文**，避免 JSON 重新序列化带来的验签差异。

想在不打包的情况下验证「未激活即拦截」的行为，可用 `WALLPAPER_LICENSE_ENFORCE=1` 启动源码版（`electron-vite dev` 或 `electron .`），此时开发态也会要求激活。

### 验签与状态

| 项目 | 实现 |
|---|---|
| 验签 | 主进程 `src/main/license.js`，`crypto.verify(null, payloadB64, 公钥, 签名)`；错误码区分格式错误 / 签名不符 / 版本不支持 / 席位异常 / 已过期 |
| 设备标识 | Windows 机器 GUID + 主机名 + 用户名 + CPU 型号 + 内存 + 随机 salt 做 SHA-256，取前 24 位；保存在 `userData/license.json`，换机才会变 |
| 状态存储 | `userData/license.json`，与 lowdb 配置分离；写盘走 `.tmp` + rename 原子替换 |
| 界面 | 打包版未激活 → `licenseGate.vue` 全屏引导；「设置 → 常规 → 授权激活」可查看状态、授权编号、席位与设备标识，并可「解绑本机」 |
| 隐私 | 渲染层只能拿到授权编号与状态，**拿不到完整激活码字符串**；设备标识仅用于客服识别与本机席位登记 |

### 多席位的能力边界（重要）

**纯离线方案无法跨设备统计已用席位。** 设备之间不通信、也没有中心服务，A 机器无法知道 B 机器是否也用了同一个码。当前实现中：

- 一个码携带 `seats` 字段（默认 3），语义是「发行方允许在最多 N 台设备使用」；
- 每台设备只在本地登记自己的席位并显示 `1 / N`；
- 同一台机器上重复激活是幂等的；本机登记满时才会拒绝（实际上一台机器只有一个设备标识，所以这条只在人为篡改配置时生效）；
- 用户把同一个码用在第 4 台设备，本地**不会**拒绝。

如需**强制**席位上限、实时吊销或按用户统计，必须接入在线激活服务端：客户端在激活时把 `codeId + deviceId + 签名` 发给服务器，由服务端保存席位台账并签发设备凭证。现有 `verifyCode()` 与状态结构可直接复用，仅在 `activateLicense()` 里增加一次服务端确认即可（可用环境变量配置服务地址，失败时按策略选择离线放行或拒绝）。

### 安全提示

- 私钥一旦泄露，任何人都能签发有效激活码，因此不要提交到公开仓库、不要发给客户、不要打进安装包（`electron-builder.yml` 的 `files` 只含 `out/**` 与 `package.json`，`scripts/` 不会入包）。
- 离线签名只能证明「这个码是本发行方签的」，不能阻止逆向者改掉本地验签逻辑或时钟。它是**提高盗版门槛**的手段，不是绝对防护；高价值授权场景请配合在线激活与代码混淆。
- 覆盖密钥（`gen-license-keys.mjs --force`）会让此前发出的所有激活码全部失效，正式发码后不要轻易执行。
