"""Test-only fault. No hooks, flags or fault injection paths in the shipped worker."""
import json
import os
from pathlib import Path
import hashlib
import runpy
import sys
import tempfile

root = Path.cwd()
lab = root / ".nxllm-dev/phase8-lab"
report = json.loads((root / "benchmarks/results/phase8-experiments.json").read_text("utf8"))
trial = report["trials"]["A"]
path, = lab.glob("training/*/runs/" + trial["id"] + "/request.json")
request = json.loads(path.read_text("utf8"))
assert request["datasetSha256"] == trial["metrics"]["datasetSha256"]
assert request["method"] == "sft"
assert Path(request["datasetPath"]).resolve().is_relative_to(lab.resolve())
assert Path(request["basePath"]).resolve() == (root / ".nxllm-dev/models/training-base/qwen2.5-0.5b-instruct").resolve()
os.environ["NXLLM_TRAINING_DEVICE"] = "cuda"
import torch
real = torch.optim.AdamW.step
count = 0

def fault(self, *args, **kwargs):
    global count
    result = real(self, *args, **kwargs)
    count += 1
    if count == 3:
        with torch.no_grad():
            self.param_groups[0]["params"][0].fill_(float("nan"))
    return result

torch.optim.AdamW.step = fault
with tempfile.TemporaryDirectory(dir=lab) as tmp:
    d = Path(tmp)
    request["outputPath"] = tmp
    (d / "request.json").write_text(json.dumps(request))
    sys.argv = ["worker", str(d / "request.json")]
    worker = root / "apps/server/src/modules/training/training-worker.py"
    try:
        runpy.run_path(str(worker))["main"]()
        raise AssertionError("Failure expected")
    except ValueError as error:
        assert "Non-finite" in str(error), error
        checkpoint = json.loads((d / "checkpoint.json").read_text())
        assert checkpoint["step"] == 2
        for field in ("weights", "optimizer"):
            assert hashlib.sha256((d / checkpoint[field]).read_bytes()).hexdigest() == checkpoint[field+"Sha"]
        assert not (d / "adapter.gguf").exists()
        out = {"worker":hashlib.sha256(worker.read_bytes()).hexdigest(),"updatesAttempted":count, "error":str(error), "preserved":checkpoint,"exported":False}
        (root / "benchmarks/results/phase8-instability.json").write_text(json.dumps(out,indent=2)+"\n")
        print("Verified failure and intact checkpoint",count)
