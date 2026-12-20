/**
 * splash.js
 * --------------------------------------------------------------------------
 * 冷启动加载窗口。
 *
 * dev（npm run electron:serve）首次启动时 Vite 要先编译整个模块图，主窗口
 * 在这几秒里是一整块黑屏。这里在 app ready 的第一时间就显示一个独立的
 * 小窗口（data URL，无需等 dev server），等渲染层真正挂载完成再淡出，
 * 主窗口同时显示——用户看到的始终是「Wallwhisper 正在准备」而不是黑屏。
 *
 * 只在开发模式创建；打包版资源已是静态文件，加载极快，不需要多一层窗口。
 */
import { BrowserWindow } from 'electron'

const SPLASH_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden}
body{background:radial-gradient(circle at 50% 35%,#1c2740 0%,#101725 62%,#0a0f19 100%);
display:flex;flex-direction:column;align-items:center;justify-content:center;
font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;
color:#e8f1ff;opacity:1;transition:opacity .24s ease}
body.out{opacity:0}
.ring{width:52px;height:52px;border-radius:50%;border:3px solid rgba(120,190,255,.16);
border-top-color:#5cb8ff;animation:spin .9s linear infinite;margin-bottom:18px}
@keyframes spin{to{transform:rotate(360deg)}}
.name{font-size:22px;font-weight:600;letter-spacing:4px;color:#f2f7ff}
.tip{font-size:12px;color:rgba(210,225,245,.62);margin-top:9px;letter-spacing:1px}
.brand{position:absolute;bottom:18px;font-size:10px;letter-spacing:2px;color:rgba(180,200,230,.35)}
@media (prefers-reduced-motion:reduce){.ring{animation-duration:2.4s}}
</style></head><body>
<div class="ring"></div><div class="name">壁语</div><div class="tip">正在准备你的桌面…</div>
<div class="brand">WALLWHISPER</div>
</body></html>`

let splash = null
let fadeTimer = null

export function createSplash() {
  if (splash && !splash.isDestroyed()) return splash
  splash = new BrowserWindow({
    width: 380,
    height: 220,
    frame: false,
    resizable: false,
    movable: false,
    center: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: true,
    backgroundColor: '#101725',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      devTools: false
    }
  })
  // 只作视觉提示，不接收任何点击（用户此时也不该能操作）
  splash.setIgnoreMouseEvents(true)
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SPLASH_HTML)}`)
  splash.on('closed', () => {
    splash = null
  })
  return splash
}

/** 淡出后销毁；主窗口已同时显示，视觉上是无缝切换。 */
export function closeSplash() {
  if (fadeTimer) {
    clearTimeout(fadeTimer)
    fadeTimer = null
  }
  const s = splash
  if (!s || s.isDestroyed()) {
    splash = null
    return
  }
  splash = null
  s.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => { /* ignore */ })
  fadeTimer = setTimeout(() => {
    fadeTimer = null
    if (!s.isDestroyed()) s.destroy()
  }, 260)
}

/** 应用退出时立即销毁，不等淡出动画。 */
export function destroySplash() {
  if (fadeTimer) {
    clearTimeout(fadeTimer)
    fadeTimer = null
  }
  if (splash && !splash.isDestroyed()) splash.destroy()
  splash = null
}
