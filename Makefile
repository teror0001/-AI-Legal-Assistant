# =============================================================================
# -AI Legal Assistant — утилиты разработки
# =============================================================================
.PHONY: up down build logs shell migrate seed test lint clean

up:
	docker compose up -d

down:
	docker compose down

build:
	docker compose build --no-cache

logs:
	docker compose logs -f

logs-backend:
	docker compose logs -f backend

shell-backend:
	docker compose exec backend bash

migrate:
	docker compose exec backend alembic upgrade head

seed:
	docker compose exec backend python -m scripts.seed_demo_data

test:
	cd backend && pytest -v --cov=app --cov-report=term-missing

lint:
	cd backend && ruff check . && black --check .
	cd frontend && npm run lint

clean:
	docker compose down -v
	rm -rf backend/node_modules frontend/node_modules

# Утилиты для локальной разработки без Docker (требуется PostgreSQL + Qdrant локально)
install-backend:
	cd backend && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt

install-frontend:
	cd frontend && npm install
