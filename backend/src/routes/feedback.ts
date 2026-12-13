/**
 * Маршруты обратной связи (SRS FR-08): оценки ответов + статистика.
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getFeedbackStats, recordFeedback } from '../services/feedback.js';
import { FeedbackCreateSchema } from '../types.js';

export const feedbackRouter = Router();

// POST /feedback -> { id } (201); повторная оценка обновляет прежнюю
feedbackRouter.post('', requireAuth, (req, res) => {
  const parsed = FeedbackCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const { id } = recordFeedback(req.user!.id, parsed.data);
  res.status(201).json({ id, detail: 'Оценка сохранена' });
});

// GET /feedback/stats — статистика оценок (доступна любому авторизованному)
feedbackRouter.get('/stats', requireAuth, (_req, res) => {
  res.json(getFeedbackStats());
});
