/**
 * Authentication middleware.
 *
 * Reads `Authorization: Bearer <access token>`, validates it, loads the user and
 * attaches it to `req.user`. Throws 401 on any failure.
 */
import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db.js';
import { decodeToken } from '../core/security.js';
import type { UserRow } from '../types.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

/** Express middleware requiring a valid access token. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ detail: 'Токен авторизации не передан' });
    return;
  }
  const token = header.split(' ', 2)[1];
  const payload = decodeToken(token);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ detail: 'Неверный access-токен' });
    return;
  }
  const userId = Number(payload.sub);
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user || user.is_active !== 1) {
    res.status(401).json({ detail: 'Аккаунт не найден. Войдите заново.' });
    return;
  }
  req.user = user;
  next();
}
