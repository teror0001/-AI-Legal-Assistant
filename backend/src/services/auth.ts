/**
 * Authentication service: register, email verification, login, refresh,
 * logout, password recovery + audit logging.
 *
 * SRS FR-01: registration requires a consent checkbox; the account is
 * activated after the user confirms the code sent to their email.
 * SRS FR-02: login without confirmation is rejected (without revealing
 * account existence); password recovery goes through an email code.
 */
import crypto from 'node:crypto';
import { getDb } from '../db.js';
import {
  createAccessToken,
  createRefreshToken,
  decodeToken,
  generateTokenHash,
  hashPassword,
  verifyPassword,
} from '../core/security.js';
import type { EmailCodeRow, TokenPublic, UserPublic, UserRow } from '../types.js';
import { getMailer } from './mailer.js';
import { createTrialSubscription } from './subscriptions.js';

/** Map a UserRow to the public API shape. */
export function toPublic(user: UserRow): UserPublic {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    company_name: user.company_name,
    is_active: user.is_active === 1,
    email_verified: (user as UserRow & { email_verified?: number }).email_verified !== 0,
    is_admin: (user as UserRow & { is_admin?: number }).is_admin === 1,
    created_at: user.created_at,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Issue a token pair and persist the refresh-token hash. */
function issueTokens(userId: number): { access_token: string; refresh_token: string } {
  const db = getDb();
  const access_token = createAccessToken(userId);
  const refresh_token = createRefreshToken(userId);
  db.prepare(
    'INSERT INTO auth_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(userId, generateTokenHash(refresh_token), nowIso(), nowIso());
  return { access_token, refresh_token };
}

/** Record a significant action in the audit log (SRS 6.3, req. 2). */
export function audit(
  userId: number | null,
  action: string,
  entity?: string,
  entityId?: string | number,
  meta?: Record<string, unknown>,
): void {
  getDb()
    .prepare(
      'INSERT INTO audit_log (user_id, action, entity, entity_id, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(userId, action, entity ?? null, entityId != null ? String(entityId) : null,
      meta ? JSON.stringify(meta) : null, nowIso());
}

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Email confirmation / recovery codes
// ---------------------------------------------------------------------------

const CODE_TTL_MINUTES = 15;
const CODE_LENGTH = 6;
const MAX_CODE_ATTEMPTS = 5;

function generateCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(CODE_LENGTH, '0');
}

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code, 'utf8').digest('hex');
}

/**
 * Create a one-time code for a purpose and "send" it by email.
 * Codes are stored hashed, expire after CODE_TTL_MINUTES, and previous
 * unused codes for the same purpose are invalidated.
 */
