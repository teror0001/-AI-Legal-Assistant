/**
 * Shared domain types and API schemas (zod).
 *
 * Defines the HTTP contract shared between backend routes and the frontend.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Enums / unions
// ---------------------------------------------------------------------------

export const DOCUMENT_TYPES = ['contract_issuance', 'tender', 'legal_agreement'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_STATUSES = ['draft', 'reviewed', 'approved'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const MODULES = ['search', 'generate', 'check'] as const;
export type ModuleName = (typeof MODULES)[number];

export const UPLOAD_STATUSES = ['pending', 'checking', 'done', 'error'] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export const RISK_LEVELS = ['low', 'medium', 'high'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const SEVERITIES = ['high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const TARIFF_PLANS = ['individual', 'team'] as const;
export type TariffPlan = (typeof TARIFF_PLANS)[number];

export const SUBSCRIPTION_STATUSES = ['trial', 'active', 'expired', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const EMAIL_CODE_PURPOSES = ['verify_email', 'reset_password'] as const;
export type EmailCodePurpose = (typeof EMAIL_CODE_PURPOSES)[number];

/** Password policy: >= 8 chars, at least one letter and one digit (SRS FR-01). */
export const PasswordSchema = z
  .string()
  .min(8, 'Пароль должен содержать не менее 8 символов')
  .regex(/[A-Za-zА-Яа-яЁё]/, 'Пароль должен содержать буквы')
  .regex(/[0-9]/, 'Пароль должен содержать цифры');

// ---------------------------------------------------------------------------
// Row types (database shape)
// ---------------------------------------------------------------------------

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  full_name: string | null;
  company_name: string | null;
  avatar_url: string | null;
  is_active: number; // SQLite boolean as 0/1
  email_verified: number; // SQLite boolean as 0/1
  is_admin: number; // SQLite boolean as 0/1
  created_at: string;
}

export interface EmailCodeRow {
  id: number;
  user_id: number;
  purpose: string;
  code_hash: string;
  expires_at: string;
  used_at: string | null;
  attempts: number;
  created_at: string;
}

export interface SubscriptionRow {
  id: number;
  user_id: number;
  plan: string;
  status: string;
  started_at: string;
  ends_at: string;
  search_limit: number;
  check_limit: number;
  used_search: number;
  used_checks: number;
  auto_renew: number;
  created_at: string;
}

export interface AuditLogRow {
  id: number;
  user_id: number | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  meta: string | null;
  created_at: string;
}

