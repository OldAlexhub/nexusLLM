"""Reproduce archived statistics and verify claimed pairs using full-stream digests."""

import gzip, hashlib, json, sys
from pathlib import Path
from reduce15 import reduce
import tempfile


def validate(path):
    manifest = json.loads((path / "manifest.json").read_bytes())
    for k, v in manifest.items():
        assert (
            Path(k).name == k
            and hashlib.sha256((path / k).read_bytes()).hexdigest() == v
        ), k
    raw = json.loads(gzip.decompress((path / "raw.json.gz").read_bytes()))
    with tempfile.TemporaryDirectory() as tmp:
        study = reduce(raw, Path(tmp))
        for k in manifest:
            if k != "raw.json.gz":
                assert (Path(tmp) / k).read_bytes() == (path / k).read_bytes(), k
    assert study["host"] == path.name or path.name == "report"
    assert study["ram"] > 0
    trials = {x["id"]: x for k, x in raw.items() if k.startswith("trial-")}
    verified = 0
    for item in study["history"]:
        x = trials[item["id"]]
        r = x["result"]
        j = x["config"]
        assert x["exited"] and x["exit"] == 0 and len(r["ids"]) == j["n"]
        assert x["host"] == study["host"]
        if j["mode"] >= "G":
            c = r["cache"]
            assert r["restored"] and c["backend_visits"] >= c["binding_count"] > 0
            assert c["reads"] == c["completed"]
            assert (
                c["peak_committed_bytes"] <= c["budget_bytes"]
                and c["mapped_peak_bytes"] <= c["budget_bytes"]
            )
            assert c["peak_live"] <= c["slots"]
            if j["policy"] == "verify":
                assert c["checked_bytes"] == 2 * c["useful_bytes"]
            if j["mode"] == "N":
                assert c["packed_reads"] > 0
            if j["mode"] == "M" and j["policy"] == "pipe":
                assert c["copied_bytes"] == 0 and c["pipeline"]
                for k in ("commit", "decommit", "copy"):
                    assert r["timing"][k]["n"] == r["beforeDecode"][k]["n"]
        if item["exact"] is True:
            ref = trials[item["ref"]]["result"]
            assert ref["prompt_ids"] == r["prompt_ids"] and ref["ids"] == r["ids"]
            if item["routes"] is not None:
                assert ref["routes"] == r["routes"]
            verified += 1
        v = x.get("verification")
        if v and v["exact"]:
            assert (
                not v["maxAbs"]
                and not v["meanAbs"]
                and not v["meanRelative"]
                and v["top5Overlap"] == 1
            )
            assert v["firstDifferentToken"] is None and v["logits"] > j["n"]
        if (
            j["group"]
            in (
                "frozen",
                "holdout",
                "integrity",
                "layout",
                "tagged",
                "budget",
                "length",
                "cache-confirm",
            )
            and j["mode"] >= "G"
        ):
            assert item["exact"] and item["routes"], x["id"]
    if "layout" in raw:
        l = raw["layout"]
        cursor = 0
        assert len(l["entries"]) == 384
        for e in l["entries"]:
            assert (
                e["bytes"] == e["packBytes"]
                and e["packOffset"] == cursor
                and cursor % 4096 == 0
                and len(e["sha256"]) == 64
            )
            cursor += e["bytes"]
        assert cursor == l["bytes"]
    if study["checks"]:
        c = study["checks"]
        assert c["handlesAfter"] <= c["handlesBefore"] + 3 and c["readers"] >= 20000
    if study["host"] == "MOHAMEDGAD" and path.name == "MOHAMEDGAD":
        for key in ["frozen " + m for m in "CEIGHLM"] + [
            "holdout " + m for m in "CELM"
        ]:
            assert study["groups"][key]["tps"]["n"] >= 5, key
        assert len(study["microMs"]) == 182
        assert all(s["n"] >= 5 for s in study["microMs"].values())
        assert any(
            v.get("reason") == "test interruption" and v["exited"]
            for v in trials.values()
        )
    print(
        study["host"],
        len(study["history"]),
        "finished,",
        verified,
        "exact reference matches,",
        sum(r["exact"] is False for r in study["history"]),
        "divergent,",
        len(study["failures"]),
        "failed or refused",
    )


if __name__ == "__main__":
    validate(
        Path(
            sys.argv[1]
            if len(sys.argv) > 1
            else "benchmarks/results/nvnm-phase15/MOHAMEDGAD"
        )
    )
