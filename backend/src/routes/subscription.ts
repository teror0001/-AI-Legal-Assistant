/**
 * Subscription status routes (SRS FR-09): current plan, validity period and
 * remaining usage limits.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  activatePlan,
  getActiveSubscription,
  getLatestSubscription,
  SubscriptionError,
  toSubscriptionPublic,
} from '../services/subscriptions.js';
import type { TariffPlan } from '../types.js';

const ActivateSchema = z.object({
  plan: z.enum(['individual', 'team']),
  days: z.number().int().min(1).max(365).optional(),
});

export const subscriptionRouter = Router();

// GET /subscription -> SubscriptionPublic | { status: 'none' }
subscriptionRouter.get('', requireAuth, (req, res) => {
  const userId = req.user!.id;
  try {
    const sub = getActiveSubscription(userId);
    res.json({ active: true, subscription: toSubscriptionPublic(sub) });
  } catch (err) {
    if (err instanceof SubscriptionError) {
      const latest = getLatestSubscription(userId);
      res.json({
        active: false,
        detail: err.message,
        subscription: latest ? toSubscriptionPublic(latest) : null,
      });
      return;
    }
    throw err;
  }
});

/**
 * POST /subscription/activate -> SubscriptionPublic (201).
 * ЗАГЛУШКА ПЛАТЁЖНОГО СЕРВИСА: в продакшене заменить на интеграцию с
 * платёжным провайдером (создание платежа -> webhook -> активация).
 * Сейчас тариф активируется сразу — для пилота и демо.
 */
subscriptionRouter.post('/activate', requireAuth, (req, res) => {
  const parsed = ActivateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const sub = activatePlan(req.user!.id, parsed.data.plan as TariffPlan, parsed.data.days ?? 30);
  res.status(201).json({ active: true, subscription: toSubscriptionPublic(sub) });
});
