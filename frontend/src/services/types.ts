// Shared API types mirroring the backend zod schemas.

export interface User {
  id: number
  email: string
  full_name?: string | null
  company_name?: string | null
  avatar_url?: string | null
  is_active: boolean
  email_verified?: boolean
  is_admin?: boolean
  created_at: string
}

export type TariffPlan = 'individual' | 'team'

/** Состояние ключа LLM (сам ключ в ответе не передаётся). */
export interface LlmKeyStatus {
  configured: boolean
  masked: string
  source: 'db' | 'env' | 'none'
}

export interface Subscription {
  id: number
  plan: TariffPlan
  status: 'trial' | 'active' | 'expired' | 'cancelled'
  started_at: string
  ends_at: string
  search_limit: number
  check_limit: number
  used_search: number
  used_checks: number
  auto_renew: boolean
}

export interface SubscriptionStatusResponse {
  active: boolean
  detail?: string
  subscription: Subscription | null
}

/** Пользователь в списке администратора (с последней подпиской). */
export interface AdminUser {
  id: number
  email: string
  full_name: string | null
  company_name: string | null
  is_active: number
  is_admin: boolean
  created_at: string
  subscription: Subscription | null
}

export interface FeedbackEntry {
  id: number
  user_id: number
  email: string
  item_type: string
  item_id: string
  rating: number
  comment: string | null
  created_at: string
}

export interface AdminStats {
  feedback_total: number
  feedback_positive: number
  feedback_negative: number
  positive_share_pct: number | null
  target_met: boolean | null
  requests_total: number
  avg_response_ms: number | null
  users_total: number
  subscriptions_by_status: Record<string, number>
}

export interface AuditEntry {
  id: number
  user_id: number | null
  action: string
  entity: string | null
  entity_id: string | null
  meta: string | null
  created_at: string
}

export interface BackupInfo {
  name: string
  size: number
  created_at: string
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  token_type: string
  user: User
}

export interface SearchFiltersInput {
  court?: string | null
  type?: 'law' | 'case' | null
  date_from?: string | null
  date_to?: string | null
  include_repealed?: boolean
}

export interface Citation {
  id: string
  type?: string
  citation: string
  title: string
  url: string
  score: number
  snippet: string
  court?: string | null
  date?: string | null
  status?: 'active' | 'repealed'
}

/** Тип обращения, определённый классификатором бэкенда. */
export type QuestionKind = 'legal' | 'adjacent' | 'meta' | 'offtopic'

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface AskResponse {
  question: string
  answer: string
  reasoning: string
  citations: string[]
  sources: Citation[]
  grounded: boolean
  provider: string
  kind: QuestionKind
}

// --- Анализ судебной практики (FR-04) ---

export interface CaseDigest {
  id: string
  citation: string
  court: string | null
  date: string | null
  url: string
  position: string
  circumstances: string
  conclusion: string
  higher_court: boolean
}

export interface PracticeDivergence {
  topic: string
  positions: { court: string; citation: string; position: string }[]
  higher_court_position: string | null
}

export interface AnalysisResult {
  question: string
  cases: CaseDigest[]
  divergences: PracticeDivergence[]
  conclusion: string
  provider: string
  generated_at: string
}

export interface AnalysisJob {
  id: string
  type: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  progress: number
  error: string | null
  created_at: string
  finished_at: string | null
  result: AnalysisResult | null
}

export interface GeneratedDocument {
  document_type: string
  title: string
  content: string
  clauses: { heading: string; body: string }[]
  saved_id?: number | null
  /** FR-05: предупреждения о ссылках на нормы, утратившие силу. */
  outdated_warnings?: string[]
}

export interface SavedDocument {
  id: number
  owner_id: number
  title: string
  document_type: string
  content: string
  status: string
  format: string
  file_path?: string | null
  file_size?: number | null
  created_at: string
}

export interface Template {
  id: number
  name: string
  document_type: string
  content: string
  language: string
  is_public: boolean
}

export interface RiskFinding {
  code: string
  severity: string
  title: string
  recommendation: string
  excerpt: string
}

export interface RiskReport {
  upload_id: number
  check_id: number
  score: number
  risk_level: string
  summary: string
  findings: RiskFinding[]
}

export interface UploadedContract {
  id: number
  owner_id: number
  title: string
  file_name: string
  file_path: string
  mime_type: string
  file_size: number
  status: string
  created_at: string
}

export interface HistoryItem {
  id: number
  module: string
  request_payload: string
  response_preview?: string | null
  status: string
  created_at: string
}

// --- Чаты ассистента ---

export interface ChatListItem {
  id: number
  title: string
  created_at: string
  updated_at: string
}

export interface ChatMessageItem {
  id: number
  chat_id: number
  role: 'user' | 'assistant'
  text: string
  /** JSON-строка AskResponse для сообщений ассистента. */
  result: string | null
  created_at: string
}
