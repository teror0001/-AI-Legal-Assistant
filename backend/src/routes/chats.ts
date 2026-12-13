/**
 * Chat sessions routes.
 *
 * Чаты ассистента: список, создание, переименование, удаление и сообщения.
 * Каждый чат привязан к пользователю; сообщения хранят текст и (для ответов
 * ассистента) JSON результата AskResponse, чтобы диалог можно было полностью
 * восстановить при повторном открытии.
 */
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const chatsRouter = Router();

interface ChatRow {
  id: number;
  user_id: number;
  title: string;
  created_at: string;
  updated_at: string;
}

interface ChatMessageRow {
  id: number;
  chat_id: number;
  role: string;
  text: string;
  result: string | null;
  created_at: string;
}

const ChatCreateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

const ChatRenameSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

const MessageCreateSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1),
  /** JSON-строка AskResponse (только для role='assistant'). */
  result: z.string().nullish(),
});

function toPublicChat(row: ChatRow) {
  return {
    id: row.id,
    title: row.title,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toPublicMessage(row: ChatMessageRow) {
  return {
    id: row.id,
    chat_id: row.chat_id,
    role: row.role,
    text: row.text,
    result: row.result,
    created_at: row.created_at,
  };
}

/** Чат текущего пользователя или null. */
function ownChat(chatId: number, userId: number): ChatRow | undefined {
  return getDb()
    .prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?')
    .get(chatId, userId) as ChatRow | undefined;
}

function touchChat(chatId: number) {
  getDb()
    .prepare("UPDATE chats SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .run(chatId);
}

// GET /chats -> list[Chat] (новые сверху)
chatsRouter.get('', requireAuth, (req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200')
    .all(req.user!.id) as unknown as ChatRow[];
  res.json(rows.map(toPublicChat));
});

// POST /chats {title?} -> Chat (201)
chatsRouter.post('', requireAuth, (req, res) => {
  const parsed = ChatCreateSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const info = db
    .prepare("INSERT INTO chats (user_id, title) VALUES (?, ?)")
    .run(req.user!.id, parsed.data.title ?? 'Новый чат');
  const row = db
    .prepare('SELECT * FROM chats WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as ChatRow;
  res.status(201).json(toPublicChat(row));
});

// PATCH /chats/:id {title} -> Chat (переименование)
chatsRouter.patch('/:id', requireAuth, (req, res) => {
  const parsed = ChatRenameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const chat = ownChat(Number(req.params.id), req.user!.id);
  if (!chat) {
    res.status(404).json({ detail: 'Чат не найден' });
    return;
  }
  getDb().prepare('UPDATE chats SET title = ? WHERE id = ?').run(parsed.data.title, chat.id);
  res.json(toPublicChat({ ...chat, title: parsed.data.title }));
});

// DELETE /chats/:id -> 204
chatsRouter.delete('/:id', requireAuth, (req, res) => {
  const chat = ownChat(Number(req.params.id), req.user!.id);
  if (!chat) {
    res.status(404).json({ detail: 'Чат не найден' });
    return;
  }
  getDb().prepare('DELETE FROM chats WHERE id = ?').run(chat.id);
  res.status(204).send();
});

// GET /chats/:id -> { chat, messages }
chatsRouter.get('/:id', requireAuth, (req, res) => {
  const chat = ownChat(Number(req.params.id), req.user!.id);
  if (!chat) {
    res.status(404).json({ detail: 'Чат не найден' });
    return;
  }
  const messages = getDb()
    .prepare('SELECT * FROM chat_messages WHERE chat_id = ? ORDER BY id ASC')
    .all(chat.id) as unknown as ChatMessageRow[];
  res.json({ chat: toPublicChat(chat), messages: messages.map(toPublicMessage) });
});

// POST /chats/:id/messages {role, text, result?} -> Message (201)
chatsRouter.post('/:id/messages', requireAuth, (req, res) => {
  const parsed = MessageCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ detail: parsed.error.flatten() });
    return;
  }
  const chat = ownChat(Number(req.params.id), req.user!.id);
  if (!chat) {
    res.status(404).json({ detail: 'Чат не найден' });
    return;
  }
  const db = getDb();
  const info = db
    .prepare('INSERT INTO chat_messages (chat_id, role, text, result) VALUES (?, ?, ?, ?)')
    .run(chat.id, parsed.data.role, parsed.data.text, parsed.data.result ?? null);
  touchChat(chat.id);
  const row = db
    .prepare('SELECT * FROM chat_messages WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as ChatMessageRow;
  res.status(201).json(toPublicMessage(row));
});