export async function issueEmailCode(
  userId: number,
  email: string,
  purpose: 'verify_email' | 'reset_password',
): Promise<string> {
  const db = getDb();
  const code = generateCode();
  const devMirror = process.env.BACKEND_ENV === 'production' ? null : code;
  db.prepare('UPDATE email_codes SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL')
    .run(nowIso(), userId, purpose);
  db.prepare(
    `INSERT INTO email_codes (user_id, purpose, code_hash, code_plain, expires_at, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).run(
    userId,
    purpose,
    hashCode(code),
    devMirror,
    new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000).toISOString(),
    nowIso(),
  );
  const text =
    purpose === 'verify_email'
      ? `Код подтверждения регистрации: ${code}\nДействует ${CODE_TTL_MINUTES} минут.`
      : `Код восстановления пароля: ${code}\nДействует ${CODE_TTL_MINUTES} минут. Если вы не запрашивали восстановление — проигнорируйте письмо.`;
  await getMailer().send({
    to: email,
    subject: purpose === 'verify_email' ? 'Подтверждение регистрации' : 'Восстановление пароля',
    text,
  });
  return code;
}

/** Validate a one-time code: existence, expiry, attempt limit, single use. */
function consumeEmailCode(userId: number, purpose: string, code: string): void {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM email_codes
       WHERE user_id = ? AND purpose = ? AND used_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(userId, purpose) as EmailCodeRow | undefined;
  if (!row) throw new AuthError(400, 'Код не найден. Запросите код заново.');
  if (row.expires_at <= nowIso()) throw new AuthError(400, 'Код истёк. Запросите новый код.');
  if (row.attempts >= MAX_CODE_ATTEMPTS) throw new AuthError(429, 'Превышено число попыток. Запросите новый код.');
  if (row.code_hash !== hashCode(code)) {
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    throw new AuthError(400, 'Неверный код.');
  }
  db.prepare('UPDATE email_codes SET used_at = ? WHERE id = ?').run(nowIso(), row.id);
}

function findUserByEmail(email: string): UserRow | undefined {
  return getDb()
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.toLowerCase().trim()) as UserRow | undefined;
}

// ---------------------------------------------------------------------------
// Registration / verification
// ---------------------------------------------------------------------------

export interface RegisterInput {
  email: string;
  password: string;
  full_name?: string | null;
  company_name?: string | null;
  tariff_plan: 'individual' | 'team';
  personal_data_consent: true;
}

/** Register a new user (account inactive until email is confirmed). */
export function registerUser(input: RegisterInput): { user: UserPublic; tokens: TokenPublic } {
  const db = getDb();
  const email = input.email.toLowerCase().trim();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) {
    throw new AuthError(409, 'Этот email уже зарегистрирован. Войдите или восстановите пароль.');
  }
  const info = db
    .prepare(
      'INSERT INTO users (email, password_hash, full_name, company_name, is_active, email_verified, created_at) VALUES (?, ?, ?, ?, 1, 0, ?)',
    )
    .run(email, hashPassword(input.password), input.full_name ?? null, input.company_name ?? null, nowIso());
  const userId = Number(info.lastInsertRowid);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
  // Free 7-day trial on the selected tariff (no card required).
  createTrialSubscription(userId, input.tariff_plan);
  audit(userId, 'user.register', 'user', userId, { tariff_plan: input.tariff_plan });
  // Fire-and-forget the verification email; failures must not roll back registration.
  void issueEmailCode(userId, email, 'verify_email').catch(() => undefined);
  const tokens = issueTokens(userId);
  return {
    user: toPublic(user),
    tokens: {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_type: 'bearer',
      user: toPublic(user),
    },
  };
}

/** Confirm the registration code; activates the account. */
export function verifyEmail(email: string, code: string): UserPublic {
  const db = getDb();
  const user = findUserByEmail(email);
  if (!user) throw new AuthError(400, 'Код не найден. Запросите код заново.');
  consumeEmailCode(user.id, 'verify_email', code);
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
  audit(user.id, 'user.verify_email', 'user', user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as UserRow;
  return toPublic(fresh);
}

/** Resend the registration confirmation code. */
export async function resendVerification(email: string): Promise<void> {
  const user = findUserByEmail(email);
  // Do not reveal whether the account exists (SRS FR-02).
  if (!user || user.email_verified === 1) return;
  await issueEmailCode(user.id, user.email, 'verify_email');
  audit(user.id, 'user.resend_verification', 'user', user.id);
}

// ---------------------------------------------------------------------------
// Login / refresh / logout
// ---------------------------------------------------------------------------

/** Authenticate by email/password; throws AuthError on failure. */
export function loginUser(input: { email: string; password: string }): { user: UserPublic; tokens: TokenPublic } {
  const db = getDb();
  const user = findUserByEmail(input.email);
  if (!user || !verifyPassword(input.password, user.password_hash) || user.is_active !== 1) {
    throw new AuthError(401, 'Неверный email или пароль');
  }
  if ((user as UserRow & { email_verified?: number }).email_verified !== 1) {
    throw new AuthError(403, 'Подтвердите электронную почту: перейдите по ссылке из письма или введите код.');
  }
  audit(user.id, 'user.login', 'user', user.id);
  const tokens = issueTokens(user.id);
  return {
    user: toPublic(user),
    tokens: {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_type: 'bearer',
      user: toPublic(user),
    },
  };
}

/** Exchange a valid refresh token for a new token pair. */
export function refreshTokens(refreshToken: string): { user: UserPublic; tokens: TokenPublic } {
  const db = getDb();
  const payload = decodeToken(refreshToken);
  if (!payload || payload.type !== 'refresh') {
    throw new AuthError(401, 'Некорректный refresh-токен');
  }
  const userId = Number(payload.sub);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user || user.is_active !== 1) {
    throw new AuthError(401, 'Аккаунт не найден. Войдите заново.');
  }
  const tokens = issueTokens(userId);
  return {
    user: toPublic(user),
    tokens: {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_type: 'bearer',
      user: toPublic(user),
    },
  };
}

/** Revoke a refresh token (logout). Best-effort. */
export function logoutUser(refreshToken: string): void {
  const db = getDb();
  db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(generateTokenHash(refreshToken));
}

// ---------------------------------------------------------------------------
// Password recovery (SRS FR-02)
// ---------------------------------------------------------------------------

/** Request a password-recovery code (always succeeds to avoid user enumeration). */
export async function forgotPassword(email: string): Promise<void> {
  const user = findUserByEmail(email);
  if (!user) return;
  await issueEmailCode(user.id, user.email, 'reset_password');
  audit(user.id, 'user.forgot_password', 'user', user.id);
}

/** Reset the password with a valid recovery code; revokes all sessions. */
export function resetPassword(email: string, code: string, newPassword: string): void {
  const db = getDb();
  const user = findUserByEmail(email);
  if (!user) throw new AuthError(400, 'Код не найден. Запросите код заново.');
  consumeEmailCode(user.id, 'reset_password', code);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
  db.prepare('DELETE FROM auth_tokens WHERE user_id = ?').run(user.id);
  audit(user.id, 'user.reset_password', 'user', user.id);
}

/**
 * DEV ONLY (never enabled in production): expose the latest active code so
 * tests and local demos can complete the email flow without an SMTP server.
 */
export function devGetEmailCode(email: string, purpose: string): string | null {
  if (process.env.BACKEND_ENV === 'production') return null;
  const user = findUserByEmail(email);
  if (!user) return null;
  // Codes are stored hashed; for the dev helper we re-issue a fresh code
  // deterministically is not possible, so we keep a dev-only plaintext mirror.
  const row = getDb()
    .prepare(
      `SELECT * FROM email_codes
       WHERE user_id = ? AND purpose = ? AND used_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(user.id, purpose) as (EmailCodeRow & { code_plain?: string }) | undefined;
  return row?.code_plain ?? null;
}
