<template>
  <div class="setting">
    <el-container>
      <el-aside class="setting-aside" style="width: 136px;">
        <el-menu
          class="el-menu-vertical-demo"
          :default-active="activeIndex"
          style="width: 136px;background: transparent;border: none;"
          @select="handleSelect"
        >
          <el-menu-item index="1">
            <i class="el-icon-picture-outline-round"></i>
            <span slot="title">{{ $t('menu.background') }}</span>
          </el-menu-item>
          <el-menu-item index="2">
            <i class="el-icon-menu"></i>
            <span slot="title">{{ $t('menu.apps') }}</span>
          </el-menu-item>
          <el-menu-item index="3">
            <i class="el-icon-s-grid"></i>
            <span slot="title">{{ $t('menu.deskLayout') }}</span>
          </el-menu-item>
          <el-menu-item index="4">
            <i class="el-icon-magic-stick"></i>
            <span slot="title">{{ $t('menu.visualizer') }}</span>
          </el-menu-item>
          <el-menu-item index="5">
            <i class="el-icon-guide"></i>
            <span slot="title">{{ $t('menu.mode') }}</span>
          </el-menu-item>
          <el-menu-item index="6">
            <i class="el-icon-setting"></i>
            <span slot="title">{{ $t('menu.general') }}</span>
          </el-menu-item>
          <el-menu-item index="7">
            <i class="el-icon-user"></i>
            <span slot="title">{{ $t('menu.catchlightPet') }}</span>
          </el-menu-item>
        </el-menu>
      </el-aside>
      <el-container class="setting-main">
        <!-- 背景：按图片 / 视频 / 网页 分类，支持右键收藏进自动切换列表与删除 -->
        <div v-if="activeIndex==='1'" class="bg">
          <!-- 自动切换：只轮播右键加入列表（favorite）的背景 -->
          <div class="bg-autoswitch">
            <div class="bg-autoswitch-head">
              <span class="bg-as-title">{{ $t('bg.autoSwitch.title') }}</span>
              <el-switch
                v-model="settings.autoSwitchEnabled"
                @change="onSettingChange('autoSwitchEnabled', $event)"
              ></el-switch>
            </div>
            <div class="bg-autoswitch-row">
              <span class="bg-as-label">{{ $t('bg.autoSwitch.interval') }}</span>
              <el-slider
                v-model="settings.autoSwitchInterval"
                :min="autoSwitchLimits.min"
                :max="autoSwitchLimits.max"
                :step="autoSwitchLimits.step"
                size="small"
                style="width: 180px;"
                :disabled="!settings.autoSwitchEnabled"
                @change="onSettingChange('autoSwitchInterval', $event)"
              ></el-slider>
              <span class="bg-as-value">{{ autoIntervalText }}</span>
            </div>
            <div class="bg-autoswitch-tip">{{ $t('bg.autoSwitch.tip', { count: favoriteCount }) }}</div>
          </div>
          <div class="bg-transition">
            <span class="bg-transition-label">{{ $t('bg.transition.label') }}</span>
            <el-select
              v-model="settings.bgTransition"
              size="small"
              style="width: 150px;"
              @change="onSettingChange('bgTransition', $event)"
            >
              <el-option
                v-for="t in bgTransitions"
                :key="t"
                :label="$t('bg.transition.' + t)"
                :value="t"
              ></el-option>
            </el-select>
            <span class="bg-transition-tip">{{ $t('bg.transition.tip') }}</span>
          </div>
          <div class="bg-tabs">
            <span :class="['bg-tab', bgType==='image' ? 'active' : '']" @click="bgType='image'">{{ $t('bg.tab.image') }}</span>
            <span :class="['bg-tab', bgType==='video' ? 'active' : '']" @click="bgType='video'">{{ $t('bg.tab.video') }}</span>
            <span :class="['bg-tab', bgType==='html' ? 'active' : '']" @click="bgType='html'">{{ $t('bg.tab.html') }}</span>
            <!-- 复用 Wallpaper Engine 已有的壁纸库：扫描其项目目录里的 project.json -->
            <el-button
              class="bg-import-we"
              size="mini"
              icon="el-icon-folder-opened"
              :loading="importingWe"
              @click="importWeWallpapers"
            >{{ $t('bg.importWe.button') }}</el-button>
          </div>
          <div class="bg-web-toggle">
            <el-switch
              v-model="settings.allowWeWebWallpaper"
              @change="onSettingChange('allowWeWebWallpaper', $event)"
            ></el-switch>
            <span class="bg-web-toggle-label">{{ $t('bg.importWe.allowWeb') }}</span>
            <span class="bg-web-toggle-hint">{{ $t('bg.importWe.allowWebHint') }}</span>
          </div>
          <div class="bg-list">
            <div
              class="bg-item"
              v-for="item in filteredBgList"
              :key="item.path"
              :class="{ favorite: !!item.favorite }"
              @contextmenu.prevent.stop="openBgMenu($event, item)"
            >
              <div class="bg-thumb" :class="item.checked ? 'checked' : ''" @click="handleCheck(item)">
                <img :src="resolveSrc(item.icon)" alt="">
                <span v-if="item.favorite" class="bg-fav" :title="$t('bg.favorite.badge')">
                  <i class="el-icon-star-on"></i>
                </span>
              </div>
              <div class="bg-name" :title="item.name" @click="handleCheck(item)">{{ item.name }}</div>
            </div>
            <div class="bg-item bg-add" @click="addBg" @contextmenu.prevent>
              <div class="bg-thumb">
                <img src="../assets/icon/icons8-加-100.png" alt="">
              </div>
              <div class="bg-name">{{ $t('bg.add', { type: tabLabel }) }}</div>
            </div>
          </div>
        </div>
        <div v-else-if="activeIndex==='2'" class="application">
          <!-- 应用默认来自 Windows 桌面快捷方式，可同步、编辑图标 / 路径，也可手动新增 -->
          <div class="app-source-hint">{{ $t('apps.sourceHint') }}</div>
          <div class="app-toolbar">
            <el-button size="small" icon="el-icon-refresh" @click="syncDesktopApps(true)">{{ $t('apps.syncDesktop') }}</el-button>
            <span class="app-count">{{ $t('apps.count', { count: applicationList.length }) }}</span>
            <span class="app-dock-toggle">
              <el-switch
                v-model="settings.dockVisible"
                @change="onSettingChange('dockVisible', $event)"
              ></el-switch>
              <span class="app-dock-label">{{ $t('apps.dockVisible') }}</span>
              <span class="app-dock-hint">{{ $t('apps.dockVisibleHint') }}</span>
            </span>
          </div>
          <div
            class="app-item"
            v-for="(item, index) in applicationList"
            :key="(item.path || '') + index"
            :title="appPathTitle(item)"
            @click="editApp(index)"
          >
            <img :src="resolveAppIcon(item.icon, defaultAppIcon)" alt="">
            <div class="app-item-name">{{ item.name }}</div>
            <div class="app-item-path">{{ item.target || item.path }}</div>
            <div class="delete-item" @click.stop="deleteApp(item, index)">
              <i class="el-icon-error"></i>
            </div>
          </div>
          <div class="app-item" style="cursor: pointer;" @click="addApp">
            <img src="../assets/icon/icons8-加-100.png" alt="">
            <div>{{ $t('apps.add') }}</div>
          </div>
        </div>
        <!-- 布局：从「常规」提升为一级菜单，与背景/应用同级；布局卡片与参数集中在此 -->
        <div v-else-if="activeIndex==='3'" class="general desk-layout">
          <div class="general-block">
            <div class="icon-title">{{ $t('general.deskArea') }}</div>
            <!-- 桌面布局：与「背景」一致的缩略图卡片网格，GIF 快照预览动效，点击即切换 -->
            <div class="layout-list">
              <div
                class="layout-item"
                v-for="item in deskLayouts"
                :key="item.value"
                :class="settings.deskLayout === item.value ? 'checked' : ''"
                @click="onSettingChange('deskLayout', item.value)"
              >
                <div class="layout-thumb">
                  <img :src="'./layout-thumbs/' + item.value + '.gif'" :alt="$t('general.deskLayout.' + item.value)">
                </div>
                <div class="layout-name">{{ $t('general.deskLayout.' + item.value) }}</div>
              </div>
            </div>
            <div class="general-row layout-hint-row">
              <span class="general-hint">{{ $t('general.deskLayoutHint') }}</span>
            </div>
            <!-- 所有布局的画框统一铺满全屏可用区，图标自身大小固定，不随画框放大 -->
            <div class="general-row">
              <span class="general-hint">{{ $t('general.deskSizeHint') }}</span>
            </div>
            <!-- 3D 晶格：每隔一段时间自动波动一次；关闭后连手动触发也一并停用 -->
            <template v-if="settings.deskLayout === 'lattice'">
              <div class="general-row">
                <span class="general-label">{{ $t('general.latticeWave') }}</span>
                <el-switch
                  v-model="settings.latticeWaveEnabled"
                  @change="onSettingChange('latticeWaveEnabled', $event)"
                ></el-switch>
                <span class="general-hint">{{ $t('general.latticeWaveHint') }}</span>
              </div>
              <div v-if="settings.latticeWaveEnabled" class="general-row">
                <span class="general-label">{{ $t('general.latticeWaveInterval') }}</span>
                <el-slider
                  v-model="settings.latticeWaveInterval"
                  :min="latticeWaveLimits.min"
                  :max="latticeWaveLimits.max"
                  :step="1"
                  size="small"
                  style="width: 150px;"
                  @change="onSettingChange('latticeWaveInterval', $event)"
                ></el-slider>
                <span class="general-value">{{ settings.latticeWaveInterval }}s</span>
              </div>
            </template>
          </div>
        </div>
        <!-- 律动效果：只做效果文件切换，显示参数（开关/透明度/大小）在音乐播放器内调整 -->
        <div v-else-if="activeIndex==='4'" class="viz">
          <div class="viz-tip" v-html="$t('viz.tip')"></div>
          <div class="viz-list">
            <div
              class="viz-item"
              v-for="fx in vizEffects"
              :key="fx.id"
              :class="fx.id === viz.effectId ? 'checked' : ''"
              @click="selectVizEffect(fx)"
            >
              <div class="viz-thumb">
                <i :class="vizIcon(fx)"></i>
                <span class="viz-badge" v-if="fx.builtin">{{ $t('common.builtin') }}</span>
                <span class="viz-badge viz-badge-kind" v-else>{{ fx.kind === 'html' ? 'HTML' : 'JS' }}</span>
              </div>
              <div class="viz-name" :title="fx.path || $tt(fx.desc) || $tt(fx.name)">{{ $tt(fx.name) }}</div>
              <div v-if="!fx.builtin" class="viz-del" @click.stop="removeVizEffect(fx)" :title="$t('common.delete')">
                <i class="el-icon-error"></i>
              </div>
            </div>
          </div>
        </div>
        <!-- 体验模式：轻体验只留壁纸，沉浸式体验是完整桌面 -->
        <div v-else-if="activeIndex==='5'" class="mode">
          <div class="mode-tip">{{ $t('mode.tip') }}</div>
          <div class="mode-list">
            <div
              class="mode-card"
              :class="{ active: experienceMode === 'lite' }"
              @click="switchExperience('lite')"
            >
              <div class="mode-icon"><i class="el-icon-picture-outline"></i></div>
              <div class="mode-info">
                <div class="mode-name">{{ $t('mode.lite.name') }} <span class="mode-badge">{{ $t('mode.lite.badge') }}</span></div>
                <div class="mode-desc">{{ $t('mode.lite.desc') }}</div>
              </div>
              <i v-if="experienceMode === 'lite'" class="el-icon-success mode-check"></i>
            </div>
            <div
              class="mode-card"
              :class="{ active: experienceMode === 'deep' }"
              @click="switchExperience('deep')"
            >
              <div class="mode-icon"><i class="el-icon-s-platform"></i></div>
              <div class="mode-info">
                <div class="mode-name">{{ $t('mode.deep.name') }} <span class="mode-badge">{{ $t('mode.deep.badge') }}</span></div>
                <div class="mode-desc">{{ $t('mode.deep.desc') }}</div>
              </div>
              <i v-if="experienceMode === 'deep'" class="el-icon-success mode-check"></i>
            </div>
          </div>
          <div class="mode-note">{{ $t('mode.note') }}</div>
        </div>
        <!-- 常规：界面语言 + 参数型设置（播放/声音、交互、电源、快捷键） -->
        <div v-else-if="activeIndex==='6'" class="general">
          <div class="general-block">
            <div class="icon-title">{{ $t('common.language') }}</div>
            <div class="general-row">
              <el-select :value="$locale.locale" size="small" style="width: 160px;" @change="onLanguageChange">
                <el-option v-for="loc in $locales" :key="loc.value" :label="loc.label" :value="loc.value"></el-option>
              </el-select>
              <span class="general-hint">{{ $t('common.languageHint') }}</span>
            </div>
          </div>
          <!-- 授权激活：状态从主进程读取；解绑本机后 App.vue 会立刻弹出激活引导 -->
          <div class="general-block">
            <div class="icon-title">{{ $t('license.title') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('license.status') }}</span>
              <span class="general-value" :class="licenseStatus.activated || licenseStatus.devMode ? 'license-ok' : 'license-bad'">{{ licenseStatusText }}</span>
              <span class="general-hint">{{ licenseHint }}</span>
            </div>
            <div v-if="licenseStatus.activated || licenseStatus.devMode" class="general-row">
              <span class="general-label">{{ $t('license.codeId') }}</span>
              <span class="general-value">{{ licenseStatus.codeId || '—' }}</span>
              <span class="general-hint">{{ licenseStatus.name }}</span>
            </div>
            <div v-if="licenseStatus.activated" class="general-row">
              <span class="general-label">{{ $t('license.seats') }}</span>
              <span class="general-value">{{ licenseStatus.seatsUsed }} / {{ licenseStatus.seats }}</span>
              <span class="general-hint">{{ $t('license.seatsHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('license.device') }}</span>
              <span class="general-value license-device-id">{{ licenseStatus.deviceId || '—' }}</span>
              <el-button
                v-if="licenseStatus.activated"
                size="mini"
                @click="onLicenseDeactivate"
              >{{ $t('license.deactivate') }}</el-button>
            </div>
          </div>
          <!-- 顶栏天气：Open-Meteo 免密钥接口，主进程代理请求，30 分钟低频刷新 -->
          <div class="general-block">
            <div class="icon-title">{{ $t('general.weather.title') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.weather.enabled') }}</span>
              <el-switch v-model="settings.weatherEnabled" @change="onSettingChange('weatherEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.weather.hint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.weather.mode') }}</span>
              <el-select
                :value="settings.weatherAutoLocate ? 'auto' : 'city'"
                size="small"
                style="width: 160px;"
                :disabled="!settings.weatherEnabled"
                @change="onWeatherModeChange"
              >
                <el-option :label="$t('general.weather.modeAuto')" value="auto"></el-option>
                <el-option :label="$t('general.weather.modeCity')" value="city"></el-option>
              </el-select>
              <span class="general-hint">{{ $t('general.weather.modeHint') }}</span>
            </div>
            <div v-if="settings.weatherAutoLocate" class="general-row">
              <span class="general-label">{{ $t('general.weather.location') }}</span>
              <span class="general-value">{{ locationText }}</span>
              <el-button
                size="mini"
                :loading="locating"
                :disabled="!settings.weatherEnabled"
                @click="loadCurrentLocation(true)"
              >{{ $t('general.weather.relocate') }}</el-button>
              <span class="general-hint">{{ $t('general.weather.locationHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.weather.city') }}</span>
              <el-input
                :value="settings.weatherCity"
                size="small"
                style="width: 160px;"
                :disabled="!settings.weatherEnabled || settings.weatherAutoLocate"
                :placeholder="$t('general.weather.cityPlaceholder')"
                @change="onSettingChange('weatherCity', $event)"
              ></el-input>
              <span class="general-hint">{{ settings.weatherAutoLocate ? $t('general.weather.cityFallbackHint') : $t('general.weather.cityHint') }}</span>
            </div>
          </div>
          <!-- 桌面环境效果：雨 / 雪 / 闪电 / 樱花，叠加在壁纸上的自主粒子特效 -->
          <div class="general-block">
            <div class="icon-title">{{ $t('envEffect.title') }}</div>
            <div class="general-row">
              <el-select
                :value="settings.envEffect"
                size="small"
                style="width: 160px;"
                @change="onSettingChange('envEffect', $event)"
              >
                <el-option
                  v-for="t in envEffects"
                  :key="t"
                  :label="$t('envEffect.' + t)"
                  :value="t"
                ></el-option>
              </el-select>
              <span class="general-hint">{{ $t('envEffect.hint') }}</span>
            </div>
          </div>
          <!-- 鼠标跟随效果：涟漪 / 放大镜，与环境效果分开且可同时开启 -->
          <div class="general-block">
            <div class="icon-title">{{ $t('mouseEffect.title') }}</div>
            <div class="general-row">
              <el-select
                :value="settings.mouseEffect"
                size="small"
                style="width: 160px;"
                @change="onSettingChange('mouseEffect', $event)"
              >
                <el-option
                  v-for="t in mouseEffects"
                  :key="t"
                  :label="$t('envEffect.' + t)"
                  :value="t"
                ></el-option>
              </el-select>
              <span class="general-hint">{{ $t('mouseEffect.hint') }}</span>
            </div>
          </div>
          <div class="general-block">
            <div class="icon-title">{{ $t('general.playback') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.volume') }}</span>
              <el-slider
                v-model="settings.wallpaperVolume"
                :min="0"
                :max="100"
                :disabled="settings.wallpaperMuted"
                style="width: 190px;"
                @change="onSettingChange('wallpaperVolume', $event)"
              ></el-slider>
              <span class="general-value">{{ settings.wallpaperVolume }}%</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.muted') }}</span>
              <el-switch v-model="settings.wallpaperMuted" @change="onSettingChange('wallpaperMuted', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.mutedHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.paused') }}</span>
              <el-switch v-model="paused" @change="onPausedChange"></el-switch>
              <span class="general-hint">{{ $t('general.pausedHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.interaction') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.mouseClick') }}</span>
              <el-switch v-model="settings.mouseClickEnabled" @change="onSettingChange('mouseClickEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.mouseClickHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.perf') }}</span>
              <el-select
                v-model="settings.performanceMode"
                size="small"
                style="width: 140px;"
                @change="onSettingChange('performanceMode', $event)"
              >
                <el-option :label="$t('general.perf.high')" value="high"></el-option>
                <el-option :label="$t('general.perf.balanced')" value="balanced"></el-option>
                <el-option :label="$t('general.perf.powersave')" value="powersave"></el-option>
              </el-select>
              <span class="general-hint">{{ $t('general.perfHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.visualEffects') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.dialogMotion') }}</span>
              <el-switch v-model="settings.dialogMotionEnabled" @change="onSettingChange('dialogMotionEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.dialogMotionHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.windowFeedback') }}</span>
              <el-switch v-model="settings.windowFeedbackEnabled" @change="onSettingChange('windowFeedbackEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.windowFeedbackHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.catchlightPet') }}</span>
              <el-switch v-model="settings.catchlightPetEnabled" @change="onSettingChange('catchlightPetEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.catchlightPetHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.update.title') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.update.current') }}</span>
              <span class="general-value">v{{ appVersion }}</span>
              <el-button
                size="small"
                :loading="updateState.checking || updateState.downloading"
                @click="onCheckUpdate"
              >{{ $t('general.update.check') }}</el-button>
              <el-button
                v-if="updateState.downloaded"
                size="small"
                type="primary"
                @click="onInstallUpdate"
              >{{ $t('general.update.install') }}</el-button>
              <span class="general-hint">{{ updateHint }}</span>
            </div>
            <div v-if="updateState.downloading" class="general-row">
              <span class="general-label">{{ $t('general.update.downloading') }}</span>
              <el-progress
                :percentage="updateState.progress"
                :stroke-width="8"
                style="width: 220px;"
              ></el-progress>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.assets.title') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.assets.downloaded') }}</span>
              <span class="general-value">{{ assetSummary }}</span>
              <el-button
                size="small"
                :disabled="assetCount === 0"
                @click="onClearAssets"
              >{{ $t('general.assets.clear') }}</el-button>
              <span class="general-hint">{{ $t('general.assets.hint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.power') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.batteryPause') }}</span>
              <el-switch v-model="settings.pauseOnBattery" @change="onSettingChange('pauseOnBattery', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.batteryPauseHint') }}</span>
            </div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.sleepResume') }}</span>
              <el-switch v-model="settings.resumeAfterSleep" @change="onSettingChange('resumeAfterSleep', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.sleepResumeHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('general.shortcuts') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.shortcutsEnable') }}</span>
              <el-switch v-model="settings.shortcutsEnabled" @change="onSettingChange('shortcutsEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.shortcutsEnableHint') }}</span>
            </div>
            <div class="shortcut-list">
              <div><kbd>Ctrl + Alt + P</kbd><span>{{ $t('general.shortcut.pause') }}</span></div>
              <div><kbd>Ctrl + Alt + N</kbd><span>{{ $t('general.shortcut.next') }}</span></div>
              <div><kbd>Ctrl + Alt + M</kbd><span>{{ $t('general.shortcut.mute') }}</span></div>
              <div><kbd>Ctrl + Alt + L</kbd><span>{{ $t('general.shortcut.mode') }}</span></div>
            </div>
          </div>
        </div>

        <!-- 眸光伙伴：桌面右下角的 Catchlight 角色，模型切换 + 尺寸调节 -->
        <div v-else-if="activeIndex==='7'" class="general pet-panel">
          <div class="general-block">
            <div class="icon-title">{{ $t('pet.title') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('general.catchlightPet') }}</span>
              <el-switch v-model="settings.catchlightPetEnabled" @change="onSettingChange('catchlightPetEnabled', $event)"></el-switch>
              <span class="general-hint">{{ $t('general.catchlightPetHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('pet.modelTitle') }}</div>
            <div class="pet-models">
              <div
                v-for="m in petModels"
                :key="m.id"
                class="pet-model"
                :class="{ selected: settings.catchlightPetModel === m.id }"
                @click="onPetModelSelect(m)"
              >
                <div class="pet-model-thumb">
                  <img v-if="petThumbFor(m)" :src="petThumbFor(m)" alt="" draggable="false">
                  <span v-else class="pet-model-noimg">{{ (m.name || '?').slice(0, 1) }}</span>
                </div>
                <div class="pet-model-name">{{ m.name }}</div>
                <div class="pet-model-tag">{{ m.builtin ? $t('pet.builtin') : $t('pet.imported') }}</div>
                <button
                  v-if="!m.builtin"
                  class="pet-model-del"
                  :title="$t('pet.delete')"
                  @click.stop="onPetModelDelete(m)"
                >×</button>
              </div>
            </div>
            <div class="general-row pet-model-actions">
              <el-button size="small" :loading="petImporting" @click="onPetModelImport">{{ $t('pet.import') }}</el-button>
              <span class="general-hint">{{ $t('pet.modelHint') }}</span>
            </div>
          </div>

          <div class="general-block">
            <div class="icon-title">{{ $t('pet.sizeTitle') }}</div>
            <div class="general-row">
              <span class="general-label">{{ $t('pet.scale') }}</span>
              <el-slider
                v-model="settings.catchlightPetW"
                :min="petSizeLimits.wMin"
                :max="petSizeLimits.wMax"
                :step="10"
                size="small"
                style="width: 220px;"
                @input="onPetSizeInput"
                @change="onPetSizeScale"
              ></el-slider>
              <span class="general-value">{{ settings.catchlightPetW }} × {{ settings.catchlightPetH }}</span>
            </div>
            <div class="general-hint pet-size-hint">{{ $t('pet.sizeHint') }}</div>
          </div>
        </div>
      </el-container>
    </el-container>

    <!-- 添加网页弹窗 -->
    <el-dialog
      :title="$t('dialog.web.title')"
      :visible.sync="htmlVisible"
      width="40%"
      :modal="false"
      :destroy-on-close="true"
      :close-on-click-modal="false"
      :append-to-body="true"
      custom-class="setting-sub-dialog"
    >
      <el-form label-width="80px">
        <el-form-item :label="$t('dialog.web.name')">
          <el-input v-model="htmlForm.name" :placeholder="$t('dialog.web.namePlaceholder')"></el-input>
        </el-form-item>
        <el-form-item :label="$t('dialog.web.url')">
          <el-input v-model="htmlForm.url" :placeholder="$t('dialog.web.urlPlaceholder')"></el-input>
        </el-form-item>
      </el-form>
      <span slot="footer" class="dialog-footer">
        <el-button @click="htmlVisible = false">{{ $t('common.cancel') }}</el-button>
        <el-button type="primary" @click="addHtmlConfirm">{{ $t('common.confirm') }}</el-button>
      </span>
    </el-dialog>

    <el-dialog
      :title="appEditIndex >= 0 ? $t('dialog.app.titleEdit') : $t('dialog.app.title')"
      :visible.sync="appConfigVisible"
      width="46%"
      :modal="false"
      :destroy-on-close="true"
      :close-on-click-modal="false"
      :append-to-body="true"
      custom-class="setting-sub-dialog"
    >
      <div class="icon-title">{{ $t('dialog.app.fromDesktop') }}</div>
      <el-select
        v-model="desktopPick"
        filterable
        clearable
        style="width: 100%; margin-bottom: 12px;"
        :placeholder="$t('dialog.app.fromDesktopPlaceholder')"
        @change="applyDesktopPick"
      >
        <el-option v-for="d in desktopApps" :key="d.path" :label="d.name" :value="d.path"></el-option>
      </el-select>
      <div class="icon-title">{{ $t('dialog.app.name') }}</div>
      <el-input v-model="appForm.name" style="margin-bottom: 12px;" :placeholder="$t('dialog.app.namePlaceholder')"></el-input>
      <div class="icon-title">{{ $t('dialog.app.path') }}</div>
      <div class="app-path-row">
        <el-input v-model="appForm.path" :placeholder="$t('dialog.app.pathPlaceholder')"></el-input>
        <el-button @click="selectAppPath" type="primary">{{ $t('dialog.app.choosePath') }}</el-button>
      </div>
      <template v-if="appForm.target">
        <div class="icon-title">{{ $t('dialog.app.target') }}</div>
        <div class="app-target" :title="appForm.target">{{ appForm.target }}</div>
      </template>
      <div class="icon-title">{{ $t('dialog.app.icon') }}</div>
      <div class="app-icon-row">
        <img class="icon-preview" :src="resolveAppIcon(appForm.icon, defaultAppIcon)" alt="">
        <el-button size="small" @click="pickLocalIcon">{{ $t('dialog.app.iconLocal') }}</el-button>
        <span class="app-icon-hint">{{ $t('dialog.app.iconHint') }}</span>
      </div>
      <div class="icon-list">
        <el-avatar
          v-for="(icon, index) in iconList"
          :key="index"
          :src="icon.url"
          :class="icon.selected ? 'selected icon-item' : 'icon-item'"
          @click.native="selectIcon(icon, index)"
        ></el-avatar>
      </div>
      <span slot="footer" class="dialog-footer">
        <el-button @click="appConfigVisible = false">{{ $t('common.cancel') }}</el-button>
        <el-button type="primary" @click="handleConfirm">{{ $t('common.confirm') }}</el-button>
      </span>
    </el-dialog>

    <!-- 背景卡片右键菜单：相对 .setting 定位，避免弹窗 transform / 滚动影响坐标 -->
    <transition name="setting-menu">
      <div
        v-show="bgMenu.visible"
        ref="bgMenu"
        class="bg-context-menu"
        :style="bgMenuStyle"
        @click.stop
        @contextmenu.stop
      >
        <div class="bg-context-head" :title="bgMenu.item && bgMenu.item.name">{{ bgMenuTitle }}</div>
        <div class="bg-context-item" @click="toggleFavorite(bgMenu.item)">
          <i :class="[bgMenu.item && bgMenu.item.favorite ? 'el-icon-star-off' : 'el-icon-star-on', bgMenu.item && bgMenu.item.favorite ? 'muted' : '']"></i>
          <span>{{ bgMenu.item && bgMenu.item.favorite ? $t('bg.menu.unfavorite') : $t('bg.menu.favorite') }}</span>
        </div>
        <div class="bg-context-item danger" @click="deleteBg(bgMenu.item)">
          <i class="el-icon-delete"></i>
          <span>{{ $t('common.delete') }}</span>
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import videoIcon from '../assets/icon/icons8-imovie-100.png'
import webIcon from '../assets/icon/icons8-brave-web-browser-100.png'
// 眸光伙伴内置模型的对应角色图（3:4 透明底，选中项卡片展示）
import petThumbLan from '../assets/pet/lan.png'
import petThumbLinai from '../assets/pet/linai.png'
import petThumbFeibi from '../assets/pet/feibi.png'
import petThumbPhrolova from '../assets/pet/phrolova.png'
import petThumbLupa from '../assets/pet/lupa.png'
import { DEFAULT_APP_ICON, getIconAssets, resolveAppIcon } from '@/utils/appIcon.js'
import { DEFAULT_VISUALIZER, readVisualizer, writeVisualizer, getAllEffects } from '@/utils/visualizerConfig.js'
import { MODE_LITE, readExperienceMode, writeExperienceMode } from '@/utils/experienceMode.js'
import {
  APP_SETTINGS_CHANGED,
  PLAYBACK_CHANGED,
  DEFAULT_SETTINGS,
  DESK_LAYOUTS,
  LATTICE_WAVE_LIMITS,
  AUTO_SWITCH_LIMITS,
  ENV_EFFECTS,
  MOUSE_EFFECTS,
  BG_TRANSITIONS,
  PET_SIZE_LIMITS,
  petSizeForWidth,
  readSettings,
  updateSettings,
  getRuntimePaused,
  randomizeDialogMotion,
  emitWallpaperCommand
} from '@/utils/appSettings.js'
import { dedupeBgList } from '@/utils/bgList.js'
import { reloadDb } from '@/utils/datastore.js'
import { fetchLicenseStatus, broadcastLicense, LICENSE_CHANGED } from '@/utils/licenseState.js'

// 切换界面语言会重建设置面板（Element UI 内置文案不是响应式的，必须重建才刷新）。
// 用模块级变量记住当前分组，重建后停留在用户原来所在的页，不跳回第一组。
let rememberedTab = '1'

function blankAppForm() {
  return {
    name: '', path: '', lnkPath: '', target: '', args: '', cwd: '',
    icon: '', iconManual: false, isUrl: false, source: 'manual', key: ''
  }
}

// Windows 路径大小写不敏感、分隔符混用，统一后再做去重
function normAppPath(p) {
  return String(p || '').replace(/\\/g, '/').toLowerCase()
}

export default {
  name: '',
  components: {},
  props: {},
  data() {
    return {
      appConfigVisible: false,
      htmlVisible: false,
      htmlForm: { name: '', url: '' },
      activeIndex: rememberedTab,
      bgType: 'image', // 'image' | 'video' | 'html'
      bgList: [],
      // 导入 Wallpaper Engine 壁纸目录的进行中状态（按钮 loading，防重复点击）
      importingWe: false,
      applicationList: [],
      iconList: [],
      // 桌面快捷方式候选（添加 / 编辑应用时的默认数据源）
      desktopApps: [],
      desktopPick: '',
      // 眸光伙伴：可选角色模型列表 / 导入中状态
      petModels: [],
      petThumbs: {
        'builtin:lan': petThumbLan,
        'builtin:linai': petThumbLinai,
        'builtin:feibi': petThumbFeibi,
        'builtin:phrolova': petThumbPhrolova,
        'builtin:lupa': petThumbLupa
      },
      petImporting: false,
      petSizeLimits: PET_SIZE_LIMITS,
      // -1 = 新增，>=0 = 编辑 applicationList 中对应下标
      appEditIndex: -1,
      appForm: blankAppForm(),
      defaultAppIcon: DEFAULT_APP_ICON,
      appSeedStarted: false,
      defaultVideoIcon: videoIcon,
      defaultWebIcon: webIcon,
      // 律动效果（与音乐播放器共用 music.json 的 visualizer 字段）
      viz: Object.assign({}, DEFAULT_VISUALIZER),
      // 体验模式：'lite' 轻体验 / 'deep' 沉浸式体验
      experienceMode: 'deep',
      // 常规参数：settings 为持久化设置，paused 是运行时状态（不写盘）
      settings: { ...DEFAULT_SETTINGS },
      // 当前 IP 定位结果（经纬度 + 城市），只在打开常规页 / 手动重新定位时拉取
      location: null,
      locating: false,
      latticeWaveLimits: LATTICE_WAVE_LIMITS,
      autoSwitchLimits: AUTO_SWITCH_LIMITS,
      envEffects: ENV_EFFECTS,
      mouseEffects: MOUSE_EFFECTS,
      bgTransitions: BG_TRANSITIONS,
      // 背景卡片右键菜单：visible / 屏幕坐标 / 目标背景项
      bgMenu: { visible: false, x: 0, y: 0, item: null },
      // 桌面布局卡片（值与全局 DESK_LAYOUTS 一致，顺序即展示顺序）
      deskLayouts: DESK_LAYOUTS.map(value => ({ value })),
      paused: false,
      // 自动更新：状态由主进程 electron-updater 推送，这里只做展示
      appVersion: '0.1.0',
      updateState: {
        checking: false,
        available: false,
        version: '',
        downloading: false,
        progress: 0,
        downloaded: false,
        error: '',
        lastResult: ''
      },
      updateHintKey: '',
      // 视频壁纸资源（按需下载）：已下载数量与占用空间
      assetCount: 0,
      assetBytes: 0,
      // 授权激活状态（真值在主进程）
      licenseStatus: {}
    }
  },
  computed: {
    // 自动更新的结果提示（按状态给出不同文案）
    updateHint() {
      const s = this.updateState || {}
      if (s.error) return s.error
      if (s.downloaded) return this.$t('general.update.ready', { version: s.version || '' })
      if (s.downloading) return this.$t('general.update.downloading')
      if (s.available) return this.$t('general.update.available', { version: s.version || '' })
      if (s.lastResult === 'latest') return this.$t('general.update.latest')
      return this.$t('general.update.hint')
    },
    // 已下载的视频壁纸资源占用
    assetSummary() {
      if (!this.assetCount) return this.$t('general.assets.none')
      const mb = (this.assetBytes / 1024 / 1024).toFixed(1)
      return this.$t('general.assets.summary', { count: this.assetCount, size: mb })
    },
    // 当前分类下的背景列表
    filteredBgList() {
      return (this.bgList || []).filter(i => i.type === this.bgType)
    },
    // 自动切换列表（favorite）里的背景数量
    favoriteCount() {
      return (this.bgList || []).filter(i => !!i.favorite).length
    },
    autoIntervalText() {
      const s = Number(this.settings.autoSwitchInterval) || 0
      if (s < 60) return s + 's'
      const m = Math.floor(s / 60)
      const sec = s % 60
      return sec ? `${m}m ${sec}s` : `${m}m`
    },
    bgMenuTitle() {
      const item = this.bgMenu && this.bgMenu.item
      return item ? (this.$tt(item.name || '') || '') : ''
    },
    // 右键菜单相对 .setting（position:relative）定位，避开弹窗 transform 对 fixed 的干扰
    bgMenuStyle() {
      return { left: this.bgMenu.x + 'px', top: this.bgMenu.y + 'px' }
    },
    // 把定位结果显示成「城市 纬度, 经度」；失败时给出明确提示而不是空白
    locationText() {
      const loc = this.location
      if (!loc || !Number.isFinite(Number(loc.lat)) || !Number.isFinite(Number(loc.lon))) {
        return this.$t('general.weather.locationUnknown')
      }
      const city = loc.city ? loc.city + ' · ' : ''
      const coords = `${Number(loc.lat).toFixed(4)}, ${Number(loc.lon).toFixed(4)}`
      return city + coords + (loc.stale ? ' · ' + this.$t('general.weather.locationStale') : '')
    },
    tabLabel() {
      return {
        image: this.$t('bg.tab.image'),
        video: this.$t('bg.tab.video'),
        html: this.$t('bg.tab.html')
      }[this.bgType] || ''
    },
    // 可选律动效果：内置效果 + 历史自定义效果（已不再提供添加入口）
    vizEffects() {
      return getAllEffects(this.viz)
    },
    // 授权状态文案：开发态 / 已激活 / 未激活三种
    licenseStatusText() {
      const s = this.licenseStatus || {}
      if (s.devMode) return this.$t('license.statusDev')
      return s.activated ? this.$t('license.statusActive') : this.$t('license.statusInactive')
    },
    licenseHint() {
      const s = this.licenseStatus || {}
      if (s.devMode) return this.$t('license.devHint')
      return s.activated ? this.$t('license.activeHint') : this.$t('license.inactiveHint')
    }
  },
  watch: {},
  async created() {
    // 每次打开设置面板抽一套弹窗动效：写在根节点上，主弹窗的入场动画就能读到，
    // 同一次会话里的子弹窗/确认框保持一致，下次打开再换一套。
    randomizeDialogMotion()
    // 每次打开设置面板都重新拉取磁盘配置：外部（启动合并、新壁纸注册、其它窗口）
    // 对 sysConfig 的改动无需重启应用即可生效。拉取失败会保留现有缓存。
    this._destroyed = false
    await reloadDb()
    // 弹窗是 destroy-on-close：await 期间用户可能已关闭面板。此时组件已销毁，
    // 继续 getData / 挂监听会把监听器泄漏到已销毁实例上（再无清理入口）。
    if (this._destroyed) return
    this.getData()
    this.loadIcons()
    // 应用列表默认取桌面快捷方式：首次静默同步一次，不打断用户
    this.initAppList()
    this.loadViz()
    this.experienceMode = readExperienceMode(this.mydb)
    this.settings = readSettings(this.mydb)
    this.paused = getRuntimePaused()
    // 打开时若停在常规页，顺带显示一次当前定位（6h 缓存，不会每次都打网络）
    if (this.activeIndex === '6' && this.settings.weatherEnabled && this.settings.weatherAutoLocate) {
      this.loadCurrentLocation()
    }
    // 快捷键 / 托盘改了设置或暂停状态，设置面板同步刷新
    this._onSettingsChanged = (e) => {
      this.settings = (e && e.detail) || readSettings(this.mydb)
    }
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    this._onPlaybackChanged = (e) => {
      this.paused = !!(e && e.detail && e.detail.paused)
    }
    window.addEventListener(PLAYBACK_CHANGED, this._onPlaybackChanged)
    // 托盘 / 自动切换改了壁纸后，本地列表同步刷新（选中框与收藏标记不滞后）
    this._onBgChanged = () => this.refreshBg()
    window.addEventListener('bg-changed', this._onBgChanged)
    // 自动更新状态由主进程推送（检查/下载进度）
    this._onUpdateStatus = (e) => {
      const d = (e && e.detail) || {}
      this.updateState = { ...this.updateState, ...d }
    }
    window.electronAPI.ipc.on('update-status', this._onUpdateStatus)
    this.loadUpdateState()
    this.loadAssetStatus()
    this.loadLicenseStatus()
    // 激活引导里完成激活后，设置页状态同步刷新
    this._onLicenseChanged = (e) => {
      const s = e && e.detail
      if (s) this.licenseStatus = s
    }
    window.addEventListener(LICENSE_CHANGED, this._onLicenseChanged)
  },
  beforeDestroy() {
    // 标记销毁：created 的 await reloadDb() 返回后据此跳过对已销毁实例的初始化
    this._destroyed = true
    if (this._onSettingsChanged) window.removeEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
    if (this._onPlaybackChanged) window.removeEventListener(PLAYBACK_CHANGED, this._onPlaybackChanged)
    if (this._onBgChanged) window.removeEventListener('bg-changed', this._onBgChanged)
    if (this._onUpdateStatus) {
      try { window.electronAPI.ipc.removeListener('update-status', this._onUpdateStatus) } catch (_e) { /* ignore */ }
      this._onUpdateStatus = null
    }
    if (this._onDocClick) document.removeEventListener('click', this._onDocClick)
    if (this._onDocContext) document.removeEventListener('contextmenu', this._onDocContext)
    if (this._onDocKey) document.removeEventListener('keydown', this._onDocKey)
    if (this._onDocScroll) document.removeEventListener('scroll', this._onDocScroll, true)
    if (this._onLicenseChanged) window.removeEventListener(LICENSE_CHANGED, this._onLicenseChanged)
  },
  mounted() {
    // 右键菜单：点空白处 / 右键别处 / Esc / 滚动时收起
    this._onDocClick = () => this.closeBgMenu()
    this._onDocContext = (e) => {
      const t = e && e.target
      if (!t || !t.closest || !t.closest('.bg-item')) this.closeBgMenu()
    }
    this._onDocKey = (e) => { if (e && e.key === 'Escape') this.closeBgMenu() }
    this._onDocScroll = () => this.closeBgMenu()
    document.addEventListener('click', this._onDocClick)
    document.addEventListener('contextmenu', this._onDocContext)
    document.addEventListener('keydown', this._onDocKey)
    document.addEventListener('scroll', this._onDocScroll, true)
  },
  activited() {},
  update() {},
  beforeRouteUpdate() {},
  methods: {
    // 模板里调用：解析应用图标（失败时用占位图）
    resolveAppIcon,
    // ---------- 授权激活 ----------
    async loadLicenseStatus() {
      try {
        const s = await fetchLicenseStatus()
        if (s) this.licenseStatus = s
      } catch (_e) { /* 查询失败保留上次状态，不误报未激活 */ }
    },
    async onLicenseDeactivate() {
      try {
        await this.$confirm(
          this.$t('license.deactivateConfirm'),
          this.$t('license.deactivate'),
          {
            type: 'warning',
            customClass: 'setting-sub-dialog',
            confirmButtonText: this.$t('license.deactivate'),
            cancelButtonText: this.$t('common.cancel')
          }
        )
      } catch (_e) {
        return // 用户取消
      }
      try {
        const r = await window.electronAPI.licenseDeactivate()
        if (r && r.ok) {
          this.licenseStatus = r
          broadcastLicense(r) // App.vue 收到后弹出激活引导
          this.$toast.info(this.$t('license.toast.deactivated'))
        }
      } catch (e) {
        this.$toast.error(String((e && e.message) || e))
      }
    },
    // ---------- 自动更新 ----------
    async loadUpdateState() {
      try {
        const s = await window.electronAPI.updateState()
        if (s && s.ok) this.updateState = { ...this.updateState, ...s }
      } catch (e) { /* ignore */ }
    },
    async onCheckUpdate() {
      if (this.updateState.downloading) return
      const r = await window.electronAPI.checkUpdate()
      if (!r) return
      if (r.code === 'dev-mode') {
        this.$toast.info(this.$t('general.update.devMode'))
        return
      }
      if (r.code === 'store-build') {
        this.$toast.info(this.$t('general.update.storeMode'))
        return
      }
      if (!r.ok && r.error) {
        this.$toast.error(r.error)
        return
      }
      this.updateState = { ...this.updateState, ...r }
      if (r.lastResult === 'latest') {
        this.$toast.success(this.$t('general.update.latest'))
      } else if (r.available) {
        this.$toast.success(this.$t('general.update.available', { version: r.version || '' }))
        // 有新版本就直接开始下载（autoDownload 已关，由用户这次点击授权）
        this.onDownloadUpdate()
      }
    },
    async onDownloadUpdate() {
      const r = await window.electronAPI.downloadUpdate()
      if (r && r.code === 'store-build') {
        this.$toast.info(this.$t('general.update.storeMode'))
        return
      }
      if (r && !r.ok && r.error) this.$toast.error(r.error)
    },
    async onInstallUpdate() {
      const r = await window.electronAPI.installUpdate()
      if (r && r.code === 'store-build') this.$toast.info(this.$t('general.update.storeMode'))
    },
    // ---------- 视频壁纸资源（按需下载） ----------
    async loadAssetStatus() {
      try {
        const r = await window.electronAPI.videoAssetStatus()
        if (!r || !r.ok) return
        const list = r.list || []
        this.assetCount = list.filter(a => a.downloaded).length
        this.assetBytes = list.reduce((n, a) => n + (a.downloaded ? (a.size || 0) : 0), 0)
      } catch (e) { /* ignore */ }
    },
    async onClearAssets() {
      try {
        const r = await window.electronAPI.clearVideoAssets()
        if (r && r.ok && r.removed > 0) {
          this.$toast.success(this.$t('general.assets.cleared', { count: r.removed }))
        } else {
          this.$toast.info(this.$t('general.assets.none'))
        }
        await this.loadAssetStatus()
      } catch (e) {
        this.$toast.error(String((e && e.message) || e))
      }
    },
    onLanguageChange(locale) {
      this.$setLocale(locale, this.mydb)
      const item = (this.$locales || []).find(l => l.value === locale)
      this.$toast.success(this.$t('common.languageChanged', { name: item ? item.label : locale }))
    },
    loadIcons() {
      // 图标清单由 appIcon 工具统一提供（Vite glob），构建后 URL 带哈希也能正确解析
      this.iconList = getIconAssets().map(item => ({ ...item, selected: false }))
    },
    // ---------- 应用分组：桌面快捷方式作默认数据源 + 图标可手动配置 ----------
    selectIcon(icon, index) {
      this.iconList.forEach((item, i) => {
        this.$set(item, 'selected', i === index)
      })
      // 存稳定标记而不是带哈希的构建 URL：重新打包后仍能映射到新资源
      this.appForm.icon = 'asset:' + icon.name
      this.appForm.iconManual = true
    },
    syncIconSelection() {
      const current = resolveAppIcon(this.appForm.icon, '')
      this.iconList.forEach((item) => {
        this.$set(item, 'selected', !!current && (
          current === item.url || current === resolveAppIcon(item.url, '') ||
          this.appForm.icon === 'asset:' + item.name
        ))
      })
    },
    async pickLocalIcon() {
      if (!window.electronAPI || typeof window.electronAPI.pickIconFile !== 'function') return
      try {
        const res = await window.electronAPI.pickIconFile()
        if (res && res.dataUrl) {
          this.appForm.icon = res.dataUrl
          this.appForm.iconManual = true
          this.syncIconSelection()
        }
      } catch (e) {
        this.$toast.error(this.$t('toast.iconReadFailed'))
      }
    },
    async selectAppPath() {
      const result = await window.electronAPI.showOpenDialog({ properties: ['openFile'] })
      if (result && !result.canceled && result.filePaths && result.filePaths.length) {
        const p = result.filePaths[0].replace(/\\/g, '/')
        this.appForm.path = p
        // 手动改了启动路径后，原来的 target 不再对应，清空避免误导
        this.appForm.target = ''
        if (!this.appForm.name) this.appForm.name = p.split('/').pop().split('.')[0]
      }
    },
    appPathTitle(item) {
      const launch = item.path || ''
      const real = item.target || ''
      return real
        ? `${this.$t('dialog.app.target')}: ${real}\n${this.$t('dialog.app.path')}: ${launch}`
        : launch
    },
    // 首次进入设置面板时静默把桌面快捷方式设为默认应用列表
    async initAppList() {
      if ((this.applicationList || []).some(a => a.source === 'desktop')) return
      await this.syncDesktopApps(false)
    },
    async loadDesktopApps() {
      if (!window.electronAPI || typeof window.electronAPI.getDesktopApps !== 'function') return []
      try {
        const list = await window.electronAPI.getDesktopApps()
        this.desktopApps = Array.isArray(list) ? list : []
      } catch (e) {
        console.warn('[apps] 读取桌面快捷方式失败:', e)
        this.desktopApps = []
      }
      return this.desktopApps
    },
    persistApps(list) {
      // 浅拷贝去掉 Vue 响应式包装，避免写进 lowdb 时带多余字段
      const plain = list.map(x => ({ ...x }))
      this.mydb('sysConfig').set('applicationList', plain).write()
      this.applicationList = plain
      // HomeView 的 tool-box 另有自己的列表缓存，广播后让它重读并重建 Dock
      try {
        window.dispatchEvent(new CustomEvent('app-list-changed'))
      } catch (_e) { /* 非浏览器环境忽略 */ }
    },
    // 首次同步用桌面列表替换内置示例（示例路径来自开发机，在用户机器上无效）；
    // 之后只做增量合并，保留用户手动添加的应用与手动配置的图标。
    async syncDesktopApps(showToast) {
      if (this.appSeedStarted) return
      this.appSeedStarted = true
      try {
        const desktop = await this.loadDesktopApps()
        if (!desktop.length) {
          if (showToast) this.$toast.error(this.$t('apps.syncEmpty'))
          return
        }
        const current = (this.mydb('sysConfig').get('applicationList').value() || []).map(x => ({ ...x }))
        const seeded = current.some(a => a.source === 'desktop')
        // 内置示例的图标是 ./icon/ 相对路径；保留用户自己添加 / 编辑过的项，
        // 并把它们的图标标记为手动配置，防止被系统图标覆盖。
        const kept = seeded
          ? current
          : current
            .filter(a => !(typeof a.icon === 'string' && a.icon.startsWith('./icon/')))
            .map(a => ({ ...a, iconManual: true }))
        const next = kept.slice()
        const byPath = new Map(next.map(a => [normAppPath(a.path), a]))
        let added = 0
        let updated = 0
        for (const d of desktop) {
          const key = normAppPath(d.path)
          const old = byPath.get(key)
          const merged = {
            ...(old || {}),
            name: old ? old.name : d.name,
            path: d.path,
            lnkPath: d.lnkPath || (old && old.lnkPath) || '',
            target: d.target || '',
            args: d.args || '',
            cwd: d.cwd || '',
            icon: (old && old.iconManual && old.icon) ? old.icon : d.icon,
            iconManual: !!(old && old.iconManual),
            isUrl: !!d.isUrl,
            source: 'desktop',
            key: (old && old.key) || d.name
          }
          if (old) {
            Object.assign(old, merged)
            updated++
          } else {
            next.push(merged)
            byPath.set(key, merged)
            added++
          }
        }
        this.persistApps(next)
        if (showToast) this.$toast.success(this.$t('apps.syncDone', { added, updated }))
      } finally {
        this.appSeedStarted = false
      }
    },
    applyDesktopPick(p) {
      const d = this.desktopApps.find(x => x.path === p)
      if (!d) return
      this.appForm.name = d.name
      this.appForm.path = d.path
      this.appForm.lnkPath = d.lnkPath || ''
      // target 就是快捷方式指向的应用真实路径
      this.appForm.target = d.target || ''
      this.appForm.args = d.args || ''
      this.appForm.cwd = d.cwd || ''
      this.appForm.isUrl = !!d.isUrl
      this.appForm.icon = d.icon || ''
      this.appForm.iconManual = false
      this.appForm.source = 'desktop'
      this.syncIconSelection()
    },
    async addApp() {
      this.appEditIndex = -1
      this.appForm = blankAppForm()
      this.desktopPick = ''
      await this.loadDesktopApps()
      // 默认取第一个桌面快捷方式，可直接改名称 / 路径 / 图标，或另选一个
      if (this.desktopApps.length) {
        this.desktopPick = this.desktopApps[0].path
        this.applyDesktopPick(this.desktopApps[0].path)
      }
      this.syncIconSelection()
      this.appConfigVisible = true
    },
    editApp(index) {
      const item = this.applicationList[index]
      if (!item) return
      this.appEditIndex = index
      this.appForm = Object.assign(blankAppForm(), item)
      this.desktopPick = item.source === 'desktop' ? item.path : ''
      this.loadDesktopApps()
      this.syncIconSelection()
      this.appConfigVisible = true
    },
    handleConfirm() {
      const f = this.appForm
      if (!f.path || !f.name) {
        this.$toast.error(this.$t('toast.fillAll'))
        return
      }
      if (!f.icon) {
        this.$toast.error(this.$t('toast.chooseIcon'))
        return
      }
      const item = Object.assign(blankAppForm(), f, { key: f.name })
      const list = (this.applicationList || []).map(x => ({ ...x }))
      if (this.appEditIndex >= 0 && this.appEditIndex < list.length) {
        list.splice(this.appEditIndex, 1, item)
      } else {
        list.push(item)
      }
      this.persistApps(list)
      this.appConfigVisible = false
    },
    getData() {
      this.bgList = dedupeBgList(this.mydb('sysConfig').get('bgList').value())
      this.applicationList = this.mydb('sysConfig').get('applicationList').value() || []
    },
    refreshBg() {
      this.bgList = dedupeBgList(this.mydb('sysConfig').get('bgList').value() || [])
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
    handleSelect(val) {
      this.closeBgMenu()
      this.activeIndex = val
      rememberedTab = val
      if (val === '1') this.settings = readSettings(this.mydb)
      // 切到律动页时重新读一次配置：播放器内可能刚改过开关/透明度
      if (val === '4') this.loadViz()
      if (val === '5') this.experienceMode = readExperienceMode(this.mydb)
      if (val === '6') {
        this.settings = readSettings(this.mydb)
        this.paused = getRuntimePaused()
        this.loadLicenseStatus()
        if (this.settings.weatherEnabled && this.settings.weatherAutoLocate) {
          this.loadCurrentLocation()
        }
      }
      if (val === '7') {
        this.settings = readSettings(this.mydb)
        this.loadPetModels()
      }
    },
    // 参数变更：v-model 已改本地对象，这里做落盘 + 广播（常规页与背景页自动切换共用）
    onSettingChange(key, value) {
      updateSettings(this.mydb, { [key]: value })
      this.settings = readSettings(this.mydb)
    },

    /* ---------- 眸光伙伴 ---------- */
    petThumbFor(m) {
      if (!m) return ''
      return this.petThumbs[m.id] || ''
    },
    async loadPetModels() {
      const api = window.electronAPI
      if (!api || !api.ipc || typeof api.ipc.invoke !== 'function') return
      try {
        const list = await api.ipc.invoke('catchlight-pet-list-models')
        if (Array.isArray(list)) this.petModels = list
      } catch (e) { /* ignore */ }
    },
    onPetModelSelect(m) {
      if (!m || this.settings.catchlightPetModel === m.id) return
      updateSettings(this.mydb, { catchlightPetModel: m.id })
      this.settings = readSettings(this.mydb)
    },
    async onPetModelImport() {
      const api = window.electronAPI
      if (!api || !api.ipc || this.petImporting) return
      this.petImporting = true
      try {
        const list = await api.ipc.invoke('catchlight-pet-import-model')
        if (Array.isArray(list)) {
          this.petModels = list
          // 选中刚导入的最后一个用户模型
          const users = list.filter(x => !x.builtin)
          const last = users[users.length - 1]
          if (last) this.onPetModelSelect(last)
        }
      } catch (e) { /* ignore */ }
      this.petImporting = false
    },
    async onPetModelDelete(m) {
      if (!m || m.builtin) return
      const api = window.electronAPI
      if (!api || !api.ipc) return
      try {
        const list = await api.ipc.invoke('catchlight-pet-delete-model', m.id)
        if (Array.isArray(list)) {
          this.petModels = list
          if (this.settings.catchlightPetModel === m.id) {
            updateSettings(this.mydb, { catchlightPetModel: 'builtin:lan' })
            this.settings = readSettings(this.mydb)
          }
        }
      } catch (e) { /* ignore */ }
    },
    // 拖动中实时联动显示等高，松手后再落盘并同步主进程
    onPetSizeInput(w) {
      this.settings.catchlightPetH = petSizeForWidth(w).h
    },
    onPetSizeScale() {
      const sz = petSizeForWidth(this.settings.catchlightPetW)
      updateSettings(this.mydb, {
        catchlightPetW: sz.w,
        catchlightPetH: sz.h
      })
      this.settings = readSettings(this.mydb)
    },
    // 定位方式切换：自动定位时立即取一次坐标（失败会由天气侧自动回退到城市名）
    onWeatherModeChange(mode) {
      this.onSettingChange('weatherAutoLocate', mode === 'auto')
      if (mode === 'auto' && this.settings.weatherEnabled) this.loadCurrentLocation()
    },
    async loadCurrentLocation(force = false) {
      const api = window.electronAPI
      if (!api || typeof api.getCurrentLocation !== 'function' || this.locating) return
      this.locating = true
      try {
        this.location = await api.getCurrentLocation(force)
      } catch (_e) {
        this.location = null
      } finally {
        this.locating = false
      }
    },
    onPausedChange(value) {
      emitWallpaperCommand(value ? 'pause' : 'resume')
    },
    // 切换体验模式：立即写盘并广播，桌面窗口即时切换渲染
    switchExperience(mode) {
      if (mode === this.experienceMode) return
      this.experienceMode = writeExperienceMode(this.mydb, mode)
      if (this.experienceMode === MODE_LITE) {
        this.$toast.success(this.$t('mode.toast.lite'))
      } else {
        this.$toast.success(this.$t('mode.toast.deep'))
      }
    },
    // 点击缩略图 / 名称：切换当前壁纸。整表重写入，顺带修掉历史重复项的 checked 残留。
    handleCheck(val) {
      const list = (this.mydb('sysConfig').get('bgList').value() || []).map(it => ({
        ...it,
        checked: !!(it && it.name === val.name && it.path === val.path)
      }))
      this.mydb('sysConfig').set('bgList', list).write()
      this.bgList = dedupeBgList(list)
      // detail.manual 让 HomeView 重置自动切换倒计时（自动切换自己不发这个标记）
      window.dispatchEvent(new CustomEvent('bg-changed', { detail: { manual: true } }))
    },
    // ---------- 背景右键菜单：加入自动切换列表 / 删除 ----------
    openBgMenu(e, item) {
      if (!item) return
      // fixed 会被弹窗的 transform 动画劫持成「相对弹窗定位」，所以改成相对 .setting
      // 的绝对定位：先把鼠标视口坐标减去宿主 rect，得到宿主内的局部坐标。
      const host = this.$el
      const rect = host && host.getBoundingClientRect
        ? host.getBoundingClientRect()
        : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
      let x = (Number(e && e.clientX) || 0) - rect.left
      let y = (Number(e && e.clientY) || 0) - rect.top
      this.bgMenu = { visible: true, x: Math.max(0, x), y: Math.max(0, y), item }
      // 上次菜单是 display:none，offsetWidth 读不到；这次显示后按真实尺寸再钳一次，
      // 保证贴着右 / 下边缘右键时菜单向左上翻转，完整落在设置面板内。
      this.$nextTick(() => {
        const menu = this.$refs.bgMenu
        if (!menu || !this.bgMenu.visible) return
        const mw = menu.offsetWidth || 186
        const mh = menu.offsetHeight || 116
        const nx = Math.max(0, Math.min(this.bgMenu.x, rect.width - mw - 6))
        const ny = Math.max(0, Math.min(this.bgMenu.y, rect.height - mh - 6))
        if (nx !== this.bgMenu.x || ny !== this.bgMenu.y) {
          this.bgMenu = { ...this.bgMenu, x: nx, y: ny }
        }
      })
    },
    closeBgMenu() {
      if (this.bgMenu && this.bgMenu.visible) this.bgMenu = { visible: false, x: 0, y: 0, item: null }
    },
    // favorite 标记 = 进入自动切换列表；整表重写以覆盖可能存在的历史重复项
    toggleFavorite(item) {
      if (!item) return
      const next = !item.favorite
      const list = (this.mydb('sysConfig').get('bgList').value() || []).map(it => (
        it && it.name === item.name && it.path === item.path ? { ...it, favorite: next } : it
      ))
      this.mydb('sysConfig').set('bgList', list).write()
      this.bgList = dedupeBgList(list)
      this.closeBgMenu()
      this.$toast.success(this.$t(next ? 'bg.toast.favoriteAdded' : 'bg.toast.favoriteRemoved', {
        name: this.$tt(item.name || '')
      }))
    },
    // 删除背景项（按 name+path 唯一定位，避免误删同名项）：同时删除本地源文件。
    // 用 $confirm 而非原生 confirm：原生弹窗不受 Element UI 主题 / 语言控制。
    async deleteBg(item) {
      if (!item || this._deletingBg) return
      this.closeBgMenu()
      try {
        await this.$confirm(
          this.$t('bg.delete.confirm', { name: this.$tt(item.name || '') }),
          this.$t('common.delete'),
          { type: 'warning', customClass: 'setting-sub-dialog', confirmButtonText: this.$t('common.delete'), cancelButtonText: this.$t('common.cancel') }
        )
      } catch (_e) {
        return // 用户取消
      }
      this._deletingBg = true
      try {
        const db = this.mydb('sysConfig')
        const rest = dedupeBgList(db.get('bgList').value() || [])
          .filter(it => !(it.name === item.name && it.path === item.path))
        // 删掉正在使用的壁纸时自动补一张，避免出现空白桌面（优先列表内的下一张）
        if (item.checked && rest.length) {
          const next = rest.find(it => it.favorite) || rest[0]
          rest.forEach(it => { it.checked = !!(it && it.name === next.name && it.path === next.path) })
        }
        // 先切走再删文件：当前壁纸若正在播放视频 / webview，删掉后播放层可能报错。
        db.set('bgList', rest).write()
        this.bgList = rest
        window.dispatchEvent(new CustomEvent('bg-changed', { detail: { manual: true } }))

        // 记录被删的 path，防止内置壁纸下次启动被 mergeDefaultBgList 重新补回来
        if (item.path) {
          const cfg = db.value() || {} // 直接读整表：value() 对不存在的字段会抛
          const removed = Array.isArray(cfg.removedBgPaths) ? cfg.removedBgPaths.slice() : []
          if (!removed.includes(item.path)) {
            removed.push(item.path)
            db.set('removedBgPaths', removed).write()
          }
        }

        // 等待 DOM 卸载旧壁纸（视频 / webview 占用文件）后再删源文件
        await new Promise(resolve => setTimeout(resolve, 180))

        // 删除本地源文件（URL / dataURL / 内置图标由主进程过滤；失败不影响配置移除）
        let del = null
        const api = window.electronAPI
        if (api && typeof api.deleteBgFiles === 'function') {
          try {
            del = await api.deleteBgFiles({ name: item.name, path: item.path, icon: item.icon, type: item.type })
          } catch (e) {
            console.warn('[setting] 删除壁纸源文件失败:', e)
          }
        }
        const name = this.$tt(item.name || '')
        if (del && del.failed && del.failed.length) {
          this.$toast.warning(this.$t('bg.toast.removeFileFailed', { name }))
        } else if (del && del.deleted && del.deleted.length) {
          this.$toast.success(this.$t('bg.toast.removedWithFile', { name }))
        } else {
          this.$toast.success(this.$t('toast.removed', { name }))
        }
      } finally {
        this._deletingBg = false
      }
    },
    // 添加背景：图片/视频走文件选择框，网页走地址输入弹窗
    addBg() {
      if (this.bgType === 'html') {
        this.htmlForm = { name: '', url: '' }
        this.htmlVisible = true
        return
      }
      const isImage = this.bgType === 'image'
      const filters = isImage
        ? [{ name: this.$t('bg.tab.image'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }]
        : [{ name: this.$t('bg.tab.video'), extensions: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'flv'] }]
      window.electronAPI.showOpenDialog({ properties: ['openFile'], filters }).then((result) => {
        if (result && !result.canceled && result.filePaths && result.filePaths.length) {
          const raw = result.filePaths[0].replace(/\\/g, '/')
          const name = raw.split('/').pop()
          const item = {
            name,
            // 图片直接以原图作为预览缩略图；视频用默认图标（避免为预览而加载整个视频）
            icon: isImage ? raw : this.defaultVideoIcon,
            path: raw,
            type: this.bgType,
            checked: false,
            favorite: false
          }
          if ((this.bgList || []).some(i => i.name === item.name && i.path === item.path)) {
            this.$toast.warning(this.$t('toast.dupBg') || '该背景已存在')
            return
          }
          this.mydb('sysConfig').get('bgList').push(item).write()
          this.refreshBg()
        }
      }).catch((e) => {
        console.error('[setting] 选择文件失败:', e)
      })
    },
    addHtmlConfirm() {
      const url = (this.htmlForm.url || '').trim()
      if (!url) {
        this.$toast.error(this.$t('toast.enterUrl'))
        return
      }
      const name = (this.htmlForm.name || '').trim() || url
      const item = {
        name,
        icon: this.defaultWebIcon,
        path: url,
        type: 'html',
        checked: false,
        favorite: false
      }
      if ((this.bgList || []).some(i => i.name === item.name && i.path === item.path)) {
        this.$toast.warning(this.$t('toast.dupBg') || '该背景已存在')
        this.htmlVisible = false
        return
      }
      this.mydb('sysConfig').get('bgList').push(item).write()
      this.refreshBg()
      this.htmlVisible = false
    },
    // 导入 Wallpaper Engine 壁纸目录：主进程扫描 project.json → 返回可渲染项（视频/图片/网页），
    // 这里按 name+path 去重后整表写入，保留已有壁纸的 checked / favorite 状态。
    // scene 类（WE 专有粒子/3D 场景）由主进程跳过，并在结果里统计 skipped 告知用户。
    async importWeWallpapers() {
      if (this.importingWe) return
      const api = window.electronAPI
      if (!api || typeof api.scanWeWallpapers !== 'function') {
        this.$toast.error(this.$t('bg.importWe.unsupported'))
        return
      }
      this.importingWe = true
      try {
        const res = await api.scanWeWallpapers({ allowWeb: !!this.settings.allowWeWebWallpaper })
        if (!res || res.canceled) return
        if (res.error) {
          this.$toast.error(this.$t('bg.importWe.failed'))
          return
        }
        const incoming = Array.isArray(res.items) ? res.items : []
        if (!incoming.length) {
          this.$toast.warning(this.$t('bg.importWe.empty', { count: res.skipped || 0 }))
          return
        }
        const current = dedupeBgList(this.mydb('sysConfig').get('bgList').value() || [])
        const seen = new Set(current.map(it => (it && it.name) + '|' + (it && it.path)))
        let added = 0
        let dup = 0
        for (const it of incoming) {
          const key = it.name + '|' + it.path
          if (seen.has(key)) { dup++; continue }
          seen.add(key)
          current.push({
            name: it.name,
            path: it.path,
            // WE 的 preview 作为缩略图；缺失时按类型用内置图标，避免 <img src=""> 报错
            icon: it.icon || (it.type === 'video' ? this.defaultVideoIcon
              : it.type === 'html' ? this.defaultWebIcon : this.defaultAppIcon),
            type: it.type,
            checked: false,
            favorite: false
          })
          added++
        }
        if (added) {
          this.mydb('sysConfig').set('bgList', current).write()
          this.bgList = dedupeBgList(current)
          // 不自动切换当前壁纸，仅刷新列表；避免导入后桌面突然变化
        }
        this.$toast.success(this.$t('bg.importWe.done', {
          added,
          dup,
          skipped: res.skipped || 0,
          web: res.skippedWeb || 0,
          blocked: res.blocked || 0
        }))
      } catch (e) {
        console.error('[setting] 导入 Wallpaper Engine 壁纸失败:', e)
        this.$toast.error(this.$t('bg.importWe.failed'))
      } finally {
        this.importingWe = false
      }
    },
    deleteApp(val, index) {
      // 按下标删除：旧实现按 name 匹配，同名应用会被一起删掉
      const list = (this.applicationList || []).map(x => ({ ...x }))
      list.splice(index, 1)
      this.persistApps(list)
    },
    // ------- 律动效果：只做效果文件切换（开关/透明度/大小在播放器内） -------
    loadViz() {
      this.viz = readVisualizer(this.mydb)
    },
    // 落盘并广播（播放器监听后实时应用）
    applyViz() {
      this.viz = writeVisualizer(this.mydb, this.viz)
    },
    vizIcon(fx) {
      if (fx.builtin) return 'el-icon-magic-stick'
      return fx.kind === 'html' ? 'el-icon-monitor' : 'el-icon-document'
    },
    selectVizEffect(fx) {
      if (!fx || fx.id === this.viz.effectId) return
      this.viz.effectId = fx.id
      this.applyViz()
      this.$toast.success(this.$t('viz.toast.switched', { name: this.$tt(fx.name) }))
    },
    removeVizEffect(fx) {
      if (!fx || fx.builtin) return
      const idx = (this.viz.effects || []).findIndex((x) => x.id === fx.id)
      if (idx < 0) return
      this.viz.effects.splice(idx, 1)
      if (this.viz.effectId === fx.id) {
        this.viz.effectId = (this.viz.effects[0] && this.viz.effects[0].id) || 'ring'
      }
      this.applyViz()
      this.$toast.success(this.$t('viz.toast.removed', { name: this.$tt(fx.name) }))
    }
  },
  filter: {}
}
</script>
<style lang="less">
.icon-title {
  margin-bottom: 10px;
  &::before {
    content: '';
    display: inline-block;
    width: 4px;
    height: 16px;
    background-color: #409EFF;
    margin-right: 8px;
    position: relative;
    top: 3px;
  }
}
.icon-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  max-height: 300px;
  overflow-y: auto;
  .el-avatar {
    margin: 10px;
    cursor: pointer;
    &.selected {
      border: 3px solid #409EFF;
    }
  }
}
// 添加 / 编辑应用对话框（append-to-body，样式放在非 scoped 块里确保生效）
.app-path-row {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  .el-input { flex: 1; }
}
.app-target {
  font-size: 12px;
  line-height: 1.5;
  color: rgba(35, 40, 47, 0.75);
  word-break: break-all;
  background: rgba(0, 0, 0, 0.04);
  border-radius: 4px;
  padding: 6px 10px;
  margin-bottom: 12px;
}
.app-icon-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 6px;
}
.icon-preview {
  width: 44px;
  height: 44px;
  object-fit: contain;
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.6);
}
.app-icon-hint {
  font-size: 11px;
  color: rgba(35, 40, 47, 0.55);
}

// ---------- 自家弹窗动效（6 套随机切换） ----------
// Element UI 的 transition 类挂在 wrapper 上，不是内部面板；用 :has() 精确命中设置相关弹窗。
// 每次打开设置面板由 randomizeDialogMotion() 在 html 上写 data-dialog-motion，
// 这里用 CSS 变量把「这一轮用哪套」翻译成 animation 简写；动画结束不保留 transform/filter。
@keyframes ww-pop-in {
  0% { opacity: 0; transform: scale(0.86) translateY(18px); }
  55% { opacity: 1; transform: scale(1.03) translateY(-4px); }
  78% { transform: scale(0.99) translateY(1px); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-pop-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: scale(0.95) translateY(9px); }
}
@keyframes ww-rise-in {
  0% { opacity: 0; transform: translateY(78px) scale(0.98); }
  60% { opacity: 1; transform: translateY(-8px) scale(1.005); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-rise-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateY(36px); }
}
@keyframes ww-slide-in {
  0% { opacity: 0; transform: translateX(-86px) scale(0.97); }
  55% { opacity: 1; transform: translateX(10px) scale(1.005); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-slide-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateX(-52px); }
}
@keyframes ww-flip-in {
  0% { opacity: 0; transform: perspective(1200px) rotateX(-17deg) scale(0.92); }
  60% { opacity: 1; transform: perspective(1200px) rotateX(4deg) scale(1.01); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-flip-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: perspective(1200px) rotateX(11deg) scale(0.96); }
}
@keyframes ww-blur-in {
  0% { opacity: 0; filter: blur(12px); transform: scale(1.08); }
  60% { opacity: 1; filter: blur(1.5px); transform: scale(0.995); }
  100% { opacity: 1; filter: blur(0); transform: none; }
}
@keyframes ww-blur-out {
  from { opacity: 1; filter: blur(0); transform: none; }
  to { opacity: 0; filter: blur(7px); transform: scale(0.97); }
}
@keyframes ww-bounce-in {
  0% { opacity: 0; transform: scale(0.58); }
  45% { opacity: 1; transform: scale(1.09); }
  62% { transform: scale(0.94); }
  78% { transform: scale(1.03); }
  89% { transform: scale(0.985); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-bounce-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: scale(0.82); }
}
// 粒子爆炸：本体从一点快速炸开，配合 canvas 向外喷射的彩色粒子
@keyframes ww-particles-in {
  0% { opacity: 0; transform: scale(0.3) rotate(-7deg); }
  45% { opacity: 1; transform: scale(1.06) rotate(2deg); }
  72% { transform: scale(0.98) rotate(-1deg); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-particles-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: scale(0.72); }
}
// 彩虹飘带：本体带轻微倾斜横向滑入，配合 canvas 的彩色带子扫过
@keyframes ww-ribbon-in {
  0% { opacity: 0; transform: translateX(-38px) skewX(-5deg) scale(0.96); }
  55% { opacity: 1; transform: translateX(8px) skewX(1.5deg) scale(1.01); }
  100% { opacity: 1; transform: none; }
}
@keyframes ww-ribbon-out {
  from { opacity: 1; transform: none; }
  to { opacity: 0; transform: translateX(40px) skewX(4deg); }
}
// 默认（没有 data 属性时）沿用弹性缩放；每套的退场更短，避免关闭时拖沓。
html {
  --ww-dialog-enter: ww-pop-in 0.32s cubic-bezier(0.22, 0.86, 0.3, 1);
  --ww-dialog-leave: ww-pop-out 0.18s ease-in;
  --ww-menu-from: translateY(9px) scale(0.94);
}
html[data-dialog-motion="pop"] {
  --ww-dialog-enter: ww-pop-in 0.32s cubic-bezier(0.22, 0.86, 0.3, 1);
  --ww-dialog-leave: ww-pop-out 0.18s ease-in;
  --ww-menu-from: translateY(9px) scale(0.94);
}
html[data-dialog-motion="rise"] {
  --ww-dialog-enter: ww-rise-in 0.36s cubic-bezier(0.2, 0.9, 0.25, 1);
  --ww-dialog-leave: ww-rise-out 0.2s ease-in;
  --ww-menu-from: translateY(16px) scale(0.97);
}
html[data-dialog-motion="slide"] {
  --ww-dialog-enter: ww-slide-in 0.34s cubic-bezier(0.2, 0.9, 0.25, 1);
  --ww-dialog-leave: ww-slide-out 0.2s ease-in;
  --ww-menu-from: translateX(-16px) scale(0.97);
}
html[data-dialog-motion="flip"] {
  --ww-dialog-enter: ww-flip-in 0.38s cubic-bezier(0.2, 0.85, 0.3, 1);
  --ww-dialog-leave: ww-flip-out 0.2s ease-in;
  --ww-menu-from: perspective(600px) rotateX(-13deg) scale(0.96);
}
html[data-dialog-motion="blur"] {
  --ww-dialog-enter: ww-blur-in 0.34s ease-out;
  --ww-dialog-leave: ww-blur-out 0.2s ease-in;
  --ww-menu-from: scale(0.95);
}
html[data-dialog-motion="bounce"] {
  --ww-dialog-enter: ww-bounce-in 0.42s cubic-bezier(0.2, 0.8, 0.3, 1);
  --ww-dialog-leave: ww-bounce-out 0.2s ease-in;
  --ww-menu-from: scale(0.78);
}
html[data-dialog-motion="particles"] {
  --ww-dialog-enter: ww-particles-in 0.5s cubic-bezier(0.18, 0.86, 0.3, 1);
  --ww-dialog-leave: ww-particles-out 0.2s ease-in;
  --ww-menu-from: scale(0.5);
}
html[data-dialog-motion="ribbon"] {
  --ww-dialog-enter: ww-ribbon-in 0.46s cubic-bezier(0.2, 0.85, 0.3, 1);
  --ww-dialog-leave: ww-ribbon-out 0.2s ease-in;
  --ww-menu-from: translateX(-24px) scale(0.94);
}
.el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-dialog),
.el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-sub-dialog),
.el-message-box__wrapper.msgbox-fade-enter-active:has(.el-message-box.setting-sub-dialog) {
  animation: var(--ww-dialog-enter);
}
.el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-dialog),
.el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-sub-dialog),
.el-message-box__wrapper.msgbox-fade-leave-active:has(.el-message-box.setting-sub-dialog) {
  animation: var(--ww-dialog-leave);
}
// 背景卡片右键菜单：跟随同一套效果的起始形态
.setting-menu-enter-active,
.setting-menu-leave-active {
  transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.2, 0.85, 0.25, 1);
}
.setting-menu-enter,
.setting-menu-leave-to {
  opacity: 0;
  transform: var(--ww-menu-from);
}
// 尊重系统「减少动态效果」
@media (prefers-reduced-motion: reduce) {
  .el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-dialog),
  .el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-sub-dialog),
  .el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-dialog),
  .el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-sub-dialog),
  .el-message-box__wrapper.msgbox-fade-enter-active:has(.el-message-box.setting-sub-dialog),
  .el-message-box__wrapper.msgbox-fade-leave-active:has(.el-message-box.setting-sub-dialog) {
    animation: none !important;
  }
  .setting-menu-enter-active,
  .setting-menu-leave-active {
    transition: none !important;
  }
}
// 「弹窗动效」开关关闭：覆盖上面的自定义动画（含 ElementUI 默认淡入），弹窗与菜单瞬时出现。
html.no-dialog-motion .el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-dialog),
html.no-dialog-motion .el-dialog__wrapper.dialog-fade-enter-active:has(.el-dialog.setting-sub-dialog),
html.no-dialog-motion .el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-dialog),
html.no-dialog-motion .el-dialog__wrapper.dialog-fade-leave-active:has(.el-dialog.setting-sub-dialog),
html.no-dialog-motion .el-message-box__wrapper.msgbox-fade-enter-active:has(.el-message-box.setting-sub-dialog),
html.no-dialog-motion .el-message-box__wrapper.msgbox-fade-leave-active:has(.el-message-box.setting-sub-dialog) {
  animation: none !important;
}
html.no-dialog-motion .setting-menu-enter-active,
html.no-dialog-motion .setting-menu-leave-active {
  transition: none !important;
}
</style>
<style lang="less" scoped>
// ---------- 常规参数页 ----------
.general {
  padding: 4px 8px 20px 0;
  .general-block {
    margin-bottom: 16px;
    padding: 12px 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.45);
  }
  .general-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 38px;
    flex-wrap: wrap;
  }
  .general-label {
    width: 108px;
    flex: 0 0 108px;
    font-size: 13px;
    font-weight: 500;
    color: #21262d;
  }
  .general-hint {
    font-size: 12px;
    color: #6b7280;
  }
  .general-value {
    min-width: 36px;
    font-size: 12px;
    color: #409eff;
    &.license-ok { color: #17b26a; font-weight: 600; }
    &.license-bad { color: #f04438; font-weight: 600; }
    &.license-device-id {
      font-family: 'SFMono-Regular', Consolas, monospace;
      font-size: 11px;
      color: #4b5563;
      word-break: break-all;
    }
  }
  .shortcut-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 16px;
    margin-top: 8px;
    > div {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      color: #4b5563;
    }
    kbd {
      display: inline-block;
      min-width: 108px;
      padding: 3px 8px;
      border: 1px solid rgba(0, 0, 0, 0.18);
      border-bottom-width: 2px;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.8);
      font-family: monospace;
      font-size: 11px;
      color: #1f242b;
      text-align: center;
    }
  }
}

