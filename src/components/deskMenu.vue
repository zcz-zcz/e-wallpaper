<template>
  <div class="app-box is-centered">
    <!-- desk-box 数据源是 Windows 桌面快捷方式，数量可能为 0 -->
    <div v-if="!applicationList || !applicationList.length" class="app-empty">
      <div class="empty-title">{{ $t('desk.empty') }}</div>
      <div class="empty-hint">{{ $t('desk.emptyHint') }}</div>
    </div>
    <!-- 集成电路布局：PCB 折线铺满画框 + 逐条描边生长 + 持续电流亮段，图标在末端焊盘 -->
    <desk-circuit
      v-else-if="layout === 'circuit'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-circuit>
    <!-- 3D 晶格布局：每个立方体代表一个应用，图标贴在顶面 -->
    <desk-lattice
      v-else-if="layout === 'lattice'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-lattice>
    <!-- 等距方块布局：正交投影的 3D 格点空间里散布半透明双层线框方块，缓慢呼吸浮动 -->
    <desk-isometric
      v-else-if="layout === 'isometric'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-isometric>
    <!-- 软体果冻布局：4×4 质点弹簧方块，落入网格后轻晃，拖动时被拉长挤压、松手弹回 -->
    <desk-jelly
      v-else-if="layout === 'jelly'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-jelly>
    <!-- 行进等高线布局：metaball 标量场 + marching squares 等值线，图标固定在各自光点中心 -->
    <desk-marching
      v-else-if="layout === 'marching'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-marching>
    <!-- 玻璃面板布局：three.js 渲染带倾角的一整块玻璃板，应用图标贴在板上的小玻璃卡片 -->
    <desk-glass
      v-else-if="layout === 'glass'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-glass>
    <!-- 时间重映射布局：透视网格地面 + 线框立方体雨，相机绕行，全局 timeScale 慢放 -->
    <desk-time-remap
      v-else-if="layout === 'remap'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-time-remap>
    <!-- 球面蜂窝布局：圆形图标 3+4 错位排布，按到中心的距离做球面缩放，可拖动 / 滚轮浏览 -->
    <desk-honeycomb
      v-else-if="layout === 'honeycomb'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-honeycomb>
    <!-- 同心玻璃布局：Orb glass 卡片 + 5 层严格同心的玻璃圆，应用沿圆周分布，移入时依次浮起 -->
    <desk-orb
      v-else-if="layout === 'orb'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-orb>
    <!-- 悬浮星球布局：应用贴在大球周围的小球上，受鼠标引力聚拢（纯 DOM，无 WebGL） -->
    <desk-spheres
      v-else-if="layout === 'spheres'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-spheres>
    <!-- 邻里星球布局：彩色圆形按半径聚拢向重心，拖动任一球即可让它成为新的引力核心 -->
    <desk-neighbors
      v-else-if="layout === 'neighbors'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-neighbors>
    <!-- 齿轮传动布局：四色齿轮相互啮合、相邻反向旋转、转速与齿数成反比，图标嵌在轮毂中心 -->
    <desk-gears
      v-else-if="layout === 'gears'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-gears>
    <!-- 光影方块布局：彩色半透明方块漂浮自转，跟随鼠标的光源让每块投射动态渐变长阴影 -->
    <desk-shadows
      v-else-if="layout === 'shadows'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-shadows>
    <!-- 飞行星球布局：彩色圆球在安全区内环绕漂浮，径向渐变光照，图标浮在球心 -->
    <desk-fly-cubes
      v-else-if="layout === 'flycubes'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-fly-cubes>
    <!-- 引力网络布局：力导向图节点+连线，拖动只临时移动，松手后由受力自然重排 -->
    <desk-force-graph
      v-else-if="layout === 'forcegraph'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-force-graph>
    <!-- 气泡律动布局：两排点阵图标，随音乐迸发出粒子云再落回，无音乐时走演示循环 -->
    <desk-fizzualizer
      v-else-if="layout === 'fizzualizer'"
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-fizzualizer>
    <!-- 兜底：非法布局值走默认 lattice（appSettings.normalize 通常已拦住） -->
    <desk-lattice
      v-else
      :applicationList="applicationList"
      :fallbackIcon="fallbackIcon"
      @launch="launchApp"
    ></desk-lattice>
  </div>
</template>

