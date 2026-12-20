/**
 * 构建 Catchlight Muse 壁纸：把 @catchlight/player（含 wasm）+ 角色模型
 * 打成一个零外链 IIFE，内联进单个 html，避免 file:// 下 fetch wasm/.clm。
 *
 * 覆盖的四个技术点：
 *  1) wasm 以 base64 内联，init() 传 ArrayBuffer，零 fetch（见源码 b64ToBytes/init）
 *  2) 加载前遮蔽 navigator.gpu，强制 WebGL2 渲染后端
 *  3) wallpapermousemove/music/pause/resume -> lookAt/express/pause/resume 事件适配
 *  4) dpr<=1.5、visibility 停绘、30fps 输入泵 + debug 帧统计
 *
 * 用法：
 *   node scripts/build-catchlight.js                       # 用内置 scripts/wallpaper-src/sample.clm
 *   CL_MODEL=/abs/path/to/your.clm node scripts/build-catchlight.js   # 换自己的角色
 * 产物：public/catchlight-muse.html（+ 需手动更新 public/catchlight-muse-thumb.png）
 */
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')

const root = path.resolve(__dirname, '..')
const srcDir = path.join(root, 'scripts', 'wallpaper-src')
const playerDist = path.join(root, 'node_modules', '@catchlight', 'player', 'dist')
const wasmPath = path.join(playerDist, 'wasm', 'catchlight_bg.wasm')
const modelPath = process.env.CL_MODEL || path.join(srcDir, 'sample.clm')
const entry = path.join(srcDir, 'catchlight-muse.js')
const shell = path.join(srcDir, 'catchlight-shell.html')
const out = process.env.CL_OUT || path.join(root, 'public', 'catchlight-muse.html')

const wasmB64 = fs.readFileSync(wasmPath).toString('base64')
const modelB64 = fs.existsSync(modelPath) ? fs.readFileSync(modelPath).toString('base64') : ''
if (!modelB64) console.warn('[warn] no .clm found at', modelPath, '- html will show an error at runtime')

// Route the glue's `new URL('catchlight_bg.wasm', import.meta.url)` import to an
// inline base64 module. At runtime init() receives raw bytes, so this branch is
// never fetched; the plugin only keeps esbuild from emitting a wasm asset file.
const inlineWasm = {
  name: 'inline-wasm-b64',
  setup(build) {
    build.onResolve({ filter: /catchlight_bg\.wasm$/ }, a => ({ path: a.path, namespace: 'cl-wasm-b64' }))
    build.onLoad({ filter: /.*/, namespace: 'cl-wasm-b64' }, () => ({
      contents: `export default ${JSON.stringify(wasmB64)};`,
      loader: 'js'
    }))
  }
}

esbuild.build({
  entryPoints: [entry],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  nodePaths: [path.join(root, 'node_modules')],
  write: false,
  legalComments: 'none',
  plugins: [inlineWasm],
  define: {
    'process.env.NODE_ENV': '"production"',
    __WASM_B64__: JSON.stringify(wasmB64),
    __MODEL_B64__: JSON.stringify(modelB64)
  }
}).then(result => {
  const js = result.outputFiles[0].text
  const html = fs.readFileSync(shell, 'utf8').replace('/*__BUNDLE__*/', () => js)
  fs.writeFileSync(out, html)
  console.log('model KB :', (Buffer.from(modelB64, 'base64').length / 1024).toFixed(1))
  console.log('wasm KB  :', (Buffer.from(wasmB64, 'base64').length / 1024).toFixed(1))
  console.log('html KB  :', (html.length / 1024).toFixed(1))
  console.log('written  :', out)
}).catch(e => { console.error(e); process.exit(1) })
