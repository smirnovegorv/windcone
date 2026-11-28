.PHONY: install test run serve docker docker-down clean

install:
	pip install -e ".[engines]"

test:
	python -m pytest -q

run:
	windcone run --model persistence --days 1

serve:
	windcone serve

docker:
	docker compose up -d --build

docker-down:
	docker compose down

clean:
	rm -rf data runs .pytest_cache src/*.egg-info
