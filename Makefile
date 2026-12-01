# Optional shortcuts for those who have make; scripts/ is the real entry point.
.PHONY: install test run serve docker docker-build docker-down clean

install:
	./scripts/setup.sh

test:
	./scripts/check.sh

run:
	windcone run --model persistence --days 1

serve:
	windcone serve

# docker pulls the published images; docker-build builds them from this checkout.
docker:
	./scripts/docker-up.sh

docker-build:
	./scripts/docker-up.sh --build

docker-down:
	docker compose down

clean:
	rm -rf data .pytest_cache src/*.egg-info
