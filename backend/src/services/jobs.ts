/**
 * In-process asynchronous job queue (SRS 2.6: обработка запросов к ИИ-модели
 * выполняется асинхронно — сервер ставит задачу в очередь и возвращает
 * результат по готовности).
 *
 * Jobs are held in memory (MVP scope): fast, zero dependencies; a server
 * restart drops pending jobs, which is acceptable for analysis drafts.
 * Swap the store for Redis/DB when multi-instance deployment is needed.
 */
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface Job<T = unknown> {
  id: string;
  type: string;
  status: JobStatus;
  /** 0..100, для индикатора прогресса в интерфейсе. */
  progress: number;
  result: T | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

type Handler<T> = (job: Job<T>, update: (progress: number) => void) => Promise<T>;

const jobs = new Map<string, Job>();

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Enqueue a job; the handler runs in the background. */
export function enqueueJob<T>(type: string, handler: Handler<T>): Job<T> {
  const job: Job<T> = {
    id: makeId(),
    type,
    status: 'queued',
    progress: 0,
    result: null,
    error: null,
    created_at: nowIso(),
    finished_at: null,
  };
  jobs.set(job.id, job as Job);

  const update = (progress: number) => {
    const j = jobs.get(job.id) as Job<T> | undefined;
    if (j && j.status === 'running') j.progress = Math.max(0, Math.min(100, progress));
  };

  setImmediate(async () => {
    const j = jobs.get(job.id) as Job<T> | undefined;
    if (!j) return;
    j.status = 'running';
    j.progress = 5;
    try {
      j.result = await handler(j, update);
      j.status = 'succeeded';
      j.progress = 100;
    } catch (err) {
      j.status = 'failed';
      j.error = (err as Error).message;
    } finally {
      j.finished_at = nowIso();
    }
  });

  return job;
}

/** Fetch a job by id (owner check happens in the route layer). */
export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

/** Test helper: clear all jobs. */
export function clearJobs(): void {
  jobs.clear();
}
