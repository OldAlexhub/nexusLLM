"""Explicit Windows lab entry point. Never calls production inference endpoints."""

import argparse, re
import json, os, subprocess as sp, time
from pathlib import Path
from matrix import (
    capacity,
    checks,
    chosen,
    extended,
    holdout,
    languages,
    primary,
    screen,
)
from trials import baseline, directory, exercise, inventory, old, prepare, spec
from build15 import buildroot, compile15, exclusive, here15, src
from safety import (
    GB,
    MB,
    budget,
    freeFloor,
    home,
    ready,
    reserve,
    sha,
    space,
    stage,
    stop,
)
from micro import micro
from capacity import discover
from storage import storage
from reduce15 import archive
from build import build
from stress import stress


def plan(action, a):
    if action == "baseline":
        return baseline()
    if action == "optimize":
        return screen() + [spec("N", "layout")]
    if action == "verify":
        return checks()
    if action == "capacity":
        return capacity() + [spec("C", "budget", batch=b) for b in (1, 4)]
    if action == "profile":
        return [chosen(m, "diagnostic", variant="profile") for m in "EM"]
    if action == "scale":
        return [chosen("M", "budget", cap=k) for k in (512, 1024)]
    if action == "cache-confirm":
        return [
            chosen("M", "cache-confirm", task="confirm", cap=k) for k in (512, 1024)
        ]
    if action == "load":
        return [chosen("M", "probe", n=32)]
    if action == "extended":
        return languages() + extended()
    if action == "benchmark":
        if not (
            a.modes
            or a.budgets
            or a.lengths
            or a.threads != 4
            or a.policy
            or a.depth
            or a.model == "dense"
        ):
            return primary()
        if a.policy or a.depth:
            if a.modes and a.modes != "M" or a.model != "sparse":
                raise ValueError("Use a single sparse M for component overrides")
            return [
                spec(
                    "M",
                    "custom",
                    n=n,
                    cap=k,
                    threads=a.threads,
                    depth=a.depth or 3,
                    policy=a.policy or "pipe",
                    batch=1 if k < 128 else 4 if k < 256 else 32,
                )
                for k in a.budgets or [256]
                for n in a.lengths or [8]
            ]
        return [
            chosen(
                m,
                "custom",
                model=a.model,
                n=n,
                cap=k,
                threads=a.threads,
                batch=1 if k < 128 else 4 if k < 256 else 32,
            )
            for k in a.budgets or ([128] if a.model == "dense" else [256])
            for n in a.lengths or [8]
            for m in a.modes or ("ABDEF" if a.model == "dense" else "CELM")
        ]
    return []


def stage_models(folder, required):
    for model in required:
        key, digest = old.models[model]
        path = home / "models" / key
        if not path.exists():
            source = next((f for f in folder.rglob(key) if f.is_file()), None)
            if not source:
                raise FileNotFoundError(
                    "Supply " + key + " via --models. Downloads are disabled."
                )
            if sha(source) != digest:
                raise ValueError("Unexpected model SHA-256")
            stage(source)
        if sha(path) != digest:
            raise ValueError("Unexpected staged GGUF " + key)


