# Architecture

Windcone is a thin service on top of [Earth2Studio](https://github.com/NVIDIA/earth2studio).
Models, coordinates, initial conditions and IO come from Earth2Studio; everything
else — jobs, cache, storage, API, UI — is ours.

## Layers

```
web (nginx)                    static page, /api proxied to app
  │
app (FastAPI, GPU)             api.py: jobs, models, runs, point
  │
runner.run_forecast(spec)      ← the only boundary of the system
  ├── models.py                registry: model_id → Earth2Studio class
  ├── ic.py                    initial conditions (+ cache)
  └── store.py                 runs/<id>/{forecast.nc, meta.json}, retention
```

`run_forecast` is the whole system. Today it is called in-process from the API;
tomorrow the same signature can live behind HTTP in a separate container without
touching anything else.

## Engines

An engine is a model supported by Earth2Studio. Adding one is one line in
`models.REGISTRY`:

```python
"pangu-24h": ModelSpec("pangu-24h", "Pangu24", step_hours=24, max_days=10, ...)
```

If the family needs extra dependencies, build the image with
`--build-arg EXTRAS=onnx` instead of `aurora`. No plugin protocol, no manifests.

## Artifact contract

Every run writes `runs/<run_id>/forecast.nc` with dimensions `time, lat, lon`
(and `level` when applicable) plus `meta.json`:

```json
{"run_id": "...", "job": {...}, "steps": 4, "step_hours": 6,
 "variables": ["msl", "t2m", "u10m", "v10m"], "created_at": "..."}
```

The web layer knows only this contract.

## Data

Initial conditions are fetched once per cycle and cached by `(source, cycle)`.
The engine never downloads data itself: it receives a prepared field, so cache,
retries and source choice stay in one place.

Sources: `ifs` (ECMWF open data through Earth2Studio, no API key), `gfs`, and
`synthetic` (zeros, used by tests). The IFS fetch is written to
`<cache>/ifs/<init>.nc` so a second run on the same cycle starts immediately.

Sea-ice concentration (`sic`) is absent from ECMWF open data. Windcone fills it
with zeros and records the substitution in `meta.json`.

## What we deliberately do not do

- own model wrappers (Earth2Studio already unifies them);
- own data fetchers (Earth2Studio has keyless IFS/GFS sources);
- a plugin protocol before the second engine exists;
- PhysicsNeMo-Serve (Redis + S3 + Rust for a single-user home server).
