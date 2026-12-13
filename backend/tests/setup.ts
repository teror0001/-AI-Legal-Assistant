/**
 * Vitest global setup: point the app at an ephemeral SQLite database file and
 * remove any stale copy so every run starts from a clean schema.
 */
import fs from 'node:fs';
import path from 'node:path';

const testDb = path.resolve(process.cwd(), 'test.db');
process.env.DATABASE_PATH = testDb;

// Tests must be hermetic: never call external LLM APIs (paid / rate-limited).
process.env.LLM_PROVIDER = 'stub';

for (const suffix of ['', '-journal', '-wal', '-shm']) {
  try {
    fs.unlinkSync(testDb + suffix);
  } catch {
    // ignore missing file
  }
}
