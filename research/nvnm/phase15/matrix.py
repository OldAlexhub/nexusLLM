"""Freeze screen, randomized comparisons and holdout separately."""

from trials import spec


def chosen(m, group, **kw):
    # Best direct screen point uses the same preallocated table as K.
    if m == "M":
        kw.update(depth=3, policy="pipe")
    return spec(m, group, **kw)


def screen():
    return (
        [spec(m, "tagged") for m in "GHIJKL"]
        + [spec("L", "tagged", policy="hint")]
        + [spec("K", "tagged", depth=k) for k in [3, 4, 6, 8]]
        + [spec("H", "tagged", depth=1), spec("H", "tagged", policy="buffered")]
    )


def primary():
    return [chosen(m, "frozen") for m in "CEIGHLM"]


def holdout():
    return [chosen(m, "holdout", task="confirm") for m in "CELM"]


def checks():
    return [spec(m, "integrity", policy="verify") for m in "HN"] + [
        spec("H", "cancel", n=128)
    ]


def capacity():
    return [
        chosen("M", "budget", cap=k, batch=b)
        for k, b in ((64, 1), (128, 4), (256, 32), (512, 32), (1024, 32))
    ]


def extended():
    return [chosen(m, "length", n=n) for n in (32, 128, 256, 512, 1024) for m in "CELM"]


def languages():
    return [
        chosen(m, "language", task=t)
        for t in [
            "arabic",
            "egypt",
            "python",
            "extended",
            "sql",
            "analysis",
            "document",
            "dialog",
        ]
        for m in "CM"
    ]
