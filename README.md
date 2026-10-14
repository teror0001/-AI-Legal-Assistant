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
- **Backend:** FastAPI (Python 3.12) + SQLAlchemy 2 + Alembic.
- **База данных:** PostgreSQL 16. **Векторная БД:** Qdrant.
- **Аутентификация:** JWT (access/refresh) + bcrypt.
- **Развёртывание:** Docker Compose.

## Быстрый старт

### 1. Клонирование и настройка

```bash
git clone <repo>
cd -AI-Legal-Assistant
cp .env.example .env   # отредактируйте токены LLM
```

### 2. Инфраструктура

```bash
docker compose up -d
```

### 3. Миграции и демо-данные

```bash
docker compose exec backend alembic upgrade head
docker compose exec backend python -m scripts.seed
```

### 4. Запуск API и фронтенда

```bash
# в отдельном окне
docker compose up frontend

# или локально (база и векторная БД уже запущены)
cd backend
source .venv/bin/activate
uvicorn app.main:app --reload --port 8000

cd ../frontend
npm run dev
```

> **Локальная разработка без PostgreSQL:** задайте
> `DATABASE_URL_OVERRIDE=sqlite+aiosqlite:///./dev.db` в `backend/.env`,
> затем `python -m app.init_db` (или `alembic upgrade head`) и
> `python -m scripts.seed`.

### 5. Проверка

- API: http://localhost:8000/docs (Swagger UI)
- Фронтенд: http://localhost:5173

## Архитектура

```
frontend/            React + MUI (Vite)
backend/             FastAPI: auth, users, search, docs, check, templates
db/                  PostgreSQL (users, history, templates, uploads)
vector/              Qdrant (правовые фрагменты, эмбеддинги)
scripts/             seed (демо-данные); backend/scripts в коде
```

## Автотесты

```bash
cd backend
pytest -v --cov=app --cov-report=term-missing
```

## Структура

- `docker-compose.yml` — инфраструктура (backend, postgres, qdrant, frontend).
- `backend/` — вся логика серверной части.
- `frontend/` — клиентская часть.
- `docs/` — архитектурные решения, спецификация.
- `scripts/` — скрипты инициализации, экспорта данных.
- `docker/` — Dockerfile'ы сервисов.

## Лицензия

MVP-прототип. Для коммерческой эксплуатации необходима работа LLM-агентов и
защита данных по 152-ФЗ.
