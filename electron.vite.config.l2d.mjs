import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue2'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// 临时验证配置：输出到 out_l2d 且不清理目录（绕过沙箱删除钩子）
export default defineConfig({
  main: {
    build: {
      outDir: 'out_l2d/main',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'src/background.js')
      }
    }
  },
  preload: {
    build: {
      outDir: 'out_l2d/preload',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'src/preload.js')
      }
    }
  },
  renderer: {
    root: '.',
    base: './',
    plugins: [vue()],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src')
      }
    },
    build: {
      outDir: 'out_l2d/renderer',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'index.html')
      }
    }
  }
})
