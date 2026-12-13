/** History of user requests routes. */
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import type { RequestHistoryRow } from '../types.js';

export const historyRouter = Router();

const HistoryCreateSchema = z.object({
  user_id: z.number().int(),
  module: z.string().min(1),
  request_payload: z.unknown(),
  response_preview: z.string().nullish(),
  status: z.string().default('success'),
  error_message: z.string().nullish(),
});

function toPublic(item: RequestHistoryRow) {
  return {
    id: item.id,
    user_id: item.user_id,
    module: item.module,
    request_payload: item.request_payload,
    response_preview: item.response_preview,
    status: item.status,
    error_message: item.error_message,
    duration_ms: (item as RequestHistoryRow & { duration_ms?: number | null }).duration_ms ?? null,
    created_at: item.created_at,
  };
}

// POST /history -> RequestHistoryPublic (201)
historyRouter.post('', requireAuth, (req, res) => {
  const parsed = HistoryCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const payload = parsed.data;
  if (payload.user_id !== req.user!.id) {
    res.status(403).json({ detail: 'Доступ запрещён' });
    return;
  }
  const db = getDb();
  const requestPayload =
    typeof payload.request_payload === 'string'
      ? payload.request_payload
      : JSON.stringify(payload.request_payload ?? null);
  const info = db
    .prepare(
      'INSERT INTO request_history (user_id, module, request_payload, response_preview, status, error_message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      payload.user_id,
      payload.module,
      requestPayload,
      payload.response_preview ?? null,
      payload.status,
      payload.error_message ?? null,
      new Date().toISOString(),
    );
  const row = db
    .prepare('SELECT * FROM request_history WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as RequestHistoryRow;
  res.status(201).json(toPublic(row));
});

// GET /history?module=&date_from=&date_to= -> list[RequestHistoryPublic] (FR-07)
historyRouter.get('', requireAuth, (req, res) => {
  const db = getDb();
  const clauses: string[] = ['user_id = ?'];
  const params: (string | number)[] = [req.user!.id];
  const module = typeof req.query.module === 'string' ? req.query.module : '';
  if (module) {
    clauses.push('module = ?');
    params.push(module);
  }
  const dateFrom = typeof req.query.date_from === 'string' ? req.query.date_from : '';
  if (dateFrom) {
    clauses.push('created_at >= ?');
    params.push(dateFrom);
  }
  const dateTo = typeof req.query.date_to === 'string' ? req.query.date_to : '';
  if (dateTo) {
    // включительно до конца указанного дня
    clauses.push('created_at <= ?');
    params.push(dateTo.length === 10 ? `${dateTo}T23:59:59.999Z` : dateTo);
  }
  const rows = db
    .prepare(
      `SELECT * FROM request_history WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
    )
    .all(...params) as unknown as RequestHistoryRow[];
  res.json(rows.map(toPublic));
});

// DELETE /history/:id -> 204 (запись переносится в корзину на 30 дней, SRS 6.5 req. 2)
historyRouter.delete('/:id', requireAuth, (req, res) => {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM request_history WHERE id = ?')
    .get(Number(req.params.id)) as RequestHistoryRow | undefined;
  if (!row || row.user_id !== req.user!.id) {
    res.status(404).json({ detail: 'Запись не найдена' });
    return;
  }
  const purgeAfter = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO deleted_history (user_id, original_id, module, payload, preview, deleted_at, purge_after) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(row.user_id, row.id, row.module, row.request_payload, row.response_preview, new Date().toISOString(), purgeAfter);
  db.prepare('DELETE FROM request_history WHERE id = ?').run(row.id);
  res.status(204).send();
});
