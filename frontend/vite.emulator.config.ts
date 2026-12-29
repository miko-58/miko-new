import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 通常の開発サーバーとは別のオリジン・キャッシュを使い、写真APIも転送しない。
export default defineConfig({
  plugins: [react()],
  cacheDir: 'node_modules/.vite-emulator',
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('') },
  resolve: {
    alias: [{
      find: /^(?:\.\/|\.\.\/)(?:lib\/)?firebase(?:\.ts)?$/,
      replacement: fileURLToPath(new URL('./src/lib/firebase.emulator.ts', import.meta.url)),
    }],
  },
})
