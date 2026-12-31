"""Strides actually used by this GGUF, random direct storage on a deterministic fixture."""

import json, time
from trials import fixture
from safety import MB, home, run, stop, utc, write


def storage(out, info, reps=5, wait=150, depth=4, deadline=float("inf")):
    fixture()
    for rep in range(reps):
        for size in (1179648, 1720320):
            if time.monotonic() >= deadline or stop.exists():
                return
            dest = out / f"io-{rep}-{size}-{depth}.json"
            if dest.exists():
                continue
            job = ["io", "fixture.bin", "direct", size, depth, "random", 512]
            row = dict(job=job, rep=rep, at=utc(), host=info["host"])
            try:
                data = run(
                    [home / "calibrate.exe", *job],
                    info["disk"]["Number"],
                    180 * MB,
                    wait,
                    45,
                )
                if data["reason"] or data["exit"]:
                    raise RuntimeError(data["reason"] or data["stderr"][-180:])
                row["result"] = json.loads(data.pop("stdout"))
                data.pop("stderr")
                write(dest, dict(row, observation=data))
            except RuntimeError as error:
                write(
                    out / ("failure-" + str(time.time_ns()) + ".json"),
                    dict(row, reason=str(error)),
                )
                raise
