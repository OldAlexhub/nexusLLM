"""Build a partial read-only projection pack once. Never rewrite an existing asset."""

import hashlib, json, os, time
from pathlib import Path
from trials import directory, exclusive, old
from safety import MB, home, ready, reason, sha, snap, space, utc, write


def layout(out):
    src = home / "models" / old.models["sparse"][0]
    real = sha(src)
    fixture = json.loads(Path("benchmarks/fixtures/olmoe-e2v3/model.json").read_bytes())
    if real != old.models["sparse"][1] or real != fixture["sha256"]:
        raise ValueError("wrong model")
    pack = out / "first-two.pack"
    manifest = out / "layout.json"
    info = fixture["info"]
    tensors = {t["name"]: t for t in info["tensors"]}
    if pack.exists():
        meta = json.loads(manifest.read_bytes())
        if sha(pack) != meta["sha256"] or real != meta["model"]:
            raise ValueError("derived layout failed fingerprint check")
        return pack
    space(512 * MB)
    begin = time.monotonic()
    entries = []
    partial = out / "layout.partial"
    with src.open("rb") as fd, partial.open("xb") as dst:
        for layer in range(2):
            for expert in range(64):
                for part in ["gate", "up", "down"]:
                    if reason(snap(), 12 * MB):
                        ready(12 * MB, 120)
                    name = f"blk.{layer}.ffn_{part}_exps.weight"
                    t = tensors[name]
                    n = t["bytes"] // 64
                    off = info["dataOffset"] + t["offset"] + expert * n
                    if (
                        n * 64 != t["bytes"]
                        or n % 4096
                        or dst.tell() % 4096
                        or t["dims"][-1] != 64
                    ):
                        raise ValueError("layout")
                    fd.seek(off)
                    b = fd.read(n)
                    if len(b) != n:
                        raise ValueError("truncated tensor")
                    entries.append(
                        dict(
                            name=name,
                            expert=expert,
                            offset=off,
                            bytes=n,
                            packOffset=dst.tell(),
                            packBytes=n,
                            shape=t["dims"],
                            type=t["typeName"],
                            sha256=hashlib.sha256(b).hexdigest(),
                        )
                    )
                    dst.write(b)
        dst.flush()
        os.fsync(dst.fileno())
    built = time.monotonic() - begin
    with src.open("rb") as fd, partial.open("rb") as packed:
        for e in entries:
            if reason(snap(), 12 * MB):
                ready(12 * MB, 120)
            fd.seek(e["offset"])
            packed.seek(e["packOffset"])
            if fd.read(e["bytes"]) != packed.read(e["packBytes"]):
                raise ValueError("reconstruction")
    meta = dict(
        model=real,
        sha256=sha(partial),
        alignment=4096,
        bytes=partial.stat().st_size,
        entries=entries,
        buildSeconds=built,
        elapsedSeconds=time.monotonic() - begin,
        host=out.name,
        at=utc(),
    )
    write(manifest, meta)
    partial.rename(pack)
    return pack


if __name__ == "__main__":
    with exclusive():
        print(layout(directory()).name)
