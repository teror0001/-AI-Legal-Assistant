/**
 * Маршруты анализа судебной практики (SRS FR-04).
 *
 * Асинхронный контракт: POST /analysis/practice ставит задачу в очередь и
 * сразу возвращает job_id (202); клиент опрашивает GET /analysis/jobs/:id и
 * по готовности получает заключение, которое можно выгрузить в DOCX/PDF.
 */
import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { analyzePractice, type AnalysisResult } from '../services/analysis.js';
import { exportDocument } from '../services/exporter.js';
import { enqueueJob, getJob, type Job } from '../services/jobs.js';
import type { SearchFilters } from '../services/rag.js';
import { assertFeatureAccess, recordUsage, SubscriptionError } from '../services/subscriptions.js';
import { AnalysisRequestSchema } from '../types.js';

export const analysisRouter = Router();

function nowIso(): string {
  return new Date().toISOString();
}

function toPublic(job: Job) {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    error: job.error,
    created_at: job.created_at,
    finished_at: job.finished_at,
    result: job.result,
  };
}

// POST /analysis/practice -> { job_id } (202)
analysisRouter.post('/practice', requireAuth, (req, res) => {
  const parsed = AnalysisRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const { question, filters } = parsed.data;

  try {
    assertFeatureAccess(req.user!.id, 'search');
  } catch (err) {
    if (err instanceof SubscriptionError) {
      res.status(err.status).json({ detail: err.message });
      return;
    }
    throw err;
  }

  const searchFilters: SearchFilters | undefined = filters
    ? {
        court: filters.court ?? undefined,
        dateFrom: filters.date_from ?? undefined,
        dateTo: filters.date_to ?? undefined,
        includeRepealed: filters.include_repealed ?? false,
      }
    : undefined;

  const userId = req.user!.id;
  const job = enqueueJob<AnalysisResult>('practice_analysis', async (_j, update) => {
    const result = await analyzePractice(question, searchFilters, update);
    // История и учёт лимита — после успешного завершения.
    try {
      recordUsage(userId, 'search');
      getDb()
        .prepare(
          'INSERT INTO request_history (user_id, module, request_payload, response_preview, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          userId,
          'search',
          JSON.stringify({ question, filters: filters ?? null, analysis: true }),
          result.conclusion.slice(0, 1000),
          'success',
          nowIso(),
        );
    } catch {
      // ignore — history must not break analysis
    }
    return result;
  });

  res.status(202).json({ job_id: job.id, status: job.status });
});

// GET /analysis/jobs/:job_id -> job with result when ready
analysisRouter.get('/jobs/:job_id', requireAuth, (req, res) => {
  const job = getJob(req.params.job_id);
  if (!job) {
    res.status(404).json({ detail: 'Задача не найдена' });
    return;
  }
  res.json(toPublic(job));
});

// GET /analysis/jobs/:job_id/export?format=docx|pdf -> заключение файлом
analysisRouter.get('/jobs/:job_id/export', requireAuth, async (req, res) => {
  const job = getJob(req.params.job_id);
  if (!job || job.status !== 'succeeded' || !job.result) {
    res.status(404).json({ detail: 'Готовое заключение не найдено' });
    return;
  }
  const format = req.query.format === 'pdf' ? 'pdf' : 'docx';
  const result = job.result as AnalysisResult;

  const doc = {
    documentType: 'legal_agreement',
    title: `Аналитическое заключение по практике: ${result.question}`,
    metadata: { generated_at: result.generated_at, provider: result.provider },
    clauses: [
      ...result.cases.map((c) => ({
        heading: `${c.citation}${c.court ? ` — ${c.court}` : ''}`,
        body:
          `Позиция: ${c.position}\n\nОбстоятельства: ${c.circumstances}\n\nВывод: ${c.conclusion}\n\nИсточник: ${c.url}`,
      })),
      {
        heading: 'Сравнение практики и расхождения',
        body: result.divergences
          .map(
            (d) =>
              `${d.topic}:\n` +
              d.positions.map((p) => `— ${p.court}: ${p.position} (${p.citation})`).join('\n') +
              (d.higher_court_position ? `\nПозиция высших судов: ${d.higher_court_position}` : ''),
          )
          .join('\n\n'),
      },
      { heading: 'Итоговое заключение', body: result.conclusion },
    ],
  };

  const buffer = await exportDocument(doc, format);
  res.setHeader(
    'Content-Type',
    format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  res.setHeader('Content-Disposition', `attachment; filename="analysis.${format}"`);
  res.send(buffer);
});
