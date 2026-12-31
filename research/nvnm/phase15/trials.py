"""Bounded and resumable Phase 1.5 experiments. Runs under the Phase 1 campaign lock."""

import hashlib, json, os, shutil, time
from pathlib import Path
from build15 import buildroot, here15, exclusive
from safety import (
    GB,
    MB as MB,
    budget,
    freeFloor,
    home,
    reserve,
    sha,
    snap,
    stop,
    threshold,
    utc,
    write,
)
import inference as old
from calibrate import inventory, fixture as fixture
from audit import audit
import random

prompts = {
    "document": "A memo says warehouse A is green and opens at six. Warehouse B is red. Which warehouse opens at six?",
    "confirm": "A supplier delivered 120 units and 15 were damaged. What fraction was usable? Explain briefly.",
    "arabic": "اشرح باختصار الفرق بين الذاكرة والتخزين.",
    "egypt": "إزاي أحسب متوسط خمس أرقام؟",
    "python": "Write Python code to filter duplicate strings.",
    "sql": "Write an SQL query to count invoices by month.",
    "analysis": "Sales were 12, 18 and 21. Report the median and range.",
    "dialog": "User: my train is at 8. Assistant: OK. User: If it takes 30 minutes to walk there, when should I leave?",
}
original_text = old.text_for
old.text_for = lambda t: prompts[t] if t in prompts else original_text(t)


def directory(label="phase15"):
    return home / label / os.environ["COMPUTERNAME"]


def prepare(out):
    out.mkdir(parents=True, exist_ok=True)
    info = inventory()
    if info["bus"] != "NVMe" or info["media"] != "SSD":
        raise RuntimeError("Research requires a verified NVMe SSD")
    if info["host"] != out.name:
        raise ValueError("host mismatch")
    if not (info.get("isa") or {}).get("avxVnni") or not info["isa"]["avx2"]:
        raise RuntimeError(
            "Compile the pinned ISA probe first. This private plugin requires AVX2 and AVX-VNNI."
        )
    info["baseline"] = audit()
    info["controls"] = dict(
        reserve=reserve,
        threshold=threshold,
        storage=budget,
        disk=freeFloor,
        compiler="MSVC x64 C++17 /O2 /MD",
        engine="171527522610996f5f0acf12334e185156ca8f44",
        sampling="greedy",
        modelLocation="NVNM_ROOT/models",
    )
    info["source"] = {p.name: sha(p) for p in here15.iterdir() if p.is_file()}
    write(out / "inventory.json", info)
    return info


def runtime(model, variant):
    dest = buildroot / (variant + "-" + model)
    dest.mkdir(exist_ok=True)
    path = (home / "models" / old.models[model][0]).resolve(strict=True)
    if (
        path.parent != home / "models"
        or path.drive != home.drive
        or sha(path) != old.models[model][1]
    ):
        raise ValueError("model drive, path or SHA-256 mismatch")
    origin = (
        home / "lazy/bin"
        if model == "sparse"
        else Path(".nxllm-dev/build/engine-msvc/bin")
    )
    for p in origin.glob("*.dll"):
        if p.name.startswith(("llama.", "llama-common", "ggml")) and not (
            variant in ("slot", "profile") and p.name.startswith("ggml-cpu-")
        ):
            shutil.copyfile(p, dest / p.name)
    if variant in ("slot", "profile"):
        plugin = next((buildroot / "cpu15").rglob("ggml-cpu-alderlake.dll"))
        shutil.copyfile(plugin, dest / plugin.name)
    exe = dest / "experiment.exe"
    shutil.copyfile(
        home / "infer.exe"
        if variant == "original"
        else buildroot / ("profile.exe" if variant == "profile" else "worker.exe"),
        exe,
    )
    return path, exe


def spec(
    mode,
    group="screen",
    model="sparse",
    cap=256,
    n=8,
    task="hello",
    depth=None,
    policy=None,
    threads=4,
    batch=32,
    variant=None,
):
    if mode not in list("ABCDEFGHIJKLMN") or (model == "dense" and mode not in "ABDEF"):
        raise ValueError("unsupported mode")
    j = old.job(
        model,
        mode if mode <= "F" else "E",
        n,
        cap,
        policy,
        depth,
        threads,
        512 if n <= 256 else 2048,
        batch,
        task,
        group,
    )
    j.update(mode=mode, variant=variant or ("slot" if mode >= "G" else "instrument"))
    return j


def baseline():
    rows = [
        spec(x, "reproduce", m, 128 if m == "dense" else 256, variant="original")
        for m, ms in [("dense", "ABDEF"), ("sparse", "CDEFAB")]
        for x in ms
    ]
    rows += [spec("E", "decompose", policy=p) for p in ("lru", "touch", "light")]
    return rows


