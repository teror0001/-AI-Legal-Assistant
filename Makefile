# =============================================================================
# -AI Legal Assistant — утилиты разработки
# =============================================================================
.PHONY: up down build logs shell db-init seed test typecheck lint clean dev-local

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
	docker compose exec backend sh

# Инициализация схемы БД (создаёт таблицы в SQLite-файле).
db-init:
	cd backend && npm run db:init

# Демо-данные (создаёт demo-пользователя и шаблоны).
seed:
	cd backend && npm run seed

test:
	cd backend && npm test

typecheck:
	cd backend && npm run typecheck

lint:
	cd backend && npm run typecheck
	cd frontend && npm run lint

clean:
	docker compose down -v
	rm -rf backend/node_modules frontend/node_modules backend/dist

# Утилиты для локальной разработки (без Docker; БД — встроенный SQLite)
install-backend:
	cd backend && npm install

install-frontend:
	cd frontend && npm install

dev-backend:
	cd backend && npm run dev

dev-frontend:
	cd frontend && npm run dev

# Модель для локального запуска — читается из backend/.env (LLM_MODEL).
OLLAMA_MODEL := $(shell grep -E '^LLM_MODEL=' backend/.env 2>/dev/null | cut -d= -f2 | tr -d '[:space:]')

# Ollama слушает строго на loopback — как и LLM_BASE_URL в backend/.env.
# Явная фиксация защищает от "протухшего" OLLAMA_HOST в системном окружении
# (bind: The requested address is not valid in its context).
OLLAMA_HOST := 127.0.0.1:11434

# Полный локальный запуск с локальной моделью (Ollama):
# поднимает ollama serve при необходимости, качает модель из backend/.env
# при отсутствии, наполняет демо-данными и запускает бэкенд (8000)
# и фронтенд (5173) в одном терминале. Остановка — Ctrl+C.
dev-local:
	@which ollama > /dev/null 2>&1 || { echo "Ollama is not installed: https://ollama.com"; exit 1; }
	@test -n "$(OLLAMA_MODEL)" || { echo "LLM_MODEL not found in backend/.env"; exit 1; }
	@if ! OLLAMA_HOST=$(OLLAMA_HOST) ollama list > /dev/null 2>&1; then \
		echo "Starting ollama serve in background (log: /tmp/ollama-serve.log)..."; \
		OLLAMA_HOST=$(OLLAMA_HOST) ollama serve > /tmp/ollama-serve.log 2>&1 & \
		for i in $$(seq 1 30); do OLLAMA_HOST=$(OLLAMA_HOST) ollama list > /dev/null 2>&1 && break; sleep 1; done; \
	fi
	@OLLAMA_HOST=$(OLLAMA_HOST) ollama list > /dev/null 2>&1 || { echo "Ollama did not start — see /tmp/ollama-serve.log"; exit 1; }
	@OLLAMA_HOST=$(OLLAMA_HOST) ollama list | grep -q "$(OLLAMA_MODEL)" || { echo "Pulling model $(OLLAMA_MODEL)..."; OLLAMA_HOST=$(OLLAMA_HOST) ollama pull $(OLLAMA_MODEL); }
	cd backend && npm run seed
	cd backend && npm run dev & \
	cd frontend && npm run dev & \
	wait

