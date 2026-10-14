// Shared API types mirroring the backend Pydantic schemas.

export interface User {
  id: number
  email: string
  full_name?: string | null
  company_name?: string | null
  avatar_url?: string | null
  is_active: boolean
  created_at: string
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  token_type: string
  user: User
}

export interface Citation {
  id: string
  citation: string
  title: string
  url: string
  score: number
  snippet: string
}

export interface AskResponse {
  question: string
  answer: string
  citations: string[]
  sources: Citation[]
  grounded: boolean
  provider: string
}

export interface GeneratedDocument {
  document_type: string
  title: string
  content: string
  clauses: { heading: string; body: string }[]
  saved_id?: number | null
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
