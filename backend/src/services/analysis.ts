/**
 * Анализ судебной практики (SRS FR-04).
 *
 * По результатам поиска формирует:
 *  - выжимку по каждому значимому делу (правовая позиция, обстоятельства, вывод);
 *  - сравнение практики: расхождения и позиции высших судов;
 *  - итоговое краткое заключение.
 *
 * Все утверждения сопровождаются ссылками на дела (проверяемость, SRS 6.4).
 * LLM-вызовы выполняются через общий провайдер; в режиме stub выжимка
 * составляется детерминированно из найденных фрагментов.
 */
import { completeWithFallback } from './llm.js';
import { getRetriever, type RetrievedChunk, type SearchFilters } from './rag.js';

export interface CaseDigest {
  id: string;
  citation: string;
  court: string | null;
  date: string | null;
  url: string;
  /** Правовая позиция суда по делу. */
  position: string;
  /** Обстоятельства дела (кратко). */
  circumstances: string;
  /** Вывод. */
  conclusion: string;
  higher_court: boolean;
}

export interface PracticeDivergence {
  topic: string;
  /** Позиции по судам; если расхождений нет — массив из одной позиции. */
  positions: { court: string; citation: string; position: string }[];
  /** Позиция высшего суда (ВС РФ / Пленум), если есть. */
  higher_court_position: string | null;
}

export interface AnalysisResult {
  question: string;
  cases: CaseDigest[];
  divergences: PracticeDivergence[];
  conclusion: string;
  provider: string;
  generated_at: string;
}

/** Суды верхнего уровня (позиции приоритетны при расхождениях). */
const HIGHER_COURT_RE = /(верховн|пленум|кассаци|вс рф)/i;

function isHigherCourt(chunk: RetrievedChunk): boolean {
  const text = `${chunk.court ?? ''} ${chunk.citation}`;
  return HIGHER_COURT_RE.test(text);
}

const DIGEST_SYSTEM_PROMPT =
  'Ты — юридический аналитик. На основе фрагмента судебного акта составь ' +
  'структурированную выжимку: правовая позиция, обстоятельства, вывод. ' +
  'Только факты из текста, без домыслов. Отвечай на русском, кратко, ' +
  'тремя абзацами с подзаголовками «Позиция:», «Обстоятельства:», «Вывод:».';

/** Составить выжимку по одному делу (LLM или детерминированно). */
async function digestCase(chunk: RetrievedChunk, useLLM: boolean): Promise<Omit<CaseDigest, 'id' | 'citation' | 'court' | 'date' | 'url' | 'higher_court'>> {
  const prompt =
    `Судебный акт: ${chunk.citation}\nТекст: ${chunk.snippet || chunk.text}\n\nСоставь выжимку.`;
  let raw: string;
  if (useLLM) {
    const res = await completeWithFallback([chunk], DIGEST_SYSTEM_PROMPT, prompt);
    raw = res.text;
  } else {
    raw = `Позиция: ${chunk.snippet || chunk.text}`;
  }
  return parseDigest(raw, chunk);
}

/** Разобрать выжимку на поля ( tollerant к формату LLM/stub ). */
function parseDigest(
  raw: string,
  chunk: RetrievedChunk,
): { position: string; circumstances: string; conclusion: string } {
  const pick = (label: string): string | null => {
    const re = new RegExp(`${label}:\\s*([\\s\\S]*?)(?=(Позиция|Обстоятельства|Вывод):|$)`, 'i');
    const m = raw.match(re);
    return m ? m[1].trim() : null;
  };
  const position = pick('Позиция') ?? raw.trim();
  const circumstances = pick('Обстоятельства') ?? 'См. текст судебного акта.';
  const conclusion = pick('Вывод') ?? `См. ${chunk.citation}.`;
  return { position, circumstances, conclusion };
}

/** Сравнить позиции судов и выделить расхождения с опорой на высшие суды. */
function comparePractice(cases: CaseDigest[]): PracticeDivergence[] {
  if (cases.length === 0) return [];
  const courts = [...new Set(cases.map((c) => c.court ?? 'Суд не указан'))];
  const higher = cases.filter((c) => c.higher_court);
  if (courts.length <= 1) {
    return [
      {
        topic: 'Единообразие практики',
        positions: cases.map((c) => ({ court: c.court ?? '', citation: c.citation, position: c.position })),
        higher_court_position: higher[0]?.position ?? null,
      },
    ];
  }
  return [
    {
      topic: 'Расхождения в практике судов',
      positions: cases.map((c) => ({ court: c.court ?? '', citation: c.citation, position: c.position })),
      higher_court_position:
        higher[0]?.position ??
        'Позиция высших судов по данному вопросу в подборке не представлена — рекомендуется проверить практику ВС РФ.',
    },
  ];
}

const CONCLUSION_SYSTEM_PROMPT =
  'Ты — юридический аналитик. Сформулируй краткое итоговое заключение по вопросу ' +
  'на основе приведённых правовых позиций, укажи, чьей позиции следует придерживаться ' +
  '(приоритет — позициям высших судов). Ссылки на дела сохрани. Отвечай на русском.';

/**
 * Выполнить анализ практики по вопросу. Принимает колбэк прогресса для
 * индикатора в интерфейсе.
 */
export async function analyzePractice(
  question: string,
  filters: SearchFilters | undefined,
  onProgress: (pct: number) => void,
  opts: { maxCases?: number; useLLM?: boolean } = {},
): Promise<AnalysisResult> {
  const maxCases = opts.maxCases ?? 5;
  const useLLM = opts.useLLM ?? true;

  onProgress(10);
  const retriever = getRetriever();
  const chunks = retriever.search(question, maxCases, 0, { ...filters, type: 'case' });

  const cases: CaseDigest[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const digest = await digestCase(chunk, useLLM);
    cases.push({
      id: chunk.id,
      citation: chunk.citation,
      court: chunk.court ?? null,
      date: chunk.date ?? null,
      url: chunk.url,
      ...digest,
      higher_court: isHigherCourt(chunk),
    });
    onProgress(10 + Math.round(((i + 1) / Math.max(1, chunks.length)) * 60));
  }

  const divergences = comparePractice(cases);
  onProgress(85);

  let conclusion: string;
  let provider: string;
  const positionsText = cases
    .map((c) => `${c.citation} (${c.court ?? 'суд не указан'}): ${c.position}`)
    .join('\n');
  if (useLLM) {
    const res = await completeWithFallback(
      chunks,
      CONCLUSION_SYSTEM_PROMPT,
      `Вопрос: ${question}\n\nПравовые позиции:\n${positionsText}\n\nСформулируй итоговое заключение.`,
    );
    provider = res.provider;
    conclusion = res.degraded
      ? `По вопросу «${question}» в подборке ${cases.length} судебных акт(а/ов). ` +
        (divergences[0]?.higher_court_position
          ? `Ориентир: ${divergences[0].higher_court_position}`
          : '')
      : res.text;
  } else {
    provider = 'stub';
    conclusion =
      `По вопросу «${question}» в подборке ${cases.length} судебных акт(а/ов). ` +
      (divergences[0]?.higher_court_position
        ? `Ориентир: ${divergences[0].higher_court_position}`
        : '');
  }
  onProgress(100);

  return {
    question,
    cases,
    divergences,
    conclusion,
    provider,
    generated_at: new Date().toISOString(),
  };
}
