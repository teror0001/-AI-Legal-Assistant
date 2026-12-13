/**
 * Rule-based risk analysis for uploaded contract text.
 *
 * Scans the raw text of a contract for patterns that commonly signal legal risk
 * (unilateral modification, vague deadlines, missing liability cap, auto-renewal,
 * etc.). Fully offline and deterministic; each finding carries a severity and an
 * actionable recommendation.
 */
import { normalize } from '../core/text.js';
import { settings } from '../config.js';
import { getLLMProvider } from './llm.js';
import { getLlmApiKey } from './appSettings.js';
import type { Severity } from '../types.js';

export const SEVERITY_ORDER: Record<string, number> = {
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

export interface RiskFinding {
  code: string;
  severity: string; // high | medium | low | info
  title: string;
  recommendation: string;
  excerpt: string;
}

export interface RiskReport {
  findings: RiskFinding[];
  score: number; // 0..100, higher = safer
  summary: string;
}

interface Rule {
  code: string;
  severity: string;
  title: string;
  recommendation: string;
  regex: RegExp;
}

function rule(
  code: string,
  severity: string,
  title: string,
  recommendation: string,
  pattern: string,
): Rule {
  // \w в JS не покрывает кириллицу — расширяем класс словных символов,
  // иначе паттерны вида «освобожда\w+» никогда не срабатывают на русском тексте.
  const source = pattern.replace(/\\w/g, '[^\\s.,;:!?"«»()\\[\\]]');
  return { code, severity, title, recommendation, regex: new RegExp(source, 'iu') };
}

export const RULES: Rule[] = [
  rule(
    'unilateral_change',
    'high',
    'Одностороннее изменение условий',
    'Прямо запретить одностороннее изменение существенных условий либо ' +
      'предусмотреть обязательное уведомление и согласие второй стороны.',
    'в\\s+одностороннем\\s+порядке[^.]{0,40}(измен|расторг|прекращ)',
  ),
  rule(
    'unilateral_penalty',
    'high',
    'Непропорциональная неустойка только для одной стороны',
    'Сделать штрафные санкции взаимными и ограничить их разумным пределом ' +
      '(например, 0,1% за каждый день просрочки, но не более 10%).',
    '(штраф|неустойк|пеня)[^.]{0,60}заказчик[^.]{0,40}(уплат|перечисл)',
  ),
  rule(
    'auto_renewal',
    'medium',
    'Автоматическая пролонгация договора',
    'Добавить условие о письменном отказе от пролонгации не позднее чем за ' +
      '30 дней до окончания срока.',
    'автоматически\\s+пролонг|пролонгац\\w*\\s+на\\s+тот\\s+же\\s+срок',
  ),
  rule(
    'vague_deadline',
    'medium',
    'Неопределённые сроки исполнения',
    'Заменить расплывчатые формулировки («в разумный срок», «в ближайшее ' +
      'время») на конкретные календарные сроки.',
    'в\\s+разумн\\w*\\s+срок|в\\s+ближайшее\\s+время|по\\s+мере\\s+необходимости',
  ),
  rule(
    'no_liability',
    'medium',
    'Ограничение/исключение ответственности Исполнителя',
    'Ограничить полное освобождение от ответственности; сохранить ' +
      'ответственность за умысел и грубую неосторожность.',
    'не\\s+несёт\\s+ответственност|освобожда\\w+\\s+от\\s+ответственност',
  ),
  rule(
    'force_majeure_broad',
    'low',
    'Слишком широкая формулировка форс-мажора',
    'Сузить перечень обстоятельств непреодолимой силы и добавить ' +
      'обязанность уведомить в установленный срок.',
    'форс[- ]?мажор[^.]{0,80}любые\\s+другие',
  ),
  rule(
    'confidential_unlimited',
    'low',
    'Неограниченный по сроку срок конфиденциальности',
    'Ограничить срок действия обязательств о конфиденциальности (например, ' +
      '3–5 лет после прекращения договора).',
    'конфиденциальн\\w*[^.]{0,60}бессрочн|без\\s+ограничения\\s+срока',
  ),
  rule(
    'payment_prepay',
    'info',
    '100% предоплата',
    'Разбить оплату на этапы или предусмотреть гарантию возврата при ' +
      'неисполнении.',
    '100\\s*%?\\s*предоплат|полн\\w*\\s+предоплат|аванс\\s+100',
  ),
];

// ---------------------------------------------------------------------------
// Analyzer
// ---------------------------------------------------------------------------

const WEIGHT: Record<string, number> = { high: 25, medium: 12, low: 5, info: 0 };

/** Build the aggregated human-readable summary. */
function summarize(findings: RiskFinding[]): string {
  if (findings.length === 0) return 'Существенных рисков не обнаружено.';
  const high = findings.filter((f) => f.severity === 'high').length;
  const medium = findings.filter((f) => f.severity === 'medium').length;
  const low = findings.filter((f) => f.severity === 'low').length;
  const parts: string[] = [];
  if (high) parts.push(`высокий риск: ${high}`);
  if (medium) parts.push(`средний риск: ${medium}`);
  if (low) parts.push(`низкий риск: ${low}`);
  return 'Обнаружено — ' + parts.join(', ') + '.';
}

/**
 * Analyze raw contract text and return a RiskReport.
 *
 * The score starts at 100 and decreases per finding; it never goes below 0.
 */
/**
 * Сверка договора с типовым шаблоном организации (SRS FR-06).
 *
 * Извлекает из шаблона структурные элементы (нумерованные разделы) и
 * проверяет их наличие в проверяемом договоре. Отсутствующие положения
 * шаблона — замечания уровня 'medium'.
 */
export function compareWithTemplate(contractText: string, templateText: string): RiskFinding[] {
  const contract = normalize(contractText).toLowerCase();
  const findings: RiskFinding[] = [];

  // Заголовки разделов шаблона: строки вида «1. Предмет договора».
  const sectionRe = /^\s*(\d+)[.)]\s+([А-ЯA-ZЁ][^\n]{2,80})$/gim;
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(templateText))) {
    const heading = m[2].trim();
    // Ключевые слова заголовка: проверяем вхождение в тексте договора.
    const keywords = heading
      .split(/[\s,;:—-]+/)
      .filter((w) => w.length >= 5)
      .map((w) => w.toLowerCase());
    if (keywords.length === 0) continue;
    const missing = keywords.filter((kw) => !contract.includes(kw));
    if (missing.length === keywords.length) {
      findings.push({
        code: 'missing_clause',
        severity: 'medium',
        title: `В договоре отсутствует положение шаблона: «${heading}»`,
        recommendation:
          'Сверьте структуру договора с корпоративным шаблоном: добавьте отсутствующий раздел либо зафиксируйте обоснованное отклонение.',
        excerpt: heading,
      });
    }
  }
  return findings;
}