def exercise(out, info, rows, reps=1, wait=10, seconds=900, timeout=160, seed=1507):
    if any(j["mode"] == "N" for j in rows):
        from layout import layout

        os.environ["NV15_PACK"] = str(layout(out))
    assets = {}
    errors = 0
    start = time.monotonic()
    jobs = []
    for r in range(reps):
        block = list(rows)
        random.Random(seed + r).shuffle(block)
        jobs.extend((r, j) for j in block)
    for i, (r, j) in enumerate(jobs):
        if stop.exists() or time.monotonic() - start >= seconds:
            break
        while (
            (home / "PAUSE").exists()
            and not stop.exists()
            and time.monotonic() - start < seconds
        ):
            time.sleep(0.5)
        if stop.exists() or time.monotonic() - start >= seconds:
            break
        key = (j["model"], j["variant"])
        if key not in assets:
            files = runtime(*key)
            fingerprints = {
                p.name: sha(p) for p in [files[1], *files[1].parent.glob("*.dll")]
            }
            tag = hashlib.sha256(
                json.dumps(fingerprints, sort_keys=True).encode()
            ).hexdigest()[:16]
            manifest = out / ("runtime-" + tag + ".json")
            if not manifest.exists():
                write(
                    manifest,
                    dict(
                        sha256=fingerprints,
                        model=old.models[key[0]][1],
                        source=info["source"],
                        revision=info["revision"],
                    ),
                )
            assets[key] = files, tag
        files, tag = assets[key]
        ident = hashlib.sha256(
            json.dumps([j, r, tag], sort_keys=True).encode()
        ).hexdigest()[:18]
        dest = out / ("trial-" + ident + ".json")
        if dest.exists():
            continue
        status = dict(
            host=info["host"], step=i + 1, total=len(jobs), config=j, started=utc()
        )
        queue = None
        if j["group"] == "probe":
            from queue15 import Queue

            queue = Queue(info["disk"]["Number"], info["volume"]["DriveLetter"])

        def progress(s):
            if queue and "ws" in s:
                s["diskQueue"] = queue.sample()
            if time.monotonic() - progress.last > 0.5:
                write(out / "active.json", dict(status, sample=s, updated=utc()))
                progress.last = time.monotonic()

        progress.last = 0
        progress(snap())
        row = dict(
            id=ident,
            at=utc(),
            host=info["host"],
            config=j,
            rep=r,
            seed=seed,
            runtime=tag,
            before=snap(),
        )
        scratch = out / ("temp-" + str(time.time_ns()) + ".nxlg")
        try:
            for flag, pol in [
                ("NV15_TOUCH", "touch"),
                ("NV15_LIGHT", "light"),
                ("NV15_VERIFY", "verify"),
            ]:
                if j["policy"] == pol:
                    os.environ[flag] = "1"
                else:
                    os.environ.pop(flag, None)
            if j["mode"] >= "G" and j["cap"] > 8192:
                raise ValueError("over 8192 MiB")
            if old.need(j) > 3 * GB and snap()["available"] < reserve + old.need(j):
                raise RuntimeError("heavy capacity admission refused")
            effective = (
                dict(j, policy="lru")
                if j["mode"] == "E" and j["policy"] in ("light", "touch")
                else j
            )
            data = old.worker(
                effective,
                files,
                info["disk"]["Number"],
                min(wait, max(0, seconds - (time.monotonic() - start))),
                timeout,
                scratch,
                progress,
            )
            row.update(data)
            if data["reason"] and data["reason"].startswith("worker exit"):
                lines = (
                    (home / "last-error.log").read_text(encoding="utf8").splitlines()
                )
                row["diagnostic"] = next(
                    (
                        l[:150]
                        for l in reversed(lines)
                        if l.startswith("NVNM") and "\\" not in l
                    ),
                    "native exit",
                )
                errors += 1
            if data.get("result"):
                result = data["result"]
                errors = 0
                ref = out / (
                    "ref-"
                    + "-".join(
                        str(j[k])
                        for k in ("model", "task", "n", "threads", "ctx", "batch")
                    )
                )
                if ref.with_suffix(".json").exists():
                    rr = json.loads(ref.with_suffix(".json").read_bytes())
                    nx = ref.with_suffix(".nxlg")
                    if sha(nx) != rr["digest"] or rr["prompt"] != result["prompt_ids"]:
                        raise ValueError("reference mismatch")
                    before = time.perf_counter()
                    test = old.compare(nx, scratch, j["n"])
                    test.update(
                        reference=rr["id"],
                        mode=rr["mode"],
                        routes=rr["routes"] == result["routes"]
                        if rr["routes"] and result["routes"]
                        else None,
                    )
                    row.update(
                        verification=test,
                        verifyMs=(time.perf_counter() - before) * 1000,
                    )
                if not ref.with_suffix(".json").exists() or (
                    j["mode"] in "ACE" and rr["mode"] > j["mode"]
                ):
                    scratch.replace(ref.with_suffix(".nxlg"))
                    write(
                        ref.with_suffix(".json"),
                        dict(
                            id=ident,
                            digest=row["digest"],
                            mode=j["mode"],
                            routes=result["routes"],
                            prompt=result["prompt_ids"],
                        ),
                    )
                if j["mode"] >= "G" and not result.get("restored"):
                    raise ValueError("binding restoration failed")
        except (RuntimeError, OSError, ValueError) as ex:
            row["reason"] = str(ex).replace(str(home), "LAB")
            if not row["reason"].startswith(
                (
                    "physical reserve",
                    "busy CPU",
                    "heavy capacity",
                    "commit ceiling",
                    "manual stop",
                )
            ):
                errors += 1
        finally:
            if queue:
                queue.close()
            if scratch.exists():
                scratch.unlink()
        ok = not row.get("reason") or row.get("reason") == "test interruption"
        write(dest if ok else out / ("failure-" + str(time.time_ns()) + ".json"), row)
        print(
            i + 1,
            r,
            j["model"],
            j["mode"],
            j["policy"],
            j["depth"],
            j["group"],
            row.get("reason") or round(row["result"]["decode_tps"], 3),
            row.get("diagnostic", ""),
            flush=True,
        )
        if ok and j["group"] in ("frozen", "holdout", "integrity") and j["mode"] >= "G":
            verified = row.get("verification", {})
            if verified.get("mode") in ("A", "B", "C") and (
                not verified.get("exact") or verified.get("routes") is False
            ):
                raise RuntimeError("fidelity gate failed, inspect trial " + ident)
        if errors >= 3:
            raise RuntimeError("three failures")
    write(out / "active.json", dict(host=info["host"], state="idle", updated=utc()))


if __name__ == "__main__":
    with exclusive():
        d = directory()
        exercise(d, prepare(d), baseline(), wait=18)
