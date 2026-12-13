# -*- coding: utf-8 -*-
"""Fixed README.md — заменяет блоки FastAPI/Postgres/Qdrant на TypeScript/Express/SQLite."""

PATH = r"D:\Work\-AI-Legal-Assistant\README.md"

with open(PATH, "r", encoding="utf-8") as f:
    c = f.read()

replacements = [
    # Быстрый старт: миграции -> инициализация БД
    (
        "### 3. Миграции и демо-данные\n\n```bash\ndocker compose exec backend alembic upgrade head\ndocker compose exec backend python -m scripts.seed\n```",
        "### 3. Инициализация схемы БД\n\n```bash\ndocker compose exec backend npm run db:init\n```",
    ),
    # Локальный запуск
    (
        "# или локально (база и векторная БД уже запущены)\ncd backend\nsource .venv/bin/activate\nuvicorn app.main:app --reload --port 8000",
        "# или локально\ncd backend\nnpm run dev",
    ),
    # Архитектура
    (
        "```text\nfrontend/            React + MUI (Vite)\nbackend/             FastAPI: auth, users, search, docs, check, templates\ndb/                  PostgreSQL (users, history, templates, uploads)\nvector/              Qdrant (правовые фрагменты, эмбеддинги)\nscripts/             seed (демо-данные); backend/scripts в коде\n```",
        "```text\nfrontend/            React + MUI (Vite)\nbackend/             Express (TypeScript): auth, assistant, documents,\n                     templates, history, upload\ndata/                SQLite (app.db) + правовой корпус legal_corpus.json\nuploads/             загруженные договора и экспортированные документы\nscripts/             демо-данные (seed)\ndocker/              Dockerfile'ы сервисов\ndocs/                архитектурные решения, спецификация\n```",
    ),
    # Автотесты
    (
        "```bash\ncd backend\npytest -v --cov=app --cov-report=term-missing\n```",
        "```bash\ncd backend\nnpm test\n```",
    ),
]

for old, new in replacements:
    assert old in c, f"NOT FOUND: {old[:60]}..."
    c = c.replace(old, new, 1)

with open(PATH, "w", encoding="utf-8") as f:
    f.write(c)

print("README_UPDATED_OK")
