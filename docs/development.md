# Разработка

## Требования

- Node.js >= 22.5 и npm
- (опционально) Docker + Docker Compose

## Локальный запуск

```bash
cd backend
npm install
cp ../.env.example .env      # при необходимости поправьте значения
```

### Переменные окружения (`.env`)

Полный список переменных читает `backend/src/config.ts` (через dotenv).
Ключи чувствительны к регистру — используйте верхний регистр (`BACKEND_HOST`).

| Переменная | По умолчанию | Назначение |
|------------|--------------|------------|
| `BACKEND_HOST` / `BACKEND_PORT` | `127.0.0.1` / `8000` | Адрес и порт сервера |
| `DATABASE_PATH` | `./data/app.db` | Путь к файлу SQLite-БД |
| `CORPUS_PATH` | `./data/legal_corpus.json` | Путь к правовому корпусу для RAG |
| `BACKEND_CORS_ORIGINS` | `http://localhost:5173,…` | Список CORS через запятую |
| `JWT_SECRET_KEY` | `change-me…` | **Обязательно** сменить в проде |
| `LLM_PROVIDER` | `online` | Только `online` — подключение к API |
| `LLM_API_KEY` | `''` | **Обязательно**: ключ API от Routeway |
| `LLM_BASE_URL` | `https://api.routeway.ai/v1` | Базовый URL API (оставьте без изменений) |
| `LLM_MODEL` | `deepseek-v4-flash` | Модель для генерации (например, `deepseek-v4-flash`, `claude-opus-4-5`) |
| `LLM_MAX_TOKENS` | `2048` | Максимальное количество токенов |
| `RAG_ENABLED` / `RAG_TOP_K` | `true` / `5` | BM25-поиск по корпусу |

## Инициализация БД

```bash
npm run db:init     # схема SQLite (backend/data/app.db)
npm run seed        # демо-пользователь (demo@example.com / demo-password)
```

Схема создаётся скриптом `db:init` (та же логика выполняется автоматически
при первом запуске сервера). Отдельная система миграций в MVP не используется —
при изменении схемы обновите `backend/src/db/init.ts`.

## Тесты

```bash
npm test            # vitest run (быстрый прогон)
npm run test:watch  # режим наблюдения
```

Тесты используют отдельный файл БД (`test.db`) и не требуют Docker.

## Проверка типов и сборка

```bash
npm run typecheck   # tsc --noEmit
npm run build       # компиляция в dist/
```

## Сервер

```bash
npm run dev         # tsx watch (горячий перезапуск)
# API: http://127.0.0.1:8000
```

## Проверка целостности

После крупных изменений:

```bash
npm run typecheck && npm test
```

## Docker

```bash
docker compose up --build           # backend + frontend
```
