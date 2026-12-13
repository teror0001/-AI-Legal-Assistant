/**
 * Проверка ссылок на утратившие силу нормы (SRS FR-05 / 6.4, req. 3).
 *
 * Сканирует текст сгенерированного документа на упоминания норм и сверяет
 * их с правовым корпусом: если упомянутая норма помечена как утратившая
 * силу, возвращается предупреждение с реквизитами первоисточника.
 */
import type { CorpusDoc } from './rag.js';

/** Извлечь коды актов из цитирования: «ГК РФ ч.1 ст. 309» -> «ГК РФ». */
function extractCode(citation: string): string | null {
  const m = citation.match(/^([А-ЯA-ZЁ0-9][\wЁё-]*(?:\s+[А-ЯA-ZЁ][\wЁё.-]*){0,2})\s/);
  return m ? m[1].trim() : null;
}

/** Извлечь номера статей: «ГК РФ ч.1 ст. 309, ст. 310» -> ['309', '310']. */
function extractArticles(citation: string): string[] {
  const out: string[] = [];
  const re = /ст\.?\s*(\d+(?:\.\d+)*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(citation))) out.push(m[1]);
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Найти в тексте упоминания норм, утративших силу.
 * Возвращает реквизиты (цитирования) найденных норм.
 */
export function findOutdatedCitations(content: string, docs?: CorpusDoc[]): string[] {
  const corpus: CorpusDoc[] = docs ?? [];
  const repealed = corpus.filter((d) => d.status === 'repealed');
  if (repealed.length === 0 || !content) return [];

  const warnings: string[] = [];
  for (const doc of repealed) {
    const articles = extractArticles(doc.citation);
    if (articles.length === 0) continue;
    const code = extractCode(doc.citation);
    const codeOk = !code || content.includes(code);
    const articleHit = articles.some((a) =>
      new RegExp(`ст\\.?\\s*${escapeRegExp(a)}(?!\\d)`).test(content),
    );
    if (codeOk && articleHit) {
      warnings.push(
        `${doc.citation} — норма утратила силу, требуется замена ссылки на действующую редакцию.`,
      );
    }
  }
  return warnings;
}
