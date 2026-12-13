/**
 * Настройки приложения, меняемые в runtime (хранятся в БД, таблица app_settings).
 *
 * Сейчас единственный параметр — ключ LLM (LLM_API_KEY): задаётся
 * администратором в интерфейсе (Настройки → Модель) вместо хранения
 * в .env / коде. Значение из БД имеет приоритет над переменной окружения.
 */
import { getDb } from '../db.js';
import { settings } from '../config.js';
import { audit } from './auth.js';

const LLM_KEY = 'llm_api_key';

function readValue(key: string): string | null {
  const row = getDb()
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

/** Текущий эффективный ключ LLM: из БД (приоритет) или из окружения. */
export function getLlmApiKey(): string {
  return readValue(LLM_KEY) ?? settings.llmApiKey;
}

/** Показать ключ безопасно: первые 6 и последние 4 символа. */
export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 10) return '••••••';
  return `${key.slice(0, 6)}…${key.slice(-4)}`;
}

/** Состояние ключа для интерфейса администратора. */
export function llmKeyStatus(): { configured: boolean; masked: string; source: 'db' | 'env' | 'none' } {
  const fromDb = readValue(LLM_KEY);
  if (fromDb) return { configured: true, masked: maskApiKey(fromDb), source: 'db' };
  if (settings.llmApiKey) {
    return { configured: true, masked: maskApiKey(settings.llmApiKey), source: 'env' };
  }
  return { configured: false, masked: '', source: 'none' };
}

/** Сохранить (или при пустой строке — удалить) ключ LLM. */
export function setLlmApiKey(apiKey: string, adminUserId: number): void {
  const db = getDb();
  const trimmed = apiKey.trim();
  if (!trimmed) {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(LLM_KEY);
  } else {
    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(LLM_KEY, trimmed, new Date().toISOString());
  }
  audit(adminUserId, 'admin.llm_key_update', 'app_settings', LLM_KEY, {
    set: Boolean(trimmed),
  });
}
