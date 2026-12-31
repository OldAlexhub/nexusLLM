"""Reduce the archived observations independently of their rendered tables."""

from pathlib import Path
import gzip, hashlib, json, statistics as st

root = Path("benchmarks/results/nvnm")


def audit():
    paths = [
        *Path("docs").glob("NVNM*.md"),
        *Path("research/nvnm").glob("*.py"),
        *Path("research/nvnm/native").glob("*"),
        Path("research/nvnm/run.ps1"),
        Path("engine/tools/aligned-reader.cpp"),
        Path("engine/tools/expert-stream.cpp"),
        *(
            root / n
            for n in ["trials.csv", "study.json", "measurements.md", "raw.json.gz"]
        ),
    ]
    raw = json.loads(gzip.decompress((root / "raw.json.gz").read_bytes()))
    study = json.loads((root / "study.json").read_bytes())
    result = {}
    for model, expected in [
        ("sparse", dict(C=4.17, D=2.84, E=4.72, F=4.09)),
        ("dense", dict(A=81.33, B=85.39, D=6.75, E=7.24, F=6.85)),
    ]:
        for mode, target in expected.items():
            runs = [
                x
                for x in raw["experiments"]
                if x.get("config", {}).get("group") == "primary"
                and x["config"]["mode"] == mode
                and x["config"]["model"] == model
                and "result" in x
            ]
            assert len(runs) == 5 and all(r["host"] == "MOHAMEDGAD" for r in runs)
            med = lambda f: st.median(f(r["result"]) for r in runs)
            speed = med(lambda r: 1000 * len(r["ids"]) / r["decode_ms"])
            assert abs(speed - target) < 0.01
            cache = lambda k: med(lambda r: r["cache"].get(k, 0))
            if model == "sparse" and mode == "E":
                assert (
                    abs(cache("wait_ms") - 167) < 1 and abs(cache("copy_ms") - 1524) < 1
                )
                assert (
                    med(lambda r: r["managed_bytes"]) == 3720 * 2**20
                    and cache("budget_bytes") == 256 * 2**20
                )
                assert abs(med(lambda r: r["weight_bytes"]) / 2**20 - 4016.6) < 0.1
            result[model + mode] = dict(
                tps=speed,
                copyProtect=cache("copy_ms"),
                retirementWait=cache("wait_ms"),
                weightBytes=med(lambda r: r["weight_bytes"]),
                digests=sorted(set(r["digest"] for r in runs)),
            )
    return dict(
        host=study["hardware"]["host"],
        medians=result,
        files={
            p.as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in paths
            if "15" not in p.name
        },
    )


if __name__ == "__main__":
    print(json.dumps(audit(), indent=2))
