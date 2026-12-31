import json, random, time
from trials import buildroot, directory, exclusive, fixture, prepare
from safety import MB, run, sha, stop, utc, write

sizes = [
    4 * 1024,
    16 * 1024,
    64 * 1024,
    256 * 1024,
    MB,
    1179648,
    1720320,
    2 * MB,
    4 * MB,
    8 * MB,
    16 * MB,
    32 * MB,
    64 * MB,
]


def micro(out, info, reps=5, wait=50, seconds=900):
    file = fixture()
    start = time.monotonic()
    jobs = [(0, 0)]
    for rep in range(reps):
        order = sizes[:]
        random.Random(1515 + rep).shuffle(order)
        jobs.extend((rep, k) for k in order)
    for rep, k in jobs:
        if stop.exists() or time.monotonic() - start >= seconds:
            return
        dest = out / f"micro-{rep}-{k}.json"
        if dest.exists():
            continue
        result = dict(
            rep=rep,
            block=k,
            at=utc(),
            host=info["host"],
            binary=sha(buildroot / "micro.exe"),
        )
        try:
            data = run(
                [buildroot / "micro.exe", file, k],
                info["disk"]["Number"],
                80 * MB + k * 6,
                wait,
                60,
            )
            if data["reason"] or data["exit"]:
                raise RuntimeError(data["reason"] or data["stderr"][-200:])
            result["measures"] = json.loads(data.pop("stdout"))
            data.pop("stderr")
            write(dest, dict(result, observation=data))
            print(rep, k, "complete", flush=True)
        except RuntimeError as ex:
            write(
                out / ("failure-" + str(time.time_ns()) + ".json"),
                dict(result, reason=str(ex)),
            )
            raise


if __name__ == "__main__":
    with exclusive():
        d = directory()
        micro(d, prepare(d), wait=160)
