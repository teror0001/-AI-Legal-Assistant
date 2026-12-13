/**
 * Legal Q&A routes: grounded answers with >= 2 verifiable citations.
 *
 * Every answer is produced by the RAG + LLM pipeline and is persisted into the
 * request history (module = 'search') so users can revisit past consultations.
 */
import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { QAService } from '../services/qa.js';
import type { SearchFilters } from '../services/rag.js';
import { assertFeatureAccess, recordUsage, SubscriptionError } from '../services/subscriptions.js';
import { AskRequestSchema } from '../types.js';

export const assistantRouter = Router();

// Single reusable service (retriever is built once and cached).
const qaService = new QAService();

function nowIso(): string {
  return new Date().toISOString();
}

// POST /assistant/ask -> AskResponse
assistantRouter.post('/ask', requireAuth, async (req, res) => {
  const parsed = AskRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const { question, top_k: topK, filters, history } = parsed.data;

  // SRS FR-09: assistant functions require an active subscription and
  // consume the monthly search quota.
  try {
    assertFeatureAccess(req.user!.id, 'search');
  } catch (err) {
    if (err instanceof SubscriptionError) {
      res.status(err.status).json({ detail: err.message });
      return;
    }
    throw err;
  }

  const startedAt = Date.now();
  let result;
  try {
    const searchFilters: SearchFilters | undefined = filters
      ? {
          court: filters.court ?? undefined,
          type: filters.type ?? undefined,
          dateFrom: filters.date_from ?? undefined,
          dateTo: filters.date_to ?? undefined,
          includeRepealed: filters.include_repealed ?? false,
        }
      : undefined;
    result = await qaService.answer(question, topK, searchFilters, history ?? []);
  } catch (err) {
    res.status(400).json({ detail: (err as Error).message });
    return;
  }

  const sources = result.sources.map((c) => ({
    id: c.id,
    type: c.type,
    citation: c.citation,
    title: c.title,
    url: c.url,
    score: c.score,
    snippet: c.snippet,
    court: c.court ?? null,
    date: c.date ?? null,
    status: c.status ?? 'active',
  }));

  // Persist to history (best-effort: never fail the answer if logging breaks).
  try {
    getDb()
      .prepare(
        'INSERT INTO request_history (user_id, module, request_payload, response_preview, status, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        req.user!.id,
        'search',
        JSON.stringify({ question, top_k: topK, filters: filters ?? null }),
        result.answer.slice(0, 1000),
        result.grounded ? 'success' : 'no_sources',
        Date.now() - startedAt,
        nowIso(),
      );
  } catch {
    // ignore
  }

  // Count the search against the subscription quota.
  try {
    recordUsage(req.user!.id, 'search');
  } catch {
    // ignore — gating already ensured an active subscription
  }

  res.json({
    question: result.question,
    answer: result.answer,
    reasoning: result.reasoning,
    citations: result.citations,
    sources,
    grounded: result.grounded,
    provider: result.provider,
    kind: result.kind,
  });
});
