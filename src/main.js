import Vue from 'vue'
import App from './App.vue'
import router from './router'
import store from './store'
import Element from 'element-ui'
import 'element-ui/lib/theme-chalk/index.css'

import db, { initDb } from '@/utils/datastore.js'
Vue.use(db) // 将db挂载在vue 的实例上，在任意组件中都可以通过this.mydb访问到 datastore.js中的mydb方法

Vue.use(Element)

// 多语言：注册 $t / $locale / $setLocale，并让 Element UI 内置文案跟随切换
import i18n, { initLocale } from '@/utils/i18n.js'
Vue.use(i18n)

// 全局信息提示统一走右下角通知（this.$toast.success / error / warning / info），
// 不再使用顶部居中的 this.$message
import toast from '@/utils/toast.js'
Vue.prototype.$toast = toast
// <webview> 是 Electron 的原生自定义标签，告诉 Vue 不要把它当组件解析（避免控制台告警）
Vue.config.ignoredElements = ['webview']
Vue.config.productionTip = false

// 渲染进程的数据层（lowdb/fs）已移到主进程，这里先把配置拉到内存缓存，再挂载 Vue，
// 避免组件 created/mounted 里同步读取 this.mydb(...) 时拿到空数据
async function bootstrap() {
  let cache = {}
  try {
    cache = await initDb()
  } catch (e) {
    console.error('[main] 初始化数据层失败:', e)
  }
  // 挂载 Vue 之前定好语言，避免启动时先闪一帧中文
  initLocale(cache || {})
  new Vue({
    router,
    store,
    render: h => h(App)
  }).$mount('#app')
  // 告诉主进程渲染层已挂载：dev 冷启动的 splash 收到后淡出，主窗口同时显示。
  // 稍等一帧让 Vue 首屏真正绘制出来，避免切窗时闪一下空白。
  setTimeout(() => {
    try {
      const ipc = window.electronAPI && window.electronAPI.ipc
      if (ipc && typeof ipc.send === 'function') ipc.send('app-renderer-ready')
    } catch (e) {
      /* 非 Electron 环境忽略 */
    }
  }, 60)
}

bootstrap()
