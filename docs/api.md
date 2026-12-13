# API

Базовый префикс — `/api/v1` (или без префикса в текущей сборке; см. `src/app.ts`).
Аутентификация — заголовок `Authorization: Bearer <access_token>`.

Общий формат ошибки:

```json
{ "detail": "Описание ошибки" }
```

Коды: `400` — невалидный запрос, `401` — не аутентифицирован,
`404` — не найдено, `422` — ошибка валидации схемы.

---

## Аутентификация

### `POST /auth/register`
Создаёт пользователя и возвращает токены.

Request:
```json
{ "email": "user@example.com", "password": "secret123", "full_name": "Иван" }
```
Response `201`:
```json
{ "access_token": "…", "refresh_token": "…", "token_type": "bearer", "user": { … } }
```

### `POST /auth/login`
Request:
```json
{ "email": "user@example.com", "password": "secret123" }
```
Response `200`: аналогично регистрации. `401` при неверных данных.

### `POST /auth/logout`
Отзывает refresh-токен. Требует заголовок `Authorization`.

### `POST /auth/refresh`
Request: `{ "refresh_token": "…" }` → новая пара токенов.

---

## Правовой ассистент

### `POST /assistant/ask`
Отвечает на правовой вопрос, опираясь на корпус, с не менее чем 2 цитатами
(если релевантные источники найдены). Требует `Authorization`.

Request:
```json
{ "question": "Можно ли расторгнуть договор в одностороннем порядке?", "top_k": 5 }
```
Response `200`:
```json
{
  "question": "…",
  "answer": "…",
  "citations": ["ГК РФ ч.1 ст. 450.1", "Постановление Пленума ВС РФ № 54 …"],
  "sources": [
    { "id": "gk-450-1", "citation": "ГК РФ ч.1 ст. 450.1", "title": "…",
      "url": "", "score": 3.1, "snippet": "…" }
  ],
  "grounded": true,
  "provider": "offline"
}
```

---

## Документы

### `POST /documents/generate`
Генерирует документ по типу и данным. Требует `Authorization`.

Request:
```json
{ "document_type": "contract_issuance",
  "data": { "party_a": "ООО Ромашка", "party_b": "ИП Иванов", "subject": "поставка" } }
```
Response `200`:
```json
{
  "document_type": "contract_issuance",
  "title": "ДОГОВОР ПОСТАВКИ",
  "clauses": [ { "heading": "1. Предмет", "body": "…" } ],
  "plain_text": "…"
}
```

### `POST /documents`
Сохраняет сгенерированный документ. Request: `title`, `document_type`,
`content` (плоский текст). Response `201`: `SavedDocumentPublic`.

### `GET /documents` / `GET /documents/{id}`
Список своих документов / один документ.

### `PATCH /documents/{id}`
Обновление (например, `status`).

### `POST /documents/{id}/export?format=docx|pdf`
Выгружает сохранённый документ. Response: файл (`application/vnd.openxmlformats…`
или `application/pdf`).

---

## Загрузка и анализ рисков

### `POST /upload`
Multipart: поля `title` и `file`. Разрешённые типы: `text/plain`, `application/pdf`,
`application/msword`, `…wordprocessingml.document`. Требует `Authorization`.
Response `201`: `UploadedContractPublic`.

### `POST /upload/{contract_id}/analyze`
Извлекает текст, применяет правила рисков, сохраняет отчёт.
Response `200`:
```json
{
  "upload_id": 1, "check_id": 1, "score": 72, "risk_level": "medium",
  "summary": "…",
  "findings": [
    { "code": "one_sided_penalty", "severity": "high", "title": "…",
      "recommendation": "…", "excerpt": "…" }
  ]
}
```

### `GET /upload` / `GET /upload/{id}` / `GET /upload/check/{check_id}`
Список загрузок / одна загрузка / сохранённый отчёт по рискам.

---

## История и шаблоны

- `GET /history` — прошлые обращения (поиск/генерация/проверки) пользователя.
- `GET /documents/templates` — шаблоны по типу документа.
- `POST /documents/template` — создать шаблон.

## Служебные

- `GET /` — статус сервиса.
- `GET /public/health` — проверка живости.

---

## Аутентификация (Этап 1: FR-01, FR-02)

- `POST /auth/register` — регистрация. Тело: `{ email, password (≥8, буквы+цифры), full_name?, tariff_plan: 'individual'|'team', personal_data_consent: true }`. Создаёт аккаунт (неактивен до подтверждения), 7-дневный триал и код подтверждения.
- `POST /auth/verify-email` — `{ email, code }` → активирует аккаунт (код одноразовый, 15 минут, 5 попыток).
- `POST /auth/resend-verification` — `{ email }` → повторная отправка кода.
- `POST /auth/login` — вход; `403`, пока email не подтверждён.
- `POST /auth/forgot-password` — `{ email }` → код восстановления (ответ всегда 200, без раскрытия аккаунта).
- `POST /auth/reset-password` — `{ email, code, new_password }` → смена пароля и отзыв всех сессий.
- `GET /auth/dev/email-code?email=…&purpose=verify_email|reset_password` — **только dev**: последний активный код.
- `GET /subscription` — статус подписки: `{ active, subscription: { plan, status, ends_at, search_limit, used_search, check_limit, used_checks, … } }`.

