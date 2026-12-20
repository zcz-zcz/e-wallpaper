import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import fs from 'node:fs'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue2'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// 安装包瘦身：4K 视频壁纸（约 91MB）不再随安装包分发，改为用户首次选中时
// 从 CDN 按需下载到 userData/wallpapers/（见 src/main/wallpaperAssets.js）。
// Vite 会把 public/ 整个复制到产物，所以构建结束后在这里删掉 .mp4；
// 缩略图（.jpg，每张几百 KB）仍留在 video/ 里随包分发，设置页照常显示。
function stripVideoAssets() {
  return {
    name: 'strip-video-assets',
    closeBundle() {
      const dir = resolve(__dirname, 'out', 'renderer', 'video')
      if (!fs.existsSync(dir)) return
      let freed = 0
      try {
        for (const f of fs.readdirSync(dir)) {
          // 只保留 .jpg 缩略图：mp4 视频本体按需下载，png 海报未被任何条目引用
          if (!/\.jpg$/i.test(f)) {
            const p = resolve(dir, f)
            freed += fs.statSync(p).size
            fs.rmSync(p, { force: true })
            continue
          }
        }
        console.log(`[build] 已清理 out/renderer/video 下的非缩略图文件（${(freed / 1024 / 1024).toFixed(1)}MB，视频改为按需下载）`)
      } catch (e) {
        console.warn('[build] 移除 mp4 失败:', e.message)
      }
    }
  }
}

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/background.js')
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/preload.js')
      }
    }
  },
  renderer: {
    root: '.',
    base: './',
    // 开发服务器显式绑定 IPv4 回环，避免某些环境下 localhost 先解析到 ::1（IPv6）导致 listen EACCES
    server: {
      host: '127.0.0.1',
      port: 5173
    },
    plugins: [vue(), stripVideoAssets()],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src')
      }
    },
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'index.html')
      }
    }
  }
})
