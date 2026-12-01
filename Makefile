.PHONY: setup fmt lint test build check db-up db-down migrate migrate-test

setup:
	npm install

fmt:
	npm run format

lint:
	npm run lint

test:
	npm run test

build:
	npm run build

check:
	npm run check

db-up:
	docker compose up -d --wait

db-down:
	docker compose down

migrate:
	npm run migrate

migrate-test:
	npm run migrate:test