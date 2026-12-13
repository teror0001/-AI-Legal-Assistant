# -AI-Legal-Assistant

Веб-приложение «ИИ-ассистент для юриста» — MVP интеллектуального помощника для
юристов малых и средних компаний и самозанятых специалистов по российскому
праву.

## Возможности MVP

1. **Поиск судебной практики и нормативных актов** (RAG по предзагруженному корпусу).
2. **Генерация типовых документов** (договор поставки, претензия, правовое
   заключение) с редактированием, сохранением и экспортом DOCX/PDF.
3. **Проверка договоров на риски** — автоматический анализ и отчёт с ссылками на нормы.
4. **Личный кабинет** — история запросов, сохранённые шаблоны, профиль.
5. **Сохранность ответов** — каждый ответ сопровождает минимум 2 проверяемые
   ссылки на первоисточники (нормативный акт, судебное дело).

## Стек

- **Frontend:** React 18 + TypeScript + MUI 5 (Vite).
- **Backend:** Express 4 (TypeScript) + встроенный `node:sqlite`.
- **База данных:** SQLite (файловая БД в `backend/data/`).
- **Поиск:** лексический BM25 по встроенному корпусу правовых норм (без внешних
  векторных БД).
- **Аутентификация:** JWT (access/refresh) + bcryptjs.
- **Развёртывание:** Docker Compose.

## Быстрый старт

### 1. Клонирование и установка

```bash
git clone <repo>
cd -AI-Legal-Assistant
cp .env.example .env          # при необходимости отредактируйте токены LLM
npm --prefix backend install
npm --prefix frontend install
```

### 2. Запуск одной командой

```bash
npm run dev
```

Поднимет **бэкенд** (http://127.0.0.1:8000) и **фронтенд**
(http://localhost:5173) одновременно; Ctrl+C останавливает оба сервиса.

Полезные команды из корня: `npm run dev:backend`, `npm run dev:frontend`,
`npm run build`, `npm test`, `npm run typecheck`, `npm run db:init`,
`npm run seed` (демо-пользователь demo@example.com / demo12345).

> **Без npm-скриптов:** запускайте сервисы в двух терминалах —
> `npm run dev` в `backend/` и в `frontend/`. Бэкенд использует встроенный
> SQLite — `backend/data/app.db` создаётся автоматически при первом запуске.

### Docker Compose

Развёртывание готовой системы (бэкенд + фронтенд + том с SQLite) одной командой:

```bash
docker compose up --build
```

- Фронтенд (nginx, раздача SPA + проксирование API): http://localhost:8080
- Бэкенд: http://localhost:8000
- Данные (SQLite, загрузки, бэкапы) — в томе `ala-data` (`/data` в контейнере).

Без ключа LLM приложение работает в отказоустойчивом режиме (ответы собираются
из корпуса). Для подключения модели задайте `LLM_API_KEY` (и при необходимости
`LLM_BASE_URL`, `LLM_MODEL`, `LLM_PROVIDER`) в `environment` сервиса backend в
`docker-compose.yml`.

### 3. Проверка

- API: http://localhost:8000/docs (Swagger UI)
- Фронтенд: http://localhost:5173

## Архитектура

```
frontend/            React + MUI (Vite)
backend/             Express (TypeScript): auth, users, search, docs, check, templates
backend/data/        SQLite (app.db) и правовой корпус (legal_corpus.json)
backend/scripts/     seed (демо-данные)
```

## Автотесты

```bash
cd backend
npm test          # vitest run
npm run typecheck # проверка типов
```

## Структура

- `docker-compose.yml` — инфраструктура (backend, frontend, volumes).
- `backend/` — TypeScript-сервер (Express, node:sqlite, встроенный корпус).
- `backend/data/` — SQLite-БД и правовой корпус (legal_corpus.json).
- `backend/uploads/` — загруженные контракты и экспортированные документы.
- `backend/scripts/` — демо-данные (seed).
- `frontend/` — клиентская часть.
- `frontend/nginx.conf` — раздача SPA и проксирование API в контейнере.
- `docs/` — архитектурные решения, спецификация, план и ТЗ.

## Лицензия

MVP-прототип. Для коммерческой эксплуатации необходима работа LLM-агентов и
защита данных по 152-ФЗ.
