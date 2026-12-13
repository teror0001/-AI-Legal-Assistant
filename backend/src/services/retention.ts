/**
 * Утилизация данных по срокам хранения (SRS 4.3, 6.5).
 *
 *  - Загруженные договоры (uploaded_contracts) — конфиденциальны и
 *    автоматически удаляются через 30 дней после загрузки: запись и файл
 *    на диске удаляются вместе.
 *  - Корзина истории (deleted_history) хранит удалённые записи 30 дней.
 *
 * Запуск: старт сервера + ежесуточный планировщик.
 */
import fs from 'node:fs';
import { getUploadPath } from '../config.js';
import { getDb } from '../db.js';

export const CONTRACT_RETENTION_DAYS = 30;
export const HISTORY_BIN_DAYS = 30;

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

/** Удалить просроченные договоры и их файлы. Возвращает число удалённых. */
export function purgeExpiredContracts(retentionDays = CONTRACT_RETENTION_DAYS): number {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, file_path FROM uploaded_contracts WHERE created_at < ?')
    .all(daysAgoIso(retentionDays)) as { id: number; file_path: string }[];
  for (const row of rows) {
    try {
      const abs = getUploadPath(row.file_path);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      // файл уже недоступен — запись всё равно удаляем
    }
    db.prepare('DELETE FROM uploaded_contracts WHERE id = ?').run(row.id);
  }
  return rows.length;
}

/** Очистить корзину истории после 30 дней хранения. */
export function purgeHistoryBin(binDays = HISTORY_BIN_DAYS): number {
  const db = getDb();
  const info = db
    .prepare('DELETE FROM deleted_history WHERE purge_after < ?')
    .run(new Date().toISOString());
  return Number(info.changes);
}

/** Запустить ежесуточную утилизацию. Возвращает handle для тестов. */
export function startRetentionScheduler(intervalHours = 24): ReturnType<typeof setInterval> {
  const timer = setInterval(() => {
    try {
      const contracts = purgeExpiredContracts();
      const bin = purgeHistoryBin();
      if (contracts > 0 || bin > 0) {
        // eslint-disable-next-line no-console
        console.log(`[retention] удалено договоров: ${contracts}, записей корзины: ${bin}`);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[retention] ошибка:', (err as Error).message);
    }
  }, intervalHours * 60 * 60 * 1000);
  timer.unref();
  return timer;
}
