/**
 * Оценка качества ответов и обратная связь (SRS FR-08).
 *
 * Пользователь оценивает ответ (полезно / не полезно) и может оставить
 * комментарий; повторная оценка того же элемента обновляет прежнюю.
 * Администратору доступна сводная статистика: доля положительных оценок,
 * число обращений, среднее время ответа.
 */
import { getDb } from '../db.js';

export interface FeedbackStats {
  feedback_total: number;
  feedback_positive: number;
  feedback_negative: number;
  /** Доля положительных оценок, % (null — оценок ещё нет). */
  positive_share_pct: number | null;
  /** Целевой показатель SRS FR-08: удовлетворённость ≥ 70 %. */
  target_met: boolean | null;
  requests_total: number;
  /** Среднее время ответа, мс (по записям истории с duration_ms). */
  avg_response_ms: number | null;
}

export function recordFeedback(
  userId: number,
  input: { item_type: string; item_id: string; useful: boolean; comment?: string | null },
): { id: number } {
  const db = getDb();
  const rating = input.useful ? 1 : -1;
  const existing = db
    .prepare('SELECT id FROM feedback WHERE user_id = ? AND item_type = ? AND item_id = ?')
    .get(userId, input.item_type, input.item_id) as { id: number } | undefined;
  if (existing) {
    db.prepare('UPDATE feedback SET rating = ?, comment = ?, created_at = ? WHERE id = ?').run(
      rating,
      input.comment ?? null,
      new Date().toISOString(),
      existing.id,
    );
    return { id: existing.id };
  }
  const info = db
    .prepare(
      'INSERT INTO feedback (user_id, item_type, item_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(userId, input.item_type, input.item_id, rating, input.comment ?? null, new Date().toISOString());
  return { id: Number(info.lastInsertRowid) };
}

/** Сводная статистика удовлетворённости и использования. */
export function getFeedbackStats(): FeedbackStats {
  const db = getDb();
  const fb = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN rating > 0 THEN 1 ELSE 0 END) AS positive,
              SUM(CASE WHEN rating < 0 THEN 1 ELSE 0 END) AS negative
       FROM feedback`,
    )
    .get() as { total: number; positive: number | null; negative: number | null };
  const req = db
    .prepare('SELECT COUNT(*) AS total FROM request_history')
    .get() as { total: number };
  const timing = db
    .prepare('SELECT AVG(duration_ms) AS avg_ms FROM request_history WHERE duration_ms IS NOT NULL')
    .get() as { avg_ms: number | null };

  const total = fb.total ?? 0;
  const positive = fb.positive ?? 0;
  const share = total > 0 ? Math.round((positive / total) * 1000) / 10 : null;
  return {
    feedback_total: total,
    feedback_positive: positive,
    feedback_negative: fb.negative ?? 0,
    positive_share_pct: share,
    target_met: share === null ? null : share >= 70,
    requests_total: req.total ?? 0,
    avg_response_ms: timing.avg_ms === null ? null : Math.round(timing.avg_ms),
  };
}
