# Common tasks. Run `make` or `make help` to list them.

SHELL := /bin/bash
COMPOSE := docker compose
# The dev stack is a separate Compose project with its own containers, volumes
# and database, so it can run alongside `make up` without touching it.
DEV_COMPOSE := $(COMPOSE) -p opensearch-dev -f docker-compose.yml -f docker-compose.dev.yml

# Throwaway Postgres for the database tests.
TEST_PG_NAME := opensearch-test-pg
TEST_PG_PORT := 55432
TEST_DATABASE_URL := postgres://postgres:test@127.0.0.1:$(TEST_PG_PORT)/postgres?sslmode=disable

# Loads .env into a recipe's shell, so secrets never appear in make's output.
LOAD_ENV := set -a; [ -f .env ] && . ./.env; set +a

.DEFAULT_GOAL := help
.PHONY: help setup up down restart build logs ps health \
        test test-db vet fmt check \
        dev dev-up dev-down dev-logs dev-ps dev-reset \
        dev-deps dev-api dev-web web-install web-build \
        db-shell clean

help: ## List the available commands
	@awk 'BEGIN {FS = ":.*##"; printf "Usage: make <target>\n"} \
	  /^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} \
	  /^[a-zA-Z_-]+:.*##/ {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

##@ Run with Docker

setup: ## Create .env and generate missing secrets
	@./scripts/setup-env.sh

up: setup ## Build and start everything (http://localhost:$PORT)
	$(COMPOSE) up -d --build
	@$(LOAD_ENV); echo "Open http://localhost:$${PORT:-8000}"

down: ## Stop everything (data is kept)
	$(COMPOSE) down

restart: ## Rebuild and restart the api and web services
	$(COMPOSE) up -d --build api web

build: ## Build the Docker images
	$(COMPOSE) build

logs: ## Follow the logs (make logs s=api for one service)
	$(COMPOSE) logs -f $(s)

ps: ## Show service status
	$(COMPOSE) ps

health: ## Call /health
	@$(LOAD_ENV); curl -s "http://localhost:$${PORT:-8000}/health"; echo

##@ Develop in Docker (live reload)

dev: setup ## Run UI + API in Docker with live reload (UI on :5173); Ctrl-C stops
	@$(LOAD_ENV); echo "UI: http://localhost:$${DEV_WEB_PORT:-5173}  (the API is proxied through it)"
	$(DEV_COMPOSE) up --build --renew-anon-volumes

dev-up: setup ## Same as dev, but in the background
	$(DEV_COMPOSE) up -d --build --renew-anon-volumes
	@$(LOAD_ENV); echo "UI: http://localhost:$${DEV_WEB_PORT:-5173}  (make dev-logs to follow)"

dev-down: ## Stop the dev stack (its data is kept)
	$(DEV_COMPOSE) down

dev-logs: ## Follow dev logs (make dev-logs s=api for one service)
	$(DEV_COMPOSE) logs -f $(s)

dev-ps: ## Show dev service status
	$(DEV_COMPOSE) ps

dev-reset: ## Stop the dev stack and delete its database and caches
	$(DEV_COMPOSE) down -v --remove-orphans

##@ Develop on the host

test: ## Run the Go tests that need no database
	cd server && go test ./...

test-db: ## Run all Go tests, with a throwaway Postgres
	@docker run -d --rm --name $(TEST_PG_NAME) -e POSTGRES_PASSWORD=test \
	  -p 127.0.0.1:$(TEST_PG_PORT):5432 postgres:17-alpine >/dev/null
	@trap 'docker stop $(TEST_PG_NAME) >/dev/null' EXIT; \
	  until docker exec $(TEST_PG_NAME) pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 0.5; done; \
	  cd server && TEST_DATABASE_URL='$(TEST_DATABASE_URL)' go test -count=1 ./...

vet: ## go vet
	cd server && go vet ./...

fmt: ## Format Go code
	cd server && gofmt -w .

check: vet test web-build ## vet + tests + UI type-check and build

dev-deps: setup ## Start Postgres and SearXNG on localhost for dev-api
	$(DEV_COMPOSE) up -d postgres searxng

dev-api: ## Run the API on the host (:8000), using dev-deps
	@$(LOAD_ENV); cd server && \
	  DATABASE_URL="postgres://opensearch:$${POSTGRES_PASSWORD}@127.0.0.1:$${DEV_POSTGRES_PORT:-5433}/opensearch?sslmode=disable" \
	  SEARXNG_URL="http://127.0.0.1:$${DEV_SEARXNG_PORT:-8888}" BIND=127.0.0.1:8000 TRUST_PROXY=false \
	  go run ./cmd/opensearch

dev-web: web-install ## Run the UI with hot reload (:5173, proxies to dev-api)
	cd web && npm run dev

web-install: ## Install UI dependencies
	cd web && npm install --no-audit --no-fund

web-build: web-install ## Type-check and build the UI
	cd web && npm run build

##@ Maintenance

db-shell: ## Open psql in Postgres (make db-shell dev=1 for the dev stack)
	$(if $(dev),$(DEV_COMPOSE),$(COMPOSE)) exec postgres psql -U opensearch -d opensearch

clean: ## Remove build output: server/bin and web/dist (keeps containers and data)
	rm -rf server/bin web/dist