def compile_lab():
    if (
        not (src / "include/llama.h").exists()
        or not Path(".nxllm-dev/build/engine-msvc/bin/llama.dll").exists()
    ):
        raise FileNotFoundError(
            "Prepare pinned b12774 and MSVC x64 base as in docs/NVNM_REPRODUCIBILITY.md"
        )
    space(600 * MB)
    ready(1024 * MB, 150)
    if not (home / "lazy/bin/llama.dll").exists():
        sp.run(
            ["scripts/engine/build-lazy-stream.cmd", src, home / "lazy"],
            check=True,
            env=dict(os.environ, NXLLM_BUILD_JOBS="1"),
        )
    for name in ["calibrate", "infer"]:
        if not (home / (name + ".exe")).exists():
            build(name)
    for name in ["cpu", "worker", "micro", "profile", "stress"]:
        compile15(name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "action",
        choices="inspect build microbench baseline optimize verify capacity benchmark extended report all probe load profile scale cache-confirm".split(),
    )
    parser.add_argument("--models", type=Path, default=Path(".nxllm-dev/models"))
    parser.add_argument(
        "--output",
        default="phase15",
        help="campaign folder under NVNM_ROOT, results separated by host",
    )
    parser.add_argument("--trials", type=int, default=5, choices=range(1, 31))
    parser.add_argument("--threads", type=int, default=4, choices=range(1, 5))
    parser.add_argument("--lengths", type=int, nargs="+")
    parser.add_argument("--budgets", type=int, nargs="+")
    parser.add_argument("--modes")
    parser.add_argument("--model", choices=["dense", "sparse"], default="sparse")
    parser.add_argument("--depth", type=int, choices=range(1, 9))
    parser.add_argument(
        "--policy", choices="pipe lru group transient bounce buffered verify".split()
    )
    parser.add_argument("--wait", type=int, default=160)
    parser.add_argument("--seconds", type=int, default=3600)
    parser.add_argument(
        "--calibration", choices=["both", "memory", "storage"], default="both"
    )
    parser.add_argument("--server", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--resume", action="store_true", help="reuse finished trials, also the default"
    )
    a = parser.parse_args()
    if not re.fullmatch(r"phase15(?:-[A-Za-z0-9_-]{1,48})?", a.output):
        parser.error("Choose phase15 or phase15-<label>")
    if a.action != "benchmark" and (
        a.depth
        or a.policy
        or a.modes
        or a.budgets
        or a.lengths
        or a.threads != 4
        or a.model != "sparse"
    ):
        parser.error(
            "Use benchmark for custom settings. Other actions use frozen definitions."
        )
    if (
        min(a.seconds, a.wait) < 0
        or not a.seconds
        or any(not 64 <= k <= 8192 for k in a.budgets or [])
    ):
        parser.error("Invalid limits")
    out = directory(a.output)
    actions = (
        "baseline optimize verify benchmark capacity scale cache-confirm profile".split()
        if a.action == "all"
        else [a.action]
    )
    jobs = {name: plan(name, a) for name in actions}
    frozen = "benchmark" in jobs and jobs["benchmark"] == primary()
    if frozen:
        jobs["holdout"] = holdout()
        if a.action == "all":
            jobs["sustained"] = [chosen(m, "length", n=32) for m in "CELM"] + [
                chosen("M", "length", n=32, cap=1024)
            ]
    if a.dry_run:
        return print(
            json.dumps(
                dict(
                    host=out.name,
                    action=a.action,
                    jobs=jobs,
                    comparisons=a.trials,
                    calibration=a.calibration,
                    reserveMiB=reserve // MB,
                    storageMiB=budget // MB,
                    diskFloorGiB=freeFloor // GB,
                )
            )
        )
    if a.server and out.name != "SERVER-OAH":
        parser.error("SERVER-OAH required. No substitution.")
    if a.action == "probe":
        if (out / "probe.json").exists() and any(
            x.get("state") == "during"
            for x in json.loads((out / "probe.json").read_bytes()).get("samples", [])
        ):
            print(
                "Existing responsiveness samples preserved. Select a new campaign label to repeat."
            )
            return
        with exclusive():
            ready(320 * MB, a.wait)
        sp.run(
            ["node", "scripts/test-postgres.mjs", "--script", here15 / "probe.mjs"],
            env=dict(os.environ, NV15_PROBE=str(out), NV15_OUTPUT=a.output),
            check=True,
        )
        with exclusive():
            archive(out)
        return
    with exclusive():
        if a.action == "report":
            return archive(out)
        if stop.exists():
            raise RuntimeError("STOP is set. Inspect the lab before restarting.")
        if a.action == "inspect":
            info = inventory()
            out.mkdir(parents=True, exist_ok=True)
            print(
                info["host"],
                info["cpu"]["Name"],
                info["disk"],
                info["load"],
                info["isa"],
            )
            print(discover(a.models.resolve(), out, info))
            return
        if a.action == "build" or (
            a.action == "all"
            and not all(
                f.exists()
                for f in [
                    home / "calibrate.exe",
                    home / "infer.exe",
                    buildroot / "worker.exe",
                    buildroot / "micro.exe",
                    home / "lazy/bin/llama.dll",
                ]
            )
        ):
            platform_info = inventory()
            if platform_info["bus"] != "NVMe" or platform_info["media"] != "SSD":
                raise RuntimeError("Select a local NVMe SSD")
            compile_lab()
        if a.action == "build":
            return
        if not (home / "calibrate.exe").exists():
            raise FileNotFoundError("Run npm run nvnm15:build first")
        if "profile" in jobs and not (buildroot / "profile.exe").exists():
            ready(900 * MB, a.wait)
            compile15("profile")
        info = prepare(out)
        if a.server and not (
            "i5-12500" in info["cpu"]["Name"]
            and "OptiPlex 3000" in info["machine"]["Model"]
            and "Dell" in info["machine"]["Manufacturer"]
        ):
            raise ValueError("Unexpected server hardware")
        if a.action in ("capacity", "all"):
            print(discover(a.models.resolve(), out, info))
        stage_models(
            a.models.resolve(), {j["model"] for items in jobs.values() for j in items}
        )
        deadline = time.monotonic() + a.seconds

        def left():
            return max(0, deadline - time.monotonic())

        if a.action in ["microbench", "all"]:
            if a.calibration != "storage":
                micro(out, info, a.trials, a.wait, left())
            if a.calibration != "memory" and left():
                for q in [4, 2]:
                    storage(out, info, a.trials, a.wait, q, deadline)
        if "verify" in jobs and left():
            stress(out, info, a.wait)
        for name, rows in jobs.items():
            if not rows or not left() or stop.exists():
                break
            if (
                name in ("optimize", "verify", "capacity", "scale", "profile")
                and not (out / "ref-sparse-hello-8-4-512-32.json").exists()
            ):
                exercise(out, info, [spec("C", "anchor")], wait=a.wait, seconds=left())
            # First capture a known baseline before randomizing a novel signature.
            if name in ("holdout", "sustained", "capacity", "extended") or (
                name == "benchmark"
                and frozen
                and not (out / "ref-sparse-hello-8-4-512-32.json").exists()
            ):
                controls = [j for j in rows if j["mode"] == "C"]
                if controls:
                    exercise(
                        out, info, controls, wait=a.wait, seconds=left(), timeout=900
                    )
            exercise(
                out,
                info,
                rows,
                a.trials
                if name in ("benchmark", "holdout", "scale", "cache-confirm")
                else 1,
                a.wait,
                left(),
                timeout=min(900, max(160, max(j["n"] for j in rows))),
                seed={"holdout": 1527, "scale": 1567, "cache-confirm": 1589}.get(
                    name, 1507
                ),
            )
        archive(out)
        if a.action == "all" and left() and not stop.exists():
            print(
                "Run nvnm15:probe separately for the optional disposable PostgreSQL workload."
            )
        if a.action == "load" and not any(
            json.loads(f.read_bytes())["config"]["group"] == "probe"
            for f in out.glob("trial-*.json")
        ):
            raise RuntimeError("No completed probe. Inspect failures and retry.")


if __name__ == "__main__":
    main()
