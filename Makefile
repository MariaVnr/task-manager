.PHONY: setup fmt lint test coverage mutation build check db-up db-down migrate migrate-test seed-load load load-smoke profile db-analyze

LABEL ?= baseline
RUNS ?= 5
VUS ?= 20
WARMUP ?= 15
DURATION ?= 60
THINK ?= 1
PROFILE ?= 0

setup:
	npm install

fmt:
	npm run format

lint:
	npm run lint

test: db-up migrate-test
	npm run test

coverage: db-up migrate-test
	npm run coverage

mutation:
	npm run mutation

build:
	npm run build

check: db-up migrate-test
	npm run check

db-up:
	docker compose up -d --wait

db-down:
	docker compose down

migrate:
	npm run migrate

migrate-test:
	npm run migrate:test

seed-load: db-up
	node --env-file-if-exists=.env scripts/seed-load.js

load: db-up
	npm run build:lib
	node --env-file-if-exists=.env scripts/load.js --label=$(LABEL) --runs=$(RUNS) --vus=$(VUS) --warmup=$(WARMUP) --duration=$(DURATION) --think=$(THINK) --profile=$(PROFILE)

load-smoke:
	$(MAKE) load LABEL=smoke RUNS=1 WARMUP=5 DURATION=15

profile:
	$(MAKE) load LABEL=profile RUNS=1 VUS=100 THINK=0 WARMUP=15 DURATION=30 PROFILE=1

db-analyze: db-up
	npm run build:lib
	node --env-file-if-exists=.env scripts/db-analysis.js