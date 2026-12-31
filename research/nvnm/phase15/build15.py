"""Generate *only* private research sources. Stop on any unexpected upstream change."""

from pathlib import Path
import sys

here15 = Path(__file__).resolve().parent
sys.path.insert(1, str(here15.parent))
import shutil, subprocess as sp
from safety import MB, home, sha, space
from campaign import exclusive

buildroot = home / "phase15-tools"
src = Path(".nxllm-dev/src/llama.cpp")


def sub(text, a, b, count=1):
    if text.count(a) != count:
        raise ValueError("review Phase 1 adapter at " + a[:50])
    return text.replace(a, b)


def cpu():
    target = buildroot / "ggml"
    space(340 * MB)
    (buildroot / "CMakeLists.txt").write_text(
        "cmake_minimum_required(VERSION 3.16)\nproject(nv15 C CXX)\nadd_subdirectory(ggml)\n"
    )
    for name in ["include", "src", "cmake"]:
        shutil.copytree(src / "ggml" / name, target / name, dirs_exist_ok=True)
    for f in (src / "ggml").glob("*"):
        if f.is_file():
            shutil.copyfile(f, target / f.name)
    lookup = "(const char *) src0->data + cur_a * nb02"
    for name, expected in [
        (
            "ggml-cpu.c",
            "7cfe6d29515a6c6f28a4776737de8f903725920415fc4c7efeedf13ea124a43f",
        ),
        (
            "tiled/tiled.cpp",
            "cbc60cbb8ead564641a3886b15b82b36ca9874bab803b4d0c06e38971ba56f76",
        ),
    ]:
        file = target / "src/ggml-cpu" / name
        if sha(file) != expected:
            raise ValueError("unrecognized GGML cpu source " + name + " " + sha(file))
        s = sub(
            file.read_text(encoding="utf8"),
            lookup,
            "(NX15_BOUND(src0) ? nx15_row(src0->extra, cur_a) : " + lookup + ")",
        )
        if name.endswith(".cpp"):
            s = sub(
                s,
                "if (src0->extra != NULL) {",
                "if (src0->extra != NULL && !NX15_BOUND(src0)) {",
            )
        marker = (
            "__declspec(dllexport) int nx15_abi(void){return 16;}\n"
            if name.endswith(".c")
            else ""
        )
        file.write_text(
            "#include <intrin.h>\n#include <stdlib.h>\n"
            + marker
            + """
#include <string.h>
#define NX15_BOUND(t) ((t)->extra && (t)->ne[2]==64 && !memcmp((t)->padding,"NX15BIND",8))
struct nx15_table {const char* row[64];volatile long visits[64];};
static const char * nx15_row(void * ptr,long long id) {
    struct nx15_table * t=(struct nx15_table*)ptr;
    if(id<0 || id>=64 || !t->row[id])abort();
    _InterlockedIncrement(&t->visits[id]);
    return t->row[id];
}
"""
            + s,
            encoding="utf8",
        )


def compile15(target):
    buildroot.mkdir(exist_ok=True)
    if target == "cpu":
        sp.run(["node", "scripts/engine/fetch-llama-src.mjs", src], check=True)
        cpu()
    elif target in ("worker", "profile"):
        from adapt import generate

        generate(buildroot)
    elif target not in ("micro", "stress"):
        raise ValueError(target)
    sp.run([str(here15 / "build.cmd"), str(buildroot), target], check=True)


if __name__ == "__main__":
    with exclusive():
        compile15(sys.argv[1])