// 设置面板根部占满弹窗 body 的内容盒：右侧内容区是唯一滚动容器，左侧菜单列固定不动。
// 少了 height/min-height，长内容会把 .setting 连同弹窗一起撑高，内容就会溢出面板。
.setting {
  position: relative; // 右键菜单的定位宿主：absolute 相对这里，避开弹窗 transform 对 fixed 的干扰
  height: 100%;
  min-height: 0;
  > .el-container {
    height: 100%;
    min-height: 0;
  }
}

// 左侧菜单栏：Element UI 的 .el-aside 默认 overflow:auto，内容稍高就冒滚动条。
// 这里保留可滚动（窗口很矮时还能滚轮查看），但把该列的滚动条彻底隐藏（宽高置 0）。
.el-aside.setting-aside {
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none; /* Firefox */
  &::-webkit-scrollbar {
    width: 0;
    height: 0;
  }
  // 菜单列加一层淡白底：壁纸模糊透出时文字/图标也有稳定对比度
  background: rgba(255, 255, 255, 0.5);
  border-radius: 10px;
  padding: 6px 0;
}
// 右侧内容区：与左侧菜单栏留出间距（原来紧贴在一起），并作为唯一的滚动容器。
// 改成 block 是为了避开 el-container 默认的 flex 行布局（子项会被压缩、宽度收缩）；
// 滚动条保持细条常显，用户能看出下面还有内容，不会被误认为「内容超出面板」。
.el-container.setting-main {
  display: block;
  height: 100%;
  min-height: 0;
  min-width: 0;
  padding-left: 18px;
  padding-right: 10px;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgba(64, 158, 255, 0.35) transparent;
  &::-webkit-scrollbar {
    width: 8px;
    height: 8px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background-color: rgba(64, 158, 255, 0.32);
    border-radius: 8px;
    &:hover { background-color: rgba(64, 158, 255, 0.6); }
  }
}
// 菜单项配色：未选中=近黑（清晰可读），hover=浅蓝底+蓝色图标，选中=蓝色实心块
// 原先未选中沿用了 Element 默认灰 + 半透明壁纸背景，导致字/图标发灰看不清。
::v-deep .el-menu-vertical-demo {
  background: transparent !important;
  border-right: none !important;
  .el-menu-item {
    height: 42px;
    line-height: 42px;
    // 上下 0、左右留白：图标不贴左，文字右侧也不顶边
    padding: 0 14px 0 16px !important;
    margin: 2px 6px;
    border-radius: 8px;
    color: #21262d;
    font-weight: 500;
    transition: background-color 0.16s, color 0.16s;
    i {
      color: #4a5563;
      font-size: 17px;
      width: 20px;
      margin-right: 9px;
      transition: color 0.16s;
    }
    &:hover {
      background: rgba(64, 158, 255, 0.16);
      color: #10151b;
      i { color: #409EFF; }
    }
    &.is-active {
      color: #fff;
      background: #409EFF;
      box-shadow: 0 2px 8px rgba(64, 158, 255, 0.45);
      i { color: #fff; }
      &:hover {
        color: #fff;
        background: #409EFF;
        i { color: #fff; }
      }
    }
  }
}
.application {
  display: flex;
  flex-wrap: wrap;
  .app-source-hint {
    width: 100%;
    font-size: 12px;
    line-height: 1.6;
    color: rgba(35, 40, 47, 0.65);
    padding: 2px 10px 6px;
  }
  .app-toolbar {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 10px 8px;
    .app-count {
      font-size: 12px;
      color: rgba(35, 40, 47, 0.55);
    }
    .app-dock-toggle {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
      .app-dock-label {
        font-size: 12px;
        color: #23282f;
        white-space: nowrap;
      }
      .app-dock-hint {
        font-size: 12px;
        color: rgba(35, 40, 47, 0.55);
        white-space: nowrap;
      }
    }
  }
  .app-item {
    width: 108px;
    text-align: center;
    margin: 10px;
    color: #23282f;
    overflow: hidden;
    position: relative;
    cursor: pointer;
    img {
      width: 80px;
      height: 80px;
      object-fit: contain;
      border-radius: 40px;
      border: 1px solid rgba(0, 0, 0, 0.18);
      background: rgba(255, 255, 255, 0.5);
    }
    .app-item-name {
      font-size: 12px;
      line-height: 1.4;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .app-item-path {
      font-size: 10px;
      line-height: 1.4;
      color: rgba(35, 40, 47, 0.5);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .delete-item {
      position: absolute;
      top: -10px;
      right: -10px;
      width: 40px;
      height: 40px;
      display: flex;
      justify-content: center;
      align-items: center;
      cursor: pointer;
      font-size: 20px;
      color: #ee3e54;
      font-weight: bold;
      // 只有图标本身做动效，避免 40×40 的命中区整体位移；
      // 光晕用 text-shadow，不在 hover 上叠 filter 过渡（透明窗口下会掉帧）
      i {
        transition: transform 0.16s ease;
      }
      &:hover i {
        transform: scale(1.18);
        text-shadow: 0 0 8px rgba(238, 62, 84, 0.7);
      }
      &:active i { transform: scale(0.94); }
    }
  }
}
.bg {
  width: 100%;
  // 自动切换：与常规页保持一致的白底卡片，位置紧贴背景卡片上方
  .bg-autoswitch {
    margin: 0 10px 16px;
    padding: 12px 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.45);
    .bg-autoswitch-head {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 6px;
    }
    .bg-as-title {
      font-size: 13px;
      font-weight: 600;
      color: #21262d;
      &::before {
        content: '';
        display: inline-block;
        width: 4px;
        height: 16px;
        background-color: #409EFF;
        margin-right: 8px;
        position: relative;
        top: 3px;
      }
    }
    .bg-autoswitch-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 36px;
      flex-wrap: wrap;
    }
    .bg-as-label {
      width: 80px;
      flex: 0 0 80px;
      font-size: 12px;
      color: #4b5563;
    }
    .bg-as-value {
      min-width: 56px;
      font-size: 12px;
      font-weight: 600;
      color: #409EFF;
    }
    .bg-autoswitch-tip {
      margin-top: 2px;
      font-size: 11.5px;
      line-height: 1.6;
      color: #6b7280;
    }
  }
  .bg-transition {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 14px;
    padding: 8px 12px;
    border-radius: 8px;
    background: rgba(64, 158, 255, 0.06);
    .bg-transition-label {
      font-size: 12.5px;
      color: #303133;
      font-weight: 500;
    }
    .bg-transition-tip {
      font-size: 11.5px;
      color: #6b7280;
      line-height: 1.5;
    }
  }
  .bg-tabs {
    display: flex;
    align-items: center;
    gap: 8px;
    // 与下方缩略图卡片（自身 margin:10px）左对齐
    padding-left: 10px;
    margin-bottom: 14px;
    // 导入 WE 壁纸：推到行尾，和分类标签视觉分离
    .bg-import-we {
      margin-left: auto;
      margin-right: 10px;
      font-size: 12px;
    }
    .bg-tab {
      padding: 4px 16px;
      border-radius: 14px;
      cursor: pointer;
      color: #3a424c;
      font-size: 13px;
      font-weight: 500;
      border: 1px solid rgba(0, 0, 0, 0.22);
      background: rgba(255, 255, 255, 0.35);
      transition: all 0.2s;
      &:hover { color: #11161c; border-color: rgba(0, 0, 0, 0.35); }
      &.active {
        color: #fff;
        background: #409EFF;
        border-color: #409EFF;
      }
    }
  }
  // WE 网页壁纸风险开关：跟在导入按钮下方，默认关闭
  .bg-web-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px 12px;
    color: #3a424c;
    font-size: 12px;
    .bg-web-toggle-label { white-space: nowrap; }
    .bg-web-toggle-hint { color: #8a929c; }
  }
  .bg-list {
    display: flex;
    flex-wrap: wrap;
  }
  .bg-item {
    position: relative;
    text-align: center;
    margin: 10px;
    color: #23282f;
    width: 192px;
    .bg-thumb {
      position: relative;
      width: 192px;
      height: 108px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid rgba(0, 0, 0, 0.2);
      cursor: pointer;
      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      &.checked {
        border: 3px solid #409EFF;
        box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.35);
      }
      // 已收藏（在自动切换列表里）：金色星标 + 内描边，与蓝色「当前壁纸」选中框可叠加
      .bg-fav {
        position: absolute;
        top: 6px;
        left: 6px;
        z-index: 2;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, #ffd16b, #ff9a2e);
        color: #fff;
        font-size: 13px;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
        i { font-size: 13px; }
      }
    }
    .bg-name {
      margin-top: 4px;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      cursor: pointer;
    }
    &.favorite .bg-thumb::after {
      content: '';
      position: absolute;
      inset: 0;
      z-index: 1;
      border-radius: 6px;
      pointer-events: none;
      box-shadow: inset 0 0 0 2px rgba(255, 170, 55, 0.9), inset 0 0 12px rgba(255, 170, 55, 0.35);
    }
    &.bg-add {
      .bg-thumb {
        display: flex;
        justify-content: center;
        align-items: center;
        border: 1px dashed rgba(0, 0, 0, 0.3);
        background: rgba(255, 255, 255, 0.4);
        img { width: 40px; height: 40px; object-fit: contain; }
      }
    }
  }
}
// 桌面布局选择：与「背景」一致的缩略图卡片网格，GIF 快照展示动效
.layout-list {
  display: flex;
  flex-wrap: wrap;
  margin: 8px 0 2px;
}
.layout-hint-row {
  margin-top: 2px;
}
.general .layout-item {
  position: relative;
  text-align: center;
  margin: 8px 10px;
  color: #23282f;
  width: 176px;
  cursor: pointer;
  .layout-thumb {
    width: 176px;
    height: 99px; // 16:9，与 GIF 快照同比例
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid rgba(0, 0, 0, 0.2);
    background: #0b1220;
    box-sizing: border-box;
    transition: border-color 0.18s, box-shadow 0.18s, transform 0.18s;
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    &:hover { border-color: rgba(64, 158, 255, 0.6); transform: translateY(-2px); }
  }
  .layout-name {
    margin-top: 6px;
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  &.checked {
    .layout-thumb {
      border: 3px solid #409EFF;
      box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.35);
    }
    .layout-name { color: #1e7fe0; font-weight: 700; }
  }
}
.viz {
  width: 100%;
  padding-left: 10px;
  box-sizing: border-box;
  .viz-tip {
    color: #3a424c;
    font-size: 12px;
    line-height: 1.6;
    margin-bottom: 16px;
    code {
      padding: 1px 4px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.1);
      color: #1f242b;
    }
  }
  .viz-list {
    display: flex;
    flex-wrap: wrap;
  }
  .viz-item {
    position: relative;
    text-align: center;
    margin: 10px;
    width: 132px;
    cursor: pointer;
    .viz-thumb {
      position: relative;
      width: 132px;
      height: 84px;
      border-radius: 10px;
      border: 1px solid rgba(0, 0, 0, 0.18);
      background: linear-gradient(160deg, rgba(64, 158, 255, 0.22), rgba(124, 106, 255, 0.22));
      display: flex;
      align-items: center;
      justify-content: center;
      transition: box-shadow 0.16s, border-color 0.16s;
      i {
        font-size: 28px;
        color: #33507a;
      }
      img {
        width: 34px;
        height: 34px;
        object-fit: contain;
      }
      .viz-badge {
        position: absolute;
        top: 6px;
        left: 6px;
        padding: 1px 6px;
        font-size: 11px;
        border-radius: 8px;
        background: rgba(0, 0, 0, 0.55);
        color: #f2f4f7;
        &.viz-badge-kind {
          background: rgba(31, 111, 208, 0.85);
        }
      }
    }
    .viz-name {
      margin-top: 6px;
      padding: 0 4px;
      font-size: 12px;
      color: #23282f;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .viz-del {
      position: absolute;
      top: -6px;
      right: -6px;
      width: 22px;
      height: 22px;
      line-height: 22px;
      text-align: center;
      border-radius: 50%;
      font-size: 18px;
      color: #909399;
      transition: background-color 0.16s, color 0.16s, transform 0.16s;
      &:hover {
        background: rgba(255, 90, 90, 0.9);
        color: #fff;
        transform: scale(1.1);
      }
      &:active { transform: scale(0.94); }
    }
    &.checked .viz-thumb {
      border: 3px solid #409EFF;
      box-shadow: 0 0 12px rgba(64, 158, 255, 0.6);
    }
  }
}

/* ---------- 体验模式 ---------- */
.mode {
  width: 100%;
  padding-left: 10px;
  box-sizing: border-box;
  .mode-tip {
    color: #3a424c;
    font-size: 12px;
    line-height: 1.6;
    margin-bottom: 14px;
  }
  .mode-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 680px;
  }
  .mode-card {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 14px 42px 14px 16px;
    border-radius: 12px;
    border: 1px solid rgba(31, 36, 43, 0.14);
    background: rgba(255, 255, 255, 0.42);
    cursor: pointer;
    transition: border-color 0.18s, background 0.18s, box-shadow 0.18s;
    &:hover {
      border-color: rgba(64, 158, 255, 0.55);
      background: rgba(255, 255, 255, 0.62);
    }
    &.active {
      border-color: #409EFF;
      background: rgba(64, 158, 255, 0.14);
      box-shadow: 0 6px 18px rgba(64, 158, 255, 0.18);
    }
    .mode-icon {
      flex: 0 0 38px;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(31, 36, 43, 0.08);
      i {
        font-size: 20px;
        color: #33507a;
      }
    }
    &.active .mode-icon {
      background: rgba(64, 158, 255, 0.22);
      i { color: #1f6fd0; }
    }
    .mode-info {
      flex: 1;
      min-width: 0;
    }
    .mode-name {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13.5px;
      font-weight: 600;
      color: #1f242b;
    }
    .mode-badge {
      padding: 1px 7px;
      border-radius: 8px;
      background: rgba(31, 36, 43, 0.1);
      color: #3a424c;
      font-size: 11px;
      font-weight: 400;
    }
    .mode-desc {
      margin-top: 6px;
      font-size: 12px;
      line-height: 1.65;
      color: #4a535e;
    }
    .mode-check {
      position: absolute;
      top: 14px;
      right: 14px;
      font-size: 18px;
      color: #409EFF;
    }
  }
  .mode-note {
    margin-top: 14px;
    font-size: 11.5px;
    line-height: 1.6;
    color: #6b7480;
  }
}

// 背景卡片右键菜单：相对 .setting 绝对定位（不用 fixed —— 弹窗 transform 会改变 fixed 的参照）
.bg-context-menu {
  position: absolute;
  z-index: 4000;
  transform-origin: top left;
  min-width: 172px;
  padding: 5px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid rgba(31, 36, 43, 0.12);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
  .bg-context-head {
    padding: 5px 10px 7px;
    margin-bottom: 4px;
    border-bottom: 1px solid rgba(0, 0, 0, 0.07);
    font-size: 11px;
    color: #8a929c;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bg-context-item {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 8px 10px;
    border-radius: 5px;
    font-size: 12.5px;
    color: #23282f;
    cursor: pointer;
    i {
      width: 16px;
      font-size: 15px;
      color: #e6a23c;
      &.muted { color: #909399; }
    }
    &:hover {
      background: rgba(64, 158, 255, 0.12);
      color: #1a73c7;
    }
    &.danger {
      i { color: #f56c6c; }
      &:hover {
        background: rgba(245, 108, 108, 0.12);
        color: #d9303f;
      }
    }
  }
}

/* 眸光伙伴配置面板 */
.pet-panel {
  .pet-models {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin: 4px 0 12px;
  }
  .pet-model {
    position: relative;
    width: 128px;
    padding: 8px 8px 10px;
    border: 1px solid rgba(128, 128, 128, 0.28);
    border-radius: 8px;
    background: rgba(128, 128, 128, 0.06);
    cursor: pointer;
    transition: border-color 0.18s, background 0.18s, box-shadow 0.18s;
    &:hover { border-color: rgba(64, 158, 255, 0.6); }
    &.selected {
      border-color: #409eff;
      background: rgba(64, 158, 255, 0.12);
      box-shadow: 0 0 0 1px rgba(64, 158, 255, 0.35) inset;
    }
    .pet-model-thumb {
      width: 100%;
      aspect-ratio: 3 / 4;
      margin-bottom: 7px;
      border-radius: 6px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(160deg, rgba(128, 128, 128, 0.16), rgba(128, 128, 128, 0.05));
      img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
        user-select: none;
        pointer-events: none;
      }
      .pet-model-noimg {
        font-size: 30px;
        font-weight: 600;
        opacity: 0.45;
      }
    }
    .pet-model-name {
      font-size: 13px;
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding-right: 12px;
    }
    .pet-model-tag {
      margin-top: 4px;
      font-size: 11px;
      opacity: 0.62;
    }
    .pet-model-del {
      position: absolute;
      top: 12px;
      right: 12px;
      width: 18px;
      height: 18px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: rgba(0, 0, 0, 0.42);
      color: #fff;
      font-size: 14px;
      line-height: 18px;
      text-align: center;
      cursor: pointer;
      opacity: 0.8;
      transition: background 0.15s, opacity 0.15s;
      &:hover { opacity: 1; background: #f56c6c; }
    }
  }
  .pet-model-actions { align-items: center; }
  .pet-size-hint { margin-top: 4px; }
}
</style>
