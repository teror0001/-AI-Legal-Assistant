import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage } from 'node:http'

// The dev server proxies API calls to the backend so the browser always talks
// to the same origin (avoids CORS during development).
const BACKEND = process.env.VITE_BACKEND_URL || 'http://127.0.0.1:8000'

// Префиксы прокси совпадают с маршрутами React Router (/assistant, /documents,
// /history, /admin): без обхода обновление страницы или прямой переход по
// такому адресу уходил в бэкенд и отдавал «Cannot GET /assistant».
// Браузерная навигация запрашивает text/html — её обслуживает dev-сервер.
function spaBypass(req: IncomingMessage) {
  if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
    return '/index.html'
  }
}

const proxied = () => ({ target: BACKEND, changeOrigin: true, bypass: spaBypass })

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/auth': proxied(),
      '/assistant': proxied(),
      '/documents': proxied(),
      '/upload': proxied(),
      '/history': proxied(),
      '/chats': proxied(),
      '/public': proxied(),
      '/templates': proxied(),
      '/subscription': proxied(),
      '/analysis': proxied(),
      '/feedback': proxied(),
      '/admin': proxied(),
    },
  },
})
