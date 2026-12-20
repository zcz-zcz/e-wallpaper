import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue2'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// 仅供本地编译校验使用：输出到独立目录且不清理，规避 safe-delete 钩子对 out/ 的删除拦截。
export default defineConfig({
  main: {
    build: {
      outDir: 'out_check/main',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'src/background.js')
      }
    }
  },
  preload: {
    build: {
      outDir: 'out_check/preload',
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
      outDir: 'out_check/renderer',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'index.html')
      }
    }
  }
})
