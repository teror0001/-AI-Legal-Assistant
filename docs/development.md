# Разработка

## Требования

- Python 3.12
- (опционально) Docker + Docker Compose для PostgreSQL/Qdrant

## Локальный запуск

```bash
cd backend
python -m venv .venv
. .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # при необходимости поправьте значения
```

### Переменные окружения (`.env`)

| Переменная | По умолчанию | Назначение |
|------------|--------------|------------|
| `DATABASE_URL_OVERRIDE` | — | Полный URL БД. Удобно для SQLite: `sqlite+aiosqlite:///./dev.db` |
| `POSTGRES_*` | см. `config.py` | Части URL PostgreSQL (если нет override) |
| `BACKEND_CORS_ORIGINS` | `http://localhost:5173,…` | Список CORS через запятую |
| `JWT_SECRET_KEY` | `change-me…` | **Обязательно** сменить в проде |
| `LLM_PROVIDER` | `yandex` | `yandex` \| `gigachat` \| `openai` |
| `LLM_API_KEY` | `''` | Ключ провайдера (пусто → офлайн-режим) |

> `backend_cors_origins` задаётся **строкой** (через запятую) — pydantic-settings
> иначе пытается парсить её как JSON. Разбор в `cors_origins` (config.py).

## Инициализация БД

```bash
python -m scripts.seed --demo       # схема + демо-пользователь (demo@example.com / demo-password)
python -m scripts.seed_demo_data    # дополнительные демо-шаблоны и документы
python -m scripts.ingest_corpus     # проверка корпуса и ретривера
```

## Миграции (Alembic)

```bash
alembic upgrade head                # применить миграции
alembic revision --autogenerate -m "add column"   # создать новую
alembic downgrade -1                # откат на одну
alembic current                    # текущая ревизия
```

## Тесты

```bash
python -m pytest tests -q           # быстрый прогон
python -m pytest tests -v           # подробно
```

Тесты используют SQLite in-memory и переопределяют `get_db`, поэтому
PostgreSQL для их запуска не нужен.

## Сервер

```bash
uvicorn app.main:app --reload
# OpenAPI: http://127.0.0.1:8000/docs
```

## Проверка целостности

После крупных изменений:

```bash
python -X utf8 -m pytest tests -q
python -X utf8 -m scripts.ingest_corpus
alembic upgrade head
```

## Docker

```bash
docker compose up --build           # backend + frontend + postgres + qdrant
```
