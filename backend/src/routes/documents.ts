/**
 * Documents (saved documents / generated documents) routes.
 *
 * Includes CRUD, template listing, generation and DOCX/PDF export.
 */
import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import {
  generateDocument,
  parsePlainText,
  toPlainText,
  type GeneratedDocument,
} from '../services/docgen.js';
import { exportDocument } from '../services/exporter.js';
import { findOutdatedCitations } from '../services/norms.js';
import { getRetriever } from '../services/rag.js';
import { getActiveSubscription, SubscriptionError } from '../services/subscriptions.js';
import { DOCUMENT_TYPES, SavedDocumentCreateSchema, SavedDocumentUpdateSchema, GenerateRequestSchema } from '../types.js';
import type { SavedDocumentRow, TemplateRow } from '../types.js';

export const documentsRouter = Router();

function nowIso(): string {
  return new Date().toISOString();
}

function toPublic(doc: SavedDocumentRow) {
  return {
    id: doc.id,
    owner_id: doc.owner_id,
    title: doc.title,
    document_type: doc.document_type,
    content: doc.content,
    template_id: doc.template_id,
    status: doc.status,
    format: doc.format,
    file_path: doc.file_path,
    file_size: doc.file_size,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}

// POST /documents -> SavedDocumentPublic (201)
documentsRouter.post('', requireAuth, (req, res) => {
  const parsed = SavedDocumentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  if (!DOCUMENT_TYPES.includes(p.document_type)) {
    res.status(400).json({ detail: 'Неизвестный тип документа' });
    return;
  }
  const db = getDb();
  const info = db
    .prepare(
      'INSERT INTO saved_documents (owner_id, title, document_type, content, template_id, status, format, file_path, file_size, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      req.user!.id,
      p.title,
      p.document_type,
      p.content,
      p.template_id ?? null,
      p.status,
      p.format,
      p.file_path ?? null,
      p.file_size ?? null,
      nowIso(),
      nowIso(),
    );
  const row = db
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as SavedDocumentRow;
  res.status(201).json(toPublic(row));
});

// GET /documents -> list[SavedDocumentPublic]
documentsRouter.get('', requireAuth, (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM saved_documents WHERE owner_id = ?')
    .all(req.user!.id) as unknown as SavedDocumentRow[];
  res.json(rows.map(toPublic));
});

// GET /documents/templates -> list[TemplatePublic]
documentsRouter.get('/templates', requireAuth, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM templates WHERE owner_id = ?')
    .all(req.user!.id) as unknown as TemplateRow[];
  const out = rows.map((t) => {
    const count = db
      .prepare('SELECT COUNT(*) AS c FROM saved_documents WHERE template_id = ?')
      .get(t.id) as { c: number };
    return {
      id: t.id,
      owner_id: t.owner_id,
      name: t.name,
      document_type: t.document_type,
      content: t.content,
      language: t.language,
      is_public: t.is_public === 1,
      created_at: t.created_at,
      saved_documents_count: count?.c ?? 0,
    };
  });
  res.json(out);
});

// GET /documents/:doc_id -> SavedDocumentPublic
documentsRouter.get('/:doc_id', requireAuth, (req, res) => {
  const docId = Number(req.params.doc_id);
  const doc = getDb()
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(docId) as SavedDocumentRow | undefined;
  if (!doc || doc.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Документ не найден' });
    return;
  }
  res.json(toPublic(doc));
});

// PUT /documents/:doc_id -> SavedDocumentPublic
documentsRouter.put('/:doc_id', requireAuth, (req, res) => {
  const docId = Number(req.params.doc_id);
  const db = getDb();
  const doc = db
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(docId) as SavedDocumentRow | undefined;
  if (!doc || doc.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Документ не найден' });
    return;
  }
  const parsed = SavedDocumentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  const next = {
    title: p.title ?? doc.title,
    document_type: p.document_type ?? doc.document_type,
    content: p.content ?? doc.content,
    template_id: p.template_id !== undefined ? p.template_id : doc.template_id,
    status: p.status ?? doc.status,
    format: p.format ?? doc.format,
    file_path: p.file_path !== undefined ? p.file_path : doc.file_path,
    file_size: p.file_size !== undefined ? p.file_size : doc.file_size,
  };
  db.prepare(
    'UPDATE saved_documents SET title=?, document_type=?, content=?, template_id=?, status=?, format=?, file_path=?, file_size=?, updated_at=? WHERE id=?',
  ).run(
    next.title,
    next.document_type,
    next.content,
    next.template_id,
    next.status,
    next.format,
    next.file_path,
    next.file_size,
    nowIso(),
    docId,
  );
  const updated = db
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(docId) as unknown as SavedDocumentRow;
  res.json(toPublic(updated));
});