export function analyzeText(text: string): RiskReport {
  const normalized = normalize(text ?? '');
  const findings: RiskFinding[] = [];

  for (const r of RULES) {
    const match = r.regex.exec(normalized);
    if (!match) continue;
    const start = Math.max(0, match.index - 40);
    const end = Math.min(normalized.length, match.index + match[0].length + 40);
    const excerpt = normalized.slice(start, end).trim();
    findings.push({
      code: r.code,
      severity: r.severity,
      title: r.title,
      recommendation: r.recommendation,
      excerpt,
    });
  }

  return finalizeReport(findings);
}

/** Сводка по набору находок: сортировка, штрафной балл, summary. */
function finalizeReport(findings: RiskFinding[]): RiskReport {
  findings.sort((a, b) => (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0));
  const penalty = findings.reduce((acc, f) => acc + (WEIGHT[f.severity] ?? 0), 0);
  const score = Math.max(0, 100 - penalty);
  return { findings, score, summary: summarize(findings) };
}

/** Analyze contract text from raw bytes (best-effort UTF-8 decode). */
export function analyzeFileBytes(data: Buffer): RiskReport {
  const text = data.toString('utf-8');
  return analyzeText(text);
}

// ---------------------------------------------------------------------------
// LLM-усиление: находки правил + смысловой анализ моделью (с фолбэком)
// ---------------------------------------------------------------------------

