/** Uploaded contract routes (upload and check reports). */
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { createUploadDir, getUploadPath } from '../config.js';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { extractText } from '../core/extract.js';
import { analyzeTextSmart, compareWithTemplate, SEVERITY_ORDER } from '../services/risk.js';
import { exportDocument } from '../services/exporter.js';
import { assertFeatureAccess, recordUsage, SubscriptionError } from '../services/subscriptions.js';
import type { GeneratedDocument } from '../services/docgen.js';
import type { LegalCheckRow, TemplateRow, UploadedContractRow } from '../types.js';

export const uploadRouter = Router();

const ALLOWED_MIME = new Set([
  'text/plain',
  'application/pdf',
  'text/xml',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function nowIso(): string {
  return new Date().toISOString();
}

/** Map a safety score (0..100, higher = safer) to a risk level. */
function scoreToRisk(score: number): string {
  if (score >= 75) return 'low';
  if (score >= 40) return 'medium';
  return 'high';
}

function contractToPublic(c: UploadedContractRow) {
  return {
    id: c.id,
    owner_id: c.owner_id,
    title: c.title,
    file_name: c.file_name,
    file_path: c.file_path,
    mime_type: c.mime_type,
    file_size: c.file_size,
    status: c.status,
    created_at: c.created_at,
  };
}

function checkToPublic(c: LegalCheckRow) {
  return {
    id: c.id,
    upload_id: c.upload_id,
    risk_level: c.risk_level,
    sections: c.sections,
    recommendations: c.recommendations,
    check_type: c.check_type,
    created_at: c.created_at,
  };
}

// POST /upload (multipart: title + file) -> UploadedContractPublic (201)
uploadRouter.post('', requireAuth, upload.single('file'), (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title : null;
  const file = req.file;
  if (!title) {
    res.status(422).json({ detail: { title: ['Обязательное поле'] } });
    return;
  }
  if (!file) {
    res.status(422).json({ detail: { file: ['Файл обязателен'] } });
    return;
  }
  if (!ALLOWED_MIME.has(file.mimetype)) {
    res.status(400).json({ detail: 'Недопустимый тип файла' });
    return;
  }

  const userId = req.user!.id;
  const relativePath = `${userId}/${Math.floor(Date.now() / 1000)}_${file.originalname}`;
  // Persist the bytes so risk analysis can re-read the file later.
  createUploadDir();
  const absPath = getUploadPath(relativePath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, file.buffer);

  const info = getDb()
    .prepare(
      'INSERT INTO uploaded_contracts (owner_id, title, file_name, file_path, mime_type, file_size, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(userId, title, file.originalname, relativePath, file.mimetype, file.size, 'pending', nowIso());
  const row = getDb()
    .prepare('SELECT * FROM uploaded_contracts WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as UploadedContractRow;
  res.status(201).json(contractToPublic(row));
});

// GET /upload -> list[UploadedContractPublic]
uploadRouter.get('', requireAuth, (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM uploaded_contracts WHERE owner_id = ?')
    .all(req.user!.id) as unknown as UploadedContractRow[];
  res.json(rows.map(contractToPublic));
});

// GET /upload/check/:contract_id -> RiskReportPublic (analyze the stored file)
uploadRouter.get('/check/:contract_id', requireAuth, async (req, res) => {
  const contractId = Number(req.params.contract_id);
  const db = getDb();
  const contract = db
    .prepare('SELECT * FROM uploaded_contracts WHERE id = ?')
    .get(contractId) as UploadedContractRow | undefined;
  if (!contract || contract.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Контракт не найден' });
    return;
  }
  // SRS FR-09: contract checks consume the monthly check quota.
  try {
    assertFeatureAccess(req.user!.id, 'check');
  } catch (err) {
    if (err instanceof SubscriptionError) {
      res.status(err.status).json({ detail: err.message });
      return;
    }
    throw err;
  }
  const absPath = getUploadPath(contract.file_path);
  if (!fs.existsSync(absPath)) {
    res.status(409).json({ detail: 'Файл контракта не найден на сервере' });
    return;
  }
  const data = fs.readFileSync(absPath);

  const text = await extractText(contract.file_name, contract.mime_type, data);
  const report = await analyzeTextSmart(text);
  const riskLevel = scoreToRisk(report.score);
  const findingsJson = JSON.stringify(report.findings);
  const summary = report.summary;

  // One check per contract (upload_id is unique): update or create.
  const existing = db
    .prepare('SELECT * FROM legal_checks WHERE upload_id = ?')
    .get(contract.id) as LegalCheckRow | undefined;

  let check: LegalCheckRow;
  if (existing) {
    db.prepare(
      'UPDATE legal_checks SET risk_level=?, sections=?, recommendations=?, check_type=? WHERE id=?',
    ).run(riskLevel, findingsJson, summary, 'auto', existing.id);
    check = db
      .prepare('SELECT * FROM legal_checks WHERE id = ?')
      .get(existing.id) as unknown as LegalCheckRow;
  } else {
    const info = db
      .prepare(
        'INSERT INTO legal_checks (upload_id, risk_level, sections, recommendations, check_type, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(contract.id, riskLevel, findingsJson, summary, 'auto', nowIso());
    check = db
      .prepare('SELECT * FROM legal_checks WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as unknown as LegalCheckRow;
  }

  db.prepare('UPDATE uploaded_contracts SET status=?, summary=? WHERE id=?').run(
    'done',
    summary,
    contract.id,
  );

  // Record in history (best-effort).
  try {
    db.prepare(
      'INSERT INTO request_history (user_id, module, request_payload, response_preview, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      req.user!.id,
      'check',
      JSON.stringify({ upload_id: contract.id, title: contract.title }),
      summary.slice(0, 1000),
      'success',
      nowIso(),
    );
  } catch {
    // ignore
  }

  // Count the check against the subscription quota.
  try {
    recordUsage(req.user!.id, 'check');
  } catch {
    // ignore
  }

  res.json({
    upload_id: contract.id,
    check_id: check.id,
    score: report.score,
    risk_level: riskLevel,
    summary,
    findings: report.findings.map((f) => ({
      code: f.code,
      severity: f.severity,
      title: f.title,
      recommendation: f.recommendation,
      excerpt: f.excerpt,
    })),
    created_at: check.created_at,
  });
});

// GET /upload/check/:contract_id/compare?template_id=N -> сверка с шаблоном (FR-06)
uploadRouter.get('/check/:contract_id/compare', requireAuth, async (req, res) => {
  const contractId = Number(req.params.contract_id);
  const templateId = Number(req.query.template_id);
  const db = getDb();
  const contract = db
    .prepare('SELECT * FROM uploaded_contracts WHERE id = ?')
    .get(contractId) as UploadedContractRow | undefined;
  if (!contract || contract.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Контракт не найден' });
    return;
  }
  const template = db
    .prepare('SELECT * FROM templates WHERE id = ?')
    .get(templateId) as TemplateRow | undefined;
  if (!template || template.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Шаблон не найден' });
    return;
  }
  const absPath = getUploadPath(contract.file_path);
  if (!fs.existsSync(absPath)) {
    res.status(409).json({ detail: 'Файл контракта не найден на сервере' });
    return;
  }
  try {
    assertFeatureAccess(req.user!.id, 'check');
  } catch (err) {
    if (err instanceof SubscriptionError) {
      res.status(err.status).json({ detail: err.message });
      return;
    }
    throw err;
  }

  const data = fs.readFileSync(absPath);
  const text = await extractText(contract.file_name, contract.mime_type, data);
  const findings = compareWithTemplate(text, template.content);
  try {
    recordUsage(req.user!.id, 'check');
  } catch {
    // ignore
  }
  res.json({
    upload_id: contract.id,
    template_id: template.id,
    template_name: template.name,
    findings: findings.map((f) => ({
      code: f.code,
      severity: f.severity,
      title: f.title,
      recommendation: f.recommendation,
      excerpt: f.excerpt,
    })),
  });
});

// GET /upload/check/:contract_id/export?format=pdf|docx -> протокол проверки (FR-06)
uploadRouter.get('/check/:contract_id/export', requireAuth, async (req, res) => {
  const contractId = Number(req.params.contract_id);
  const format = req.query.format === 'docx' ? 'docx' : 'pdf';
  const db = getDb();
  const contract = db
    .prepare('SELECT * FROM uploaded_contracts WHERE id = ?')
    .get(contractId) as UploadedContractRow | undefined;
  if (!contract || contract.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Контракт не найден' });
    return;
  }
  const check = db
    .prepare('SELECT * FROM legal_checks WHERE upload_id = ?')
    .get(contract.id) as LegalCheckRow | undefined;
  if (!check) {
    res.status(404).json({ detail: 'Протокол проверки не найден. Сначала выполните проверку.' });
    return;
  }

  type StoredFinding = { code: string; severity: string; title: string; recommendation: string; excerpt: string };
  const findings = (JSON.parse(check.sections) as StoredFinding[]) ?? [];
  const ordered = [...findings].sort((a, b) => (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0));

  const doc = {
    documentType: 'legal_agreement',
    title: `Протокол проверки договора: ${contract.title}`,
    metadata: { risk_level: check.risk_level, created_at: check.created_at },
    clauses: [
      {
        heading: 'Сводка',
        body: `Договор: ${contract.title}\nФайл: ${contract.file_name}\nУровень риска: ${check.risk_level}\nДата проверки: ${check.created_at}\n\n${check.recommendations ?? ''}`,
      },
      ...ordered.map((f) => ({
        heading: `[${f.severity}] ${f.title}`,
        body: `${f.excerpt ? `Фрагмент: ${f.excerpt}\n\n` : ''}Рекомендация: ${f.recommendation}`,
      })),
    ],
  } as GeneratedDocument;

  const buffer = await exportDocument(doc, format);
  res.setHeader(
    'Content-Type',
    format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  res.setHeader('Content-Disposition', `attachment; filename="check-${contract.id}.${format}"`);
  res.send(buffer);
});

// POST /upload/check -> LegalCheckPublic (201, manual check record)
const LegalCheckCreateSchema = z.object({
  upload_id: z.number().int(),
  risk_level: z.string().default('low'),
  sections: z.string().default('[]'),
  recommendations: z.string().nullish(),
  check_type: z.string().default('basic'),
});

uploadRouter.post('/check', requireAuth, (req, res) => {
  const parsed = LegalCheckCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const p = parsed.data;
  const info = getDb()
    .prepare(
      'INSERT INTO legal_checks (upload_id, risk_level, sections, recommendations, check_type, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(p.upload_id, p.risk_level, p.sections, p.recommendations ?? null, p.check_type, nowIso());
  const row = getDb()
    .prepare('SELECT * FROM legal_checks WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as LegalCheckRow;
  res.status(201).json(checkToPublic(row));
});

// GET /upload/:contract_id -> UploadedContractPublic
uploadRouter.get('/:contract_id', requireAuth, (req, res) => {
  const id = Number(req.params.contract_id);
  const row = getDb()
    .prepare('SELECT * FROM uploaded_contracts WHERE id = ?')
    .get(id) as UploadedContractRow | undefined;
  if (!row || row.owner_id !== req.user!.id) {
    res.status(404).json({ detail: 'Контракт не найден' });
    return;
  }
  res.json(contractToPublic(row));
});
