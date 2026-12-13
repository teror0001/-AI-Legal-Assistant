// Axios-based API client. Attaches the JWT, silently renews the access token
// via the refresh token on 401, and centralises error handling.

import axios, { AxiosError } from 'axios'
import type { AxiosRequestConfig } from 'axios'
import { clearTokens, getAccessToken, getRefreshToken, setTokens, setUser } from './token'

export const api = axios.create({
  baseURL: '/',
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// --- Обновление access-токена по refresh-токену ---

/** Отдельный «голый» клиент, чтобы запрос /auth/refresh не зацепил перехватчики. */
const rawApi = axios.create({ baseURL: '/', headers: { 'Content-Type': 'application/json' } })

/** Single-flight: параллельные 401 ждут один и тот же запрос обновления. */
let refreshPromise: Promise<boolean> | null = null

async function tryRefresh(): Promise<boolean> {
  const refresh = getRefreshToken()
  if (!refresh) return false
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const { data } = await rawApi.post<{
          access_token: string
          refresh_token: string
          user?: unknown
        }>('/auth/refresh', { refresh_token: refresh })
        setTokens(data.access_token, data.refresh_token)
        if (data.user) setUser(data.user)
        return true
      } catch {
        clearTokens()
        return false
      } finally {
        refreshPromise = null
      }
    })()
  }
  return refreshPromise
}

interface RetriableConfig extends AxiosRequestConfig {
  _retried?: boolean
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const status = error.response?.status
    const url = error.config?.url ?? ''
    // На эндпоинтах /auth/* 401 — штатный отказ (неверный логин и т.п.),
    // обновление токена там неуместно.
    const isAuthCall = url.startsWith('/auth/')
    if (status === 401 && !isAuthCall && error.config) {
      const config = error.config as RetriableConfig
      if (!config._retried && (await tryRefresh())) {
        config._retried = true
        const token = getAccessToken()
        if (token) config.headers = { ...config.headers, Authorization: `Bearer ${token}` }
        return api.request(config)
      }
      clearTokens()
    }
    return Promise.reject(error)
  },
)

/** Extract a human-readable message from an axios/HTTP error. */
export function errorMessage(err: unknown, fallback = 'Не удалось выполнить запрос'): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status
    const data = err.response?.data as { detail?: unknown } | undefined
    const detail = data?.detail
    if (typeof detail === 'string' && detail.trim()) return detail
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as { msg?: string }
      if (first?.msg) return first.msg
    }
    // Vite-прокси отвечает пустым 500, когда бэкенд не запущен.
    if (status === 500 && !detail) {
      return 'Сервер API недоступен (ошибка 500). Запустите бэкенд: cd backend && npm run dev (порт 8000).'
    }
    if (status) return `Ошибка сервера: HTTP ${status}`
    if (err.message) return err.message
  }
  return fallback
}
