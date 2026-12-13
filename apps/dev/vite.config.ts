import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const workspace = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  root,
  resolve: {
    // workspace 包的 "development" 条件指向 src，测试与 dev 都不必先 build。
    conditions: ['development', 'browser'],
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
    fs: { allow: [workspace] },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
