/**
 * Initialize the database schema.
 *
 * Run with: `npm run db:init` (tsx src/db/init.ts)
 */
import { getDb, initDb } from '../db.js';

const db = getDb();
initDb(db);
console.log('Database initialized at', process.env.DATABASE_PATH ?? 'dev.db');
