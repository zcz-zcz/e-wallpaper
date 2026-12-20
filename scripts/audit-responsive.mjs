/**
 * 分辨率适配审计：在多个视口下逐个切换桌面布局，测量
 *   1) 内容包围盒 / 画框面积（覆盖率）—— 判断是不是"缩成一团"或"溢出画框"
 *   2) 溢出画框的元素数量 —— 判断是否被裁切
 *   3) 图标标签的实际字号 —— 小屏上是否挤成一坨
 *
 * 用法：先 `npx electron-vite dev -- --remote-debugging-port=9222`，然后
 *   node scripts/audit-responsive.mjs [--shots]
 * --shots 会把每个视口下指定布局的整页截图存到 /tmp/wb-res-audit/
 */
import WebSocket from 'ws'
import fs from 'node:fs'
import path from 'node:path'

const CDP = 'http://127.0.0.1:9222'
const SHOTS = process.argv.includes('--shots')
const OUT_DIR = '/tmp/wb-res-audit'

const LAYOUTS = [
  'circuit', 'lattice', 'honeycomb', 'isometric', 'jelly', 'marching',
  'glass', 'remap', 'orb', 'spheres', 'neighbors', 'gears', 'shadows',
  'flycubes', 'forcegraph', 'fizzualizer'
]
// 由小到大 + 两个极端宽高比：4:3 与 21:9
const VIEWPORTS = [
  { w: 1024, h: 768, label: '1024x768 4:3' },
  { w: 1280, h: 790, label: '1280x790 参考' },
  { w: 1366, h: 768, label: '1366x768' },
  { w: 1920, h: 1080, label: '1920x1080' },
  { w: 2560, h: 1440, label: '2560x1440' },
  { w: 3440, h: 1440, label: '3440x1440 21:9' }
]
const SHOT_LAYOUTS = new Set(['isometric', 'glass', 'jelly', 'fizzualizer', 'orb', 'honeycomb'])

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function targetWs() {
  const list = await (await fetch(`${CDP}/json/list`)).json()
  const page = list.find((t) => t.type === 'page' && /127\.0\.0\.1:5173/.test(t.url))
  if (!page) throw new Error('找不到页面 target')
  return page.webSocketDebuggerUrl
}

class Cdp {
  constructor(url) { this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.events = [] }
  open() {
    return new Promise((res, rej) => {
      this.ws.on('open', res)
      this.ws.on('error', rej)
      this.ws.on('message', (raw) => {
        let msg
        try { msg = JSON.parse(raw) } catch { return }
        if (msg.id && this.pending.has(msg.id)) {
          const { res: r, rej: j } = this.pending.get(msg.id)
          this.pending.delete(msg.id)
          msg.error ? j(new Error(JSON.stringify(msg.error))) : r(msg.result)
        } else if (msg.method) this.events.push(msg)
      })
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true, userGesture: true
    })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''))
    return r.result.value
  }
}

const PROBE = `(() => {
  const box = document.querySelector('.desk-box')
  if (!box) return { err: 'desk-box 未渲染' }
  const br = box.getBoundingClientRect()
  const els = box.querySelectorAll('*')
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, n = 0
  let over = 0
  const worst = []
  for (const el of els) {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    if (r.width > br.width * 3 && r.height > br.height * 3) continue
    n++
    minX = Math.min(minX, r.left); minY = Math.min(minY, r.top)
    maxX = Math.max(maxX, r.right); maxY = Math.max(maxY, r.bottom)
    const d = Math.max(br.left - r.left, r.right - br.right, br.top - r.top, r.bottom - br.bottom)
    if (d > 6) {
      over++
      if (worst.length < 4) worst.push({ c: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || el.tagName), d: Math.round(d) })
    }
  }
  const spanW = maxX - minX, spanH = maxY - minY
  // 图标标签字号：取所有可见文本节点的 computed font-size 中位数
  const sizes = []
  for (const el of els) {
    if (!el.childNodes || el.childNodes.length !== 1) continue
    const t = el.childNodes[0]
    if (t.nodeType !== 3 || !t.textContent.trim()) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none') continue
    sizes.push(parseFloat(cs.fontSize) || 0)
  }
  sizes.sort((a, b) => a - b)
  return {
    box: { w: Math.round(br.width), h: Math.round(br.height), top: Math.round(br.top) },
    win: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    els: n,
    cover: +((spanW * spanH) / (br.width * br.height)).toFixed(3),
    span: { w: Math.round(spanW), h: Math.round(spanH) },
    fill: { x: +((spanW / br.width)).toFixed(2), y: +((spanH / br.height)).toFixed(2) },
    over, worst,
    font: sizes.length ? { min: sizes[0], med: sizes[Math.floor(sizes.length / 2)] } : null,
    layout: (window.__auditLayout || '')
  }
})()`

const SET_LAYOUT = (name) => `(async () => {
  const m = await import('/src/utils/appSettings.js')
  const db = () => ({ assign: () => ({ write: () => {} }) })
  m.updateSettings(db, { deskLayout: ${JSON.stringify(name)}, deskVisible: true })
  window.__auditLayout = ${JSON.stringify(name)}
  return m.getSettings().deskLayout
})()`

async function main() {
  const cdp = new Cdp(await targetWs())
  await cdp.open()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  if (SHOTS) fs.mkdirSync(OUT_DIR, { recursive: true })

  const rows = []
  for (const vp of VIEWPORTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false
    })
    await sleep(500)
    for (const name of LAYOUTS) {
      await cdp.eval(SET_LAYOUT(name))
      await sleep(700)
      const m = await cdp.eval(PROBE)
      rows.push({ vp: vp.label, layout: name, ...m })
      if (SHOTS && SHOT_LAYOUTS.has(name)) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
        fs.writeFileSync(path.join(OUT_DIR, `${name}-${vp.w}x${vp.h}.png`), Buffer.from(shot.data, 'base64'))
      }
    }
    const row = rows.filter((r) => r.vp === vp.label)
    const bad = row.filter((r) => r.err || r.over > 0 || r.cover < 0.35)
    console.log(`\n[${vp.label}] 画框 ${row[0]?.box?.w}×${row[0]?.box?.h}  可疑 ${bad.length}/${row.length}`)
    for (const r of row) {
      const flag = r.err ? 'ERR' : (r.over > 0 ? 'OVER' : (r.cover < 0.35 ? 'SMALL' : 'ok'))
      console.log(
        `  ${String(r.layout).padEnd(12)} ${flag.padEnd(5)} cover=${String(r.cover).padEnd(6)}` +
        ` span=${r.span?.w}x${r.span?.h} fill=${r.fill?.x}x${r.fill?.y}` +
        ` over=${r.over} font=${r.font ? r.font.min + '/' + r.font.med : '-'}` +
        (r.worst?.length ? '  ' + JSON.stringify(r.worst.slice(0, 2)) : '')
      )
    }
  }
  console.log('\n__JSON__' + JSON.stringify(rows))
  cdp.ws.close()
}

main().catch((e) => { console.error(e); process.exit(1) })
