/**
 * LLM abstraction — OpenAI-compatible chat completions provider only.
 *
 * All LLM requests are routed through the configured API endpoint.
 * No offline fallback is used.
 */
import { settings } from '../config.js';
import { getLlmApiKey } from './appSettings.js';
import type { RetrievedChunk } from './rag.js';

export interface LLMProvider {
  name: string;
  complete(systemPrompt: string, userPrompt: string): Promise<string>;
}

/** Render retrieved chunks into a compact context block for the prompt. */
export function buildContextBlock(chunks: RetrievedChunk[], maxChunks = 5): string {
  const lines: string[] = [];
  chunks.slice(0, maxChunks).forEach((chunk, i) => {
    lines.push(`[${i + 1}] ${chunk.citation} — ${chunk.title}\n${chunk.snippet || chunk.text}`);
  });
  return lines.join('\n\n');
}

/** Render the human-facing list of verifiable sources. */
export function citationsBlock(chunks: RetrievedChunk[], maxChunks = 5): string {
  return chunks
    .slice(0, maxChunks)
    .map((chunk) => `${chunk.citation} — ${chunk.title} (${chunk.url})`)
    .join('\n');
}

/** OpenAI-compatible chat-completions provider. */
export class HttpProvider implements LLMProvider {
  name = 'http';
  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private timeout: number;

  constructor(opts: { apiKey: string; model: string; baseUrl: string; timeout?: number }) {
    this.apiKey = opts.apiKey;
    this.model = opts.model;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.timeout = opts.timeout ?? 30000;
  }

  async complete(systemPrompt: string, userPrompt: string): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    try {
      const resp = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.2,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`LLM HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        choices: { message: { content: string } }[];
      };
      return (data.choices?.[0]?.message?.content ?? '').trim();
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Deterministic offline provider: composes an answer from the retrieved
 * chunks without any external call. Used when LLM_PROVIDER=stub (tests,
 * demos) or as an automatic fallback when no API key is configured.
 */
export class StubProvider implements LLMProvider {
  name = 'stub';
  private chunks: RetrievedChunk[];

  constructor(chunks: RetrievedChunk[] = []) {
    this.chunks = chunks;
  }

  async complete(_systemPrompt: string, _userPrompt: string): Promise<string> {
    const lines = this.chunks.slice(0, 5).map((c, i) => {
      const snippet = (c.snippet || c.text || '').replace(/\s+/g, ' ').trim();
      return `${i + 1}. ${c.citation}: ${snippet.slice(0, 300)}`;
    });
    if (lines.length === 0) {
      return 'По заданному вопросу в правовой базе релевантные источники не найдены.';
    }
    return (
      'Краткий ответ на основе найденных положений правовой базы РФ:\n' +
      lines.join('\n')
    );
  }
}

/**
 * Return the configured provider.
 * - LLM_PROVIDER=http  — OpenAI-compatible API only; throws if no key.
 * - LLM_PROVIDER=stub  — offline deterministic provider.
 * - LLM_PROVIDER=auto  — http when a key is set, otherwise stub.
 */
export function getLLMProvider(chunks: RetrievedChunk[] = []): LLMProvider {
  const mode = settings.llmProvider;
  if (mode === 'stub') return new StubProvider(chunks);
  const apiKey = getLlmApiKey();
  if (mode === 'http' || apiKey) {
    if (!apiKey) {
      throw new Error('LLM_API_KEY is required. Configure it in Settings → Model (admin) or in .env.');
    }
    return new HttpProvider({
      apiKey,
      model: settings.llmModel,
      baseUrl: settings.llmBaseUrl,
      timeout: settings.llmTimeoutMs,
    });
  }
  return new StubProvider(chunks);
}

/**
 * Выполнить LLM-генерацию с отказоустойчивостью (SRS 2.6 / 6.2 req. 3):
 * при недоступности внешнего API ответ собирается детерминированно из
 * найденных источников, а пользователь видит работоспособный результат.
 * Возвращает текст и флаг degraded (true — работал fallback).
 */
export async function completeWithFallback(
  chunks: RetrievedChunk[],
  systemPrompt: string,
  userPrompt: string,
): Promise<{ text: string; degraded: boolean; provider: string }> {
  const mode = settings.llmProvider;
  if (mode === 'stub') {
    const stub = new StubProvider(chunks);
    return { text: await stub.complete(systemPrompt, userPrompt), degraded: false, provider: stub.name };
  }
  try {
    const provider = getLLMProvider(chunks);
    const text = await provider.complete(systemPrompt, userPrompt);
    return { text, degraded: false, provider: provider.name };
  } catch (err) {
    if (mode === 'http') throw err; // явный http-режим: ошибка видна вызывающему
    const stub = new StubProvider(chunks);
    const text =
      (await stub.complete(systemPrompt, userPrompt)) +
      '\n\n(Внешняя модель временно недоступна — ответ собран офлайн из найденных источников. Повторите запрос позже для полного ответа.)';
    return { text, degraded: true, provider: 'stub(fallback)' };
  }
}
