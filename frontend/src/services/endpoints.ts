// Typed wrappers around the backend HTTP API.

import { api } from './api'
import { setTokens, setUser, clearTokens, getRefreshToken, getAccessToken } from './token'
import type {
  AskResponse,
  GeneratedDocument,
  HistoryItem,
  RiskReport,
  SavedDocument,
  Template,
  TokenResponse,
  UploadedContract,
  User,
} from './types'

export const auth = {
  async register(email: string, password: string, fullName: string): Promise<User> {
    const { data } = await api.post<User>('/auth/register', {
      email,
      password,
      full_name: fullName,
    })
    setUser(data)
    return data
  },
  async login(email: string, password: string): Promise<TokenResponse> {
    const { data } = await api.post<TokenResponse>('/auth/login', { email, password })
    setTokens(data.access_token, data.refresh_token)
    setUser(data.user)
    return data
  },
  /** Register a new account and immediately log in, returning tokens. */
  async registerAndLogin(
    email: string,
    password: string,
    fullName: string,
  ): Promise<TokenResponse> {
    await auth.register(email, password, fullName)
    return auth.login(email, password)
  },
  async logout(): Promise<void> {
    const refresh = getRefreshToken()
    try {
      if (refresh) {
        await api.post('/auth/logout', { refresh_token: refresh })
      }
    } finally {
      clearTokens()
    }
  },
}

export const assistant = {
  async ask(question: string, topK = 5): Promise<AskResponse> {
    const { data } = await api.post<AskResponse>('/assistant/ask', {
      question,
      top_k: topK,
    })
    return data
  },
}

export const documents = {
  async generate(
    documentType: string,
    data: Record<string, string>,
    save = true,
  ): Promise<GeneratedDocument> {
    const { data: res } = await api.post<GeneratedDocument>('/documents/generate', {
      document_type: documentType,
      data,
      save,
    })
    return res
  },
  async save(title: string, documentType: string, content: string): Promise<SavedDocument> {
    const { data } = await api.post<SavedDocument>('/documents', {
      title,
      document_type: documentType,
      content,
    })
    return data
  },
  async list(): Promise<SavedDocument[]> {
    const { data } = await api.get<SavedDocument[]>('/documents')
    return data
  },
  async get(id: number): Promise<SavedDocument> {
    const { data } = await api.get<SavedDocument>(`/documents/${id}`)
    return data
  },
  async exportUrl(id: number, format: 'docx' | 'pdf'): string {
    return `/documents/${id}/export?format=${format}`
  },
  /** Download a saved document as DOCX/PDF, sending the JWT manually. */
  async download(id: number, format: 'docx' | 'pdf', title: string): Promise<void> {
    const url = documents.exportUrl(id, format)
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    })
    if (!resp.ok) throw new Error(`Ошибка экспорта: ${resp.status}`)
    const blob = await resp.blob()
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const safe = title.replace(/[^\w\-. ]+/g, '_').slice(0, 60) || 'document'
    link.href = href
    link.download = `${safe}.${format}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(href)
  },
}

export const templates = {
  async byType(documentType: string): Promise<Template[]> {
    const { data } = await api.get<Template[]>(`/documents/templates`, {
      params: { document_type: documentType },
    })
    return data
  },
}

export const upload = {
  async create(title: string, file: File): Promise<UploadedContract> {
    const form = new FormData()
    form.append('title', title)
    form.append('file', file)
    const { data } = await api.post<UploadedContract>('/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return data
  },
  async analyze(id: number): Promise<RiskReport> {
    const { data } = await api.post<RiskReport>(`/upload/${id}/analyze`)
    return data
  },
}

export const history = {
  async list(): Promise<HistoryItem[]> {
    const { data } = await api.get<HistoryItem[]>('/history')
    return data
  },
}

export async function me(): Promise<User> {
  // The backend returns the user object as part of register/login, so we keep
  // the authenticated user in localStorage instead of hitting a /auth/me route.
  const raw = localStorage.getItem('ala_user')
  if (!raw) throw new Error('Не аутентифицирован')
  return JSON.parse(raw) as User
}