export interface AuthTokenRow {
  id: number;
  user_id: number;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface SavedDocumentRow {
  id: number;
  owner_id: number;
  title: string;
  document_type: string;
  content: string;
  template_id: number | null;
  status: string;
  format: string;
  file_path: string | null;
  file_size: number | null;
  created_at: string;
  updated_at: string;
}

export interface TemplateRow {
  id: number;
  owner_id: number;
  name: string;
  document_type: string;
  content: string;
  language: string;
  is_public: number;
  created_at: string;
}

export interface RequestHistoryRow {
  id: number;
  user_id: number;
  module: string;
  request_payload: string;
  response_preview: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
}

export interface FeedbackRow {
  id: number;
  user_id: number;
  item_type: string;
  item_id: string;
  rating: number | null;
  comment: string | null;
  created_at: string;
}

export interface UploadedContractRow {
  id: number;
  owner_id: number;
  title: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size: number | null;
  status: string;
  summary: string | null;
  created_at: string;
}

export interface LegalCheckRow {
  id: number;
  upload_id: number;
  risk_level: string;
  sections: string; // JSON string
  recommendations: string | null;
  check_type: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Public API response shapes
// ---------------------------------------------------------------------------

export interface UserPublic {
  id: number;
  email: string;
  full_name: string | null;
  company_name: string | null;
  is_active: boolean;
  email_verified: boolean;
  is_admin: boolean;
  created_at: string;
}

export interface SubscriptionPublic {
  id: number;
  plan: TariffPlan;
  status: SubscriptionStatus;
  started_at: string;
  ends_at: string;
  search_limit: number;
  check_limit: number;
  used_search: number;
  used_checks: number;
  auto_renew: boolean;
}

export interface TokenPublic {
  access_token: string;
  refresh_token: string;
  token_type: 'bearer';
  user: UserPublic;
}

export interface Citation {
  id: string;
  citation: string;
  title: string;
  url: string;
  score: number;
  snippet: string;
}

export interface AskResponse {
  question: string;
  answer: string;
  reasoning: string;
  citations: string[];
  sources: Citation[];
  grounded: boolean;
  provider: string;
}

// ---------------------------------------------------------------------------
// Validation schemas (zod) — request/response models for the HTTP API
// ---------------------------------------------------------------------------

export const UserCreateSchema = z.object({
  email: z.string().email(),
  password: PasswordSchema,
  full_name: z.string().nullish(),
  company_name: z.string().nullish(),
  tariff_plan: z.enum(TARIFF_PLANS).default('individual'),
  // SRS FR-01: consent to personal-data processing is mandatory at sign-up.
  personal_data_consent: z.literal(true, {
    errorMap: () => ({ message: 'Необходимо согласие на обработку персональных данных' }),
  }),
});
export type UserCreate = z.infer<typeof UserCreateSchema>;

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const VerifyEmailSchema = z.object({
  email: z.string().email(),
  code: z.string().min(4).max(10),
});

export const ResendVerificationSchema = z.object({
  email: z.string().email(),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const ResetPasswordSchema = z.object({
  email: z.string().email(),
  code: z.string().min(4).max(10),
  new_password: PasswordSchema,
});

export const RefreshSchema = z.object({
  refresh_token: z.string().min(1),
});

export const LogoutSchema = z.object({
  refresh_token: z.string().min(1),
});

export const SearchFiltersSchema = z
  .object({
    court: z.string().min(1).nullish(),
    type: z.enum(['law', 'case']).nullish(),
    date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Формат даты: ГГГГ-ММ-ДД').nullish(),
    date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Формат даты: ГГГГ-ММ-ДД').nullish(),
    include_repealed: z.boolean().default(false),
  })
  .nullish();
export type SearchFiltersInput = z.infer<typeof SearchFiltersSchema>;

export const AskRequestSchema = z.object({
  question: z.string().min(3),
  top_k: z.number().int().min(1).max(10).default(5),
  filters: SearchFiltersSchema,
  /** Последние сообщения диалога — контекст для классификатора вопроса. */
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(2000),
      }),
    )
    .max(6)
    .optional(),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** Анализ практики (FR-04): судебные дела + выжимка; фильтр типа всегда 'case'. */
export const AnalysisRequestSchema = z.object({
  question: z.string().min(3),
  filters: SearchFiltersSchema,
});
export type AnalysisRequest = z.infer<typeof AnalysisRequestSchema>;

/** Оценка качества ответа (SRS FR-08): полезно/не полезно + комментарий. */
export const FeedbackCreateSchema = z.object({
  item_type: z.string().min(1).max(50),
  item_id: z.string().min(1).max(200),
  useful: z.boolean(),
  comment: z.string().max(2000).nullish(),
});
export type FeedbackCreate = z.infer<typeof FeedbackCreateSchema>;

export const SavedDocumentCreateSchema = z.object({
  title: z.string().min(1),
  document_type: z.enum(DOCUMENT_TYPES),
  content: z.string(),
  template_id: z.number().int().nullish(),
  status: z.enum(DOCUMENT_STATUSES).default('draft'),
  format: z.string().default('docx'),
  file_path: z.string().nullish(),
  file_size: z.number().int().nullish(),
});

export const SavedDocumentUpdateSchema = z.object({
  title: z.string().min(1).optional(),
  document_type: z.enum(DOCUMENT_TYPES).optional(),
  content: z.string().optional(),
  template_id: z.number().int().nullish(),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  format: z.string().optional(),
  file_path: z.string().nullish(),
  file_size: z.number().int().nullish(),
});

export const TemplateCreateSchema = z.object({
  name: z.string().min(1),
  document_type: z.string().min(1),
  content: z.string(),
  language: z.string().default('ru'),
  is_public: z.boolean().default(false),
});

export const TemplateUpdateSchema = z.object({
  name: z.string().min(1).optional(),
  document_type: z.string().min(1).optional(),
  content: z.string().optional(),
  language: z.string().optional(),
  is_public: z.boolean().optional(),
});

export const GenerateRequestSchema = z.object({
  document_type: z.enum(DOCUMENT_TYPES),
  data: z.record(z.unknown()).default({}),
  title: z.string().nullish(),
  save: z.boolean().default(false),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export const ExportQuerySchema = z.object({
  format: z.enum(['docx', 'pdf']).default('docx'),
});
