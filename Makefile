# Convenience targets for those who have make; the scripts/ folder works without it.
.PHONY: install test run serve docker docker-base docker-down clean

install:
	pip install -e ".[engines]"

test:
	python -m pytest -q

run:
	windcone run --model persistence --days 1

serve:
	windcone serve

docker-base:
	docker build -f Dockerfile.base -t windcone-base:local .

docker: docker-base
	docker compose up -d --build

docker-down:
	docker compose down

clean:
	rm -rf data runs .pytest_cache src/*.egg-info