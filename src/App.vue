<template>
  <div id="app">
    <router-view />
    <!-- 打包版未激活时覆盖整个界面；开发态自动放行，不会出现这层 -->
    <license-gate v-if="gateVisible" :status="licenseStatus" @activated="onLicenseActivated" />
    <!-- 弹窗动效的额外特效层：粒子爆炸 / 彩虹飘带，平时隐藏且完全不接收鼠标 -->
    <dialog-fx />
  </div>
</template>

<script>
import LicenseGate from '@/components/licenseGate.vue'
import DialogFx from '@/components/dialogFx.vue'
import { fetchLicenseStatus, LICENSE_CHANGED } from '@/utils/licenseState.js'
import { subscribeMusicPulse } from '@/utils/musicPulse.js'
import { getSettings } from '@/utils/appSettings.js'

export default {
  name: 'App',
  components: { LicenseGate, DialogFx },
  data() {
    return {
      gateVisible: false,
      licenseStatus: {}
    }
  },
  async created() {
    const status = await fetchLicenseStatus()
    this.licenseStatus = status || {}
    this.gateVisible = !!(status && !status.licensed)
    // 设置页「解绑本机」后立刻重新锁住界面
    this._onLicenseChanged = (e) => {
      const next = e && e.detail
      if (!next) return
      this.licenseStatus = next
      this.gateVisible = !next.licensed
    }
    window.addEventListener(LICENSE_CHANGED, this._onLicenseChanged)
    // 桌面伙伴音乐桥：常驻订阅律动，仅在浮窗开启时经 IPC 转发给主进程，
    // 让右下角的 Catchlight 角色随音乐眨眼/表情。节流 90ms，与壁纸桥一致。
    this._lastPetPulse = 0
    this._lastPetPulseKey = ''
    this._unsubPetPulse = subscribeMusicPulse((st) => {
      if (!st || !getSettings().catchlightPetEnabled) return
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      if (now - this._lastPetPulse < 90) return
      const level = Math.round((Number(st.level) || 0) * 1000) / 1000
      const bass = Math.round((Number(st.bass) || 0) * 1000) / 1000
      const beat = Math.round((Number(st.beat) || 0) * 1000) / 1000
      const playing = !!st.isPlaying
      const key = level + '|' + bass + '|' + beat + '|' + (playing ? 1 : 0)
      if (key === this._lastPetPulseKey) return
      this._lastPetPulse = now
      this._lastPetPulseKey = key
      try {
        const ipc = window.electronAPI && window.electronAPI.ipc
        if (ipc && typeof ipc.send === 'function') {
          ipc.send('catchlight-pet-music', level, bass, beat, playing)
        }
      } catch (e) { /* 非 Electron 环境忽略 */ }
    })
  },
  beforeDestroy() {
    if (this._onLicenseChanged) window.removeEventListener(LICENSE_CHANGED, this._onLicenseChanged)
    if (this._unsubPetPulse) this._unsubPetPulse()
  },
  methods: {
    onLicenseActivated(status) {
      this.licenseStatus = status || {}
      this.gateVisible = false
    }
  }
}
</script>

<style lang="less">
html, body {
  width: 100%;
  height: 100%;
  overflow: hidden;
  margin: 0;
  padding: 0;
}
#app {
  overflow: hidden;
  width: 100%;
  height: 100%;
  background-color: transparent;
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
  user-select: none;
}

/* ---------- 全局滚动条 ----------
   Element UI 的 theme-chalk 自带一套全局滚动条样式（track/track-piece 白底、滑块 #b4bccc 常显），
   这里用 `html ` 前缀提高优先级把它覆盖掉：
   1) 滚动槽 / 边角 / 轨道碎片全部透明，不再有灰色底槽
   2) 滑块默认透明，鼠标移入该滚动容器时才显现（悬停滑块进一步加深）
   3) 8px 细条 + 圆角，深浅面板都适配 */
html {
  ::-webkit-scrollbar {
    width: 8px;
    height: 8px;
  }
  ::-webkit-scrollbar-track,
  ::-webkit-scrollbar-track-piece,
  ::-webkit-scrollbar-corner {
    background: transparent;
  }
  ::-webkit-scrollbar-thumb {
    background-color: transparent;
    border-radius: 8px;
  }
  ::-webkit-scrollbar-button {
    display: none;
    width: 0;
    height: 0;
  }
}
/* 指针进入滚动容器后滑块才出现（hover 会冒泡到祖先，整块区域内可见） */
html *:hover::-webkit-scrollbar-thumb {
  background-color: rgba(140, 148, 158, 0.45);
}
html *:hover::-webkit-scrollbar-thumb:hover {
  background-color: rgba(140, 148, 158, 0.72);
}

/* ---------- 全局信息提示：右下角通知 ----------
   自包含实现（src/utils/toast.js）：在 body 末尾挂一个固定容器，
   每张通知是 298px 的半透明毛玻璃小卡，左侧一条类型色竖条 + 类型图标。
   容器用 column-reverse，新通知落在最底部，旧通知向上堆叠。 */
.mplay-toast-container {
  position: fixed;
  right: 18px;
  bottom: 100px; /* 避开底部 dock 栏（高 70 + 下边距 20） */
  z-index: 99999;
  display: flex;
  flex-direction: column; /* 新通知追加在末尾 → 落在最底部，旧通知向上堆叠 */
  gap: 10px;
  max-height: 80vh;
  overflow: visible;
  pointer-events: none; /* 容器不挡操作，卡片自身接收悬停 */
}

.mplay-toast {
  pointer-events: auto;
  position: relative;
  box-sizing: border-box;
  width: 298px;
  padding: 11px 14px 11px 15px;
  border: 1px solid rgba(255, 255, 255, 0.78);
  border-radius: 12px;
  background: rgba(250, 251, 253, 0.94);
  backdrop-filter: blur(20px) saturate(150%);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.06);
  overflow: hidden;
  display: flex;
  align-items: flex-start;
  /* 进场动画起始态 */
  opacity: 0;
  transform: translateY(8px) scale(0.98);
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.mplay-toast.is-show {
  opacity: 1;
  transform: translateY(0) scale(1);
}

/* 左侧类型色竖条 */
.mplay-toast::before {
  content: '';
  position: absolute;
  left: 0;
  top: 9px;
  bottom: 9px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: #2f7cf6;
}

.mplay-toast__icon {
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  font-size: 18px;
  line-height: 18px;
  margin: 1px 9px 0 0;
  color: #2f7cf6;
}

.mplay-toast__body {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
  line-height: 19px;
  letter-spacing: 0.2px;
  color: #26303f;
  word-break: break-word;
  white-space: pre-wrap;
}

/* 类型配色：竖条背景 + 图标颜色 */
.mplay-toast--success::before { background: #17b26a; }
.mplay-toast--success .mplay-toast__icon { color: #17b26a; }
.mplay-toast--error::before { background: #f04438; }
.mplay-toast--error .mplay-toast__icon { color: #f04438; }
.mplay-toast--warning::before { background: #f79009; }
.mplay-toast--warning .mplay-toast__icon { color: #f79009; }
.mplay-toast--info::before { background: #2f7cf6; }
.mplay-toast--info .mplay-toast__icon { color: #2f7cf6; }
</style>
