/**
 * Application settings (env-driven).
 *
 * Reads `.env` (via dotenv) plus process env, with defaults and upper-case
 * env var naming.
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env from the backend root (backend/.env), if present.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

function envStr(key: string, def: string): string {
  const v = process.env[key];
  return v === undefined || v === '' ? def : v;
}

function envInt(key: string, def: number): number {
  const v = process.env[key];
  if (v === undefined || v === '') return def;
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? def : n;
}

function envBool(key: string, def: boolean): boolean {
  const v = process.env[key];
  if (v === undefined || v === '') return def;
  return v.toLowerCase() === 'true' || v === '1';
}

const rawCors = envStr(
  'BACKEND_CORS_ORIGINS',
  'http://localhost:5173,http://127.0.0.1:5173',
);

export const settings = {
  // ---- web ----
  backendEnv: envStr('BACKEND_ENV', 'development'),
  backendDebug: envBool('BACKEND_DEBUG', true),
  backendHost: envStr('BACKEND_HOST', '0.0.0.0'),
  backendPort: envInt('BACKEND_PORT', 8000),

  // ---- database (sqlite file path) ----
  databasePath: envStr('DATABASE_PATH', path.resolve(__dirname, '..', 'dev.db')),

  // ---- jwt ----
  jwtSecretKey: envStr('JWT_SECRET_KEY', 'change-me-in-production-jwt-secret'),
  jwtAlgorithm: 'HS256',
  jwtAccessTokenExpireMinutes: envInt('JWT_ACCESS_TOKEN_EXPIRE_MINUTES', 30),
  jwtRefreshTokenExpireDays: envInt('JWT_REFRESH_TOKEN_EXPIRE_DAYS', 7),

  // ---- upload ----
  uploadDir: path.resolve(__dirname, '..', envStr('UPLOAD_DIR', './uploads')),
  downloadEnabled: envBool('DOWNLOAD_ENABLED', true),

  // ---- LLM ----
  // Provider mode: 'auto' (http when LLM_API_KEY is set, otherwise stub),
  // 'http' (OpenAI-compatible API only, fails without a key), 'stub'
  // (deterministic offline composition — for tests and demos without a key).
  llmProvider: envStr('LLM_PROVIDER', 'auto'),
  llmApiKey: envStr('LLM_API_KEY', ''),
  llmModel: envStr('LLM_MODEL', 'gpt-4o-mini'),
  llmBaseUrl: envStr('LLM_BASE_URL', 'https://api.routeway.ai/v1'),
  llmRagEnabled: envBool('LLM_RAG_ENABLED', true),
  llmMaxTokens: envInt('LLM_MAX_TOKENS', 2048),
  /** Таймаут LLM-запроса, мс (локальные модели на CPU генерируют дольше). */
  llmTimeoutMs: envInt('LLM_TIMEOUT_MS', 30000),

  /** Comma-separated CORS origins, split into an array. */
  get corsOrigins(): string[] {
    return rawCors.split(',').map((o) => o.trim()).filter(Boolean);
  },
};

export type Settings = typeof settings;

/** Resolve the absolute path of the bundled legal corpus JSON. */
export function corpusPath(): string {
  return path.resolve(__dirname, '..', 'data', 'legal_corpus.json');
}

/** Ensure the upload directory exists. */
export function createUploadDir(): void {
  fs.mkdirSync(settings.uploadDir, { recursive: true });
}

/** Resolve an absolute path for a stored upload by its relative path. */
export function getUploadPath(relativePath: string): string {
  return path.resolve(settings.uploadDir, relativePath);
}
