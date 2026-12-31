import json, time
from trials import directory, exclusive, fixture, prepare
from build15 import buildroot, compile15
from safety import MB, ready, run, sha, utc, write


def stress(out, info, wait=160):
    if (out / "delivery.json").exists():
        return
    if not (buildroot / "stress.exe").exists():
        ready(750 * MB, wait)
        compile15("stress")
    data = run(
        [buildroot / "stress.exe", fixture()],
        info["disk"]["Number"],
        100 * MB,
        wait,
        50,
    )
    if data["exit"] or data["reason"]:
        error = data["reason"] or data["stderr"][-150:]
        write(
            out / ("failure-" + str(time.time_ns()) + ".json"),
            dict(host=out.name, reason=error, at=utc()),
        )
        raise RuntimeError(error)
    result = json.loads(data.pop("stdout"))
    data.pop("stderr")
    write(
        out / "delivery.json",
        dict(
            host=out.name,
            at=utc(),
            result=result,
            observation=data,
            binary=sha(buildroot / "stress.exe"),
        ),
    )
    print(result)


if __name__ == "__main__":
    with exclusive():
        out = directory()
        stress(out, prepare(out))