/** Максимум символов текста договора, отправляемых в LLM. */
const LLM_TEXT_LIMIT = 14000;

const LLM_SYSTEM_PROMPT =
  'Ты — юрист-аналитик, проверяющий договоры. Проанализируй текст договора и ' +
  'верни СТРОГО один JSON-массив (без пояснений и markdown) новых рисков, ' +
  'которых нет в списке уже найденных. Каждый элемент: {"code": "snake_case", ' +
  '"severity": "high|medium|low|info", "title": "короткое название риска", ' +
  '"recommendation": "конкретное действие для снижения риска", "excerpt": ' +
  '"дословная цитата из договора до 200 символов"}. Только реальные риски из ' +
  'текста; если новых нет — верни []. Отвечай по-русски.';

/** LLM настроен и доступен (не stub-режим, есть ключ). */
function llmAvailable(): boolean {
  return settings.llmProvider !== 'stub' && Boolean(getLlmApiKey());
}

/** Вырезать из сырого вывода модели первый JSON-массив. */
function extractJsonArray(raw: string): unknown[] {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Нормализовать один элемент модельного ответа в находку или вернуть null. */
function sanitizeFinding(item: unknown, index: number): RiskFinding | null {
  if (typeof item !== 'object' || item === null) return null;
  const o = item as Record<string, unknown>;
  const title = typeof o.title === 'string' ? o.title.trim().slice(0, 160) : '';
  if (!title) return null;
  const severity = ['high', 'medium', 'low', 'info'].includes(o.severity as string)
    ? (o.severity as string)
    : 'medium';
  const code =
    typeof o.code === 'string' && /^[a-z][a-z0-9_]{2,40}$/.test(o.code)
      ? o.code
      : `llm_${index}`;
  const recommendation =
    typeof o.recommendation === 'string' && o.recommendation.trim()
      ? o.recommendation.trim().slice(0, 500)
      : 'Проверьте положение вручную и скорректируйте формулировку.';
  const excerpt =
    typeof o.excerpt === 'string' ? o.excerpt.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
  return { code, severity, title, recommendation, excerpt };
}

/** Похожи ли две находки (по словам названия) — чтобы не дублировать правила. */
function looksDuplicate(candidate: RiskFinding, existing: RiskFinding[]): boolean {
  const words = (s: string) => new Set(s.toLowerCase().split(/[^a-zа-яё0-9]+/).filter((w) => w.length >= 4));
  const cw = words(candidate.title);
  if (cw.size === 0) return false;
  for (const f of existing) {
    const fw = words(f.title);
    if (fw.size === 0) continue;
    let inter = 0;
    for (const w of cw) if (fw.has(w)) inter++;
    if (inter / Math.min(cw.size, fw.size) >= 0.6) return true;
  }
  return false;
}

/**
 * Полный анализ договора: детерминированные правила + смысловой проход LLM.
 *
 * LLM-проход лучшего-effort: любая ошибка (сеть, парсинг, невалидный JSON)
 * молча игнорируется — на выходе всегда правилный отчёт, хотя бы из правил.
 * В stub-режиме и без ключа LLM не вызывается вообще.
 */
export async function analyzeTextSmart(text: string): Promise<RiskReport> {
  const base = analyzeText(text);
  if (!llmAvailable()) return base;

  const findingsHint = base.findings.map((f) => `— ${f.title}`).join('\n') || '(нет)';
  const contract = normalize(text ?? '').slice(0, LLM_TEXT_LIMIT);
  const userPrompt =
    'Текст договора:\n' +
    contract +
    '\n\nУже найденные замечания (не дублируй):\n' +
    findingsHint +
    '\n\nВерни JSON-массив новых рисков.';

  try {
    const provider = getLLMProvider([]);
    const raw = await provider.complete(LLM_SYSTEM_PROMPT, userPrompt);
    const items = extractJsonArray(raw)
      .map((item, i) => sanitizeFinding(item, i))
      .filter((f): f is RiskFinding => f !== null)
      .filter((f) => !looksDuplicate(f, base.findings));
    if (items.length === 0) return base;
    return finalizeReport([...base.findings, ...items]);
  } catch {
    return base;
  }
}
