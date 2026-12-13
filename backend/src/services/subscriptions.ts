/**
 * Subscription service: tariffs, trial grants, feature gating and usage limits.
 *
 * Implements SRS FR-09: two tariffs (individual / team), a 7-day free trial
 * with full access, blocking of assistant functions when the subscription has
 * expired, and monthly usage limits per feature.
 */
import { getDb } from '../db.js';
import type { SubscriptionPublic, SubscriptionRow, TariffPlan } from '../types.js';

export const TRIAL_DAYS = 7;

interface TariffConfig {
  searchLimit: number;
  checkLimit: number;
}

/** Preliminary limits from SRS FR-09 (subject to adjustment before launch). */
export const TARIFFS: Record<TariffPlan, TariffConfig> = {
  individual: { searchLimit: 100, checkLimit: 20 },
  team: { searchLimit: 500, checkLimit: 100 },
};

export class SubscriptionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function toSubscriptionPublic(row: SubscriptionRow): SubscriptionPublic {
  return {
    id: row.id,
    plan: row.plan as TariffPlan,
    status: row.status as SubscriptionPublic['status'],
    started_at: row.started_at,
    ends_at: row.ends_at,
    search_limit: row.search_limit,
    check_limit: row.check_limit,
    used_search: row.used_search,
    used_checks: row.used_checks,
    auto_renew: row.auto_renew === 1,
  };
}

/** Grant a 7-day trial subscription (full access, no payment method). */
export function createTrialSubscription(userId: number, plan: TariffPlan = 'individual'): SubscriptionRow {
  const db = getDb();
  const cfg = TARIFFS[plan];
  const info = db
    .prepare(
      `INSERT INTO subscriptions
         (user_id, plan, status, started_at, ends_at, search_limit, check_limit, used_search, used_checks, auto_renew, created_at)
       VALUES (?, ?, 'trial', ?, ?, ?, ?, 0, 0, 0, ?)`,
    )
    .run(userId, plan, nowIso(), addDaysIso(TRIAL_DAYS), cfg.searchLimit, cfg.checkLimit, nowIso());
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(Number(info.lastInsertRowid)) as unknown as SubscriptionRow;
}

/**
 * Активировать платный тариф (SRS FR-09). Заглушка платёжного сервиса:
 * в продакшене здесь должна быть интеграция с платёжным провайдером
 * (проверка оплаты -> активация). Закрывает текущие активные/триальные
 * подписки и создаёт новую активную на `days` дней с лимитами тарифа.
 */
export function activatePlan(userId: number, plan: TariffPlan, days = 30): SubscriptionRow {
  const db = getDb();
  const cfg = TARIFFS[plan];
  const now = nowIso();
  db.prepare(
    `UPDATE subscriptions SET status = 'cancelled' WHERE user_id = ? AND status IN ('trial', 'active')`,
  ).run(userId);
  const info = db
    .prepare(
      `INSERT INTO subscriptions
         (user_id, plan, status, started_at, ends_at, search_limit, check_limit, used_search, used_checks, auto_renew, end_notice_sent, created_at)
       VALUES (?, ?, 'active', ?, ?, ?, ?, 0, 0, 1, 0, ?)`,
    )
    .run(userId, plan, now, addDaysIso(days), cfg.searchLimit, cfg.checkLimit, now);
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(Number(info.lastInsertRowid)) as unknown as SubscriptionRow;
}

/**
 * Уведомить пользователей о подписках, истекающих в ближайшие `days` дней
 * (SRS FR-09: уведомление за 5 дней до окончания). Письмо отправляется один
 * раз на подписку (флаг end_notice_sent). Возвращает число отправленных
 * уведомлений.
 */
export async function notifyExpiringSubscriptions(days = 5): Promise<number> {
  const db = getDb();
  const threshold = addDaysIso(days);
  const rows = db
    .prepare(
      `SELECT s.*, u.email AS user_email FROM subscriptions s
       JOIN users u ON u.id = s.user_id
       WHERE s.status IN ('trial', 'active') AND s.end_notice_sent = 0
         AND s.ends_at > ? AND s.ends_at <= ?`,
    )
    .all(nowIso(), threshold) as unknown as (SubscriptionRow & { user_email: string })[];
  if (rows.length === 0) return 0;

  const { getMailer } = await import('./mailer.js');
  const mailer = getMailer();
  for (const row of rows) {
    const daysLeft = Math.max(1, Math.ceil((new Date(row.ends_at).getTime() - Date.now()) / 86400000));
    await mailer.send({
      to: row.user_email,
      subject: `Ваша подписка ${row.plan} истекает через ${daysLeft} дн.`,
      text:
        `Здравствуйте!\n\n` +
        `Ваша подписка (тариф «${row.plan}») истекает ${row.ends_at.slice(0, 10)} ` +
        `(${daysLeft} дн.). Чтобы сохранить доступ ко всем функциям ассистента, ` +
        `продлите подписку в личном кабинете.\n\n` +
        `С уважением, команда ИИ-ассистента для юриста.`,
    });
    db.prepare('UPDATE subscriptions SET end_notice_sent = 1 WHERE id = ?').run(row.id);
  }
  return rows.length;
}

/**
 * Current usable subscription of the user.
 * Users without ANY subscription record (e.g. legacy dev accounts) are
 * granted a lazy trial once — a trial that has already ended does not
 * re-grant (SRS FR-09: expired subscription blocks assistant functions).
 */
export function getActiveSubscription(userId: number): SubscriptionRow {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM subscriptions
       WHERE user_id = ? AND status IN ('trial', 'active') AND ends_at > ?
       ORDER BY ends_at DESC LIMIT 1`,
    )
    .get(userId, nowIso()) as SubscriptionRow | undefined;
  if (row) return row;
  const everHad = db
    .prepare('SELECT 1 AS x FROM subscriptions WHERE user_id = ? LIMIT 1')
    .get(userId);
  if (!everHad) return createTrialSubscription(userId);
  throw new SubscriptionError(402, 'Подписка истекла. Оформите подписку, чтобы продолжить работу с ассистентом.');
}

export function getLatestSubscription(userId: number): SubscriptionRow | undefined {
  return getDb()
    .prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY ends_at DESC LIMIT 1')
    .get(userId) as SubscriptionRow | undefined;
}

/**
 * Gate a feature (SRS: assistant functions 3.3–3.6 require an active
 * subscription). Throws 402-style SubscriptionError when blocked.
 */
export function assertFeatureAccess(userId: number, feature: 'search' | 'check'): void {
  const sub = getActiveSubscription(userId);
  const used = feature === 'search' ? sub.used_search : sub.used_checks;
  const limit = feature === 'search' ? sub.search_limit : sub.check_limit;
  if (used >= limit) {
    throw new SubscriptionError(
      429,
      `Лимит тарифа исчерпан (${used}/${limit}). Приобретите дополнительный пакет или перейдите на тариф выше.`,
    );
  }
}

/** Record one usage unit of a feature against the active subscription. */
export function recordUsage(userId: number, feature: 'search' | 'check'): void {
  const db = getDb();
  const sub = getActiveSubscription(userId);
  const column = feature === 'search' ? 'used_search' : 'used_checks';
  db.prepare(`UPDATE subscriptions SET ${column} = ${column} + 1 WHERE id = ?`).run(sub.id);
}
