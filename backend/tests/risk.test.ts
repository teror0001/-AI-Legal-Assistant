/**
 * Тесты анализа рисков договора: rule-based ядро и LLM-усиление.
 *
 * LLM_PROVIDER=stub (tests/setup.ts), поэтому analyzeTextSmart обязан
 * деградировать детерминированно до правилного отчёта, не падая.
 */
import { describe, expect, it } from 'vitest';
import { analyzeText, analyzeTextSmart } from '../src/services/risk.js';

const CONTRACT =
  'Договор подряда. Исполнитель вправе в одностороннем порядке изменить ' +
  'условия договора. Оплата — 100% предоплата. Стороны освобождаются от ' +
  'ответственности за любые нарушения.';

describe('contract risk analysis', () => {
  it('rule-based analyzer finds high/medium risks with excerpts', () => {
    const report = analyzeText(CONTRACT);
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('unilateral_change');
    expect(codes).toContain('payment_prepay');
    expect(codes).toContain('no_liability');
    for (const f of report.findings) {
      expect(f.excerpt.length).toBeGreaterThan(0);
      expect(f.recommendation.length).toBeGreaterThan(0);
    }
    expect(report.score).toBeLessThan(100);
  });

  it('smart analyzer degrades to the rule-based report without an LLM', async () => {
    const base = analyzeText(CONTRACT);
    const smart = await analyzeTextSmart(CONTRACT);
    expect(smart.score).toBe(base.score);
    expect(smart.summary).toBe(base.summary);
    expect(smart.findings.map((f) => f.code)).toEqual(base.findings.map((f) => f.code));
  });

  it('smart analyzer handles empty text', async () => {
    const smart = await analyzeTextSmart('');
    expect(smart.findings).toEqual([]);
    expect(smart.score).toBe(100);
  });
});
