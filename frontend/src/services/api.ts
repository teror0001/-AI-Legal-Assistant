// Axios-based API client. Attaches the JWT and centralises error handling.

import axios, { AxiosError } from 'axios'
import { clearTokens, getAccessToken } from './token'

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

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      clearTokens()
    }
    return Promise.reject(error)
  },
)

/** Extract a human-readable message from an axios/HTTP error. */
export function errorMessage(err: unknown, fallback = 'Не удалось выполнить запрос'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { detail?: unknown } | undefined
    const detail = data?.detail
    if (typeof detail === 'string' && detail.trim()) return detail
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as { msg?: string }
      if (first?.msg) return first.msg
    }
    if (err.message) return err.message
  }
  return fallback
}
