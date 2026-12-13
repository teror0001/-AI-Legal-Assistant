/**
 * Server entrypoint.
 *
 * Starts the HTTP server on the configured host/port.
 */
import { createApp } from './app.js';
import { settings } from './config.js';
import { startCorpusRefreshScheduler } from './services/corpusRefresh.js';
import { purgeExpiredContracts, purgeHistoryBin, startRetentionScheduler } from './services/retention.js';
import { notifyExpiringSubscriptions } from './services/subscriptions.js';
import { startBackupScheduler } from './services/backup.js';

const app = createApp();

// SRS 6.4: правовая база обновляется не реже одного раза в сутки.
startCorpusRefreshScheduler(24);

// SRS 4.3/6.5: утилизация данных по срокам хранения (при старте и ежесуточно).
purgeExpiredContracts();
purgeHistoryBin();
startRetentionScheduler(24);

// FR-09: уведомление за 5 дней до окончания подписки (при старте и ежесуточно).
void notifyExpiringSubscriptions()
  .then((n) => n > 0 && console.log(`[subscriptions] sent ${n} expiry notice(s)`))
  .catch((err) => console.error('[subscriptions] expiry notices failed:', err));
setInterval(() => {
  void notifyExpiringSubscriptions()
    .then((n) => n > 0 && console.log(`[subscriptions] sent ${n} expiry notice(s)`))
    .catch((err) => console.error('[subscriptions] expiry notices failed:', err));
}, 24 * 60 * 60 * 1000).unref();

// Резервное копирование БД (при старте и ежесуточно, хранятся 30 копий).
startBackupScheduler(24);

const server = app.listen(settings.backendPort, settings.backendHost, () => {
  console.log(
    `AI Legal Assistant backend listening on http://${settings.backendHost}:${settings.backendPort}`,
  );
  console.log(`Environment: ${settings.backendEnv}`);
});

// Graceful shutdown.
const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
