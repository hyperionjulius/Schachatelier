import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD__: JSON.stringify(Date.now().toString(36)),
    __VERSION__: JSON.stringify(pkg.version),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4848',
      '/sync': 'http://127.0.0.1:4848',
    },
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
})
