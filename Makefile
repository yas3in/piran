.PHONY: dev train test

USER ?= yas3in_official

dev:
	./scripts/dev.sh

train:
	./scripts/train_ml.sh $(USER)

test:
	cd backend && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
	cd frontend && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build
	cd ml && .venv/bin/pytest -v tests