// DELETE /documents/:doc_id -> 204
documentsRouter.delete('/:doc_id', requireAuth, (req, res) => {
  const docId = Number(req.params.doc_id);
  const db = getDb();
  const doc = db
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(docId) as SavedDocumentRow | undefined;
  if (!doc || doc.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Документ не найден' });
    return;
  }
  db.prepare('DELETE FROM saved_documents WHERE id = ?').run(docId);
  res.status(204).send();
});

// POST /documents/generate -> GenerateResponse (201)
documentsRouter.post('/generate', requireAuth, (req, res) => {
  const parsed = GenerateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  // Генерация документов доступна только при активной подписке (проекты
  // безлимитны по тарифу, но функция блокируется при истёкшей подписке).
  try {
    getActiveSubscription(req.user!.id);
  } catch (err) {
    if (err instanceof SubscriptionError) {
      res.status(err.status).json({ detail: err.message });
      return;
    }
    throw err;
  }
  let doc: GeneratedDocument;
  try {
    doc = generateDocument(p.document_type, p.data);
  } catch (err) {
    res.status(400).json({ detail: (err as Error).message });
    return;
  }
  const db = getDb();
  const title = p.title || doc.title;
  const content = toPlainText(doc);
  const clauses = doc.clauses.map((c) => ({ heading: c.heading, body: c.body }));

  let savedId: number | null = null;
  if (p.save) {
    const info = db
      .prepare(
        'INSERT INTO saved_documents (owner_id, title, document_type, content, status, format, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(req.user!.id, title, p.document_type, content, 'draft', 'docx', nowIso(), nowIso());
    savedId = Number(info.lastInsertRowid);
  }

  // Record in history (best-effort).
  try {
    db.prepare(
      'INSERT INTO request_history (user_id, module, request_payload, response_preview, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      req.user!.id,
      'generate',
      JSON.stringify({ document_type: p.document_type, title }),
      content.slice(0, 1000),
      'success',
      nowIso(),
    );
  } catch {
    // ignore
  }

  // SRS FR-05/6.4: предупреждение, если в тексте есть ссылки на нормы,
  // утратившие силу.
  let outdatedWarnings: string[] = [];
  try {
    outdatedWarnings = findOutdatedCitations(content, getRetriever().documents);
  } catch {
    // ignore — проверка не должна ломать генерацию
  }

  res.status(201).json({
    document_type: p.document_type,
    title,
    content,
    clauses,
    saved_id: savedId,
    outdated_warnings: outdatedWarnings,
  });
});

// GET /documents/:doc_id/export?format=docx|pdf -> binary stream
documentsRouter.get('/:doc_id/export', requireAuth, async (req, res) => {
  const docId = Number(req.params.doc_id);
  const fmt = typeof req.query.format === 'string' ? req.query.format : 'docx';
  const doc = getDb()
    .prepare('SELECT * FROM saved_documents WHERE id = ?')
    .get(docId) as SavedDocumentRow | undefined;
  if (!doc || doc.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Документ не найден' });
    return;
  }

  const generated = parsePlainText(doc.content);
  if (doc.title && doc.title !== generated.title) {
    generated.title = doc.title;
  }

  let data: Buffer;
  try {
    data = await exportDocument(generated, fmt);
  } catch (err) {
    res.status(400).json({ detail: (err as Error).message });
    return;
  }

  const fmtNorm = fmt.toLowerCase().replace(/^\./, '');
  const media =
    fmtNorm === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const filename = `document_${docId}.${fmtNorm}`;

  res.setHeader('Content-Type', media);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(data);
});
