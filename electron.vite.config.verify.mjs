import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue2'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  main: {
    build: {
      outDir: 'out_verify/main',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'src/background.js')
      }
    }
  },
  preload: {
    build: {
      outDir: 'out_verify/preload',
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
      outDir: 'out_verify/renderer',
      emptyOutDir: false,
      rollupOptions: {
        input: resolve(__dirname, 'index.html')
      }
    }
  }
})
