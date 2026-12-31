"""Read metadata only from local GGUFs. Count tensor payloads, never file length as capacity."""

import sys
from pathlib import Path
from build15 import src
from trials import directory, exclusive, old, prepare
from safety import GB, home, snap, utc, write


def discover(folder, out, info):
    sys.path.insert(0, str(src / "gguf-py"))
    import gguf

    installed = sum(int(x["Capacity"]) for x in info["ram"])
    inventory = []
    for f in sorted(folder.rglob("*.gguf")):
        r = dict(fileBytes=f.stat().st_size, stagedOnLabVolume=f.drive == home.drive)
        try:
            model = gguf.GGUFReader(str(f), "r")
            sizes = sorted((int(t.data_offset), int(t.n_bytes)) for t in model.tensors)
            end = 0
            for start, n in sizes:
                if n <= 0 or start < end or start + n > r["fileBytes"]:
                    raise ValueError("tensor interval")
                end = start + n

            def attr(k):
                v = model.get_field(k)
                return v.contents() if v is not None else None

            arch = attr("general.architecture")
            weight = sum(n for _, n in sizes)
            r.update(
                architecture=arch,
                tensors=len(sizes),
                tensorBytes=weight,
                modelGiB=weight / GB,
                fraction=weight / installed,
                aboveInstalled=weight > installed,
                experts=attr(arch + ".expert_count"),
                layers=attr(arch + ".block_count"),
                shards=attr("split.count") or 1,
                candidate=next(
                    (
                        name
                        for name, (key, _) in old.models.items()
                        if f.name.lower() == key
                    ),
                    None,
                ),
            )
            model = None
        except Exception as e:
            r["error"] = type(e).__name__
        inventory.append(r)
    record = dict(
        host=out.name,
        installedBytes=installed,
        visibleBytes=snap()["physical"],
        files=inventory,
        at=utc(),
    )
    write(out / "capacity.json", record)
    return record


if __name__ == "__main__":
    with exclusive():
        d = directory()
        print(discover(Path(".nxllm-dev/models").resolve(), d, prepare(d)))
