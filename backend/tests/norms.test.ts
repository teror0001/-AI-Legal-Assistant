/**
 * Unit tests for outdated-norm detection (SRS FR-05 / 6.4 req. 3).
 */
import { describe, expect, it } from 'vitest';
import { findOutdatedCitations } from '../src/services/norms.js';
import type { CorpusDoc } from '../src/services/rag.js';

const CORPUS: CorpusDoc[] = [
  {
    id: 'law_active',
    type: 'law',
    title: 'Действующая',
    citation: 'ГК РФ ч.1 ст. 309',
    url: 'https://example.ru/309',
    tags: [],
    text: '',
    status: 'active',
  },
  {
    id: 'law_repealed',
    type: 'law',
    title: 'Устаревшая',
    citation: 'Приказ Минтруда России от 01.01.2001 № 1 ст. 5',
    url: 'https://example.ru/old',
    tags: [],
    text: '',
    status: 'repealed',
  },
];

describe('findOutdatedCitations (FR-05)', () => {
  it('warns when the text cites a repealed norm', () => {
    const content = 'Стороны руководствуются ст. 5 Приказ Минтруда России от 01.01.2001 № 1.';
    const warnings = findOutdatedCitations(content, CORPUS);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain('ст. 5');
    expect(warnings[0]).toContain('утратила силу');
  });

  it('returns no warnings for active norms or unrelated text', () => {
    expect(findOutdatedCitations('Обязательства исполняются надлежащим образом (ст. 309 ГК РФ).', CORPUS)).toEqual([]);
    expect(findOutdatedCitations('Текст без ссылок на нормы.', CORPUS)).toEqual([]);
  });

  it('returns no warnings when the corpus has no repealed norms', () => {
    const activeOnly = CORPUS.filter((d) => d.status === 'active');
    expect(findOutdatedCitations('ст. 5 чего-то там', activeOnly)).toEqual([]);
  });
});
