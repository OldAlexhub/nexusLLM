"""Trusted CPU LoRA worker. Input is validated JSON data; no user code is executed.

Only the pinned Qwen2.5 0.5B architecture is supported. Base weights stay frozen;
q_proj/v_proj low-rank parameters are trained and exported as a GGUF adapter.
"""
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import random
import re
import sys
import time

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false", CUDA_VISIBLE_DEVICES="")


def emit(**values):
    print(json.dumps(values, allow_nan=False), flush=True)


def main():
    import torch
    import psutil
    import gguf
    from safetensors.torch import save_file, load_file
    from transformers import AutoModelForCausalLM, AutoTokenizer

    if sys.argv[1:] == ["--check"]:
        emit(ready=True, python=sys.version.split()[0], device="cpu", packages={name: importlib.metadata.version(name) for name in ["torch", "transformers", "safetensors", "gguf", "psutil"]})
        return

    request = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    base = Path(request["basePath"]).resolve()
    dataset = Path(request["datasetPath"]).resolve()
    output = Path(request["outputPath"]).resolve()
    output.mkdir(parents=True, exist_ok=True)
    # OS-owned lock is released even on a hard kill; a stale runner cannot write
    # a checkpoint concurrently with its replacement.
    checkpoint_lock = (output / "worker.lock").open("a+b")
    if checkpoint_lock.tell() == 0:
        checkpoint_lock.write(b"0")
        checkpoint_lock.flush()
    checkpoint_lock.seek(0)
    try:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(checkpoint_lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(checkpoint_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        raise RuntimeError("Another training worker still owns this checkpoint. Resume after it stops.")
    rank = int(request["rank"])
    steps = int(request["steps"])
    threads = int(request["threads"])
    max_length = int(request["maxLength"])
    learning_rate = float(request["learningRate"])
    ram_bytes = int(request["ramBudgetMb"]) * 1024**2
    deadline = time.monotonic() + int(request["timeoutSeconds"])
    if not (1 <= rank <= 16 and 1 <= steps <= 2000 and 1 <= threads <= 8 and 32 <= max_length <= 512 and 0 < learning_rate <= 0.01):
        raise ValueError("Training parameters are outside supported bounds.")
    if hashlib.sha256(dataset.read_bytes()).hexdigest() != request["datasetSha256"]:
        raise ValueError("The dataset changed after validation.")
    records = [json.loads(line) for line in dataset.read_text(encoding="utf-8").splitlines() if line.strip()]
    train = [r for r in records if r["split"] == "train"]
    held_out = [r for r in records if r["split"] == "validation"]
    if len(train) < 2 or len(held_out) < 2 or len(records) > 10000:
        raise ValueError("Provide at least two training and two held-out examples.")
    if {r["prompt"].strip().casefold() for r in train} & {r["prompt"].strip().casefold() for r in held_out}:
        raise ValueError("Training and validation prompts overlap.")
    for record in records:
        if not all(isinstance(record[k], str) and 0 < len(record[k]) <= 8000 for k in ["prompt", "response"]):
            raise ValueError("Dataset prompts and responses must be nonempty text within 8000 characters.")
    config = json.loads((base / "config.json").read_text())
    if config.get("model_type") != "qwen2" or config.get("hidden_size") != 896 or config.get("num_hidden_layers") != 24:
        raise ValueError("This worker only supports the pinned Qwen2.5 0.5B base.")
    process = psutil.Process()

    def guard():
        if (output / "cancel.requested").exists():
            raise InterruptedError("Training was cancelled; the last complete checkpoint was retained.")
        if time.monotonic() > deadline:
            raise TimeoutError("Training reached its execution time limit.")
        if psutil.virtual_memory().available < 1536 * 1024**2 or process.memory_info().rss > ram_bytes:
            raise MemoryError("Training stopped because the memory reserve or job budget was reached.")

    guard()
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    torch.manual_seed(42)
    random.seed(42)
    emit(phase="loading", device="cpu", trainExamples=len(train), validationExamples=len(held_out))
    tokenizer = AutoTokenizer.from_pretrained(base, local_files_only=True, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(base, local_files_only=True, trust_remote_code=False, use_safetensors=True, torch_dtype=torch.float32, attn_implementation="sdpa")
    model.config.use_cache = False
    model.requires_grad_(False)
    alpha = rank * 2

    class LoRALinear(torch.nn.Module):
        def __init__(self, frozen):
            super().__init__()
            self.base = frozen
            self.a = torch.nn.Parameter(torch.empty(rank, frozen.in_features))
            self.b = torch.nn.Parameter(torch.zeros(frozen.out_features, rank))
            torch.nn.init.kaiming_uniform_(self.a, a=math.sqrt(5))

        def forward(self, values):
            return self.base(values) + (values @ self.a.T @ self.b.T) * (alpha / rank)

    adapters = {}
    for name, module in list(model.named_modules()):
        if re.fullmatch(r"model\.layers\.\d+\.self_attn\.(q_proj|v_proj)", name) and isinstance(module, torch.nn.Linear):
            parent, field = name.rsplit(".", 1)
            layer = LoRALinear(module)
            setattr(model.get_submodule(parent), field, layer)
            adapters[name] = layer
    if len(adapters) != 48:
        raise ValueError("The base architecture does not match the expected adapter targets.")
    parameters = [parameter for layer in adapters.values() for parameter in [layer.a, layer.b]]
    optimizer = torch.optim.AdamW(parameters, lr=learning_rate, weight_decay=0.01)

    def state():
        return {f"base_model.model.{name}.lora_{suffix}.weight": tensor.detach().cpu().contiguous() for name, layer in adapters.items() for suffix, tensor in [("A", layer.a), ("B", layer.b)]}

    def encode(record):
        prompt = [{"role": "user", "content": record["prompt"]}]
        prefix = tokenizer.apply_chat_template(prompt, tokenize=True, add_generation_prompt=True)
        full = tokenizer.apply_chat_template(prompt + [{"role": "assistant", "content": record["response"]}], tokenize=True)
        if len(prefix) >= max_length - 2:
            raise ValueError("A prompt exceeds the configured sequence length. Shorten it or increase the length.")
        # Never silently truncate the approved target response.
        if len(full) > max_length:
            raise ValueError("An example exceeds the configured sequence length. Shorten it or increase the length.")
        inputs = torch.tensor([full], dtype=torch.long)
        labels = inputs.clone()
        labels[:, :len(prefix)] = -100
        return inputs, labels

    training = [encode(record) for record in train]
    validation = [encode(record) for record in held_out]

    def evaluate():
        model.eval()
        total, tokens = 0.0, 0
        with torch.no_grad():
            for inputs, labels in validation:
                guard()
                loss = model(input_ids=inputs, labels=labels).loss.item()
                count = int((labels[:, 1:] != -100).sum())
                total += loss * count
                tokens += count
        return total / max(1, tokens)

    baseline = evaluate()
    signature = hashlib.sha256(json.dumps({k: request[k] for k in ["datasetSha256", "rank", "steps", "maxLength", "learningRate", "baseRevision"]}, sort_keys=True).encode()).hexdigest()
    checkpoint = output / "checkpoint.json"
    start = 0
    if checkpoint.exists():
        saved = json.loads(checkpoint.read_text())
        if saved["signature"] != signature:
            raise ValueError("Checkpoint configuration differs from this job; it was left untouched.")
        start = saved["step"]
        weights = load_file(str(output / saved["weights"]))
        with torch.no_grad():
            for name, layer in adapters.items():
                layer.a.copy_(weights[f"base_model.model.{name}.lora_A.weight"])
                layer.b.copy_(weights[f"base_model.model.{name}.lora_B.weight"])
        optimizer.load_state_dict(torch.load(output / saved["optimizer"], map_location="cpu", weights_only=True))
        baseline = saved["baselineLoss"]
        emit(phase="resumed", step=start)

    def save_checkpoint(step):
        weights_name, optimizer_name = f"checkpoint-{step}.safetensors", f"optimizer-{step}.pt"
        save_file(state(), str(output / (weights_name + ".part")))
        (output / (weights_name + ".part")).replace(output / weights_name)
        torch.save(optimizer.state_dict(), output / (optimizer_name + ".part"))
        (output / (optimizer_name + ".part")).replace(output / optimizer_name)
        temporary = output / "checkpoint.json.part"
        temporary.write_text(json.dumps({"step": step, "signature": signature, "weights": weights_name, "optimizer": optimizer_name, "baselineLoss": baseline}))
        temporary.replace(checkpoint)
        # Retain the newest two complete checkpoints, never touch files outside this job directory.
        old = sorted(output.glob("checkpoint-*.safetensors"), key=lambda path: int(path.stem.split("-")[-1]))[:-2]
        for path in old:
            old_step = path.stem.split("-")[-1]
            for artifact in [path, output / f"optimizer-{old_step}.pt"]:
                if artifact.resolve().parent != output:
                    raise ValueError("Unsafe checkpoint path.")
                artifact.unlink(missing_ok=True)

    started = time.monotonic()
    last_loss = None
    for index in range(start, steps):
        guard()
        model.train()
        inputs, labels = training[index % len(training)]
        optimizer.zero_grad(set_to_none=True)
        loss = model(input_ids=inputs, labels=labels).loss
        if not torch.isfinite(loss):
            raise ValueError("Training produced a non-finite loss.")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(parameters, 1.0)
        optimizer.step()
        last_loss = float(loss.detach())
        if (index + 1) % 5 == 0 or index + 1 == steps:
            save_checkpoint(index + 1)
        emit(phase="training", step=index + 1, totalSteps=steps, loss=last_loss, elapsedSeconds=round(time.monotonic() - started, 2), memoryBytes=process.memory_info().rss)

    guard()
    validation_loss = evaluate()
    if not math.isfinite(validation_loss):
        raise ValueError("Held-out evaluation produced a non-finite loss.")
    save_file(state(), str(output / "adapter_model.safetensors.part"))
    (output / "adapter_model.safetensors.part").replace(output / "adapter_model.safetensors")
    (output / "adapter_config.json").write_text(json.dumps({"peft_type": "LORA", "task_type": "CAUSAL_LM", "base_model_name_or_path": request["baseRepo"], "revision": request["baseRevision"], "r": rank, "lora_alpha": alpha, "target_modules": ["q_proj", "v_proj"], "bias": "none", "inference_mode": True}, indent=2))
    adapter_path = output / "adapter.gguf.part"
    writer = gguf.GGUFWriter(str(adapter_path), "qwen2")
    writer.add_type(gguf.GGUFType.ADAPTER)
    writer.add_string("adapter.type", "lora")
    writer.add_float32("adapter.lora.alpha", float(alpha))
    for name, layer in adapters.items():
        match = re.fullmatch(r"model\.layers\.(\d+)\.self_attn\.(q_proj|v_proj)", name)
        target = "attn_q" if match[2] == "q_proj" else "attn_v"
        prefix = f"blk.{match[1]}.{target}.weight"
        writer.add_tensor(prefix + ".lora_a", layer.a.detach().numpy().astype("float32"))
        writer.add_tensor(prefix + ".lora_b", layer.b.detach().numpy().astype("float32"))
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    adapter_path.replace(output / "adapter.gguf")
    metrics = {"baselineValidationLoss": baseline, "adapterValidationLoss": validation_loss, "validationDelta": validation_loss - baseline, "trainingLoss": last_loss, "steps": steps, "trainExamples": len(train), "validationExamples": len(held_out), "trainableParameters": sum(p.numel() for p in parameters), "adapterNorm": sum(float(layer.b.detach().square().sum()) for layer in adapters.values()) ** 0.5, "datasetSha256": request["datasetSha256"], "baseRevision": request["baseRevision"], "device": "cpu", "validationMethod": "held-out assistant-token cross-entropy; not a general quality guarantee"}
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2, allow_nan=False))
    emit(phase="complete", **metrics)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        emit(phase="failed", error=str(error))
        sys.exit(1)
