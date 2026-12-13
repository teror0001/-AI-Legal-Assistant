/**
 * Database layer using Node's built-in `node:sqlite`.
 *
 * The schema is created idempotently via `initDb()` (CREATE TABLE IF NOT EXISTS).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { settings } from './config.js';

// Load the built-in (experimental) node:sqlite at runtime so bundlers/test
// runners do not try to statically resolve it (Vite does not know this builtin).
type SqliteModule = typeof import('node:sqlite');
const nodeRequire = createRequire(import.meta.url) as {
  (id: string): SqliteModule;
};
const { DatabaseSync } = nodeRequire('node:sqlite');
type DatabaseSync = InstanceType<SqliteModule['DatabaseSync']>;

let db: DatabaseSync | null = null;

/** Open (or return) the singleton database connection. */
export function getDb(): DatabaseSync {
  if (db) return db;
  const dir = path.dirname(settings.databasePath);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  db = new DatabaseSync(settings.databasePath);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

/** Close and forget the current connection (used by tests). */
export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

/** Add a column to an existing table if it is not present yet. */
function ensureColumn(
  database: DatabaseSync,
  table: string,
  column: string,
  definition: string,
): void {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** Create all tables if they do not exist (equivalent to create_all). */
export function initDb(database: DatabaseSync = getDb()): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name     TEXT,
      company_name  TEXT,
      avatar_url    TEXT,
      is_active     INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);

    CREATE TABLE IF NOT EXISTS auth_tokens (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_auth_tokens_user ON auth_tokens (user_id);
    CREATE INDEX IF NOT EXISTS ix_auth_tokens_hash ON auth_tokens (token_hash);
    CREATE INDEX IF NOT EXISTS ix_auth_tokens_expires ON auth_tokens (expires_at);

    CREATE TABLE IF NOT EXISTS templates (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      document_type TEXT NOT NULL,
      content       TEXT NOT NULL,
      language      TEXT NOT NULL DEFAULT 'ru',
      is_public     INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_templates_owner ON templates (owner_id);

    CREATE TABLE IF NOT EXISTS saved_documents (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title         TEXT NOT NULL,
      document_type TEXT NOT NULL,
      content       TEXT NOT NULL,
      template_id   INTEGER REFERENCES templates(id),
      status        TEXT NOT NULL DEFAULT 'draft',
      format        TEXT NOT NULL DEFAULT 'docx',
      file_path     TEXT,
      file_size     INTEGER,
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_saved_documents_owner_type ON saved_documents (owner_id, document_type);
    CREATE INDEX IF NOT EXISTS ix_saved_documents_owner ON saved_documents (owner_id);

    CREATE TABLE IF NOT EXISTS request_history (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      module           TEXT NOT NULL,
      request_payload  TEXT NOT NULL,
      response_preview TEXT,
      status           TEXT NOT NULL DEFAULT 'success',
      error_message    TEXT,
      created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_request_history_user_created ON request_history (user_id, created_at);

    CREATE TABLE IF NOT EXISTS feedback (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_type  TEXT NOT NULL,
      item_id    TEXT NOT NULL,
      rating     INTEGER,
      comment    TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_feedback_user ON feedback (user_id);

    CREATE TABLE IF NOT EXISTS uploaded_contracts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      file_name  TEXT NOT NULL,
      file_path  TEXT NOT NULL,
      mime_type  TEXT NOT NULL DEFAULT 'text/plain',
      file_size  INTEGER,
      status     TEXT NOT NULL DEFAULT 'pending',
      summary    TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_uploaded_contracts_owner ON uploaded_contracts (owner_id);

    CREATE TABLE IF NOT EXISTS legal_checks (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      upload_id       INTEGER NOT NULL UNIQUE REFERENCES uploaded_contracts(id) ON DELETE CASCADE,
      risk_level      TEXT NOT NULL DEFAULT 'low',
      sections        TEXT NOT NULL DEFAULT '[]',
      recommendations TEXT,
      check_type      TEXT NOT NULL DEFAULT 'basic',
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_legal_checks_upload ON legal_checks (upload_id);

    CREATE TABLE IF NOT EXISTS email_codes (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose    TEXT NOT NULL,               -- 'verify_email' | 'reset_password'
      code_hash  TEXT NOT NULL,
      code_plain TEXT,               -- dev-only mirror (never set in production)
      expires_at TEXT NOT NULL,
      used_at    TEXT,
      attempts   INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_email_codes_user ON email_codes (user_id, purpose, created_at);

    CREATE TABLE IF NOT EXISTS subscriptions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan        TEXT NOT NULL DEFAULT 'individual',   -- 'individual' | 'team'
      status      TEXT NOT NULL DEFAULT 'trial',      -- 'trial' | 'active' | 'expired' | 'cancelled'
      started_at  TEXT NOT NULL,
      ends_at     TEXT NOT NULL,
      search_limit INTEGER NOT NULL DEFAULT 100,
      check_limit  INTEGER NOT NULL DEFAULT 20,
      used_search  INTEGER NOT NULL DEFAULT 0,
      used_checks  INTEGER NOT NULL DEFAULT 0,
      auto_renew   INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_subscriptions_user ON subscriptions (user_id, ends_at);

    CREATE TABLE IF NOT EXISTS audit_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action     TEXT NOT NULL,
      entity     TEXT,
      entity_id  TEXT,
      meta       TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_audit_log_user ON audit_log (user_id, created_at);
    CREATE INDEX IF NOT EXISTS ix_audit_log_action ON audit_log (action, created_at);

    CREATE TABLE IF NOT EXISTS deleted_history (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER NOT NULL,
      original_id   INTEGER NOT NULL,
      module        TEXT NOT NULL,
      payload       TEXT NOT NULL,
      preview       TEXT,
      deleted_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      purge_after   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_deleted_history_user ON deleted_history (user_id, deleted_at);

    CREATE TABLE IF NOT EXISTS chats (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title      TEXT NOT NULL DEFAULT 'Новый чат',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_chats_user_updated ON chats (user_id, updated_at);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id    INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      role       TEXT NOT NULL,              -- 'user' | 'assistant'
      text       TEXT NOT NULL,
      result     TEXT,                       -- JSON AskResponse для ответа ассистента
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX IF NOT EXISTS ix_chat_messages_chat ON chat_messages (chat_id, id);

    CREATE TABLE IF NOT EXISTS app_settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
  `);

  // Lightweight migrations for pre-existing databases.
  ensureColumn(database, 'users', 'email_verified', "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(database, 'users', 'is_admin', "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(database, 'request_history', 'duration_ms', 'INTEGER');
  ensureColumn(database, 'subscriptions', 'end_notice_sent', 'INTEGER NOT NULL DEFAULT 0');
}
