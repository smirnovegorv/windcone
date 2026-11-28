# windcone

Self-hosted global weather forecasts on your own GPU.

Windcone downloads an open AI weather model, fetches the latest initial conditions,
runs a global forecast and serves it as a small web page with a map.

## Quick start

```bash
cp .env.example .env        # optional
docker compose up -d
open http://localhost:8080
```

## Without Docker

```bash
pip install -e ".[engines]"
windcone models                       # list available engines
windcone run --model persistence --days 1
windcone serve                        # API on :8000
```

## What it is not

Windcone does not replace official forecasts. It is an experiment: a global
AI forecast running on a consumer GPU.

## License

MIT for this project. Model weights are distributed by their authors under
their own terms - see `NOTICE.md`.
