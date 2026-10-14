import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The dev server proxies API calls to the backend so the browser always talks
// to the same origin (avoids CORS during development).
const BACKEND = process.env.VITE_BACKEND_URL || 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/auth': { target: BACKEND, changeOrigin: true },
      '/assistant': { target: BACKEND, changeOrigin: true },
      '/documents': { target: BACKEND, changeOrigin: true },
      '/upload': { target: BACKEND, changeOrigin: true },
      '/history': { target: BACKEND, changeOrigin: true },
      '/public': { target: BACKEND, changeOrigin: true },
    },
  },
})
