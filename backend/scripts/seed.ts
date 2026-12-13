/**
 * Демо-данные для локальной разработки.
 *
 * Создаёт демо-пользователя (demo@example.com / demo12345) и несколько шаблонов.
 * Идемпотентно: повторный запуск не дублирует данные.
 *
 * Запуск: `npm run seed` (или `docker compose exec backend npm run seed`).
 */

import { createRequire } from 'node:module';
import { getDb, initDb } from '../src/db.js';
import { hashPassword } from '../src/core/security.js';
import { settings } from '../src/config.js';

const require = createRequire(import.meta.url);

const DEMO_EMAIL = 'demo@example.com';
const DEMO_PASSWORD = 'demo12345';

// --- демо-шаблоны (документы) ---

const DEMO_TEMPLATES = [
  {
    name: 'Договор поставки (базовый)',
    documentType: 'contract_issuance',
    language: 'ru',
    isPublic: 1,
    content:
      'Договор поставки\n\n' +
      '1. Предмет договора. Поставщик обязуется передать Товар, ' +
      'а Покупатель — принять и оплатить его.\n' +
      '2. Срок поставки. Указан в Спецификации (Приложение №1).\n' +
      '3. Цена и порядок расчетов. Оплата производится в течение ' +
      '30 (тридцати) календарных дней с даты поставки.\n',
  },
  {
    name: 'Заявка на участие в закупке (44-ФЗ)',
    documentType: 'tender',
    language: 'ru',
    isPublic: 1,
    content:
      'Заявка на участие в закупке\n\n' +
      '1. Сведения об участнике. Наименование, ИНН, адрес.\n' +
      '2. Соответствие требованиям. Участник подтверждает отсутствие ' +
      'в РНП сведений о нём (ст. 31 44-ФЗ).\n' +
      '3. Обеспечение заявки. Размер и реквизиты для перечисления.\n',
  },
];

// --- пример сохранённого документа ---

const SAMPLE_DOCUMENT = {
  title: 'Договор аренды помещения (пример)',
  documentType: 'legal_agreement',
  content:
    'Договор аренды нежилого помещения\n\n' +
    '1. Предмет. Арендодатель передаёт Во временное влание помещение.\n' +
    '2. Срок аренды — 11 (одиннадцать) месяцев.\n' +
    '3. Арендная плата — согласно Приложению №1; изменяется по ' +
    'соглашению сторон (ст. 614 ГК РФ).\n' +
    '4. Риски случайной гибели имущества несёт собственник ' +
    '(ст. 669 ГК РФ).\n',
  status: 'draft',
  format: 'docx',
};

function getNow(): string {
  return new Date().toISOString();
}

function main(): void {
  const db = getDb();
  initDb(db);

  // --- демо-пользователь ---
  const userResult = db.prepare('SELECT id FROM users WHERE email = ?').all(
    DEMO_EMAIL
  ) as { id: number }[];
  let userId: number | null = userResult.length > 0 ? userResult[0].id : null;

  if (userId === null) {
    const passwordHash = hashPassword(DEMO_PASSWORD);
    db.prepare(
      `INSERT INTO users (email, password_hash, full_name, company_name, is_active, email_verified, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?)`
    ).run(
      DEMO_EMAIL,
      passwordHash,
      'Демо Пользователь',
      'ООО «Пример»',
      getNow()
    );
    const userIdRow = db.prepare('SELECT last_insert_rowid() as id').all() as {
      id: number;
    }[];
    userId = userIdRow.length > 0 ? userIdRow[0].id : null;
    // Подтверждённый демо-аккаунт сразу получает триал-подписку на 7 дней.
    if (userId !== null) {
      db.prepare(
        `INSERT INTO subscriptions
           (user_id, plan, status, started_at, ends_at, search_limit, check_limit, used_search, used_checks, auto_renew, created_at)
         VALUES (?, 'individual', 'trial', ?, ?, 100, 20, 0, 0, 0, ?)`
      ).run(
        userId,
        getNow(),
        new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        getNow()
      );
    }
    console.log(`[seed] создан пользователь ${DEMO_EMAIL} (пароль: ${DEMO_PASSWORD})`);
  } else {
    console.log(`[seed] пользователь ${DEMO_EMAIL} уже существует`);
  }

  if (userId === null) {
    console.error('[seed] не удалось получить id демо-пользователя');
    process.exit(1);
  }

  // --- демо-шаблоны ---
  const insertTemplate = db.prepare(
    `INSERT INTO templates (owner_id, name, document_type, content, language, is_public, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const tpl of DEMO_TEMPLATES) {
    const existing = db.prepare(
      `SELECT id FROM templates WHERE owner_id = ? AND name = ?`
    ).all(userId, tpl.name) as { id: number }[];
    if (existing.length > 0) {
      console.log(`[seed] шаблон «${tpl.name}» уже существует`);
      continue;
    }
    insertTemplate.run(
      userId,
      tpl.name,
      tpl.documentType,
      tpl.content,
      tpl.language,
      tpl.isPublic,
      getNow()
    );
    console.log(`[seed] добавлен шаблон «${tpl.name}»`);
  }

  // --- пример сохранённого документа ---
  const existingDoc = db.prepare(
    `SELECT id FROM saved_documents WHERE owner_id = ? AND title = ?`
  ).all(userId, SAMPLE_DOCUMENT.title) as { id: number }[];
  if (existingDoc.length === 0) {
    db.prepare(
      `INSERT INTO saved_documents (owner_id, title, document_type, content, status, format, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      SAMPLE_DOCUMENT.title,
      SAMPLE_DOCUMENT.documentType,
      SAMPLE_DOCUMENT.content,
      SAMPLE_DOCUMENT.status,
      SAMPLE_DOCUMENT.format,
      getNow()
    );
    console.log(`[seed] добавлен документ «${SAMPLE_DOCUMENT.title}»`);
  } else {
    console.log(`[seed] документ «${SAMPLE_DOCUMENT.title}» уже существует`);
  }

  console.log('[seed] готово.');
}

main();
