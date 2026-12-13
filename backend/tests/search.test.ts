/**
 * Unit tests for the BM25 retriever and its filters (SRS FR-03):
 * суд, вид документа, период, пометка утративших силу норм.
 */
import { describe, expect, it } from 'vitest';
import { BM25Retriever, type CorpusDoc } from '../src/services/rag.js';

const DOCS: CorpusDoc[] = [
  {
    id: 'law_1',
    type: 'law',
    title: 'Норма действующая',
    citation: 'ГК РФ ст. 1',
    url: 'https://example.ru/1',
    tags: ['договор'],
    text: 'Действующая норма о договоре поставки и исполнении обязательств.',
    status: 'active',
  },
  {
    id: 'law_old',
    type: 'law',
    title: 'Норма утратившая силу',
    citation: 'Устаревший НПА ст. 5',
    url: 'https://example.ru/old',
    tags: ['договор'],
    text: 'Утратившая силу норма о договоре поставки.',
    status: 'repealed',
  },
  {
    id: 'case_1',
    type: 'case',
    title: 'Постановление Пленума ВС РФ № 54',
    citation: 'Постановление Пленума ВС РФ № 54 от 22.11.2016',
    url: 'https://example.ru/case1',
    tags: ['договор'],
    text: 'Правовая позиция суда о договоре поставки и одностороннем отказе.',
    court: 'Верховный Суд РФ',
    date: '2016-11-22',
    status: 'active',
  },
  {
    id: 'case_2',
    type: 'case',
    title: 'Определение Арбитражного суда',
    citation: 'Определение АС Московского округа от 10.01.2020',
    url: 'https://example.ru/case2',
    tags: ['договор'],
    text: 'Определение суда о договоре поставки.',
    court: 'АС Московского округа',
    date: '2020-01-10',
    status: 'active',
  },
];

const retriever = new BM25Retriever(DOCS);
const IDS = (chunks: { id: string }[]) => chunks.map((c) => c.id).sort();

describe('BM25 retriever filters (SRS FR-03)', () => {
  it('returns ranked results without filters', () => {
    const res = retriever.search('договор поставки', 10);
    expect(res.length).toBeGreaterThanOrEqual(3);
  });

  it('filters by document type (case only)', () => {
    const res = retriever.search('договор', 10, 0, { type: 'case' });
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((c) => c.type === 'case')).toBe(true);
  });

  it('filters by court (Верховный Суд РФ)', () => {
    const res = retriever.search('договор', 10, 0, { court: 'верховный' });
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((c) => (c.court ?? '').includes('Верховный'))).toBe(true);
  });

  it('filters by period', () => {
    const res = retriever.search('договор', 10, 0, { dateFrom: '2019-01-01', dateTo: '2021-01-01' });
    expect(IDS(res)).toEqual(['case_2']);
    const before = retriever.search('договор', 10, 0, { dateTo: '2017-01-01' });
    expect(IDS(before)).toEqual(['case_1']);
  });

  it('excludes repealed norms by default and includes them on request', () => {
    const res = retriever.search('договор', 10, 0, { type: 'law' });
    expect(res.some((c) => c.id === 'law_old')).toBe(false);
    const withRepealed = retriever.search('договор', 10, 0, { type: 'law', includeRepealed: true });
    expect(withRepealed.some((c) => c.id === 'law_old')).toBe(true);
  });

  it('exposes court/date/status on retrieved chunks', () => {
    const res = retriever.search('договор', 10, 0, { type: 'case' });
    for (const c of res) {
      expect(c.court).toBeTruthy();
      expect(c.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.status).toBe('active');
    }
  });
});
