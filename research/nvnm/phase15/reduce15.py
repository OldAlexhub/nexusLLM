"""Offline reduction. No runtime dependency on Windows or model files."""

import csv, gzip, json, statistics as st, math, sys, re, html, hashlib
from pathlib import Path
from collections import defaultdict

MB = 2**20


def summary(values):
    a = sorted(x for x in values if x is not None and math.isfinite(x))
    n = len(a)
    if not n:
        return {}
    mu = st.mean(a)
    s = dict(n=n, mean=mu, median=st.median(a), min=a[0], max=a[-1])
    if n >= 2:
        s.update(sd=st.stdev(a))
    if n >= 5:
        # conservative t critical value rounded up to next tabulated value
        t = next(
            t
            for df, t in [
                (30, 2.043),
                (20, 2.087),
                (10, 2.229),
                (9, 2.263),
                (8, 2.307),
                (7, 2.365),
                (6, 2.447),
                (5, 2.571),
                (4, 2.777),
            ]
            if n > df
        )
        d = t * s["sd"] / math.sqrt(n)
        s.update(meanCI95=[mu - d, mu + d])
    if n >= 20:
        s.update(p95=a[math.ceil(n * 0.95) - 1])
    return s


def signature(j):
    return tuple(j[k] for k in ("model", "task", "threads", "ctx", "batch", "n"))


def measure(x, ref):
    j = x["config"]
    r = x["result"]
    c = r["cache"]
    t = r.get("timing", {})
    n = j["n"]
    before = r.get("beforeDecode", {})
    d = x["device"]
    samples = x["samples"]

    def delta(k):
        return (c[k] - r["prefill"].get(k, 0)) / n if k in c else None

    def dt(k):
        if k in t and j["policy"] != "light":
            return (t[k]["ms"] - before[k]["ms"]) / n

    row = dict(
        id=x["id"],
        at=x["at"],
        rep=x["rep"],
        **j,
        tps=1000 * n / r["decode_ms"],
        wallTps=n / x["duration"],
        totalMs=r["total_ms"],
        ttft=r["ttft_ms"],
        decodeMs=r["decode_ms"] / n,
        loadMs=r["load_ms"],
        prefillMs=r["prefill_ms"],
        weights=r["weight_bytes"],
        eligible=r["managed_bytes"],
        aligned=delta("aligned_read_bytes"),
        reads=delta("reads"),
        payload=delta("payload_bytes"),
        wait=delta("wait_ms"),
        bytesCopied=delta("copied_bytes"),
        hits=c.get("hits"),
        requests=c.get("requests"),
        cacheRatio=c["hits"] / c["requests"] if c.get("requests") else None,
        pool=c.get("peak_committed_bytes"),
        mapped=c.get("mapped_peak_bytes"),
        bounce=c.get("bounce_bytes"),
        resident=c.get("resident_end_bytes"),
        checked=c.get("checked_bytes"),
        visits=c.get("backend_visits"),
        slots=c.get("slots"),
        peakLive=c.get("peak_live"),
        bindings=c.get("binding_count"),
        recycled=c.get("evictions"),
        pending=c.get("pending_at_dispatch"),
        completedDuring=c.get("completed_during_segment"),
        window=c.get("concurrent_window_ms"),
        packed=c.get("packed_reads"),
        usefulPrefetch=c.get("used_prefetch_bytes"),
        wastedPrefetch=c.get("wasted_prefetch_bytes"),
        processPeak=r["end"]["peakWS"],
        privatePeak=r["end"]["peakPrivate"],
        faults=r["end"]["faults"],
        availableMin=min(a["available"] for a in samples + [x["before"], x["after"]]),
        commitPeak=max(a["commit"] for a in samples + [x["before"], x["after"]]),
        cpu=st.mean(a["cpu"] for a in samples) if samples else None,
        deviceRead=d.get("read_bytes"),
        deviceWrite=d.get("write_bytes"),
        deviceMiBToken=d["read_bytes"] / MB / n if "read_bytes" in d else None,
        digest=x["digest"],
        ref=ref["id"] if ref else None,
        exact=None,
        routes=None,
    )
    if ref and ref["id"] != x["id"]:
        row["exact"] = ref["digest"] == x["digest"]
        if r["routes"] and ref["result"]["routes"]:
            row["routes"] = r["routes"] == ref["result"]["routes"]
    for k in "reserve commit firstTouch decommit copy protect submit retire bind mapping lock route callback graph sample write evict prep publish stats".split():
        row[k] = t.get(k, {}).get("ms") if j["policy"] != "light" else None
        row[k + "Token"] = dt(k)
    if row["graph"] is not None:
        row["computeToken"] = dt("graph") - dt("callback")
        row["memoryToken"] = sum(
            dt(k) for k in ("protect", "commit", "decommit", "firstTouch", "copy")
        )
        row["restToken"] = (
            row["decodeMs"]
            - row["computeToken"]
            - row["memoryToken"]
            - dt("submit")
            - dt("retire")
        )
    row["copyProtect"] = (
        c.get("copy_ms")
        if "copy_ms" in c
        else (
            row["protect"] + row["copy"]
            if row["copy"] != None and not c.get("mapped_peak_bytes")
            else None
        )
    )
    if c.get("payload_bytes") and "copied_bytes" in c:
        row["coverage"] = 1 - c["copied_bytes"] / c["payload_bytes"]
    if j["mode"] in "ABC":
        # Legacy stream operations are internal. Empty instrumentation is not a zero-cost event.
        for k in (
            "copy",
            "protect",
            "commit",
            "decommit",
            "submit",
            "retire",
            "firstTouch",
            "reserve",
            "bind",
            "publish",
            "mapping",
        ):
            row[k] = row[k + "Token"] = None
        row["copyProtect"] = row["memoryToken"] = row["restToken"] = None
    if j["mode"] == "L":
        row["wait"] = row["aligned"] = row["payload"] = row["reads"] = row[
            "bytesCopied"
        ] = None
    return row


