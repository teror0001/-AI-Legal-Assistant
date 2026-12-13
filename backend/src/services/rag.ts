/**
 * RAG retriever over the bundled legal corpus (offline, BM25).
 *
 * Dependency-free BM25 so legal search works without a running vector DB — an
 * explicit MVP requirement. Every chunk carries citation metadata so answers can
 * be grounded in at least 2 verifiable sources.
 */
import fs from 'node:fs';
import { bestSnippet, normalize, tokenize } from '../core/text.js';
import { corpusPath } from '../config.js';

export interface CorpusDoc {
  id: string;
  type: string;
  title: string;
  citation: string;
  url: string;
  tags: string[];
  text: string;
  /** Суд (для судебной практики), например «Верховный Суд РФ». */
  court?: string | null;
  /** Дата документа, YYYY-MM-DD. */
  date?: string | null;
  /** Актуальность: 'active' (по умолчанию) или 'repealed' (утратившая силу). */
  status?: 'active' | 'repealed' | null;
}

/** Фильтры выдачи (SRS FR-03: период, суд, вид документа). */
export interface SearchFilters {
  court?: string;
  type?: 'law' | 'case';
  dateFrom?: string;
  dateTo?: string;
  /** По умолчанию утратившие силу нормы исключаются из выдачи. */
  includeRepealed?: boolean;
}

export interface CorpusBundle {
  meta: Record<string, unknown>;
  documents: CorpusDoc[];
}

export interface RetrievedChunk {
  id: string;
  type: string;
  title: string;
  citation: string;
  url: string;
  text: string;
  tags: string[];
  score: number;
  snippet: string;
  court?: string | null;
  date?: string | null;
  status?: 'active' | 'repealed';
}

/** Проверка документа на соответствие фильтрам выдачи. */
function matchesFilters(doc: CorpusDoc, filters?: SearchFilters): boolean {
  if (!filters) return true;
  if (!filters.includeRepealed && doc.status === 'repealed') return false;
  if (filters.type && doc.type !== filters.type) return false;
  if (filters.court) {
    const court = (doc.court ?? '').toLowerCase();
    if (!court.includes(filters.court.toLowerCase())) return false;
  }
  if (filters.dateFrom && (!doc.date || doc.date < filters.dateFrom)) return false;
  if (filters.dateTo && (!doc.date || doc.date > filters.dateTo)) return false;
  return true;
}

/** Load the bundled corpus JSON from disk. */
export function loadCorpus(path: string = corpusPath()): CorpusBundle {
  const raw = fs.readFileSync(path, 'utf-8');
  return JSON.parse(raw) as CorpusBundle;
}

/**
 * Okapi BM25 retriever built once at construction time.
 *
 * k1 controls term-frequency saturation, b controls length normalization.
 * Standard defaults (1.5 / 0.75) work well for short legal fragments.
 */
export class BM25Retriever {
  private k1: number;
  private b: number;
  documents: CorpusDoc[];

  private docTokens: string[][];
  private docLens: number[];
  private termFreqs: Map<string, number>[];
  private docFreq: Map<string, number>;
  private numDocs: number;
  private avgLen: number;

  constructor(documents?: CorpusDoc[], k1 = 1.5, b = 0.75) {
    this.k1 = k1;
    this.b = b;
    this.documents = documents ? [...documents] : loadCorpus().documents;

    this.docTokens = [];
    this.docLens = [];
    this.termFreqs = [];
    this.docFreq = new Map();

    for (const doc of this.documents) {
      // Index title, tags and body; tags get a small relevance boost by being
      // repeated (they are curated keywords).
      const tagText = (doc.tags ?? []).join(' ');
      const tokens = tokenize([doc.title ?? '', doc.text ?? '', tagText].join(' '));
      this.docTokens.push(tokens);
      this.docLens.push(tokens.length);
      const freqs = new Map<string, number>();
      for (const tok of tokens) {
        freqs.set(tok, (freqs.get(tok) ?? 0) + 1);
      }
      this.termFreqs.push(freqs);
      for (const term of freqs.keys()) {
        this.docFreq.set(term, (this.docFreq.get(term) ?? 0) + 1);
      }
    }

    this.numDocs = this.documents.length;
    this.avgLen = this.numDocs
      ? this.docLens.reduce((a, c) => a + c, 0) / this.numDocs
      : 0;
  }

