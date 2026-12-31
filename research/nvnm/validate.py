"""Check the published dataset offline using only the standard library."""
import csv
import gzip
import json
import statistics
import sys
from collections import Counter
from pathlib import Path

def read(path):
    return json.loads(path.read_bytes())

def validate(root):
    raw = json.loads(gzip.decompress((root/"raw.json.gz").read_bytes()))
    study = read(root/"study.json")
    hosts = {x["host"] for x in raw["experiments"]}
    assert hosts == {study["hardware"]["host"]}
    with (root/"simulation.csv").open() as f:
        simulated = list(csv.DictReader(f))
    assert len(simulated) == 135
    assert all(float(t["logicalGiBPerToken"]) >= 0 for t in simulated)
    with (root/"trials.csv").open() as f:
        trials = list(csv.DictReader(f))
    success = {x["id"]:x for x in raw["experiments"] if "config" in x and "result" in x and not x.get("reason")}
    assert len(success) == len(trials) == len(study["history"])
    assert len(study["failures"]) == sum(bool(x.get("reason") or x.get("error")) for x in raw["experiments"])
    assert sum("job" in x and "result" in x for x in raw["experiments"]) == study["calibrations"]
    for t in trials:
        row = success[t["id"]]
        r = row["result"]
        assert row["manifest"] in raw["manifests"]
        assert row["exited"] and row["exit"] == 0
        assert len(r["ids"]) == int(t["n"])
        assert abs(1000*int(t["n"])/r["decode_ms"] - float(t["tps"])) < 1e-6
        assert r["cache"].get("peak_committed_bytes",0) <= int(t["cap"])*2**20
        if row["device"].get("read_bytes") is not None:
            assert float(t["deviceReadPerToken"]) == row["device"]["read_bytes"]/int(t["n"])
    for check in study["checks"]:
        a,b = (success[check[k]] for k in ("id","ref"))
        assert (a["digest"] == b["digest"]) == check["exact"]
        assert a["result"]["prompt_ids"] == b["result"]["prompt_ids"]
        assert (a["result"]["ids"] == b["result"]["ids"]) == check["tokens"]
        if check["routes"] is not None:
            assert (a["result"]["routes"] == b["result"]["routes"]) == check["routes"]
    for old in study["archivedUpstream"]:
        assert (success[old["current"]]["digest"] == old["sha256"]) == old["comparison"]["exact"]
    for model,score in study["quality"].items():
        tasks = [r["assessment"] for r in success.values() if r["config"]["model"] == model and "assessment" in r]
        assert len(tasks) == score["n"]
        assert sum(t["correct"] for t in tasks) == score["correct"]
    for key,metrics in study["groups"].items():
        keys = ("group","model","mode","policy","cap","depth","threads","ctx","batch","n","task")
        values = [float(t["tps"]) for t in trials if " ".join(t[k] for k in keys) == key]
        assert len(values) == metrics["tps"]["n"]
        assert statistics.median(values) == metrics["tps"]["median"]
    print("Validated",hosts,len(success),"completed runs",len(study["checks"]),"comparisons")
    print(Counter(r["config"]["group"] for r in success.values()))

if __name__ == "__main__":
    if not __debug__:raise RuntimeError("Run without -O")
    validate(Path(sys.argv[1] if len(sys.argv)>1 else "benchmarks/results/nvnm"))
