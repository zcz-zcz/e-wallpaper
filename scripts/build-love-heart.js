/**
 * 构建 With Love 壁纸：把 three + GLTFLoader + 壁纸代码打成一个 IIFE，
 * 并把 CC0 的心形 GLB 以 base64 内嵌（避免运行时 fetch 自定义协议）。
 *
 * 用法：node scripts/build-love-heart.js
 * 产物：public/love-heart/bundle.js
 */
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')

const root = path.resolve(__dirname, '..')
const srcDir = path.join(root, 'scripts', 'wallpaper-src')
const outDir = path.join(root, 'public', 'love-heart')

const glb = fs.readFileSync(path.join(srcDir, 'heart-gltf.glb'))
const glbB64 = glb.toString('base64')

fs.mkdirSync(outDir, { recursive: true })

esbuild
  .build({
    entryPoints: [path.join(srcDir, 'love-heart.js')],
    outfile: path.join(outDir, 'bundle.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome110'],
    minify: true,
    legalComments: 'none',
    define: { __HEART_GLB_B64__: JSON.stringify(glbB64) },
    logLevel: 'info'
  })
  .then(() => {
    const size = fs.statSync(path.join(outDir, 'bundle.js')).size
    console.log('bundle.js', (size / 1024).toFixed(1), 'KB')
  })
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
