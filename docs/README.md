# AI Legal Assistant — документация

Добро пожаловать в документацию MVP сервиса правового ассистента.

## Содержание

- **[architecture.md](architecture.md)** — архитектура системы, слои, поток данных, стек.
- **[api.md](api.md)** — описание HTTP API: аутентификация, ассистент (RAG), документы, загрузка и анализ рисков.
- **[development.md](development.md)** — локальный запуск, тесты, миграции, сиды.

## Быстрый старт (backend)

```bash
cd backend
python -m venv .venv && . .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 1) схема БД + демо-пользователь
python -m scripts.seed --demo

# 2) проверка правового корпуса и ретривера
python -m scripts.ingest_corpus

# 3) тесты
python -m pytest tests -q

# 4) запуск сервера
uvicorn app.main:app --reload
```

Документация OpenAPI доступна по адресу `http://127.0.0.1:8000/docs` после запуска.

## Основные возможности MVP

| Модуль | Endpoint | Описание |
|--------|----------|----------|
| Аутентификация | `POST /auth/register`, `POST /auth/login` | JWT (access + refresh) |
| Правовой ассистент | `POST /assistant/ask` | Ответ на вопрос с цитированием (RAG + LLM) |
| Генерация документов | `POST /documents/generate` | Генерация договора/тендерной заявки по данным |
| Экспорт | `POST /documents/{id}/export` | Выгрузка сохранённого документа в DOCX/PDF |
| Анализ рисков | `POST /upload/{id}/analyze` | Загрузка договора и отчёт по рискам |
| История | `GET /history` | Прошлые обращения пользователя |