  private idf(term: string): number {
    const n = this.docFreq.get(term) ?? 0;
    if (n === 0) return 0;
    // Robertson/Sparck Jones idf, floored to avoid negatives.
    return Math.max(0, Math.log((this.numDocs - n + 0.5) / (n + 0.5) + 1.0));
  }

  private scoreDoc(index: number, queryTokens: string[]): number {
    const freqs = this.termFreqs[index];
    const docLen = this.docLens[index] || 1;
    const denomNorm =
      this.k1 * (1 - this.b + (this.b * docLen) / (this.avgLen || 1));
    let score = 0;
    for (const term of queryTokens) {
      const tf = freqs.get(term) ?? 0;
      if (!tf) continue;
      const idf = this.idf(term);
      score += (idf * (tf * (this.k1 + 1))) / (tf + denomNorm);
    }
    return score;
  }

  search(query: string, topK = 5, minScore = 0, filters?: SearchFilters): RetrievedChunk[] {
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0 || this.numDocs === 0) return [];

    const scored: { score: number; i: number }[] = [];
    for (let i = 0; i < this.numDocs; i++) {
      if (!matchesFilters(this.documents[i], filters)) continue;
      const score = this.scoreDoc(i, queryTokens);
      if (score > minScore) scored.push({ score, i });
    }
    scored.sort((a, b) =>
      b.score - a.score ||
      (this.documents[a.i].id ?? '').localeCompare(this.documents[b.i].id ?? ''),
    );

    const results: RetrievedChunk[] = [];
    for (const { score, i } of scored.slice(0, Math.max(0, topK))) {
      const doc = this.documents[i];
      results.push({
        id: doc.id ?? '',
        type: doc.type ?? 'law',
        title: doc.title ?? '',
        citation: doc.citation ?? '',
        url: doc.url ?? '',
        text: normalize(doc.text ?? ''),
        tags: [...(doc.tags ?? [])],
        score: Math.round(score * 1e4) / 1e4,
        snippet: bestSnippet(doc.text ?? '', queryTokens),
        court: doc.court ?? null,
        date: doc.date ?? null,
        status: doc.status ?? 'active',
      });
    }
    return results;
  }

  searchByIds(ids: string[]): RetrievedChunk[] {
    const byId = new Map(this.documents.map((d) => [d.id, d]));
    const out: RetrievedChunk[] = [];
    for (const id of ids) {
      const doc = byId.get(id);
      if (!doc) continue;
      out.push({
        id: doc.id ?? '',
        type: doc.type ?? 'law',
        title: doc.title ?? '',
        citation: doc.citation ?? '',
        url: doc.url ?? '',
        text: normalize(doc.text ?? ''),
        tags: [...(doc.tags ?? [])],
        score: 0,
        snippet: '',
        court: doc.court ?? null,
        date: doc.date ?? null,
        status: doc.status ?? 'active',
      });
    }
    return out;
  }
}

// Module-level shared instance (lazy singleton) — cheap to build, reused per request.
let retriever: BM25Retriever | null = null;

export function getRetriever(): BM25Retriever {
  if (!retriever) retriever = new BM25Retriever();
  return retriever;
}

/**
 * Rebuild the shared retriever from disk. Called by the periodic corpus
 * refresh scheduler (SRS 6.4: правовая база обновляется не реже раза в сутки).
 */
export function refreshRetriever(): BM25Retriever {
  retriever = new BM25Retriever();
  return retriever;
}