def table(path, rows):
    keys = list(dict.fromkeys(k for row in rows for k in row))
    with path.open("w", encoding="utf8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=keys, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def reduce(raw, dest):
    dest.mkdir(exist_ok=True, parents=True)
    info = raw["inventory"]
    host = info["host"]
    refs = {}
    trials = sorted(
        [
            v
            for k, v in raw.items()
            if k.startswith("trial-") and v.get("result") and not v.get("reason")
        ],
        key=lambda r: r["at"],
    )
    for x in trials:
        j = x["config"]
        sig = signature(j)
        # C exposes route identities for sparse trials. A and B do not.
        ranking = "CAB" if j["model"] == "sparse" else "AB"
        if j["mode"] in ranking and (
            sig not in refs
            or ranking.index(refs[sig]["config"]["mode"]) > ranking.index(j["mode"])
        ):
            refs[sig] = x
    rows = [measure(x, refs.get(signature(x["config"]))) for x in trials]
    table(dest / "trials.csv", rows)
    micro = [
        dict(
            rep=x["rep"],
            **{k: v for k, v in a.items() if k != "latency"},
            **a["latency"],
        )
        for key, x in raw.items()
        if key.startswith("micro-") and x["block"]
        for a in x["measures"]
    ]
    table(dest / "micro.csv", micro)
    storage = [
        dict(rep=x["rep"], **x["result"]) for k, x in raw.items() if k.startswith("io-")
    ]
    table(
        dest / "storage.csv",
        [{k: v for k, v in x.items() if not isinstance(v, dict)} for x in storage],
    )
    errors = [
        dict(
            at=v.get("at"),
            id=v.get("id"),
            reason=v.get("reason", "unknown"),
            mode=v.get("config", {}).get("mode"),
            group=v.get("config", {}).get("group"),
            diagnostic=v.get("diagnostic"),
        )
        for k, v in raw.items()
        if k.startswith("failure-")
    ]
    table(dest / "failures.csv", errors)
    groups = {}
    paired = {}
    for group in ["frozen", "holdout"]:
        sub = [
            x
            for x in rows
            if x["group"] == group
            and (
                (x["exact"] is True and x["routes"] is True)
                or (x["mode"] == "C" and x["id"] == x["ref"])
            )
        ]
        by = defaultdict(dict)
        for x in sub:
            m = x["mode"]
            if x["rep"] in by[m]:
                raise ValueError("mixed runtimes or duplicate repetitions in " + group)
            by[m][x["rep"]] = x
        for m, runs in by.items():
            keys = {
                k
                for x in runs.values()
                for k, v in x.items()
                if type(v) in (float, int)
            }
            groups[group + " " + m] = {
                k: summary(x.get(k) for x in runs.values()) for k in sorted(keys)
            }
            for control in ["C", "E", "G", "I", "H", "M"]:
                if m == control or control not in by:
                    continue
                pairs = [
                    (x, by[control][i]) for i, x in runs.items() if i in by[control]
                ]
                paired[f"{group} {m}-{control}"] = {
                    k: summary(
                        x[k] - y[k]
                        for x, y in pairs
                        if x.get(k) != None and y.get(k) != None
                    )
                    for k in [
                        "tps",
                        "wallTps",
                        "copyProtect",
                        "memoryToken",
                        "computeToken",
                        "wait",
                        "deviceMiBToken",
                    ]
                }
                paired[f"{group} {m}-{control}"]["relative"] = summary(
                    x["tps"] / y["tps"] - 1 for x, y in pairs
                )
    microstats = {}
    for a in micro:
        key = str(a["size"]) + " " + a["operation"]
        microstats.setdefault(key, []).append(a["ms"] / a["loops"])
    rates = defaultdict(list)
    for a in storage:
        rates[str(a["block"]) + " q" + str(a["q"])].append(a["MBps"])
    probe = raw.get("probe", {}).get("samples", [])
    responsiveness = {
        state: {
            k: summary(a[k] for a in probe if a["state"] == state)
            for k in ["db", "http", "timer"]
        }
        for state in sorted({a["state"] for a in probe})
    }
    capacityStats = {}
    for label in ["budget", "cache-confirm"]:
        for cap in sorted(
            set(x["cap"] for x in rows if x["group"] == label and x["mode"] == "M")
        ):
            measurements = [
                x
                for x in rows
                if x["group"] == label
                and x["cap"] == cap
                and x["mode"] == "M"
                and x["exact"]
                and x["routes"]
            ]
            capacityStats[f"{label} {cap}"] = {
                k: summary(x[k] for x in measurements)
                for k in [
                    "tps",
                    "wallTps",
                    "cacheRatio",
                    "deviceMiBToken",
                    "aligned",
                    "reads",
                    "privatePeak",
                    "processPeak",
                    "availableMin",
                    "commitPeak",
                ]
            }
    study = dict(
        capacityStats=capacityStats,
        phase="1.5",
        host=host,
        at=info["at"],
        cpu=info["cpu"]["Name"],
        disk=info["disk"]["Model"],
        ram=sum(int(m["Capacity"]) for m in info["ram"]),
        capacity=raw.get("capacity"),
        history=rows,
        groups=groups,
        paired=paired,
        failures=errors,
        checks=raw.get("micro-0-0", {}).get("measures"),
        microMs={k: summary(v) for k, v in microstats.items()},
        bandwidthMBps={k: summary(v) for k, v in rates.items()},
        responsiveness=responsiveness,
    )
    (dest / "study.json").write_text(
        json.dumps(study, allow_nan=False, sort_keys=True, separators=(",", ":")),
        encoding="utf8",
    )
    bars = []
    for k, g in sorted(groups.items()):
        a = g["tps"]
        v = a["median"]
        y = 75 + len(bars) * 28
        bars.append(
            f'<text x="18" y="{y}">{html.escape(k)}</text><rect x="135" y="{y - 14}" width="{v * 44}" height="15" fill="#167c71"/><text x="{145 + v * 44}" y="{y}">{v:.2f}  (n={a["n"]})</text>'
        )
    width = max([640] + [int(g["tps"]["median"] * 44) + 290 for g in groups.values()])
    (dest / "throughput.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {95 + 28 * len(bars)}"><rect width="100%" height="100%" fill="white"/><g font-family="sans-serif" font-size="14"><text x="18" y="32">{html.escape(host)} · Median measured decode tokens/s · 8 tokens</text>'
        + "".join(bars)
        + "</g></svg>",
        encoding="utf8",
    )
    cost = []
    for key, g in sorted(groups.items()):
        if not key.startswith("frozen ") or key[-1] not in "EGHIM":
            continue
        y = 72 + len(cost) * 37
        start = 56
        line = f'<text x="22" y="{y + 13}">{key[-1]}</text>'
        for k, color in [
            ("memoryToken", "#b34733"),
            ("submitToken", "#ecae34"),
            ("retireToken", "#3473ad"),
            ("computeToken", "#167c71"),
            ("restToken", "#72737a"),
        ]:
            width = max(0, g[k]["mean"]) * 2.5
            line += f'<rect x="{start:.2f}" y="{y}" width="{width:.2f}" height="18" fill="{color}"/>'
            start += width
        line += f'<text x="{start + 8:.2f}" y="{y + 14}">{g["decodeMs"]["mean"]:.1f} ms</text>'
        cost.append(line)
    (dest / "time.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 810 270"><rect width="810" height="270" fill="white"/><g font-family="sans-serif" font-size="14"><text x="20" y="25">{html.escape(host)} · Primary mean decode ms/token · exposed intervals</text><text x="20" y="49">Left to right · Memory / Submission / Retirement / Graph outside callbacks / Other</text>'
        + "".join(cost)
        + "</g></svg>",
        encoding="utf8",
    )
    return study


def archive(out):
    raw = {}
    for f in sorted(out.glob("*.json")):
        if f.stem not in (
            "inventory",
            "capacity",
            "layout",
            "delivery",
            "probe",
        ) and not f.stem.startswith(
            ("failure-", "trial-", "micro-", "io-", "ref-", "runtime-")
        ):
            continue
        v = json.loads(f.read_bytes())
        if v.get("host", out.name) != out.name:
            raise ValueError("host mismatch")
        if f.stem == "inventory":
            v.pop("models", None)
            for entry in v.get("pageFiles", []):
                entry.pop("Name", None)
        if "loader" in v:
            v["loader"] = [s for s in v["loader"] if "\\" not in s and "/" not in s]
        raw[f.stem] = v
    b = json.dumps(raw, separators=(",", ":"), allow_nan=False).encode()
    if re.search(rb"(?i)([a-z]:[\\/]+users|my projects|postgresql://|password=)", b):
        raise ValueError("remove private paths or credentials before export")
    dest = out / "report"
    study = reduce(raw, dest)
    (dest / "raw.json.gz").write_bytes(gzip.compress(b, mtime=0))
    (dest / "manifest.json").write_text(
        json.dumps(
            {
                p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                for p in sorted(dest.iterdir())
                if p.is_file() and p.name != "manifest.json"
            },
            indent=2,
        )
    )
    print(
        out.name,
        len(study["history"]),
        "completed,",
        len(study["failures"]),
        "failed or refused",
    )


if __name__ == "__main__":
    archive(Path(sys.argv[1]))
