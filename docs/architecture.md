# Архитектура

## Обзор

Сервис построен по слоистой архитектуре на FastAPI + SQLAlchemy 2 (async):

```
HTTP  →  api/routes  →  services  →  core / data
            │              │
         dependencies   models (ORM)
            │
        database (async engine + session)
```

## Слои

### `app/api` — транспортный слой
- `routes/` — FastAPI-роутеры (`auth`, `assistant`, `documents`, `templates`,
  `history`, `upload`, `public`). Тонкие: валидация схем, вызов сервисов,
  маппинг ошибок в `HTTPException`.
- `dependencies.py` — общие зависимости (`get_current_user` и т.п.).

### `app/services` — бизнес-логика
- `auth_service.py` — регистрация/вход, выпуск и валидация JWT.
- `qa_service.py` — сборка ответа: RAG-ретривер → LLM → цитирование.
- `rag.py` — лексический (BM25) ретривер по правовому корпусу.
- `llm.py` — абстракция LLM-провайдеров с офлайн-провайдером по умолчанию.
- `docgen.py` — генератор документов (договоры, тендерные заявки).
- `exporter.py` — экспорт в DOCX (`python-docx`) и PDF (`reportlab`).
- `risk.py` — движок правил для анализа рисков договора.

### `app/core` — утилиты ядра
- `security.py` — bcrypt + python-jose.
- `text.py` — нормализация/токенизация текста (для BM25).
- `extract.py` — извлечение текста из загруженных файлов (txt/docx/pdf).

### `app/data` — данные
- `legal_corpus.py` — встроенный правовой корпус (23 нормы) с цитированием.

### `app/models` + `app/schemas`
- `models/` — SQLAlchemy-модели (`User`, `SavedDocument`, `Template`,
  `RequestHistory`, `UploadedContract`, `LegalCheck`, …).
- `schemas/` — Pydantic-схемы (Create/Public) для валидации и сериализации.

### `app/database.py`
Асинхронный движок, `async_session`, `Base`, `init_db`, работа с каталогом
загрузок.

## Поток данных: вопрос → ответ с цитированием

```
POST /assistant/ask
  → qa_service.answer(question)
      → rag.retrieve(question, top_k)      # BM25 по корпусу
      → llm.generate(prompt, sources)      # офлайн/провайдер
      → сборка citations + sources
  → запись в request_history (module='search')
  → AskResponse { answer, citations, sources, grounded }
```

## Поток данных: загрузка договора → отчёт по рискам

```
POST /upload (multipart)      # байты сохраняются на диск + запись в БД
POST /upload/{id}/analyze
  → extract.text(path)         # txt / docx / pdf → текст
  → risk.analyze_text(text)    # правила → findings + score
  → LegalCheck (отчёт) сохраняется
  → RiskReportPublic
```

## Хранение

- **БД**: PostgreSQL в проде (asyncpg), SQLite (aiosqlite) для локальной
  разработки и тестов.
- **Файлы**: загруженные договора и экспортированные документы — в
  `settings.upload_dir`.
- **Миграции**: Alembic (`alembic/versions/`).

## Стек

FastAPI · SQLAlchemy 2 (async) · Pydantic v2 · Alembic · python-jose ·
bcrypt/passlib · python-docx · reportlab · pypdf · pytest + pytest-asyncio.
