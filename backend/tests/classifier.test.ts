/**
 * Тесты классификатора вопросов (meta / legal / adjacent / offtopic).
 *
 * Запуск из каталога `backend`:
 *     npm test
 *
 * LLM_PROVIDER=stub (tests/setup.ts), поэтому RAG-ответы собираются
 * детерминированно из встроенного корпуса, а классификатор подменяется
 * фиктивной функцией — либо проверяется его fail-open поведение.
 */
import { describe, expect, it } from 'vitest';
import { QAService, llmClassifier, type ChatTurn, type QuestionKind } from '../src/services/qa.js';
import { AskRequestSchema } from '../src/types.js';

function serviceReturning(kind: QuestionKind, spy?: (q: string, h: ChatTurn[]) => void) {
  return new QAService(undefined, async (q, h) => {
    spy?.(q, h);
    return kind;
  });
}

describe('question classification (meta / offtopic)', () => {
  it('answers greetings and about-questions from a canned template without RAG', async () => {
    const qa = serviceReturning('meta');
    const res = await qa.answer('Привет, что ты умеешь?');
    expect(res.kind).toBe('meta');
    expect(res.provider).toBe('template');
    expect(res.answer).toContain('юридическ');
    expect(res.sources).toEqual([]);
    expect(res.citations).toEqual([]);
  });

  it('politely refuses off-topic questions with a bridge, without fabricating sources', async () => {
    const qa = serviceReturning('offtopic');
    const res = await qa.answer('Как приготовить борщ?');
    expect(res.kind).toBe('offtopic');
    expect(res.provider).toBe('classifier');
    expect(res.answer).toContain('юридическ');
    expect(res.sources).toEqual([]);
    expect(res.citations).toEqual([]);
  });

  it('keeps RAG answers for adjacent questions, focused on the legal aspect', async () => {
    const qa = serviceReturning('adjacent');
    const res = await qa.answer('Можно ли в одностороннем порядке расторгнуть договор, если соседи мешают жить?');
    expect(res.kind).toBe('adjacent');
    // RAG pipeline still runs and attaches verifiable citations.
    expect(res.sources.length).toBeGreaterThanOrEqual(2);
    expect(res.citations.length).toBeGreaterThanOrEqual(2);
  });

  it('fails open to legal when the classifier itself throws', async () => {
    const qa = new QAService(undefined, async () => {
      throw new Error('LLM unavailable');
    });
    const res = await qa.answer('Что такое неустойка?');
    expect(res.kind).toBe('legal');
  });

  it('short-circuits obvious greetings without an LLM call (works offline)', async () => {
    expect(await llmClassifier('Привет!', [])).toBe('meta');
    expect(await llmClassifier('Кто ты?', [])).toBe('meta');
  });

  it('fails open to legal when the LLM response is not parseable (stub mode)', async () => {
    expect(await llmClassifier('Какие риски в договоре?', [])).toBe('legal');
  });

  it('passes dialog history to the classifier for context', async () => {
    let seen: ChatTurn[] = [];
    const qa = serviceReturning('legal', (_q, h) => {
      seen = h;
    });
    const history: ChatTurn[] = [
      { role: 'user', content: 'Можно ли расторгнуть договор аренды?' },
      { role: 'assistant', content: 'Да, по основаниям ст. 687 ГК РФ…' },
    ];
    await qa.answer('А во сколько это обойдётся?', 5, undefined, history);
    expect(seen).toEqual(history);
  });
});

describe('ask request schema (history field)', () => {
  it('accepts a short dialog history', () => {
    const parsed = AskRequestSchema.safeParse({
      question: 'А во сколько это обойдётся?',
      history: [{ role: 'user', content: 'Можно ли расторгнуть договор?' }],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects malformed history entries', () => {
    const badRole = AskRequestSchema.safeParse({
      question: 'Привет',
      history: [{ role: 'admin', content: 'x' }],
    });
    expect(badRole.success).toBe(false);

    const tooLong = AskRequestSchema.safeParse({
      question: 'Привет',
      history: [{ role: 'user', content: 'x'.repeat(2001) }],
    });
    expect(tooLong.success).toBe(false);
  });
});
