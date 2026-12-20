/**
 * 网页壁纸分辨率适配截图：在多个视口下切换指定壁纸并整页截图。
 *
 * 用法：先 dev 起应用，然后
 *   node scripts/audit-wallpaper-shots.mjs [--only=love-heart,city-illustration]
 * 截图输出到 /tmp/wb-res-audit/wp-<name>-<wxh>.png
 *
 * 依赖与 audit-responsive.mjs 相同的 CDP 约定（/json/list 取 page target）。
 */
import WebSocket from 'ws'
import fs from 'node:fs'
import path from 'node:path'

const OUT = '/tmp/wb-res-audit'
const VIEWPORTS = [
  { w: 1024, h: 768, tag: '4x3' },
  { w: 1280, h: 790, tag: 'ref' },
  { w: 2560, h: 1440, tag: '16x9' },
  { w: 3440, h: 1440, tag: '21x9' }
]
const DEFAULT_WPS = [
  'With Love 心之律动',
  'City Illustration 线条城市',
  'Bongo Cat 敲代码的猫',
  'Weather Crystal 天气水晶球',
  'Globe Tour 环球旅行',
  'Spinning City 旋转城市'
]
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1]
const WPS = only ? only.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_WPS

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:5173/.test(t.url))
if (!page) throw new Error('找不到页面 target')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.on('open', r); ws.on('error', j) })
let seq = 0
const pend = new Map()
ws.on('message', (raw) => {
  const m = JSON.parse(raw)
  if (m.id && pend.has(m.id)) {
    const [a, b] = pend.get(m.id)
    pend.delete(m.id)
    m.error ? b(new Error(JSON.stringify(m.error))) : a(m.result)
  }
})
const send = (method, params = {}) => new Promise((a, b) => {
  const id = ++seq
  pend.set(id, [a, b])
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result.value
}

await send('Page.enable')
await send('Runtime.enable')
fs.mkdirSync(OUT, { recursive: true })

// 通过 Vue 实例切壁纸：改 bgList 的 checked 再调 getSrc()
const SET_WP = (name) => `(() => {
  const root = document.querySelector('#app') && document.querySelector('#app').__vue__
  let vm = null
  const walk = (v, d) => {
    if (!v || d > 8 || vm) return
    const d0 = v.$data || {}
    if (d0.currentItem !== undefined && typeof v.getSrc === 'function' && v.mydb) vm = v
    else for (const c of v.$children || []) walk(c, d + 1)
  }
  walk(root, 0)
  if (!vm) return { ok: false, err: 'wallpaper vm not found' }
  const list = vm.mydb('sysConfig').get('bgList').value() || []
  const target = ${JSON.stringify(name)}
  let hit = null
  list.forEach((it) => { it.checked = it.name === target || it.path === target; if (it.checked) hit = it })
  if (!hit) return { ok: false, err: 'bg not in list: ' + target }
  vm.mydb('sysConfig').assign({ bgList: list }).write()
  vm.getSrc()
  return { ok: true, name: hit.name, path: hit.path }
})()`

for (const vp of VIEWPORTS) {
  await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false })
  await sleep(400)
  for (const name of WPS) {
    const r = await evaluate(SET_WP(name))
    if (!r || !r.ok) { console.log(`[${vp.tag}] ${name} 切换失败:`, r && r.err); continue }
    await sleep(2400) // webview 重载 + 首帧 + 入场动画
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    const file = path.join(OUT, `wp-${name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}-${vp.w}x${vp.h}.png`)
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'))
    console.log(`[${vp.tag}] ${name} -> ${path.basename(file)}`)
  }
}
ws.close()
