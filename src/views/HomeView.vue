<template>
  <div class="home" :class="{ 'is-lite': isLite }">
    <!-- 顶栏（系统占用 / 时钟 / 窗口按钮）：仅沉浸式体验显示 -->
    <div v-if="!isLite" class="title">
      <!-- 顶部左侧：CPU / 内存占用 + 下拉展示占用最高的前 5 个应用 -->
      <div class="title-left">
        <el-dropdown
          class="sys-dropdown"
          trigger="click"
          placement="bottom-start"
          :hide-on-click="true"
          @visible-change="onSysDropVisible"
        >
          <span class="sys-stats" :title="$t('home.stats.title')">
            <span class="sys-dot"></span>CPU {{ sysCpu }}% · {{ $t('home.stats.memory') }} {{ sysMem }}%
            <span class="sys-mem-detail">({{ sysMemUsed }}/{{ sysMemTotal }})</span>
            <i class="el-icon-caret-bottom sys-caret"></i>
          </span>
          <el-dropdown-menu slot="dropdown" class="sys-drop-menu">
            <div class="sys-drop-head">{{ $t('home.stats.topTitle') }}</div>
            <el-dropdown-item
              v-for="(p, i) in sysTopProcesses"
              :key="p.name + i"
              class="sys-drop-item"
              disabled
            >
              <span class="sys-rank">{{ i + 1 }}</span>
              <span class="sys-pname" :title="p.name">{{ p.name }}</span>
              <span class="sys-pcpu">CPU {{ p.cpu }}%</span>
              <span class="sys-pmem">{{ $t('home.stats.memory') }} {{ p.mem }} MB</span>
            </el-dropdown-item>
            <el-dropdown-item v-if="!sysTopProcesses.length" class="sys-drop-item" disabled>
              <span class="sys-pmuted">{{ $t('home.stats.topEmpty') }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </el-dropdown>
      </div>

      <!-- 顶部中间：天气图标 + 已打开应用（整组绝对定位水平居中） -->
      <div class="title-center">
        <!-- 天气只显示动画图标（晴天旋转光芒 / 云 / 落雨落雪），悬浮看详情，点击展开面板 -->
        <weather-icon
          v-if="weatherEnabled && weather"
          ref="weatherIcon"
          class="weather-inline"
          :class="{ active: weatherPanelVisible }"
          :code-key="weather.codeKey"
          :title="weatherTip"
          role="button"
          @click.native.stop="toggleWeatherPanel"
        ></weather-icon>
        <el-dropdown
          class="open-apps-dropdown"
          trigger="click"
          placement="bottom"
          :hide-on-click="false"
          @visible-change="onOpenAppsVisible"
          @command="onOpenAppCommand"
        >
          <span class="open-apps-trigger" :title="$t('home.openApps.title')">
            <i class="el-icon-s-grid"></i>
            <span class="open-apps-label">{{ $t('home.openApps.title') }}</span>
            <span v-if="openApps.length" class="open-apps-count">{{ openApps.length }}</span>
            <i class="el-icon-caret-bottom open-apps-caret"></i>
          </span>
          <el-dropdown-menu slot="dropdown" class="open-apps-menu">
            <div class="open-apps-head">
              <span>{{ $t('home.openApps.title') }}</span>
              <i class="el-icon-refresh open-apps-refresh" :class="{ spinning: openAppsLoading }" :title="$t('home.openApps.refresh')" @click.stop="loadOpenApps"></i>
            </div>
            <el-dropdown-item
              v-for="a in openApps"
              :key="a.id + '-' + a.title"
              :command="a"
              class="open-apps-item"
            >
              <img :src="a.icon" class="open-app-icon" alt="" draggable="false">
              <span class="open-app-text">
                <span class="open-app-title" :title="a.title">{{ a.title }}</span>
                <span class="open-app-name">{{ a.name }}</span>
              </span>
            </el-dropdown-item>
            <el-dropdown-item v-if="!openApps.length && !openAppsLoading" class="open-apps-item" disabled>
              <span class="open-app-muted">{{ $t('home.openApps.empty') }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </el-dropdown>
      </div>

      <!-- 顶部右侧：时钟 + 窗口按钮 -->
      <div class="title-right">
        <div class="time-box" style="color: #ccc;line-height: 32px;font-weight: bold;">
          <span class="time" style="margin-right: 8px;">{{ nowTime }}</span>
          <span
            class="date date-trigger"
            :class="{ active: calendarVisible }"
            :title="$t('home.calendar.open')"
            role="button"
            @click.stop="toggleCalendar"
          >{{ nowDate }}</span>
        </div>
        <div class="operation-box">
          <div class="operation-item">
            <el-dropdown
              class="vis-dropdown"
              trigger="click"
              placement="bottom"
              :hide-on-click="false"
            >
              <i
                class="el-icon-view desk-visible-btn"
                :class="{ active: deskVisible }"
                :title="$t('home.vis.title')"
              ></i>
              <el-dropdown-menu slot="dropdown" class="vis-drop-menu" :visible-arrow="false">
                <div class="vis-drop-head">{{ $t('home.vis.title') }}</div>
                <el-checkbox
                  :value="deskVisible"
                  @change="setDeskVisible"
                >{{ $t('home.vis.layout') }}</el-checkbox>
                <el-checkbox
                  :value="vizShow"
                  @change="setVizShow"
                >{{ $t('home.vis.viz') }}</el-checkbox>
                <el-checkbox
                  :value="petEnabled"
                  @change="setPetEnabled"
                >{{ $t('home.vis.pet') }}</el-checkbox>
                <el-checkbox
                  :value="dockVisible"
                  @change="setDockVisible"
                >{{ $t('home.vis.dock') }}</el-checkbox>
                <el-checkbox
                  :value="envEffect !== 'off'"
                  @change="setEnvEffect"
                >{{ $t('home.vis.envEffect') }}</el-checkbox>
                <el-checkbox
                  :value="mouseEffect !== 'off'"
                  @change="setMouseEffect"
                >{{ $t('home.vis.mouseEffect') }}</el-checkbox>
              </el-dropdown-menu>
            </el-dropdown>
          </div>
          <div class="operation-item">
            <i class="el-icon-headset" style="color: #00E5FF;" @click="toggleMusic"></i>
          </div>
          <div class="operation-item">
            <i
              class="el-icon-folder file-icon-btn"
              :class="{ active: filePanelVisible }"
              @click="toggleFilePanel"
            ></i>
          </div>
          <div class="operation-item">
            <i class="el-icon-s-tools" style="color: #409EFF;" @click="handleSetting"></i>
          </div>
          <div class="operation-item">
            <i class="el-icon-remove" style="color: #FFA500;" @click="handleMinimize"></i>
          </div>
          <div class="operation-item">
            <i class="el-icon-circle-plus" style="color: #00FF00;" @click="handleMaximize"></i>
          </div>
          <div class="operation-item">
            <i class="el-icon-error" style="color: #FF0000;" @click="handleClose"></i>
          </div>
        </div>
      </div>
    </div>
    <!-- 天气展开面板：点击顶栏天气图标弹出夜色天气卡，锚在图标正下方，点外部 / Esc 关闭 -->
    <weather-panel
      v-if="weatherPanelVisible && weatherEnabled && weather && !isLite"
      :weather="weather"
      :weather-text="weatherText"
      :anchor-rect="weatherAnchor"
      @close="closeWeatherPanel"
    ></weather-panel>
    <!-- 日历面板：点击顶栏日期弹出，点外部 / Esc 关闭，仅沉浸式体验显示 -->
    <calendar-panel
      v-if="calendarVisible && !isLite"
      @close="closeCalendar"
    ></calendar-panel>
    <!-- 桌面文件面板：点击顶栏「文件」图标展开，列出桌面所有文件/文件夹；点击文件夹进入其目录，点击文件用 shell 打开 -->
    <div v-if="filePanelVisible" class="file-panel-mask" @click="filePanelVisible = false"></div>
    <div v-if="filePanelVisible" class="file-panel">
      <div class="file-panel-head">
        <i
          v-if="folderStack.length"
          class="el-icon-arrow-left file-panel-back"
          :title="$t('home.files.up')"
          @click="goUpFolder"
        ></i>
        <span class="file-panel-title">{{ folderStack.length ? currentFolderName : $t('home.files.title') }}</span>
        <span class="file-panel-count" v-if="!desktopFilesLoading">{{ desktopFiles.length }}</span>
        <i class="el-icon-close file-panel-close" @click="filePanelVisible = false"></i>
      </div>
      <div class="file-panel-body">
        <div v-if="desktopFilesLoading" class="file-panel-loading">{{ $t('home.files.loading') }}</div>
        <div v-else-if="!desktopFiles.length" class="file-panel-empty">{{ $t('home.files.empty') }}</div>
        <div
          v-for="f in desktopFiles"
          :key="f.fullPath"
          class="file-item"
          :class="{ dir: f.isDirectory }"
          :title="f.fullPath"
          @click="openFile(f)"
        >
          <img class="file-icon" :src="f.icon" :alt="f.name" draggable="false" />
          <div class="file-meta">
            <div class="file-name">{{ f.name }}</div>
            <div class="file-sub">
              {{ f.isDirectory ? $t('home.files.folder') : formatSize(f.size) }}
              <span v-if="f.mtime" class="file-time"> · {{ formatDate(f.mtime) }}</span>
            </div>
          </div>
          <i v-if="f.isDirectory" class="el-icon-arrow-right file-item-enter"></i>
        </div>
      </div>
    </div>
    <!-- tool-box：读 sysConfig.applicationList（设置面板「应用」分组维护）；dockVisible=false 时隐藏 -->
    <div v-if="!isLite && dockVisible" class="tool-box">
      <dock-menu :applicationList="applicationList" :key="dockVersion"></dock-menu>
    </div>
    <!-- desk-box：读 Windows 桌面上的 .lnk / .url 快捷方式（主进程实时扫描）。
         所有布局的画框铺满全屏可用区（顶栏下方到 Dock 上方）；Dock 隐藏时
         no-dock 让画框吃掉底部那 90px，布局重新按更高的画框铺开 -->
    <div
      v-if="!isLite && deskVisible"
      class="desk-box is-centered"
      :class="{ 'no-dock': !dockVisible }"
    >
      <desk-menu :applicationList="desktopAppList"></desk-menu>
    </div>
    <div class="background">
      <wallpaper></wallpaper>
    </div>
    <!-- 桌面环境效果覆盖层：透明 canvas，叠加在壁纸之上、UI 之下，不拦截鼠标事件 -->
    <env-effect></env-effect>
    <el-dialog
      :title="$t('home.settings')"
      :visible.sync="dialogVisible"
      width="50%"
      top="8vh"
      :modal="false"
      :destroy-on-close="true"
      :close-on-click-modal="false"
      custom-class="setting-dialog"
    >
      <!-- 按语言重建设置面板：Element UI 内置文案不是响应式的，必须重建才刷新；
           setting.vue 会记住当前分组，重建后不会跳回第一页 -->
      <setting :key="$locale.locale"></setting>
    </el-dialog>
    <m-play v-if="!isLite" ref="mplay"></m-play>

    <!-- 轻体验：只剩壁纸。鼠标移动 / 移到右上角热区时浮现控制条，静止 2.4s 自动隐去。
         注意：透明状态下仍保留鼠标命中（pointer-events 不变），
         这样即使壁纸是 <webview> 网页、宿主收不到 mousemove，也能靠这块热区呼出。 -->
    <div
      v-if="isLite && !dialogVisible && !wallpaperMounted"
      class="lite-bar"
      :class="{ visible: liteBarVisible }"
      @mouseenter="liteBarVisible = true"
      @mouseleave="scheduleLiteHide"
    >
      <span class="lite-tip">{{ wallpaperTip }}</span>
      <div class="lite-btn" :title="$t('home.lite.settings')" @click="handleSetting">
        <i class="el-icon-picture-outline-round"></i>
      </div>
      <div class="lite-btn" :title="$t('home.lite.back')" @click="switchMode('deep')">
        <i class="el-icon-s-platform"></i>
      </div>
      <div class="lite-btn" :title="$t('home.lite.minimize')" @click="handleMinimize">
        <i class="el-icon-minus"></i>
      </div>
      <div class="lite-btn" :title="$t('home.lite.exit')" @click="handleClose">
        <i class="el-icon-close"></i>
      </div>
    </div>
  </div>
</template>

<script>
import deskMenu from '@/components/deskMenu.vue'
import dockMenu from '@/components/dockMenu.vue'
import wallpaper from '@/components/wallpaper.vue'
import setting from '@/components/setting.vue'
import mPlay from '@/components/mPlay.vue'
import envEffect from '@/components/envEffect.vue'
import weatherPanel from '@/components/weatherPanel.vue'
import weatherIcon from '@/components/weatherIcon.vue'
import calendarPanel from '@/components/calendarPanel.vue'
import {
  MODE_DEEP,
  MODE_LITE,
  EXPERIENCE_CHANGED,
  normalizeMode,
  readExperienceMode,
  writeExperienceMode
} from '@/utils/experienceMode.js'
import {
  APP_SETTINGS_CHANGED,
  WALLPAPER_COMMAND,
  initAppSettings,
  getSettings,
  updateSettings,
  emitWallpaperCommand
} from '@/utils/appSettings.js'
import {
  VIZ_CHANGED_EVENT,
  readVisualizer,
  writeVisualizer
} from '@/utils/visualizerConfig.js'
import { getLocale } from '@/utils/i18n.js'
import { dedupeBgList } from '@/utils/bgList.js'
import { resolveAppIcon } from '@/utils/appIcon.js'

// Windows 路径大小写不敏感、分隔符可能混用，统一后用于匹配桌面项与配置项
function normDeskPath(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase()
}

// desk-box 的数据源始终是主进程的桌面实时扫描，但「设置 → 应用」里手动配置的图标
// 也要在这里生效：按 lnkPath / path 精确匹配后覆盖显示图标。只认 iconManual 的项——
// 自动提取的图标本来就与 desk-box 同源，没必要再覆盖；用户取消手动图标 / 删除配置时
// 也能自然回退到系统图标（因为每次都基于原始扫描结果重新合并）。
function mergeDesktopIcons(rawApps, configuredApps) {
  const byPath = new Map()
  for (const a of configuredApps || []) {
    if (!a || !a.icon || !a.iconManual) continue
    // 构建后开发态的 /src/assets/icon/... 会失效；解析不出来就跳过覆盖，
    // 让桌面/Dock 用主进程刚扫出来的系统图标（即「取本身的」）。
    const icon = resolveAppIcon(a.icon, '')
    if (!icon) continue
    for (const key of [a.lnkPath, a.path]) {
      if (key) byPath.set(normDeskPath(key), icon)
    }
  }
  if (!byPath.size) return (rawApps || []).slice()
  return (rawApps || []).map(d => {
    if (!d) return d
    const icon = byPath.get(normDeskPath(d.lnkPath)) || byPath.get(normDeskPath(d.path))
    return icon ? { ...d, icon, iconManual: true } : d
  })
}

export default {
  name: 'HomeView',
  components: {
    deskMenu,
    dockMenu,
    wallpaper,
    setting,
    mPlay,
    envEffect,
    weatherPanel,
    weatherIcon,
    calendarPanel
  },
  data() {
    return {
      dialogVisible: false,
      taskList: [],
      // tool-box(dock)：来自 sysConfig.applicationList，由设置面板「应用」分组维护
      applicationList: [],
      // 底部应用栏可见性：设置面板「应用 → 显示底部应用栏」，轻体验模式仍强制隐藏
      dockVisible: true,
      // 桌面应用布局（desk-box）可见性：顶栏「显示项」下拉切换，轻体验模式仍强制隐藏
      deskVisible: true,
      // 右上角音乐律动是否显示（music.json 的 visualizer.show）：顶栏「显示项」下拉切换
      vizShow: true,
      // 眸光伙伴（桌面伙伴浮窗）是否显示：顶栏「显示项」下拉切换
      petEnabled: false,
      // desk-box：来自 Windows 桌面快捷方式（主进程 get-desktop-apps）
      desktopAppList: [],
      // 应用列表变更后自增，用于重建 Dock（gsap 动画绑定需要重新初始化）
      dockVersion: 0,
      // 桌面环境效果：叠加在壁纸上的特效（off/rain/snow/lightning/sakura/ripple/lens）
      // 具体效果在「设置 → 常规 → 环境效果」选；顶栏「显示项」下拉可一键开关
      envEffect: 'off',
      // 鼠标跟随效果（涟漪/放大镜）：与环境效果独立，可同时开启
      mouseEffect: 'off',
      // 桌面文件面板（点击右上角「文件」图标展开）
      filePanelVisible: false,
      desktopFiles: [],
      desktopFilesLoading: false,
      // 面板内逐级进入的文件夹路径栈，空数组表示桌面根（同时列出用户桌面与公共桌面）
      folderStack: [],
      nowTime: '',
      nowDate: '',
      clockTimer: null,
      // 顶栏天气：Open-Meteo 免密钥，30 分钟刷新一次；开关/定位方式来自持久化设置
      weatherEnabled: false,
      weatherAutoLocate: true,
      weatherCity: '北京',
      weatherLocation: null,
      weather: null,
      weatherTimer: null,
      // 顶栏天气展开面板，只在沉浸式体验显示
      weatherPanelVisible: false,
      // 天气图标的位置快照：面板据此锚到图标正下方（null 时面板回退到右上角）
      weatherAnchor: null,
      // 顶栏日期展开的日历面板，只在沉浸式体验显示
      calendarVisible: false,
      // 背景自动切换定时器（独立于轻体验的 clock/sys 定时器）
      autoSwitchTimer: null,
      _autoSwitchIntervalMs: 0,
      sysCpu: '--',
      sysMem: '--',
      sysMemUsed: '--',
      sysMemTotal: '--',
      sysTopProcesses: [],
      sysTimer: null,
      // 顶栏中间「已打开应用」：仅在下拉展开时采样，避免常驻轮询
      openApps: [],
      openAppsLoading: false,
      // 'deep' 沉浸式体验（完整桌面） / 'lite' 轻体验（只看壁纸）
      experienceMode: MODE_DEEP,
      liteBarVisible: false,
      // 是否已真正挂载到桌面背景层（由主进程 / helper 回报）。
      // 挂载成功后鼠标穿透、点击落不到窗口上，因此隐藏右上角控制条，改用托盘控制。
      wallpaperMounted: false,
      // 挂载失败时的错误码（由主进程转发自 helper：no-hwnd / no-workerw /
      // setparent-failed / no-monitor），用于在界面上提示，便于定位问题。
      wallpaperMountedError: '',
      // 挂载阶段提示（starting / pending 等），用于在界面上确认挂载流程是否已启动。
      wallpaperStage: '',
    }
  },
  computed: {
    isLite() {
      return this.experienceMode === MODE_LITE
    },
    // 控制条上的状态文字：优先显示错误码，其次显示挂载阶段，最后兜底为「轻体验」
    wallpaperTip() {
      if (this.wallpaperMountedError) {
        return this.$t('home.tip.mountFailed', { error: this.wallpaperMountedError })
      }
      if (this.wallpaperStage === 'starting') return this.$t('home.tip.starting')
      return this.$t('home.tip.lite')
    },
    // 当前所在文件夹的显示名（路径最后一段），用于面板标题
    currentFolderName() {
      if (!this.folderStack.length) return this.$t('home.files.title')
      const p = this.folderStack[this.folderStack.length - 1]
      const parts = String(p).split(/[\\/]/).filter(Boolean)
      return parts[parts.length - 1] || p
    },
    // WMO 天气码 → 语言包文案（枚举集中映射，不用把 20 多个 key 散进模板）
    weatherText() {
      if (!this.weather) return ''
      return this.$t('home.weather.' + (this.weather.codeKey || 'unknown'))
    },
    // 悬浮详情：顶栏只留图标，城市 / 温度 / 天气文案与细节都放这里
    weatherTip() {
      const w = this.weather
      if (!w) return ''
      const parts = [`${w.city} ${w.temperature}° ${this.weatherText}`, this.$t('home.weatherPanel.open')]
      if (w.apparent !== null) parts.push(`${this.$t('home.weather.feelsLike')} ${w.apparent}°`)
      if (w.humidity !== null) parts.push(`${this.$t('home.weather.humidity')} ${w.humidity}%`)
      if (w.wind !== null) parts.push(`${this.$t('home.weather.wind')} ${w.wind} km/h`)
      if (w.max !== null && w.min !== null) parts.push(`${w.min}° ~ ${w.max}°`)
      if (w.time) parts.push(w.time.replace('T', ' '))
      // 自动定位时把当前经纬度也放进悬浮详情，方便直接看到定位结果
      const loc = this.weatherLocation
      if (this.weatherAutoLocate && loc && Number.isFinite(Number(loc.lat)) && Number.isFinite(Number(loc.lon))) {
        parts.push(`${this.$t('home.weather.coordinates')} ${Number(loc.lat).toFixed(4)}, ${Number(loc.lon).toFixed(4)}`)
      }
      return parts.join(' · ')
    }
  },
  watch: {
    // 轻体验只播壁纸，时钟/系统占用轮询没必要继续跑
    isLite(val) {
      if (val) {
        this.stopTimers()
        this.liteBarVisible = false
        this.weatherPanelVisible = false
        this.calendarVisible = false
        // 切到轻体验时若设置弹窗还开着，自动关闭：轻体验整窗点击穿透且沉在桌面图标之下，
        // 弹窗点不到；关闭后由 dialogVisible watch 通知主进程把窗口沉回背景层（恢复点击穿透）。
        if (this.dialogVisible) this.dialogVisible = false
      } else {
        this.startTimers()
        // 顶栏天气只在沉浸式体验显示，切回来时重新按设置启动
        this.syncWeather()
        // 从轻体验切回沉浸式体验时，桌面快捷方式可能已变，重新扫一次
        this.loadDesktopApps()
      }
    },
    // 展开天气面板时挂一次性外部点击 / Esc 监听，关闭即摘掉，不影响桌面图标交互
    weatherPanelVisible(val) {
      if (val) {
        document.addEventListener('pointerdown', this.onWeatherOutside, true)
        document.addEventListener('keydown', this.onWeatherKeydown)
      } else {
        document.removeEventListener('pointerdown', this.onWeatherOutside, true)
        document.removeEventListener('keydown', this.onWeatherKeydown)
      }
    },
    // 日历面板展开时挂一次性外部点击 / Esc 监听，与天气面板互斥（都在右侧，避免重叠）
    calendarVisible(val) {
      if (val) {
        this.weatherPanelVisible = false
        document.addEventListener('pointerdown', this.onCalendarOutside, true)
        document.addEventListener('keydown', this.onCalendarKeydown)
      } else {
        document.removeEventListener('pointerdown', this.onCalendarOutside, true)
        document.removeEventListener('keydown', this.onCalendarKeydown)
      }
    },
    // 设置弹窗开/关：轻体验下整窗点击穿透且沉在桌面图标之下，弹窗点不到；
    // 打开时通知主进程把窗口临时提升为可交互顶层（恢复点击 + 浮到图标之上），
    // 关闭时再沉回桌面背景层。沉浸式体验下窗口本就可交互，无需处理。
    dialogVisible(val) {
      if (this.isLite && window.electronAPI && window.electronAPI.ipc) {
        window.electronAPI.ipc.send('wallpaper-interactive', val)
      }
    }
  },
  created() {
    this.experienceMode = readExperienceMode(this.mydb)
    // 初始化参数配置（字段级默认值合并，兼容旧版 sysConfig 无 settings 字段）
    initAppSettings(this.mydb)
    this.syncDeskLayout(getSettings())
    this.envEffect = getSettings().envEffect || 'off'
    this.mouseEffect = getSettings().mouseEffect || 'off'
    this.weatherEnabled = getSettings().weatherEnabled !== false
    this.weatherAutoLocate = getSettings().weatherAutoLocate !== false
    this.weatherCity = getSettings().weatherCity || '北京'
    // 顶栏「显示项」里的音乐律动开关：读 music.json 的 visualizer.show，
    // 播放器内切换或设置面板改动时都会广播 VIZ_CHANGED_EVENT，这里跟着刷新
    this.vizShow = readVisualizer(this.mydb).show !== false
    this._onVizChanged = (e) => {
      const v = e && e.detail
      this.vizShow = v && typeof v.show === 'boolean'
        ? v.show
        : readVisualizer(this.mydb).show !== false
    }
    window.addEventListener(VIZ_CHANGED_EVENT, this._onVizChanged)
  },
  mounted() {
    this.getData()
    this.loadDesktopApps()
    this.startTimers()
    this.syncWeather()
    // 自动切换按持久化设置启动（轻体验下同样生效）
    this.syncAutoSwitchTimer()
    // 手动切壁纸（设置面板 / 托盘下一张）后重置自动切换倒计时
    this._onBgChanged = (e) => {
      if (e && e.detail && e.detail.manual) this.resetAutoSwitchTimer()
    }
    window.addEventListener('bg-changed', this._onBgChanged)
    // 把已保存的快捷键开关同步给主进程（主进程默认全开，关过热键重启后需重新注销）
    if (window.electronAPI && window.electronAPI.ipc) {
      window.electronAPI.ipc.send('settings-shortcuts', getSettings().shortcutsEnabled)
    }
    // 设置面板里切换模式后即时生效
    this._onModeChanged = (e) => {
      const mode = normalizeMode(e && e.detail ? e.detail.mode : MODE_DEEP)
      if (mode !== this.experienceMode) this.experienceMode = mode
      // 同时通知主进程：lite=挂载到桌面背景，deep=还原（helper 负责实际窗口操作）
      this.notifyMainMode(mode)
    }
    window.addEventListener(EXPERIENCE_CHANGED, this._onModeChanged)
    // 轻体验：鼠标一动就浮出控制条
    this._onMouseMove = () => this.handleLiteMouseMove()
    window.addEventListener('mousemove', this._onMouseMove)
    // 沉浸式体验下壁纸 webview 沉在 .background（z-index -1），原生鼠标事件实际由最上层
    // 的 .home 命中，到不了 webview；且 helper 不在 lite 挂载（不上报坐标）。把桌面区域的
    // 原生鼠标事件转成与轻体验同源的 wallpaper-mousemove/down/up 自定义事件，交给
    // wallpaper.vue 注入 webview。顶栏 / Dock / 弹窗 / 面板等 UI 命中时不转发，避免误操作。
    const UI_SELECTOR = '.title, .tool-box, .el-dialog, .lite-bar, .m-play, .weather-panel, .calendar-panel, .file-panel, .file-panel-mask, .open-apps-panel, .sys-drop-menu'
    const inDeskArea = (e) => {
      const t = e && e.target
      if (!t || !t.closest) return false
      if (t.closest(UI_SELECTOR)) return false
      return !!(t.closest('.home') || t.closest('.desk-box') || t.closest('.background'))
    }
    this._onDeepMouseMove = (e) => {
      if (this.isLite || !inDeskArea(e)) return
      window.dispatchEvent(new CustomEvent('wallpaper-mousemove', {
        detail: { x: e.clientX, y: e.clientY, screenX: e.screenX, screenY: e.screenY }
      }))
    }
    this._onDeepMouseDown = (e) => {
      if (this.isLite || (e.button != null && e.button !== 0) || !inDeskArea(e)) return
      window.dispatchEvent(new CustomEvent('wallpaper-mousedown', {
        detail: { x: e.clientX, y: e.clientY, screenX: e.screenX, screenY: e.screenY, button: 'left' }
      }))
    }
    this._onDeepMouseUp = (e) => {
      if (this.isLite || (e.button != null && e.button !== 0) || !inDeskArea(e)) return
      window.dispatchEvent(new CustomEvent('wallpaper-mouseup', {
        detail: { x: e.clientX, y: e.clientY, screenX: e.screenX, screenY: e.screenY, button: 'left' }
      }))
    }
    // 捕获阶段监听：图标/布局元素若 stopPropagation 仍能拿到事件
    window.addEventListener('mousemove', this._onDeepMouseMove, true)
    window.addEventListener('mousedown', this._onDeepMouseDown, true)
    window.addEventListener('mouseup', this._onDeepMouseUp, true)
    // 主进程回报的壁纸挂载状态（helper 是否成功把窗口挂到桌面背景）
    this._onWallpaperStatus = (_e, s) => {
      this.wallpaperMounted = !!(s && s.mounted)
      const err = (s && s.error) || ''
      this.wallpaperMountedError = err
      this.wallpaperStage = (s && s.stage) || ''
      // 挂载失败时把错误码显式提示出来（右下角 toast + 控制条文字），方便定位
      if (err && !this.wallpaperMounted) {
        this.$toast.warning(this.$t('home.toast.mountWarn', { error: err }))
      }
    }
    window.electronAPI.ipc.on('wallpaper-status', this._onWallpaperStatus)
    // 系统托盘切换模式（主进程转发到这里，统一走 switchMode 这一条路径）
    this._onModeRequest = (_e, mode) => this.switchMode(mode)
    window.electronAPI.ipc.on('experience-mode-request', this._onModeRequest)
    // 托盘「打开设置」：在任意模式下弹出配置面板（lite 模式下壁纸不可点击，靠托盘操作）
    this._onOpenSettings = () => this.handleSetting()
    window.electronAPI.ipc.on('open-settings', this._onOpenSettings)
    // 全局鼠标钩子（helper 在 lite 模式下回传的光标屏幕坐标）：换算为窗口局部坐标后，
    // 派发为 DOM 事件 wallpaper-mousemove，供网页壁纸监听做交互。
    this._onWallpaperMouse = (_e, pos) => {
      const sx = (pos && pos.x) || 0
      const sy = (pos && pos.y) || 0
      const cx = sx - (window.screenX || 0)
      const cy = sy - (window.screenY || 0)
      window.dispatchEvent(
        new CustomEvent('wallpaper-mousemove', {
          detail: { x: cx, y: cy, screenX: sx, screenY: sy }
        })
      )
    }
    window.electronAPI.ipc.on('wallpaper-mouse', this._onWallpaperMouse)
    // helper 检测到的左键按下/抬起边沿：换算为窗口局部坐标后派发 DOM 事件，
    // 供网页壁纸做点击特效（轻体验下窗口点击穿透，DOM 原生事件收不到）。
    this._onWallpaperMouseButton = (_e, b) => {
      const sx = (b && b.x) || 0
      const sy = (b && b.y) || 0
      const cx = sx - (window.screenX || 0)
      const cy = sy - (window.screenY || 0)
      window.dispatchEvent(
        new CustomEvent(b && b.down ? 'wallpaper-mousedown' : 'wallpaper-mouseup', {
          detail: { x: cx, y: cy, screenX: sx, screenY: sy, button: 'left' }
        })
      )
    }
    window.electronAPI.ipc.on('wallpaper-mouse-button', this._onWallpaperMouseButton)
    // 统一命令通道：托盘 / 全局快捷键 / 电源事件 → 转成渲染层 CustomEvent
    this._onWallpaperCommand = (_e, cmd) => this.handleWallpaperCommand(cmd)
    window.electronAPI.ipc.on('wallpaper-command', this._onWallpaperCommand)
    // 设置面板改了快捷键开关时，实时通知主进程注册/注销全局热键
    this._onSettingsChanged = (e) => {
      const s = (e && e.detail) || getSettings()
      this.syncDeskLayout(s)
      this.envEffect = s.envEffect || 'off'
      this.mouseEffect = s.mouseEffect || 'off'
      // 天气开关 / 城市变更立即生效（关掉时清定时器并隐藏）
      this.syncWeather(s)
      // 自动切换开关 / 间隔变更立即重启定时器
      this.syncAutoSwitchTimer(s)
      if (window.electronAPI && window.electronAPI.ipc) {
        window.electronAPI.ipc.send('settings-shortcuts', s.shortcutsEnabled)
      }
    }
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    // desk-box：主进程 fs.watch 发现桌面快捷方式变化后推送；窗口重新聚焦时再兜底刷一次
    this._onDesktopAppsChanged = () => this.loadDesktopApps()
    window.electronAPI.ipc.on('desktop-apps-changed', this._onDesktopAppsChanged)
    // 设置面板同步 / 编辑应用后重读配置，并重建 Dock 以刷新图标与 gsap 绑定；
    // desk-box 同时把新配置里的手动图标重贴一遍（无需重新扫描桌面 / 取系统图标）
    this._onAppListChanged = () => {
      this.getData()
      this.dockVersion++
      this.refreshDeskIcons()
    }
    window.addEventListener('app-list-changed', this._onAppListChanged)
    this._onFocus = () => this.loadDesktopApps()
    window.addEventListener('focus', this._onFocus)
    // 上报初始模式，确保主进程启动时按当前模式挂载/还原
    this.notifyMainMode(this.experienceMode)
  },
  beforeDestroy() {
    this.stopTimers()
    this.clearAutoSwitchTimer()
    document.removeEventListener('pointerdown', this.onWeatherOutside, true)
    document.removeEventListener('keydown', this.onWeatherKeydown)
    document.removeEventListener('pointerdown', this.onCalendarOutside, true)
    document.removeEventListener('keydown', this.onCalendarKeydown)
    if (this._onBgChanged) window.removeEventListener('bg-changed', this._onBgChanged)
    if (this._onModeChanged) window.removeEventListener(EXPERIENCE_CHANGED, this._onModeChanged)
    if (this._onMouseMove) window.removeEventListener('mousemove', this._onMouseMove)
    if (this._onDeepMouseMove) window.removeEventListener('mousemove', this._onDeepMouseMove, true)
    if (this._onDeepMouseDown) window.removeEventListener('mousedown', this._onDeepMouseDown, true)
    if (this._onDeepMouseUp) window.removeEventListener('mouseup', this._onDeepMouseUp, true)
    if (this._onWallpaperStatus) window.electronAPI.ipc.removeListener('wallpaper-status', this._onWallpaperStatus)
    if (this._onModeRequest) window.electronAPI.ipc.removeListener('experience-mode-request', this._onModeRequest)
    if (this._onOpenSettings) window.electronAPI.ipc.removeListener('open-settings', this._onOpenSettings)
    if (this._onWallpaperMouse) window.electronAPI.ipc.removeListener('wallpaper-mouse', this._onWallpaperMouse)
    if (this._onWallpaperMouseButton) window.electronAPI.ipc.removeListener('wallpaper-mouse-button', this._onWallpaperMouseButton)
    if (this._onWallpaperCommand) window.electronAPI.ipc.removeListener('wallpaper-command', this._onWallpaperCommand)
    if (this._onSettingsChanged) window.removeEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    if (this._onVizChanged) window.removeEventListener(VIZ_CHANGED_EVENT, this._onVizChanged)
    if (this._onDesktopAppsChanged) window.electronAPI.ipc.removeListener('desktop-apps-changed', this._onDesktopAppsChanged)
    if (this._onAppListChanged) window.removeEventListener('app-list-changed', this._onAppListChanged)
    if (this._onFocus) window.removeEventListener('focus', this._onFocus)
    clearTimeout(this._liteTimer)
  },
  methods: {
    startTimers() {
      if (this.isLite) return
      if (!this.clockTimer) {
        this.updateClock()
        this.clockTimer = setInterval(this.updateClock, 1000)
      }
      if (!this.sysTimer) {
        this.updateSysStats()
        // 顶栏数字 2s 一刷足够，减半 IPC 频率（原来 1s 一次叠加进程采样容易抖动）
        this.sysTimer = setInterval(this.updateSysStats, 2000)
      }
    },
    stopTimers() {
      if (this.clockTimer) {
        clearInterval(this.clockTimer)
        this.clockTimer = null
      }
      if (this.sysTimer) {
        clearInterval(this.sysTimer)
        this.sysTimer = null
      }
      if (this._topRefreshTimer) {
        clearTimeout(this._topRefreshTimer)
        this._topRefreshTimer = null
      }
      // 天气也随轻体验 / 销毁停掉，避免后台继续走网络
      this.clearWeatherTimer()
      // 切到轻体验 / 组件销毁时一并停掉进程采样，避免后台继续拉 PowerShell
      const api = window.electronAPI
      if (api && typeof api.setProcessMonitor === 'function') {
        api.setProcessMonitor(false).catch(() => {})
      }
    },
    // ---------- 顶栏天气 ----------
    // 打开前量一次天气图标的矩形，让面板左下角贴着图标正下方居中
    measureWeatherAnchor() {
      const comp = this.$refs.weatherIcon
      const el = comp && (comp.$el || comp)
      if (!el || typeof el.getBoundingClientRect !== 'function') return null
      const r = el.getBoundingClientRect()
      if (!r.width && !r.height) return null
      return { left: r.left, top: r.top, width: r.width, height: r.height }
    },
    toggleWeatherPanel() {
      this.weatherAnchor = this.weatherPanelVisible ? this.weatherAnchor : this.measureWeatherAnchor()
      this.weatherPanelVisible = !this.weatherPanelVisible
      if (this.weatherPanelVisible) this.calendarVisible = false
    },
    closeWeatherPanel() {
      this.weatherPanelVisible = false
    },
    // ---------- 顶栏日期日历 ----------
    toggleCalendar() {
      this.calendarVisible = !this.calendarVisible
      if (this.calendarVisible) this.weatherPanelVisible = false
    },
    closeCalendar() {
      this.calendarVisible = false
    },
    // pointerdown 比 click 先到：点日期触发区时交给 toggle，避免关掉又立刻打开
    onCalendarOutside(e) {
      const target = e.target
      if (!target || !this.calendarVisible) return
      const trigger = this.$el.querySelector('.date-trigger')
      if (trigger && trigger.contains(target)) return
      const panel = this.$el.querySelector('.calendar-panel')
      if (panel && panel.contains(target)) return
      this.calendarVisible = false
    },
    onCalendarKeydown(e) {
      if (e.key === 'Escape') this.calendarVisible = false
    },
    // pointerdown 比 click 先到：点触发区时交给 toggle 处理，避免关掉又立刻打开
    onWeatherOutside(e) {
      const target = e.target
      if (!target || !this.weatherPanelVisible) return
      const trigger = this.$el.querySelector('.weather-inline')
      if (trigger && trigger.contains(target)) return
      const panel = this.$el.querySelector('.weather-panel')
      if (panel && panel.contains(target)) return
      this.weatherPanelVisible = false
    },
    onWeatherKeydown(e) {
      if (e.key === 'Escape') this.weatherPanelVisible = false
    },
    syncWeather(s) {
      const settings = s || getSettings()
      this.weatherEnabled = settings.weatherEnabled !== false
      this.weatherAutoLocate = settings.weatherAutoLocate !== false
      this.weatherCity = settings.weatherCity || '北京'
      const api = window.electronAPI
      if (!this.weatherEnabled || this.isLite || !api || typeof api.getWeather !== 'function') {
        this.clearWeatherTimer()
        this.weatherPanelVisible = false
        this.weather = null
        this.weatherLocation = null
        return
      }
      this.loadWeather()
      if (!this.weatherTimer) {
        // Open-Meteo 数据约 15 分钟更新一次，顶栏 30 分钟拉一次足够
        this.weatherTimer = setInterval(this.loadWeather, 30 * 60 * 1000)
      }
    },
    async loadWeather() {
      const api = window.electronAPI
      if (!api || typeof api.getWeather !== 'function') return
      const seq = (this._weatherSeq || 0) + 1
      this._weatherSeq = seq
      let payload = { city: this.weatherCity }
      let loc = null
      // 自动定位：拿当前经纬度直接查天气（主进程 6h 缓存，失败则回退到城市名）
      if (this.weatherAutoLocate && typeof api.getCurrentLocation === 'function') {
        try {
          loc = await api.getCurrentLocation(false)
        } catch (_e) {
          loc = null
        }
        if (seq !== this._weatherSeq || !this.weatherEnabled || this.isLite) return
        this.weatherLocation = loc || null
        if (loc) payload = { city: loc.city || this.weatherCity, lat: loc.lat, lon: loc.lon }
      } else {
        this.weatherLocation = null
      }
      try {
        const data = await api.getWeather(payload)
        // 丢弃过期响应：期间关掉开关 / 改了城市 / 又发了新请求
        if (seq !== this._weatherSeq || !this.weatherEnabled || this.isLite || !data) return
        this.weather = data
      } catch (_e) {
        // 离线 / 接口故障：静默保留上次结果，不打扰壁纸体验
      }
    },
    clearWeatherTimer() {
      if (this.weatherTimer) {
        clearInterval(this.weatherTimer)
        this.weatherTimer = null
      }
    },
    // ---------- 背景自动切换 ----------
    // 独立于 startTimers()：轻体验下时钟 / 系统占用不跑，但壁纸轮播要继续。
    syncAutoSwitchTimer(s) {
      const settings = s || getSettings()
      if (!settings.autoSwitchEnabled) {
        this.clearAutoSwitchTimer()
        return
      }
      const intervalMs = (Math.max(1, Number(settings.autoSwitchInterval) || 60)) * 1000
      // 只是改了别的设置项，不要重置本轮倒计时
      if (this.autoSwitchTimer && this._autoSwitchIntervalMs === intervalMs) return
      this.clearAutoSwitchTimer()
      this._autoSwitchIntervalMs = intervalMs
      this.autoSwitchTimer = setInterval(this.autoSwitchWallpaper, intervalMs)
    },
    clearAutoSwitchTimer() {
      if (this.autoSwitchTimer) {
        clearInterval(this.autoSwitchTimer)
        this.autoSwitchTimer = null
      }
      this._autoSwitchIntervalMs = 0
    },
    // 手动切过壁纸后重新开始计时，避免刚选完立刻被自动切走
    resetAutoSwitchTimer() {
      if (!this.autoSwitchTimer) return
      const ms = this._autoSwitchIntervalMs
      this.clearAutoSwitchTimer()
      this._autoSwitchIntervalMs = ms
      this.autoSwitchTimer = setInterval(this.autoSwitchWallpaper, ms)
    },
    // 按 favorite 列表顺序轮播；少于 2 张时不动作（避免每轮都重写同一项）
    autoSwitchWallpaper() {
      const list = dedupeBgList(this.mydb('sysConfig').get('bgList').value() || [])
        .filter(i => i && i.favorite)
      if (list.length < 2) return
      const idx = list.findIndex(i => i.checked)
      const next = list[(idx + 1) % list.length] || list[0]
      const all = (this.mydb('sysConfig').get('bgList').value() || []).map(it => ({
        ...it,
        checked: !!(it && it.name === next.name && it.path === next.path)
      }))
      this.mydb('sysConfig').set('bgList', all).write()
      // 不标记 manual：自动切换本身不重置倒计时
      window.dispatchEvent(new CustomEvent('bg-changed', { detail: { manual: false } }))
    },
    // 「前 5 占用」下拉只在展开期间开启进程采样（PowerShell 冷启动是 CPU 尖峰）
    onSysDropVisible(v) {
      const api = window.electronAPI
      if (api && typeof api.setProcessMonitor === 'function') {
        api.setProcessMonitor(!!v).catch(() => {})
      }
      if (this._topRefreshTimer) {
        clearTimeout(this._topRefreshTimer)
        this._topRefreshTimer = null
      }
      if (!v) return
      this.updateSysStats()
      // Top5 需要相邻两帧样本（主进程 1.5s 后采第二帧），到点主动拉一次
      this._topRefreshTimer = setTimeout(() => {
        this._topRefreshTimer = null
        this.updateSysStats()
      }, 1800)
    },
    // 顶栏中间「已打开应用」：展开才采样一次，收起不清列表（下次展开会重新拉）
    onOpenAppsVisible(v) {
      if (v) this.loadOpenApps()
    },
    async loadOpenApps() {
      const api = window.electronAPI
      if (!api || typeof api.getOpenApps !== 'function' || this.openAppsLoading) return
      this.openAppsLoading = true
      try {
        const list = await api.getOpenApps()
        this.openApps = Array.isArray(list) ? list : []
      } catch (e) {
        this.openApps = []
      } finally {
        this.openAppsLoading = false
      }
    },
    onOpenAppCommand(app) {
      if (!app || !app.hwnd) return
      const api = window.electronAPI
      if (api && typeof api.activateApp === 'function') {
        api.activateApp(app.hwnd).catch(() => {})
      }
    },
    switchMode(mode) {
      const next = writeExperienceMode(this.mydb, mode)
      this.experienceMode = next
      this.liteBarVisible = false
      // 切模式时重置挂载状态，避免上一次的 error/stage 残留误导
      this.wallpaperMounted = false
      this.wallpaperMountedError = ''
      this.wallpaperStage = ''
      this.$toast.success(next === MODE_LITE ? this.$t('mode.toast.enterLite') : this.$t('mode.toast.backDeep'))
    },
    // 通知主进程当前体验模式：lite 时由 helper 把窗口挂到桌面背景，deep 时还原
    notifyMainMode(mode) {
      if (window.electronAPI && window.electronAPI.ipc) {
        window.electronAPI.ipc.send('experience-mode', mode)
      }
    },
    handleLiteMouseMove() {
      if (!this.isLite) return
      this.liteBarVisible = true
      this.scheduleLiteHide()
    },
    scheduleLiteHide() {
      clearTimeout(this._liteTimer)
      this._liteTimer = setTimeout(() => {
        this.liteBarVisible = false
      }, 2400)
    },
    updateClock() {
      const now = new Date()
      this.nowTime = now.toLocaleTimeString(getLocale())
      this.nowDate = now.toLocaleDateString(getLocale())
    },
    // Dock / 桌面布局 / 伙伴可见性来自持久化设置，切换后立即生效
    syncDeskLayout(s) {
      if (!s) return
      this.dockVisible = s.dockVisible !== false
      this.deskVisible = s.deskVisible !== false
      this.petEnabled = !!s.catchlightPetEnabled
    },
    // 顶栏「显示项」下拉：四个显隐开关统一落盘 / 广播，其它界面实时同步
    setDeskVisible(v) {
      updateSettings(this.mydb, { deskVisible: !!v })
    },
    setDockVisible(v) {
      updateSettings(this.mydb, { dockVisible: !!v })
    },
    setPetEnabled(v) {
      updateSettings(this.mydb, { catchlightPetEnabled: !!v })
    },
    // 环境效果开关：关闭只写 off，重新打开恢复上次选中的效果（设置页切换会自动记住）
    setEnvEffect(v) {
      const effect = v ? (getSettings().envEffectLast || 'rain') : 'off'
      updateSettings(this.mydb, { envEffect: effect })
    },
    // 鼠标跟随效果开关：与环境效果独立，关闭只写 off，再开恢复上次选中的跟随效果
    setMouseEffect(v) {
      const effect = v ? (getSettings().mouseEffectLast || 'ripple') : 'off'
      updateSettings(this.mydb, { mouseEffect: effect })
    },
    // 律动开关与音乐播放器共用 music.json（writeVisualizer 会广播 VIZ_CHANGED_EVENT）
    setVizShow(v) {
      const next = Object.assign({}, readVisualizer(this.mydb), { show: !!v })
      this.vizShow = !!v
      writeVisualizer(this.mydb, next)
    },
    getData() {
      // tool-box 仍取配置；desk-box 的数据由 loadDesktopApps() 单独提供
      this.applicationList = this.mydb('sysConfig').get('applicationList').value() || []
    },
    // desk-box：从主进程读取 Windows 桌面 .lnk / .url 快捷方式（含系统图标）
    async loadDesktopApps() {
      // 轻体验下 desk-box 不渲染，而每次扫描都要向 Shell 批量取图标，直接跳过；
      // 切回沉浸式体验时 isLite watch 会重新触发，数据不会停留在旧快照。
      if (this.isLite) return
      if (!window.electronAPI || typeof window.electronAPI.getDesktopApps !== 'function') return
      // fs.watch 与窗口 focus 可能短时间内连续触发，合并成一次请求
      if (this._desktopAppsLoading) return
      this._desktopAppsLoading = true
      try {
        const list = await window.electronAPI.getDesktopApps()
        if (Array.isArray(list)) {
          // 保留未经覆盖的原始扫描结果：配置变更时能正确回退到系统图标
          this._desktopAppsRaw = list
          this.refreshDeskIcons()
        }
      } catch (e) {
        console.warn('[desk-box] 读取桌面快捷方式失败:', e)
      } finally {
        this._desktopAppsLoading = false
      }
    },
    // 用 sysConfig.applicationList 里手动配置的图标覆盖 desk-box 的系统图标。
    // 纯内存合并，配置保存后由 app-list-changed 触发，开销远小于重新扫描桌面。
    refreshDeskIcons() {
      let configured = []
      try {
        configured = this.mydb('sysConfig').get('applicationList').value() || []
      } catch (e) {
        // 数据层尚未就绪时不要连累 desk-box，至少显示系统提取的图标
        console.warn('[desk-box] 读取应用配置失败:', e)
      }
      this.desktopAppList = mergeDesktopIcons(this._desktopAppsRaw || [], configured)
    },
    handleClose() {
      window.electronAPI.ipc.send('window-close')
    },
    handleMinimize() {
      window.electronAPI.ipc.send('window-minimize')
    },
    handleMaximize() {
      window.electronAPI.ipc.send('window-maximize')
    },
    handleSetting() {
      this.dialogVisible = true
    },
    // 统一命令分发：主进程（托盘 / 快捷键 / 电源事件）都走这里
    handleWallpaperCommand(cmd) {
      if (!cmd) return
      const s = getSettings()
      if (cmd === 'sleep-resume') {
        if (!s.resumeAfterSleep) return
        emitWallpaperCommand('resume')
        emitWallpaperCommand('refresh')
        return
      }
      let c = cmd
      if (cmd === 'battery-pause') c = s.pauseOnBattery ? 'pause' : ''
      else if (cmd === 'battery-resume') c = s.pauseOnBattery ? 'resume' : ''
      if (!c) return
      if (c === 'next-wallpaper') this.selectNextWallpaper()
      else if (c === 'toggle-mode') this.toggleModeByCommand()
      emitWallpaperCommand(c)
    },
    // 按顺序切到下一张壁纸（托盘 / Ctrl+Alt+N，遍历全部背景，与自动切换列表无关）
    selectNextWallpaper() {
      const list = dedupeBgList(this.mydb('sysConfig').get('bgList').value() || [])
      if (!list.length) return
      const idx = list.findIndex((i) => i.checked)
      const next = list[(idx + 1) % list.length] || list[0]
      const all = (this.mydb('sysConfig').get('bgList').value() || []).map(it => ({
        ...it,
        checked: !!(it && it.name === next.name && it.path === next.path)
      }))
      this.mydb('sysConfig').set('bgList', all).write()
      // manual:true 由 bg-changed 监听器重置自动切换倒计时
      window.dispatchEvent(new CustomEvent('bg-changed', { detail: { manual: true } }))
      this.$toast.success(this.$t('home.toast.nextWallpaper', { name: this.$tt(next.name || '') }))
    },
    toggleModeByCommand() {
      this.switchMode(this.experienceMode === MODE_LITE ? MODE_DEEP : MODE_LITE)
    },
    async updateSysStats() {
      if (!window.electronAPI || typeof window.electronAPI.getSystemStats !== 'function') {
        // 纯网页预览环境没有 bridge，数值保持占位；桌面端若出现此提示说明 preload 未注入
        if (!window.electronAPI) console.warn('[HomeView] window.electronAPI 不存在，无法获取系统资源占用（仅桌面端 Electron 支持）')
        return
      }
      try {
        const s = await window.electronAPI.getSystemStats()
        if (s) {
          this.sysCpu = s.cpu
          this.sysMem = s.mem
          this.sysMemUsed = s.memUsed
          this.sysMemTotal = s.memTotal
          this.sysTopProcesses = Array.isArray(s.topProcesses) ? s.topProcesses : []
        }
      } catch (e) {
        // 非 Electron 环境（如纯网页预览）忽略
        console.warn('[HomeView] 获取系统资源占用失败:', e)
      }
    },
    toggleMusic() {
      if (this.$refs.mplay) this.$refs.mplay.togglePanel()
    },
    // 顶栏「文件」图标：展开/收起桌面文件面板，每次打开都重置到桌面根并重新读取最新内容
    async toggleFilePanel() {
      this.filePanelVisible = !this.filePanelVisible
      if (this.filePanelVisible) {
        // 避免与右上角音乐播放器面板重叠（两者都在右上角）：打开文件面板时收起音乐面板
        // 仅收起 UI，不影响音乐播放
        if (this.$refs.mplay && typeof this.$refs.mplay.closePanel === 'function') {
          this.$refs.mplay.closePanel()
        }
        this.folderStack = []
        await this.loadDesktopFiles()
      }
    },
    async loadDesktopFiles() {
      if (!window.electronAPI || typeof window.electronAPI.getDesktopFiles !== 'function') return
      this.desktopFilesLoading = true
      try {
        // 传入当前所在的文件夹路径；栈为空表示桌面根（用户桌面 + 公共桌面合并）
        const dir = this.folderStack.length ? this.folderStack[this.folderStack.length - 1] : null
        const list = await window.electronAPI.getDesktopFiles(dir)
        this.desktopFiles = Array.isArray(list) ? list : []
      } catch (e) {
        console.warn('[file-panel] 读取桌面文件失败:', e)
        this.desktopFiles = []
      } finally {
        this.desktopFilesLoading = false
      }
    },
    // 点击条目：文件夹进入其目录（面板内逐级浏览），文件用系统关联程序打开
    async openFile(f) {
      if (!f || !f.fullPath) return
      if (f.isDirectory) {
        this.folderStack.push(f.fullPath)
        await this.loadDesktopFiles()
        return
      }
      try {
        const res = await window.electronAPI.shell.openPath(f.fullPath)
        // shell.openPath 在失败时返回错误字符串（空串表示成功）
        if (res) this.$toast.warning(this.$t('home.files.openError', { name: f.name }))
      } catch (e) {
        console.warn('[file-panel] 打开文件失败:', f.fullPath, e)
      }
    },
    // 返回上一级：弹出一个文件夹路径后重新读取
    goUpFolder() {
      if (!this.folderStack.length) return
      this.folderStack.pop()
      this.loadDesktopFiles()
    },
    formatSize(bytes) {
      if (!bytes || bytes < 0) return '0 B'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let v = bytes
      let i = 0
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024
        i++
      }
      return (i === 0 ? v : v.toFixed(v < 10 ? 1 : 0)) + ' ' + units[i]
    },
    formatDate(iso) {
      try {
        const d = new Date(iso)
        if (isNaN(d.getTime())) return ''
        const p = (n) => String(n).padStart(2, '0')
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
      } catch (_e) {
        return ''
      }
    }
  }
}
</script>
<style lang="less">
.el-dialog__wrapper .el-dialog {
  // 提高到 0.82：50% 时壁纸颜色会透上来，导致面板里的浅色文字/图标发灰看不清；
  // 0.82 仍是毛玻璃观感，但深色文字对比稳定
  background-color: rgba(240, 242, 245, 0.82);
  backdrop-filter: blur(15px);
  border-radius: 8px;
  .el-dialog__header {
    .el-dialog__headerbtn .el-dialog__close.el-icon.el-icon-close {
      color: #000;
    }
  }
  // 标题颜色明确为深色，避免继承到浅灰
  .el-dialog__title {
    color: #1f242b;
    font-weight: 600;
  }
}
// 配置弹窗：固定占视口高度的一部分，header/body 用 flex 分开。
// 原来 body 用 height:calc(100% - 54px)，而 Element UI 的 .el-dialog__body 是 content-box，
// 上下 30px padding 又被算在高度之外，body 底边比面板低约 60px，
// 最后一组设置就会画到面板外面（全局滚动条默认隐藏，看起来像内容溢出）。
// 现在 body 用 flex:1 + min-height:0 + border-box，永远被夹在面板内，且自身滚动。
.el-dialog__wrapper .el-dialog.setting-dialog {
  display: flex;
  flex-direction: column;
  height: 72vh;
  max-height: 84vh;
  margin-bottom: 0;
  overflow: hidden;
  .el-dialog__header {
    flex: 0 0 auto;
    padding: 16px 20px 10px;
  }
  .el-dialog__body {
    flex: 1 1 auto;
    min-height: 0;
    height: auto;
    box-sizing: border-box;
    padding: 10px 20px 24px;
    overflow-y: auto;
    overflow-x: hidden;
  }
}
// 顶栏中间「已打开应用」下拉（菜单 teleport 到 body，需全局样式）
.el-dropdown-menu.open-apps-menu {
  background-color: rgba(28, 30, 36, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(14px);
  padding: 6px;
  min-width: 300px;
  max-width: 360px;
  .popper__arrow::after { border-bottom-color: rgba(28, 30, 36, 0.94); }
  .open-apps-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 600;
    color: #9fd0ff;
    padding: 2px 8px 6px;
    letter-spacing: 0.04em;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 4px;
    .open-apps-refresh {
      width: 22px;
      height: 22px;
      line-height: 22px;
      text-align: center;
      border-radius: 50%;
      cursor: pointer;
      color: #8b96a3;
      font-size: 13px;
      transition: background-color 0.18s, color 0.18s;
      &:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
      &.spinning { animation: open-apps-spin 0.9s linear infinite; }
    }
  }
  .el-dropdown-menu__item.open-apps-item {
    display: flex;
    align-items: center;
    gap: 10px;
    line-height: 20px;
    padding: 5px 8px;
    color: #d3d8de;
    font-size: 12px;
    &:hover, &:focus { background-color: rgba(64, 158, 255, 0.16); color: #fff; }
    .open-app-icon {
      flex: 0 0 22px;
      width: 22px;
      height: 22px;
      object-fit: contain;
      image-rendering: auto;
    }
    .open-app-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1 1 auto;
      .open-app-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: #eef2f7;
      }
      .open-app-name {
        font-size: 10px;
        color: #8b96a3;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }
    .open-app-muted { color: #8a9097; }
  }
}
@keyframes open-apps-spin { to { transform: rotate(360deg); } }

// 顶栏系统占用下拉：展示占用最高的前 5 个应用（菜单被 teleport 到 body，需全局样式）
.el-dropdown-menu.sys-drop-menu {
  background-color: rgba(28, 30, 36, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(14px);
  padding: 6px;
  min-width: 260px;
  .popper__arrow::after { border-bottom-color: rgba(28, 30, 36, 0.94); }
  .sys-drop-head {
    font-size: 11px;
    font-weight: 600;
    color: #8fb6ff;
    padding: 2px 8px 6px;
    letter-spacing: 0.04em;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 4px;
  }
  .el-dropdown-menu__item.sys-drop-item {
    display: flex;
    align-items: center;
    gap: 8px;
    line-height: 26px;
    padding: 0 8px;
    color: #d3d8de;
    font-size: 12px;
    &:hover, &:focus { background-color: rgba(64, 158, 255, 0.16); color: #fff; }
    .sys-rank {
      flex: 0 0 16px;
      text-align: center;
      font-weight: 700;
      color: #ffcf66;
    }
    .sys-pname {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sys-pcpu {
      flex: 0 0 auto;
      color: #5fe3a1;
      font-variant-numeric: tabular-nums;
    }
    .sys-pmem {
      flex: 0 0 auto;
      color: #9aa6b2;
      font-variant-numeric: tabular-nums;
    }
    .sys-pmuted {
      color: #8a9097;
    }
  }
}

// 顶栏「显示项」下拉：四个复选框（同 sys-drop-menu 一样被 teleport 到 body，需全局样式）
.el-dropdown-menu.vis-drop-menu {
  background-color: rgba(28, 30, 36, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(14px);
  padding: 8px 10px 6px;
  min-width: 170px;
  .vis-drop-head {
    font-size: 11px;
    font-weight: 600;
    color: #8fb6ff;
    padding: 2px 2px 6px;
    letter-spacing: 0.04em;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    margin-bottom: 4px;
  }
  .el-checkbox {
    display: flex;
    align-items: center;
    width: 100%;
    height: 30px;
    margin: 0;
    color: #d3d8de;
    font-size: 12px;
    white-space: nowrap;
    &:hover .el-checkbox__label { color: #fff; }
    .el-checkbox__label {
      color: #d3d8de;
      font-size: 12px;
      padding-left: 6px;
    }
    .el-checkbox__input.is-checked + .el-checkbox__label { color: #eaf2ff; }
  }
}

</style>
<style lang="less" scoped>
.home {
  width: 100%;
  height: 100%;
  overflow: hidden;
  .title {
    position: fixed;
    top: 0;
    z-index: 2024;
    width: 100%;
    height: 32px;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    background-color: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(15px);
    .title-left {
      display: flex;
      align-items: center;
      height: 100%;
      padding-left: 12px;
    }
    // 顶部中间：左右两块宽度不等，用绝对定位保证真正居中于窗口；天气图标 + 已打开应用整组居中
    .title-center {
      position: absolute;
      left: 50%;
      top: 0;
      height: 100%;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 10px;
      .open-apps-trigger {
        display: flex;
        align-items: center;
        gap: 6px;
        height: 24px;
        padding: 0 10px;
        border-radius: 6px;
        color: #d6dde6;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.18s, color 0.18s;
        > .el-icon-s-grid { font-size: 14px; color: #9fd0ff; }
        .open-apps-count {
          min-width: 16px;
          height: 16px;
          padding: 0 4px;
          border-radius: 8px;
          background: rgba(64, 158, 255, 0.9);
          color: #fff;
          font-size: 10px;
          line-height: 16px;
          text-align: center;
          font-weight: 700;
        }
        .open-apps-caret { font-size: 11px; color: #8b96a3; }
        &:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
      }
    }
    .title-right {
      display: flex;
      align-items: center;
      height: 100%;
    }
    .operation-box {
      height: 100%;
      // 顶栏 7 个按钮（布局显隐 / 音乐 / 文件 / 设置 / 最小化 / 最大化 / 关闭），按单按钮宽度排布
      width: 248px;
      display: flex;
      .operation-item {
        height: 100%;
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        line-height: 32px;
        // el-dropdown 的触发元素需要撑满，图标垂直居中
        .el-dropdown { line-height: 32px; }
        .vis-dropdown {
          display: flex;
          align-items: center;
          height: 100%;
          line-height: 1;
        }
        // 图标按钮统一 hover：底色胶囊 + 上浮，按下时回落。
        // 注意：顶栏本身有 backdrop-filter，hover 上再叠 filter/brightness 过渡会
        // 让 Chromium 每帧重建滤镜层造成明显卡顿；光晕改用 text-shadow（不进 transition）。
        i {
          cursor: pointer;
          font-size: 22px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 26px;
          height: 26px;
          border-radius: 7px;
          transition: background-color 0.16s ease, transform 0.16s ease;
        }
        &:hover i {
          background: rgba(255, 255, 255, 0.14);
          transform: translateY(-1px) scale(1.08);
          text-shadow: 0 0 8px currentColor;
        }
        &:active i {
          background: rgba(255, 255, 255, 0.22);
          transform: translateY(0) scale(0.94);
        }
      }
      // 桌面布局显隐：显示时常规亮色，隐藏时压暗提示当前状态
      .desk-visible-btn {
        color: #9aa4b2;
        transition: color 0.18s, opacity 0.18s;
        &:hover { color: #dce6ff; }
        &.active { color: #00E5FF; }
      }
      // 新增的「桌面文件」图标：暖黄文件夹，展开时高亮（位移/缩放交给上面的统一 hover）
      .file-icon-btn {
        color: #FFC107;
        transition: color 0.18s;
        &:hover { color: #FFD54F; }
        &.active { color: #FFE082; text-shadow: 0 0 8px rgba(255, 193, 7, 0.8); }
      }
    }
  }
  // 桌面文件面板遮罩：覆盖整屏（低于顶栏 z-index），点击任意空白处收起面板
  .file-panel-mask {
    position: fixed;
    inset: 0;
    // 必须高于音乐播放器面板（.mplay 为 3000，同处右上角），否则文件面板会被它盖住看不见
    z-index: 3001;
    background: transparent;
  }
  // 桌面文件面板：从顶栏右侧展开，毛玻璃深底，与顶栏风格一致
  .file-panel {
    position: fixed;
    top: 38px;
    right: 12px;
    // 高于音乐播放器面板（3000），保证文件面板始终浮在它之上、可见可点
    z-index: 3002;
    width: 300px;
    max-height: 70vh;
    display: flex;
    flex-direction: column;
    border-radius: 10px;
    background-color: rgba(28, 30, 36, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(14px);
    box-shadow: 0 12px 34px rgba(0, 0, 0, 0.45);
    overflow: hidden;
    .file-panel-head {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      .file-panel-title {
        flex: 1 1 auto;
        font-size: 13px;
        font-weight: 600;
        color: #e6ebf0;
      }
      .file-panel-count {
        flex: 0 0 auto;
        font-size: 11px;
        color: #8a9097;
        background: rgba(255, 255, 255, 0.08);
        border-radius: 999px;
        padding: 1px 8px;
      }
      .file-panel-close {
        flex: 0 0 auto;
        width: 22px;
        height: 22px;
        line-height: 22px;
        text-align: center;
        border-radius: 50%;
        color: #b9c0c7;
        cursor: pointer;
        font-size: 15px;
        transition: background-color 0.18s, color 0.18s, transform 0.18s;
        &:hover {
          background: rgba(255, 90, 90, 0.9);
          color: #fff;
          transform: rotate(90deg);
        }
      }
      // 进入子文件夹后的「返回上一级」按钮
      .file-panel-back {
        flex: 0 0 auto;
        width: 22px;
        height: 22px;
        line-height: 22px;
        text-align: center;
        border-radius: 50%;
        color: #b9c0c7;
        cursor: pointer;
        font-size: 16px;
        margin-right: 2px;
        transition: background-color 0.18s, color 0.18s;
        &:hover { background: rgba(255, 255, 255, 0.16); color: #fff; }
      }
    }
    .file-panel-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 6px 4px 8px;
      &::-webkit-scrollbar { width: 6px; }
      &::-webkit-scrollbar-thumb {
        background: rgba(255, 255, 255, 0.22);
        border-radius: 3px;
      }
      .file-panel-loading,
      .file-panel-empty {
        padding: 24px 12px;
        text-align: center;
        color: #8a9097;
        font-size: 12px;
      }
      .file-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 10px;
        border-radius: 8px;
        cursor: pointer;
        transition: background 0.15s;
        &:hover { background: rgba(64, 158, 255, 0.18); }
        &.dir .file-name { color: #9ec6ff; }
        .file-icon {
          flex: 0 0 26px;
          width: 26px;
          height: 26px;
          object-fit: contain;
          // 部分 shell 图标带透明背景，给个淡底让深色图标也能看清
          background: rgba(255, 255, 255, 0.06);
          border-radius: 5px;
          padding: 2px;
          box-sizing: border-box;
        }
        .file-meta {
          flex: 1 1 auto;
          min-width: 0;
          .file-name {
            font-size: 12.5px;
            color: #d3d8de;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .file-sub {
            font-size: 11px;
            color: #8a9097;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            .file-time { color: #6f767e; }
          }
        }
        // 文件夹行尾的「进入」箭头
        .file-item-enter {
          flex: 0 0 auto;
          color: #6f767e;
          font-size: 14px;
          margin-left: 4px;
        }
      }
    }
  }
  .time-box {
    white-space: nowrap;
    margin-right: 14px;
  }
  // 顶栏日期：点击展开日历面板，hover / 展开态给出反馈
  .date-trigger {
    cursor: pointer;
    border-radius: 4px;
    padding: 0 5px;
    transition: background 0.18s, color 0.18s;
    &:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
    &.active { background: rgba(141, 207, 255, 0.22); color: #fff; }
  }
  // 天气动画图标：放在顶部正中与其他图标同规格，悬浮 title 给出完整详情
  .weather-inline {
    flex: 0 0 auto;
    width: 22px;
    height: 22px;
    cursor: pointer;
    border-radius: 50%;
    transition: background 0.18s, transform 0.18s;
    &:hover { background: rgba(255, 255, 255, 0.1); transform: scale(1.08); }
    &.active { background: rgba(51, 193, 214, 0.18); }
  }
  // 系统占用下拉：点击 sys-stats 展开「占用最高的前 5 个应用」
  .sys-dropdown {
    height: 100%;
    display: flex;
    align-items: center;
  }
  .sys-stats {
    font-size: 12px;
    color: #b9c0c7;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
    .sys-dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #00E5FF;
      margin-right: 5px;
      vertical-align: middle;
      box-shadow: 0 0 6px #00E5FF;
    }
    .sys-mem-detail {
      color: #8a9097;
      font-weight: 400;
      margin-left: 4px;
    }
    .sys-caret {
      margin-left: 4px;
      font-size: 11px;
      color: #8a9097;
      vertical-align: middle;
    }
    &:hover { color: #e6ebf0; }
  }
  .tool-box {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 2024;
    width: 60%;
    height: 70px;
    border-radius: 12px;
    background-color: rgba(225, 225, 225, 0.3);
    backdrop-filter: blur(15px);
    transition: all 0.5s;
    transform-origin: bottom center;
    &:hover {
      transform: translateX(-50%) scale(1.1);
    }
  }
  .desk-box {
    position: fixed;
    // 可见 / 可交互范围铺满全屏可用区：顶栏高 32px（留 8px），底部 Dock 占 90px（留 6px）
    top: 40px;
    left: 0;
    width: 100vw;
    height: calc(100vh - 136px);
    // 图标必须盖住环境效果层（env-effect-canvas z-index:1），否则放大镜会浮在
    // 立方体图标之上、却只采样到壁纸背景，形成「圆圈遮挡图标」的违和感。
    // 抬到 2 只为建立层叠顺序，不改变透明外壳的视觉（无边框 / 无底色）。
    z-index: 2;
    // 四种布局都不画外围边框 / 底色，应用图标直接浮在壁纸上；
    // 只保留定位、尺寸与滚动，视觉边界由布局自身的导线 / 立方体 / 图标构成
    // 桌面快捷方式数量不定，超出可视区时滚动而不是溢出到壁纸外
    overflow-y: auto;
    &::-webkit-scrollbar {
      width: 6px;
    }
    &::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.25);
      border-radius: 3px;
    }
  }
  // 其余九种布局：画框同样铺满全屏可用区（不再居中、不再按百分比缩放）。
  // 顶栏 32px + 8px 留白 => top 40px；底部 Dock 90px + 6px 留白 => 底 96px；
  // 宽度铺满 100vw。画布内部按实测尺寸铺满，不滚动。
  // 注意：各布局的「图标自身大小」已与画框尺寸解耦（用固定参考值/封顶），
  // 画框变大只会让分布范围铺开，不会把图标一起放大。
  .desk-box.is-centered {
    top: 40px;
    left: 0;
    width: 100vw;
    height: calc(100vh - 136px);
    overflow: hidden;
    // 画框只用于定位与裁剪，不渲染边框和底色（外围保持完全透明）

    // Dock（.tool-box）隐藏后底部空出来了：画框直接向底边延伸，只留 6px 呼吸，
    // 布局拿到的真实高度变大 90px，图标/方块群按新画框重新铺开。
    // 特异性与 .desk-box.is-centered 相同，靠位置在后生效。
    &.no-dock {
      height: calc(100vh - 46px);
    }
  }
  .background {
    width: 100%;
    height: 100%;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: -1;
    background-color: transparent;
  }

  /* 轻体验：窗口里只剩壁纸，把它提到正常层级，保证任何容器背景都盖不住它 */
  &.is-lite {
    .background {
      z-index: 0;
    }
  }
}

/* ---------- 轻体验的极简控制条 ---------- */
.lite-bar {
  position: fixed;
  top: 18px;
  right: 18px;
  z-index: 3000;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 8px 6px 12px;
  border-radius: 999px;
  background: rgba(12, 16, 22, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(18px) saturate(140%);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.3);
  /* 默认透明但仍可被鼠标命中：作为右上角呼出热区，悬停或鼠标移动时浮现 */
  opacity: 0;
  transform: translateY(-6px);
  transition: opacity 0.22s ease, transform 0.22s ease;
  /* 完全隐藏时关掉滤镜与投影：opacity:0 的 backdrop-filter 仍会在壁纸上留一块模糊光斑 */
  &:not(.visible) {
    backdrop-filter: none;
    box-shadow: none;
  }
  &.visible {
    opacity: 1;
    transform: translateY(0);
  }
  .lite-tip {
    margin-right: 6px;
    font-size: 12px;
    letter-spacing: 0.6px;
    color: rgba(255, 255, 255, 0.72);
  }
  .lite-btn {
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    color: rgba(255, 255, 255, 0.9);
    cursor: pointer;
    transition: background-color 0.18s, color 0.18s, transform 0.18s;
    i {
      font-size: 17px;
    }
    &:hover {
      background: rgba(255, 255, 255, 0.18);
      color: #fff;
      transform: translateY(-1px) scale(1.06);
    }
    &:active {
      transform: translateY(0) scale(0.94);
      background: rgba(255, 255, 255, 0.26);
    }
  }
}
</style>
