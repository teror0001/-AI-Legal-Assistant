/**
 * Periodic legal-corpus refresh scheduler.
 *
 * SRS 6.4 (req. 2): правовая база обновляется не реже одного раза в сутки.
 * In MVP the corpus is a bundled JSON file; the scheduler reloads it from
 * disk and rebuilds the BM25 index. When a legal-data provider API is
 * connected, the fetch step replaces the file reload.
 */
import { refreshRetriever } from './rag.js';
import { loadCorpus } from './rag.js';

/** Returns the interval handle so tests can clear it. */
export function startCorpusRefreshScheduler(intervalHours = 24): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    try {
      const bundle = loadCorpus();
      const retriever = refreshRetriever();
      // eslint-disable-next-line no-console
      console.log(
        `[corpus] обновлено: ${retriever.documents.length} документов (v${bundle.meta?.version ?? '?'})`,
      );
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[corpus] ошибка обновления:', (err as Error).message);
    }
  }, intervalHours * 60 * 60 * 1000);
  timer.unref();
  return timer;
}
