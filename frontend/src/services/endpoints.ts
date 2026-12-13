// Typed wrappers around the backend HTTP API.

import { api } from './api'
import { setTokens, setUser, clearTokens, getRefreshToken, getAccessToken } from './token'
import type {
  AdminStats,
  AdminUser,
  AnalysisJob,
  AuditEntry,
  AskResponse,
  BackupInfo,
  ChatListItem,
  ChatMessageItem,
  ChatTurn,
  FeedbackEntry,
  GeneratedDocument,
  LlmKeyStatus,
  RiskReport,
  SavedDocument,
  SearchFiltersInput,
  SubscriptionStatusResponse,
  TariffPlan,
  Template,
  TokenResponse,
  UploadedContract,
  User,
} from './types'

export const auth = {
  /**
   * Register a new account (SRS FR-01). The account is activated only after
   * the email is confirmed with a code; no tokens are issued here.
   */
  async register(
    email: string,
    password: string,
    fullName: string,
    tariffPlan: TariffPlan = 'individual',
  ): Promise<User> {
    const { data } = await api.post<User>('/auth/register', {
      email,
      password,
      full_name: fullName,
      tariff_plan: tariffPlan,
      personal_data_consent: true,
    })
    return data
  },
  async login(email: string, password: string): Promise<TokenResponse> {
    const { data } = await api.post<TokenResponse>('/auth/login', { email, password })
    setTokens(data.access_token, data.refresh_token)
    setUser(data.user)
    return data
  },
  async verifyEmail(email: string, code: string): Promise<User> {
    const { data } = await api.post<User>('/auth/verify-email', { email, code })
    return data
  },
  async resendVerification(email: string): Promise<void> {
    await api.post('/auth/resend-verification', { email })
  },
  async forgotPassword(email: string): Promise<void> {
    await api.post('/auth/forgot-password', { email })
  },
  async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
    await api.post('/auth/reset-password', { email, code, new_password: newPassword })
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

export const subscription = {
  async status(): Promise<SubscriptionStatusResponse> {
    const { data } = await api.get<SubscriptionStatusResponse>('/subscription')
    return data
  },
  /**
   * Заглушка платёжного сервиса: активирует тариф сразу (без оплаты) —
   * для пилота и демо. В проде заменяется на оплату с webhook-активацией.
   */
  async activate(plan: TariffPlan, days = 30): Promise<SubscriptionStatusResponse> {
    const { data } = await api.post<SubscriptionStatusResponse>('/subscription/activate', { plan, days })
    return data
  },
}

export const admin = {
  async users(): Promise<AdminUser[]> {
    const { data } = await api.get<AdminUser[]>('/admin/users')
    return data
  },
  async grantSubscription(userId: number, plan: TariffPlan, days = 30): Promise<SubscriptionStatusResponse> {
    const { data } = await api.post<SubscriptionStatusResponse>(`/admin/users/${userId}/subscription`, { plan, days })
    return data
  },
  async feedback(): Promise<FeedbackEntry[]> {
    const { data } = await api.get<FeedbackEntry[]>('/admin/feedback')
    return data
  },
  async stats(): Promise<AdminStats> {
    const { data } = await api.get<AdminStats>('/admin/stats')
    return data
  },
  async audit(): Promise<AuditEntry[]> {
    const { data } = await api.get<AuditEntry[]>('/admin/audit')
    return data
  },
  async backups(): Promise<BackupInfo[]> {
    const { data } = await api.get<BackupInfo[]>('/admin/backups')
    return data
  },
  async createBackup(): Promise<{ name: string; backups: BackupInfo[] }> {
    const { data } = await api.post<{ name: string; backups: BackupInfo[] }>('/admin/backup')
    return data
  },
  async restoreBackup(name: string): Promise<{ restored: string; detail: string }> {
    const { data } = await api.post<{ restored: string; detail: string }>('/admin/backup/restore', { name })
    return data
  },
  async llmSettings(): Promise<LlmKeyStatus> {
    const { data } = await api.get<LlmKeyStatus>('/admin/llm-settings')
    return data
  },
  /** Пустая строка сбрасывает ключ (используется значение из окружения). */
  async saveLlmSettings(apiKey: string): Promise<LlmKeyStatus> {
    const { data } = await api.put<LlmKeyStatus>('/admin/llm-settings', { api_key: apiKey })
    return data
  },
}

export const assistant = {
  async ask(
    question: string,
    topK = 5,
    filters?: SearchFiltersInput,
    history?: ChatTurn[],
  ): Promise<AskResponse> {
    const { data } = await api.post<AskResponse>('/assistant/ask', {
      question,
      top_k: topK,
      filters: filters ?? null,
      history: history ?? null,
    })
    return data
  },
}

export const analysis = {
  /** Асинхронно ставит задачу анализа практики; вернуть job_id для опроса. */
  async createPractice(question: string, filters?: SearchFiltersInput): Promise<{ job_id: string; status: string }> {
    const { data } = await api.post<{ job_id: string; status: string }>('/analysis/practice', {
      question,
      filters: filters ?? null,
    })
    return data
  },
  async get(jobId: string): Promise<AnalysisJob> {
    const { data } = await api.get<AnalysisJob>(`/analysis/jobs/${jobId}`)
    return data
  },
  exportUrl(jobId: string, format: 'docx' | 'pdf'): string {
    return `/analysis/jobs/${jobId}/export?format=${format}`
  },
  /** Опрос задачи до завершения (intervalMs — пауза между запросами). */
  async poll(jobId: string, intervalMs = 500, timeoutMs = 90000): Promise<AnalysisJob> {
    const start = Date.now()
    for (;;) {
      const job = await analysis.get(jobId)
      if (job.status === 'succeeded' || job.status === 'failed') return job
      if (Date.now() - start > timeoutMs) throw new Error('Анализ занимает слишком много времени')
      await new Promise((r) => setTimeout(r, intervalMs))
    }
  },
  /** Скачивание заключения с ручной передачей JWT. */
  async download(jobId: string, format: 'docx' | 'pdf'): Promise<void> {
    const resp = await fetch(analysis.exportUrl(jobId, format), {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    })
    if (!resp.ok) throw new Error(`Ошибка экспорта: ${resp.status}`)
    const blob = await resp.blob()
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = `analysis.${format}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(href)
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
  async update(
    id: number,
    patch: { title?: string; content?: string; status?: string },
  ): Promise<SavedDocument> {
    const { data } = await api.put<SavedDocument>(`/documents/${id}`, patch)
    return data
  },
  async remove(id: number): Promise<void> {
    await api.delete(`/documents/${id}`)
  },
  exportUrl(id: number, format: 'docx' | 'pdf'): string {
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
  async list(): Promise<Template[]> {
    const { data } = await api.get<Template[]>(`/documents/templates`)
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
  async list(): Promise<UploadedContract[]> {
    const { data } = await api.get<UploadedContract[]>('/upload')
    return data
  },
  async analyze(id: number): Promise<RiskReport> {
    const { data } = await api.get<RiskReport>(`/upload/check/${id}`)
    return data
  },
}

export const chatsApi = {
  async list(): Promise<ChatListItem[]> {
    const { data } = await api.get<ChatListItem[]>('/chats')
    return data
  },
  async create(title?: string): Promise<ChatListItem> {
    const { data } = await api.post<ChatListItem>('/chats', title ? { title } : {})
    return data
  },
  async rename(id: number, title: string): Promise<ChatListItem> {
    const { data } = await api.patch<ChatListItem>(`/chats/${id}`, { title })
    return data
  },
  async remove(id: number): Promise<void> {
    await api.delete(`/chats/${id}`)
  },
  async get(id: number): Promise<{ chat: ChatListItem; messages: ChatMessageItem[] }> {
    const { data } = await api.get(`/chats/${id}`)
    return data
  },
  async appendMessage(
    id: number,
    msg: { role: 'user' | 'assistant'; text: string; result?: string | null },
  ): Promise<ChatMessageItem> {
    const { data } = await api.post<ChatMessageItem>(`/chats/${id}/messages`, msg)
    return data
  },
}

export const feedback = {
  async rate(itemType: string, itemId: string, useful: boolean, comment?: string): Promise<void> {
    await api.post('/feedback', { item_type: itemType, item_id: itemId, useful, comment: comment ?? null })
  },
}

export const contractsApi = {
  async compareWithTemplate(contractId: number, templateId: number): Promise<{
    upload_id: number
    template_id: number
    template_name: string
    findings: { code: string; severity: string; title: string; recommendation: string; excerpt: string }[]
  }> {
    const { data } = await api.get(`/upload/check/${contractId}/compare`, { params: { template_id: templateId } })
    return data
  },
  exportCheckUrl(contractId: number, format: 'pdf' | 'docx'): string {
    return `/upload/check/${contractId}/export?format=${format}`
  },
  async downloadCheck(contractId: number, format: 'pdf' | 'docx', title: string): Promise<void> {
    const resp = await fetch(contractsApi.exportCheckUrl(contractId, format), {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    })
    if (!resp.ok) throw new Error(`Ошибка экспорта: ${resp.status}`)
    const blob = await resp.blob()
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = `${title.replace(/[^\w\-. ]+/g, '_').slice(0, 60) || 'check'}.${format}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(href)
  },
}

export async function me(): Promise<User> {
  // The backend returns the user object as part of register/login, so we keep
  // the authenticated user in localStorage instead of hitting a /auth/me route.
  const raw = localStorage.getItem('ala_user')
  if (!raw) throw new Error('Не аутентифицирован')
  return JSON.parse(raw) as User
}

