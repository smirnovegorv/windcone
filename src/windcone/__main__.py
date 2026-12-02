"""Command line interface."""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone

from . import store
from .config import Settings
from .models import REGISTRY, get_spec
from .runner import JobSpec, day_limit, run_forecast


def _cmd_models(_: argparse.Namespace) -> None:
    settings = Settings.from_env()
    for spec in REGISTRY.values():
        if spec.weights is None:
            state = "без весов"
        else:
            target = settings.weights_dir / spec.weights_dir_name
            state = "веса есть" if target.exists() and any(target.glob("*.ckpt")) else "нужен init"
        print(f"{spec.model_id:<16} шаг {spec.step_hours:>2} ч | до {day_limit(spec, settings):>2} сут | "
              f"{state:<10} | {spec.description}")


def _cmd_init(args: argparse.Namespace) -> None:
    from .weights import init_model

    settings = Settings.from_env()
    settings.ensure_dirs()
    code = init_model(get_spec(args.model), settings, force=args.force,
                      dry_run=args.dry_run, verify_only=args.verify)
    raise SystemExit(code)


def _cmd_run(args: argparse.Namespace) -> None:
    settings = Settings.from_env()
    settings.ensure_dirs()
    try:
        model_spec = get_spec(args.model)
    except KeyError as exc:
        print(exc.args[0], file=sys.stderr)
        raise SystemExit(2) from None

    limit = day_limit(model_spec, settings)
    if args.days > limit:
        print(f"{args.model}: не больше {limit} сут (WINDCONE_MAX_DAYS={settings.max_days})",
              file=sys.stderr)
        raise SystemExit(2)

    init = (datetime.fromisoformat(args.init).replace(tzinfo=timezone.utc)
            if args.init else datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0))

    def progress(stage: str, fraction: float, **extra) -> None:
        if stage == "downloading":
            # One line per ten files; the mirror reports bytes far more often.
            files, total = extra.get("files") or 0, extra.get("files_total") or 0
            if files != total and files % 10:
                return
            print(f"  [{fraction * 100:5.1f}%] скачано {files}/{total} файлов · "
                  f"{extra.get('megabytes', 0):g} МБ", flush=True)
            return
        step, steps = extra.get("step"), extra.get("steps")
        detail = f" шаг {step}/{steps}" if step and steps else ""
        print(f"  [{fraction * 100:5.1f}%] {stage}{detail}", flush=True)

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

    init = sub.add_parser("init", help="download model weights")
    init.add_argument("--model", default="aurora-1.5-6h")
    init.add_argument("--force", action="store_true", help="re-download even if present")
    init.add_argument("--dry-run", action="store_true", help="show the plan, download nothing")
    init.add_argument("--verify", action="store_true", help="only check checksums")
    init.set_defaults(func=_cmd_init)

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
