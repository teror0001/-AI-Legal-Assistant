/**
 * Резервное копирование базы данных (SRS: администрирование и отказоустойчивость).
 *
 * Копия создаётся в каталоге backend/backups, при ежесуточном планировщике
 * хранятся последние `KEEP` копий. Восстановление доступно администратору
 * и защищено от path traversal (принимается только имя файла).
 */
import fs from 'node:fs';
import path from 'node:path';
import { settings } from '../config.js';

const KEEP = 30;

function backupsDir(): string {
  return path.resolve(settings.databasePath, '..', 'backups');
}

function safeName(name: string): string {
  const base = path.basename(name);
  if (!/^[\w.-]+\.db$/.test(base) || base !== name) {
    throw new Error('Недопустимое имя резервной копии');
  }
  return base;
}

/** Создать копию текущей базы данных; вернуть имя файла копии. */
export function createBackup(): string {
  const dir = backupsDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const name = `backup_${stamp}.db`;
  fs.copyFileSync(settings.databasePath, path.join(dir, name));
  return name;
}

/** Список существующих копий (новейшие первыми). */
export function listBackups(): { name: string; size: number; created_at: string }[] {
  const dir = backupsDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((name) => {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      return { name, size: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Удалить лишние копии, оставив последние `keep`. Возвращает число удалённых. */
export function pruneBackups(keep = KEEP): number {
  const all = listBackups();
  const excess = all.slice(keep);
  for (const b of excess) {
    fs.unlinkSync(path.join(backupsDir(), b.name));
  }
  return excess.length;
}

/**
 * Восстановить базу из копии: текущий файл БД заменяется копией.
 * Внимание: для горячего восстановления нужен перезапуск сервера —
 * в MVP операция выполняется администратором вручную в окне обслуживания.
 */
export function restoreBackup(name: string): void {
  const base = safeName(name);
  const src = path.join(backupsDir(), base);
  if (!fs.existsSync(src)) {
    throw new Error(`Резервная копия «${base}» не найдена`);
  }
  fs.copyFileSync(src, settings.databasePath);
}

/** Ежесуточный планировщик: копия при старте + раз в `hours` часов. */
export function startBackupScheduler(hours = 24): void {
  const tick = () => {
    try {
      const name = createBackup();
      const removed = pruneBackups();
      console.log(`[backup] created ${name}${removed ? `, pruned ${removed}` : ''}`);
    } catch (err) {
      console.error('[backup] failed:', err);
    }
  };
  tick();
  setInterval(tick, hours * 60 * 60 * 1000).unref();
}
