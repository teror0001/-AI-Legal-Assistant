/** Templates (saved document templates) routes. */
import { Router } from 'express';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { DOCUMENT_TYPES, TemplateCreateSchema, TemplateUpdateSchema } from '../types.js';
import type { TemplateRow } from '../types.js';

export const templatesRouter = Router();

function nowIso(): string {
  return new Date().toISOString();
}

function toPublic(t: TemplateRow) {
  return {
    id: t.id,
    owner_id: t.owner_id,
    name: t.name,
    document_type: t.document_type,
    content: t.content,
    language: t.language,
    is_public: t.is_public === 1,
    created_at: t.created_at,
    saved_documents_count: 0,
  };
}

// POST /templates -> TemplatePublic (201)
templatesRouter.post('', requireAuth, (req, res) => {
  const parsed = TemplateCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  if (!(DOCUMENT_TYPES as readonly string[]).includes(p.document_type)) {
    res.status(400).json({ detail: 'Неизвестный тип документа' });
    return;
  }
  const info = getDb()
    .prepare(
      'INSERT INTO templates (owner_id, name, document_type, content, language, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      req.user!.id,
      p.name,
      p.document_type,
      p.content,
      p.language,
      p.is_public ? 1 : 0,
      nowIso(),
    );
  const row = getDb()
    .prepare('SELECT * FROM templates WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as TemplateRow;
  res.status(201).json(toPublic(row));
});

// GET /templates -> list[TemplatePublic]
templatesRouter.get('', requireAuth, (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM templates WHERE owner_id = ?')
    .all(req.user!.id) as unknown as TemplateRow[];
  res.json(rows.map(toPublic));
});

// GET /templates/:template_id -> TemplatePublic
templatesRouter.get('/:template_id', requireAuth, (req, res) => {
  const id = Number(req.params.template_id);
  const row = getDb()
    .prepare('SELECT * FROM templates WHERE id = ?')
    .get(id) as TemplateRow | undefined;
  if (!row || row.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Шаблон не найден' });
    return;
  }
  res.json(toPublic(row));
});

// PUT /templates/:template_id -> TemplatePublic
templatesRouter.put('/:template_id', requireAuth, (req, res) => {
  const id = Number(req.params.template_id);
  const db = getDb();
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as
    | TemplateRow
    | undefined;
  if (!row || row.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Шаблон не найден' });
    return;
  }
  const parsed = TemplateUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  const next = {
    name: p.name ?? row.name,
    document_type: p.document_type ?? row.document_type,
    content: p.content ?? row.content,
    language: p.language ?? row.language,
    is_public: p.is_public !== undefined ? (p.is_public ? 1 : 0) : row.is_public,
  };
  db.prepare(
    'UPDATE templates SET name=?, document_type=?, content=?, language=?, is_public=? WHERE id=?',
  ).run(next.name, next.document_type, next.content, next.language, next.is_public, id);
  const updated = db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as unknown as TemplateRow;
  res.json(toPublic(updated));
});

// DELETE /templates/:template_id -> 204
templatesRouter.delete('/:template_id', requireAuth, (req, res) => {
  const id = Number(req.params.template_id);
  const db = getDb();
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as
    | TemplateRow
    | undefined;
  if (!row || row.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Шаблон не найден' });
    return;
  }
  db.prepare('DELETE FROM templates WHERE id = ?').run(id);
  res.status(204).send();
});
