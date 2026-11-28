"""Command line interface."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone

from . import store
from .config import Settings
from .models import REGISTRY
from .runner import JobSpec, run_forecast


def _cmd_models(_: argparse.Namespace) -> None:
    for spec in REGISTRY.values():
        print(f"{spec.model_id:<16} шаг {spec.step_hours:>2} ч | до {spec.max_days} сут | "
              f"{spec.description}")


def _cmd_run(args: argparse.Namespace) -> None:
    settings = Settings.from_env()
    settings.ensure_dirs()
    init = (datetime.fromisoformat(args.init).replace(tzinfo=timezone.utc)
            if args.init else datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0))

    def progress(stage: str, fraction: float) -> None:
        print(f"  [{fraction * 100:5.1f}%] {stage}", flush=True)

    artifact = run_forecast(JobSpec(args.model, init, args.days, args.source), settings, progress)
    print(json.dumps({"artifact": str(artifact), "run_id": artifact.parent.name}, indent=2))


def _cmd_serve(args: argparse.Namespace) -> None:
    import uvicorn

    uvicorn.run("windcone.api:app", host=args.host, port=args.port, reload=False)


def _cmd_runs(_: argparse.Namespace) -> None:
    settings = Settings.from_env()
    for meta in store.list_runs(settings):
        print(f"{meta['run_id']:<40} {meta['job']['model_id']:<14} "
              f"{meta['steps']} шагов, {len(meta['variables'])} переменных")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="windcone")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("models", help="list engines").set_defaults(func=_cmd_models)

    run = sub.add_parser("run", help="run one forecast")
    run.add_argument("--model", default="persistence")
    run.add_argument("--days", type=int, default=1)
    run.add_argument("--source", default="synthetic")
    run.add_argument("--init", default=None, help="ISO datetime, UTC")
    run.set_defaults(func=_cmd_run)

    serve = sub.add_parser("serve", help="start the API")
    serve.add_argument("--host", default="0.0.0.0")
    serve.add_argument("--port", type=int, default=8000)
    serve.set_defaults(func=_cmd_serve)

    sub.add_parser("runs", help="list stored runs").set_defaults(func=_cmd_runs)

    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