<script>
import deskCircuit from '@/components/deskCircuit.vue'
import deskLattice from '@/components/deskLattice.vue'
import deskHoneycomb from '@/components/deskHoneycomb.vue'
import deskOrb from '@/components/deskOrb.vue'
import deskIsometric from '@/components/deskIsometric.vue'
import deskJelly from '@/components/deskJelly.vue'
import deskMarching from '@/components/deskMarching.vue'
import deskTimeRemap from '@/components/deskTimeRemap.vue'
import deskSpheres from '@/components/deskSpheres.vue'
import deskNeighbors from '@/components/deskNeighbors.vue'
import deskGears from '@/components/deskGears.vue'
import deskShadows from '@/components/deskShadows.vue'
import deskFlyCubes from '@/components/deskFlyCubes.vue'
import deskForceGraph from '@/components/deskForceGraph.vue'
import deskFizzualizer from '@/components/deskFizzualizer.vue'
import { getSettings, readSettings, APP_SETTINGS_CHANGED, DESK_LAYOUTS } from '@/utils/appSettings.js'

// 配置里可能残留失效的图标路径（旧版本存的是 ./icon/xxx.png），加载失败时兜底显示
const FALLBACK_ICON = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="14" fill="#2B1E55"/>' +
  '<rect x="12" y="15" width="40" height="34" rx="3" fill="none" stroke="#D8CCFF" stroke-width="2.5"/>' +
  '<path d="M12 24h40" stroke="#D8CCFF" stroke-width="2"/>' +
  '<circle cx="44" cy="40" r="4" fill="#5FE3C0"/></svg>'
)

export default {
  name: 'deskMenu',
  components: {
    deskCircuit,
    deskLattice,
    deskHoneycomb,
    deskOrb,
    deskIsometric,
    deskJelly,
    deskMarching,
    deskTimeRemap,
    deskSpheres,
    deskNeighbors,
    deskGears,
    deskShadows,
    deskFlyCubes,
    deskForceGraph,
    deskFizzualizer,
    // glass 是唯一依赖 three.js / WebGL 的布局：用异步组件让 Vite 把 three 拆成独立 chunk，
    // 只有真正切到玻璃面板时才加载，其它十四种布局不付这 ~0.6MB 的下载与解析成本。
    deskGlass: () => import('@/components/deskGlass.vue')
  },
  props: {
    // 桌面快捷方式列表：{ name, path, icon, isUrl, target, source }
    applicationList: {
      type: Array,
      default: () => []
    }
  },
  data() {
    return {
      // 布局由「设置 → 布局」配置，组件自行监听变更即时切换
      layout: getSettings().deskLayout,
      fallbackIcon: FALLBACK_ICON
    }
  },
  created() {
    // 兜底：若 appSettings 尚未初始化，直接从 sysConfig 读一次已保存的布局
    try {
      this.layout = readSettings(this.mydb).deskLayout
    } catch (_e) { /* 保持 data() 里的默认值 */ }
    this._onSettingsChanged = (e) => {
      const s = (e && e.detail) || getSettings()
      if (DESK_LAYOUTS.includes(s.deskLayout)) this.layout = s.deskLayout
    }
    window.addEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
  },
  beforeDestroy() {
    window.removeEventListener(APP_SETTINGS_CHANGED, this._onSettingsChanged)
  },
  methods: {
    // 所有布局共用同一个启动入口
    launchApp(val) {
      if (!val || !val.path) return
      if (val.isUrl) {
        window.electronAPI.shell.openExternal(val.path)
      } else {
        // 一律用 .lnk 文件本身启动：ShellExecute 会保留命令行参数、
        // 起始目录和「以管理员身份运行」标志；直接打开 target 会丢掉这些。
        window.electronAPI.shell.openPath(val.path)
      }
    }
  }
}
</script>

<style lang="less" scoped>
.app-box {
  margin: 0 10px;
  cursor: pointer;
  // 所有布局都要撑满画框
  &.is-centered { height: 100%; }

  .app-empty {
    width: 100%;
    padding: 30px 16px;
    text-align: center;
    color: rgba(255, 255, 255, 0.8);
    .empty-title {
      font-size: 13px;
      margin-bottom: 6px;
    }
    .empty-hint {
      font-size: 11px;
      color: rgba(255, 255, 255, 0.5);
      line-height: 1.6;
    }
  }
}
</style>
