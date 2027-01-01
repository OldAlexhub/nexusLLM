"""Recompute paper statistics from NEXUS commit 36bb132 using Python 3.11+.
Run from the repository root with python researchPaperwork/reanalyse.py.
No network, model weights, database, or third-party imports are needed.
"""
import csv
import json
from collections import Counter
from math import comb, sqrt
from pathlib import Path
from statistics import mean, median, stdev

ROOT = Path(__file__).resolve().parents[1] / "benchmarks" / "results"
archive, = (ROOT / "nvnm-phase15").glob("*/trials.csv")
with archive.open(encoding="utf-8-sig", newline="") as f:
    runs = list(csv.DictReader(f))


def cell(group, mode, cap=256):
    rows = sorted((r for r in runs if r["group"] == group and r["mode"] == mode
                   and int(r["cap"]) == cap), key=lambda r: int(r["rep"]))
    assert [int(r["rep"]) for r in rows] == list(range(5))
    for r in rows:
        assert (r["model"], r["n"], r["threads"], r["ctx"], r["batch"]) == (
            "sparse", "8", "4", "512", "32")
        if r["exact"] == "":
            assert mode == "C" and r["ref"] in ("", r["id"])
        else:
            assert r["exact"] == r["routes"] == "True"
    return rows


def values(rows, field):
    return [float(r[field]) for r in rows]


def infer():
    print("Archive by exact-match flag", Counter(r["exact"] or "ref" for r in runs))
    for group, modes, contrasts in [
        ("frozen", "CEIGHML", ["GI", "HG", "MH", "ME", "MC", "LM"]),
        ("holdout", "CEML", ["ME", "MC", "LM"]),
    ]:
        rates = {}
        for mode in modes:
            rows = cell(group, mode)
            rates[mode] = values(rows, "tps")
            fields = ["tps", "wallTps", "deviceMiBToken", "totalMs"]
            print(group, mode, {k: round(median(values(rows, k)), 4) for k in fields})
            if mode in "EGHM":
                fields = ["computeToken", "memoryToken", "submitToken", "retireToken", "restToken"]
                for r in rows:
                    assert abs(sum(float(r[k]) for k in fields) - float(r["decodeMs"])) < 1e-6
                print("mean ms/token", [round(mean(values(rows, k)), 4) for k in fields])
                print("median ms/token", [round(median(values(rows, k)), 4) for k in fields])
                print("median copy + protect ms/request", median(values(rows, "copyProtect")))
        for a, b in contrasts:
            d = [x-y for x, y in zip(rates[a], rates[b])]
            h = 2.777 * stdev(d) / sqrt(len(d))  # archived rounded t critical value, df=4
            rel = mean(100 * diff / y for diff, y in zip(d, rates[b]))
            loo = [mean(d[:i] + d[i+1:]) for i in range(len(d))]
            print(f"{group} {a}-{b} mean {mean(d):.4f} 95% [{mean(d)-h:.4f}, "
                  f"{mean(d)+h:.4f}] mean % {rel:.3f} positive {sum(v>0 for v in d)}/5 "
                  f"leave-one-out [{min(loo):.4f}, {max(loo):.4f}]")
    for g, cap in [("frozen", 256), ("budget", 512), ("budget", 1024),
                   ("holdout", 256), ("cache-confirm", 512), ("cache-confirm", 1024)]:
        r = cell(g, "M", cap)
        print(g, cap, "median t/s, aligned MB/token",
              median(values(r, "tps")), median(values(r, "aligned")) / 1e6)


def evaluate():
    g = json.loads((ROOT / "phase10-golden.json").read_text(encoding="utf-8"))
    c = g["comparison"]
    assert c["spec"]["category"] == "math" and c["spec"]["trials"] == 1
    rows = {(r["index"], r["target"]): r for r in c["rows"]}
    assert len(rows) == len(c["rows"]) == 48
    for name, start in [("main", 0), ("retention", 12)]:
        ids = range(start, start + 12)
        pairs = Counter(tuple(int(rows[i, a]["score"] == 1) for a in [0, 1]) for i in ids)
        w, loss = pairs[0, 1], pairs[1, 0]
        n = w + loss
        p = min(1, 2 * sum(comb(n, k) for k in range(min(w, loss)+1)) / 2**n)
        result = c["report"]["candidates"][0]["against"][0][name]
        assert (w, loss, p) == (result["wins"], result["losses"], result["p"])
        print(name, pairs, "exact paired p", p, "archived bounds", result["lower"], result["upper"])
        for arm in (0, 1):
            batch = [rows[i, arm] for i in ids]
            lengths = [r["trace"]["usage"]["completion_tokens"] for r in batch]
            print(name, arm, "passes", sum(r["score"] == 1 for r in batch),
                  "tokens", lengths, "median", median(lengths), "sum", sum(lengths),
                  "median latency ms", median(r["latencyMs"] for r in batch),
                  "length stops", sum(r["trace"]["finish"] == "length" for r in batch))
        for i in ids:
            if rows[i, 0]["score"] != rows[i, 1]["score"]:
                print("discordant", i, [ascii(rows[i, a]["answer"]) for a in (0, 1)])
    assert rows[3, 0]["answer"].strip().endswith("x = 24") and rows[3, 1]["answer"].strip() == "24"
    print("Sensitivity only, crediting the baseline final line on item 3 gives",
          [sum(rows[i, a]["score"] == 1 or i == 3 for i in range(12)) for a in (0, 1)])
    print("Original decision", c["report"]["candidates"][0]["result"])


if __name__ == "__main__":
    infer()
    evaluate()
