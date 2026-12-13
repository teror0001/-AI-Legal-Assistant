/**
 * Express application factory.
 *
 * Assembles middleware, CORS and all routers. Exported separately from the
 * server entrypoint so tests can build the app without binding a port.
 */
import express from 'express';
import cors from 'cors';
import { settings, createUploadDir } from './config.js';
import { initDb } from './db.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { assistantRouter } from './routes/assistant.js';
import { documentsRouter } from './routes/documents.js';
import { historyRouter } from './routes/history.js';
import { chatsRouter } from './routes/chats.js';
import { templatesRouter } from './routes/templates.js';
import { uploadRouter } from './routes/upload.js';
import { subscriptionRouter } from './routes/subscription.js';
import { analysisRouter } from './routes/analysis.js';
import { feedbackRouter } from './routes/feedback.js';
import { adminRouter } from './routes/admin.js';

export function createApp(): express.Express {
  const app = express();

  app.use(cors({ origin: settings.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '2mb' }));

  // Ensure the schema and upload dir exist.
  initDb();
  createUploadDir();

  app.use('/public', publicRouter);
  app.use('/auth', authRouter);
  app.use('/assistant', assistantRouter);
  app.use('/documents', documentsRouter);
  app.use('/history', historyRouter);
  app.use('/chats', chatsRouter);
  app.use('/templates', templatesRouter);
  app.use('/upload', uploadRouter);
  app.use('/subscription', subscriptionRouter);
  app.use('/analysis', analysisRouter);
  app.use('/feedback', feedbackRouter);
  app.use('/admin', adminRouter);

  app.get('/', (_req, res) => {
    res.json({
      name: 'AI Legal Assistant (MVP)',
      status: 'running',
      docs: '/docs',
      env: settings.backendEnv,
    });
  });

  // Central error handler (returns JSON `{ detail: … }`).
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err.name === 'MulterError') {
        res.status(400).json({ detail: err.message });
        return;
      }
      res.status(500).json({ detail: err.message || 'Internal Server Error' });
    },
  );

  return app;
}
