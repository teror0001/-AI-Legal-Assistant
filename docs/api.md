# API

Базовый префикс — `/api/v1` (или без префикса в текущей сборке; см. `app/main.py`).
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