## Поиск (Этап 2: FR-03)

`POST /assistant/ask` принимает опциональные фильтры:

```json
{
  "question": "…", "top_k": 5,
  "filters": {
    "type": "law | case",
    "court": "Верховный Суд",
    "date_from": "2016-01-01", "date_to": "2020-12-31",
    "include_repealed": false
  }
}
```

Каждый источник в `sources` содержит `type`, `court`, `date`, `status` (`active`/`repealed`); утратившие силу нормы исключаются по умолчанию. Корпус обновляется планировщиком каждые 24 часа.

## Анализ судебной практики (Этап 3: FR-04)

Асинхронный контракт: задача ставится в очередь, клиент опрашивает статус.

- `POST /analysis/practice` — `{ question, filters? }` → `202 { job_id }`. Фильтр типа принудительно «судебная практика». Расходует лимит поиска.
- `GET /analysis/jobs/{job_id}` — `{ id, status: 'queued'|'running'|'succeeded'|'failed', progress: 0–100, result }`.
  `result`: `{ question, cases: [{ citation, court, date, url, position, circumstances, conclusion, higher_court }…], divergences: [{ topic, positions[], higher_court_position }], conclusion, provider }`.
- `GET /analysis/jobs/{job_id}/export?format=docx|pdf` — выгрузка заключения файлом.

`POST /documents/generate` дополнительно возвращает `outdated_warnings: string[]` —
предупреждения о ссылках на нормы, утратившие силу (FR-05 / SRS 6.4 req. 3).

## Обратная связь и история (Этап 4: FR-07, FR-08)

- `POST /feedback` — `{ item_type, item_id, useful: bool, comment? }` → оценка ответа; повторная оценка того же элемента обновляет прежнюю.
- `GET /feedback/stats` — **только администратор** (флаг `is_admin`): доля положительных оценок, число обращений, среднее время ответа (`duration_ms` в истории).
- `GET /history?module=&date_from=&date_to=` — фильтры по типу операции и периоду.
- `DELETE /history/{id}` — удаление записи; запись переносится в корзину `deleted_history` на 30 дней (SRS 6.5).
- `GET /upload/check/{id}/compare?template_id=N` — сверка договора с шаблоном организации: список отсутствующих положений шаблона (FR-06).
- `GET /upload/check/{id}/export?format=pdf|docx` — выгрузка протокола проверки (FR-06).

Утилизация (SRS 4.3): загруженные договоры и их файлы автоматически удаляются через 30 дней (при старте сервера и ежесуточно).

## Подписка, админка, бэкапы (Этап 5)

### Подписка

- `POST /subscription/activate` — `{ plan: 'individual'|'team', days? }` → активация тарифа.
  **Заглушка платёжного сервиса**: активация происходит без оплаты (пилот/демо);
  в проде заменяется на создание платежа + webhook.
- Уведомление о подписке, истекающей через ≤ 5 дней, отправляется один раз на
  подписку (`end_notice_sent`), при старте сервера и ежесуточно. Транспорт —
  `services/mailer.ts` (MVP: console; интерфейс `Mailer` позволяет подключить SMTP).

### Панель администратора (все маршруты — `requireAdmin`, иначе 403)

- `GET /admin/users` — список пользователей с последней подпиской.
- `POST /admin/users/{id}/subscription` — `{ plan, days? }` ручная выдача/продление
  подписки (админская альтернатива платёжной заглушки).
- `GET /admin/feedback` — оценки пользователей с комментариями (до 500).
- `GET /admin/stats` — статистика качества (`/feedback/stats`) + число пользователей
  и подписки по статусам.
- `GET /admin/audit` — последние 200 записей журнала аудита.

### Резервное копирование БД

- `POST /admin/backup` — создать копию (`backend/backups/backup_*.db`); возвращает
  имя и актуальный список.
- `GET /admin/backups` — список копий (имя, размер, дата).
- `POST /admin/backup/restore` — `{ name }` восстановить базу из копии
  (защита от path traversal: только имя файла). Рекомендуется перезапуск сервера.
- Ежесуточное автокопирование при старте сервера (`startBackupScheduler`),
  хранятся последние 30 копий.

### Отказоустойчивость LLM (Этап 5)

- `LLM_PROVIDER=auto` (по умолчанию): при недоступности внешнего API ответ
  собирается офлайн из найденных источников (`StubProvider`), пользователь видит
  пометку о деградации. `LLM_PROVIDER=http` — строгий режим, ошибки видны.
- Генерация документов (`POST /documents/generate`) требует активной подписки:
  при истёкшей — `402` без расхода лимита.
