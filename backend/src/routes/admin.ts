/**
 * Панель администратора (SRS FR-08 / раздел администрирования).
 *
 * Все маршруты требуют аутентификации (роли администратора в системе нет). Здесь:
 *  - список пользователей с текущими подписками;
 *  - ручная выдача/продление подписки (заглушка платёжного сервиса);
 *  - оценки пользователей и сводная статистика качества;
 *  - журнал аудита;
 *  - резервное копирование и восстановление базы данных.
 */
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { createBackup, listBackups, restoreBackup } from '../services/backup.js';
import { getFeedbackStats } from '../services/feedback.js';
import { activatePlan, toSubscriptionPublic } from '../services/subscriptions.js';
import { llmKeyStatus, setLlmApiKey } from '../services/appSettings.js';
import type { SubscriptionRow, TariffPlan } from '../types.js';

export const adminRouter = Router();

adminRouter.use(requireAuth);

const ActivateSchema = z.object({
  plan: z.enum(['individual', 'team']),
  days: z.number().int().min(1).max(365).optional(),
});

// GET /admin/users -> список пользователей с последней подпиской
adminRouter.get('/users', (_req, res) => {
  interface AdminUserRow {
    id: number;
    email: string;
    full_name: string | null;
    company_name: string | null;
    is_active: number;
    is_admin: number;
    created_at: string;
  }
  const db = getDb();
  const users = db
    .prepare('SELECT id, email, full_name, company_name, is_active, is_admin, created_at FROM users ORDER BY id')
    .all() as unknown as AdminUserRow[];
  const out = users.map((u) => {
    const sub = db
      .prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY ends_at DESC LIMIT 1')
      .get(u.id) as SubscriptionRow | undefined;
    return { ...u, is_admin: u.is_admin === 1, subscription: sub ? toSubscriptionPublic(sub) : null };
  });
  res.json(out);
});

// POST /admin/users/:id/subscription -> ручная активация тарифа (заглушка платежа)
adminRouter.post('/users/:id/subscription', (req, res) => {
  const parsed = ActivateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const userId = Number(req.params.id);
  const user = getDb().prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) {
    res.status(404).json({ detail: 'Пользователь не найден' });
    return;
  }
  const sub = activatePlan(userId, parsed.data.plan as TariffPlan, parsed.data.days ?? 30);
  res.status(201).json({ active: true, subscription: toSubscriptionPublic(sub) });
});

// GET /admin/llm-settings -> состояние ключа LLM (без самого ключа)
adminRouter.get('/llm-settings', (_req, res) => {
  res.json(llmKeyStatus());
});

// PUT /admin/llm-settings -> сохранить или сбросить (пустая строка) ключ LLM
const LlmKeySchema = z.object({
  api_key: z.string().max(512),
});
adminRouter.put('/llm-settings', (req, res) => {
  const parsed = LlmKeySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  setLlmApiKey(parsed.data.api_key, req.user!.id);
  res.json(llmKeyStatus());
});

// GET /admin/feedback -> список оценок с комментариями
adminRouter.get('/feedback', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT f.id, f.user_id, u.email, f.item_type, f.item_id, f.rating, f.comment, f.created_at
       FROM feedback f JOIN users u ON u.id = f.user_id
       ORDER BY f.created_at DESC LIMIT 500`,
    )
    .all();
  res.json(rows);
});

// GET /admin/stats -> статистика качества и использования
adminRouter.get('/stats', (_req, res) => {
  const db = getDb();
  const stats = getFeedbackStats();
  const users = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  const subsByStatus = db
    .prepare('SELECT status, COUNT(*) AS c FROM subscriptions GROUP BY status')
    .all() as { status: string; c: number }[];
  res.json({
    ...stats,
    users_total: users.c ?? 0,
    subscriptions_by_status: Object.fromEntries(subsByStatus.map((s) => [s.status, s.c])),
  });
});

// GET /admin/audit -> последние 200 записей журнала аудита
adminRouter.get('/audit', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM audit_log ORDER BY created_at DESC, id DESC LIMIT 200')
    .all();
  res.json(rows);
});

// POST /admin/backup -> создать резервную копию
adminRouter.post('/backup', (_req, res) => {
  try {
    const name = createBackup();
    res.status(201).json({ name, backups: listBackups() });
  } catch (err) {
    res.status(500).json({ detail: (err as Error).message });
  }
});

// GET /admin/backups -> список копий
adminRouter.get('/backups', (_req, res) => {
  res.json(listBackups());
});

// POST /admin/backup/restore -> восстановить базу из копии
adminRouter.post('/backup/restore', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : '';
  try {
    restoreBackup(name);
    res.json({ restored: name, detail: 'База восстановлена. Рекомендуется перезапустить сервер.' });
  } catch (err) {
    res.status(400).json({ detail: (err as Error).message });
  }
});
