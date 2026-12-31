"""Trusted CPU/CUDA LoRA worker. Input is validated JSON data; no user code is executed.

Only the pinned Qwen2.5 0.5B/1.5B and Qwen3 4B Instruct architectures are supported. Base weights stay frozen;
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

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
if os.environ.get("NXLLM_TRAINING_DEVICE") != "cuda":
    os.environ["CUDA_VISIBLE_DEVICES"] = ""


def emit(**values):
    print(json.dumps(values, allow_nan=False), flush=True)


def main():
    if sys.argv[1:] == ["--check"]:
        emit(phase="checking PyTorch import")
    import torch
    import psutil
    import gguf
    from safetensors.torch import save_file, load_file
    if sys.argv[1:] == ["--check"]:
        emit(phase="checking Transformers import")
    from transformers import AutoModelForCausalLM, AutoTokenizer

    if sys.argv[1:] == ["--check"]:
        gpu = os.environ.get("NXLLM_TRAINING_DEVICE") == "cuda"
        if gpu and (not torch.cuda.is_available() or (torch.ones(1, device="cuda") + 1).item() != 2):
            raise RuntimeError("A compatible CUDA GPU and driver are required for this optional runtime.")
        emit(ready=True, python=sys.version.split()[0], device="cuda" if gpu else "cpu", gpuName=torch.cuda.get_device_name(0) if gpu else None, packages={name: importlib.metadata.version(name) for name in ["torch", "transformers", "safetensors", "gguf", "psutil", "setuptools", "accelerate"]})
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
    device_name = request.get("device", "cpu")
    seed = int(request.get("seed", 42))
    retention_weight = float(request.get("retentionWeight", 0))
    if device_name not in ["cpu", "cuda"] or not 0 <= seed <= 2147483647 or not 0 <= retention_weight <= 10:
        raise ValueError("Unsupported training device, seed or retention weight.")
    if device_name == "cuda" and (os.environ.get("NXLLM_TRAINING_DEVICE") != "cuda" or not torch.cuda.is_available() or not torch.cuda.is_bf16_supported()):
        raise RuntimeError("This GPU training path requires the isolated CUDA runtime and a GPU supporting bfloat16.")
    vram_bytes = int(request.get("vramBudgetMb", 8192)) * 1024**2
    if not 4096 * 1024**2 <= vram_bytes <= 12288 * 1024**2:
        raise ValueError("GPU budget must be between 4 and 12 GiB.")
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
        if record.get("purpose", "domain") not in ["domain", "replay"]:
            raise ValueError("Each example purpose must be domain or replay.")
        if not all(isinstance(record[k], str) and 0 < len(record[k]) <= 8000 for k in ["prompt", "response"]):
            raise ValueError("Dataset prompts and responses must be nonempty text within 8000 characters.")
    if retention_weight and not any(r.get("purpose") == "replay" for r in train):
        raise ValueError("Retention regularization requires approved training replay examples.")
    config = json.loads((base / "config.json").read_text())
    architecture = config.get("model_type")
    dimensions = (config.get("hidden_size"), config.get("num_hidden_layers"))
    supported = (architecture == "qwen2" and dimensions in [(896, 24), (1536, 28)]) or (architecture == "qwen3" and dimensions == (2560, 36) and config.get("head_dim") == 128 and config.get("num_key_value_heads") == 8)
    if not supported:
        raise ValueError("This worker only supports the pinned Qwen2.5 0.5B/1.5B and Qwen3 4B Instruct bases.")
    if architecture == "qwen3" and (device_name != "cuda" or vram_bytes < 10240 * 1024**2 or ram_bytes < 6144 * 1024**2):
        raise ValueError("Qwen3 4B training requires CUDA, 10 GiB VRAM budget and 6 GiB host RAM budget plus the existing reserves.")
    if device_name == "cuda":
        free, total = torch.cuda.mem_get_info()
        if free < vram_bytes + 2048 * 1024**2 or vram_bytes > total - 2048 * 1024**2:
            raise MemoryError("GPU training needs its explicit VRAM budget plus a 2 GiB device reserve.")
        torch.cuda.set_per_process_memory_fraction(vram_bytes / total)
        torch.cuda.reset_peak_memory_stats()
        torch.backends.cuda.matmul.allow_tf32 = False
        torch.backends.cudnn.allow_tf32 = False
    process = psutil.Process()
    peak_host = 0

    def guard():
        nonlocal peak_host
        peak_host = max(peak_host, process.memory_info().rss)
        if (output / "cancel.requested").exists():
            raise InterruptedError("Training was cancelled; the last complete checkpoint was retained.")
        if time.monotonic() > deadline:
            raise TimeoutError("Training reached its execution time limit.")
        if psutil.virtual_memory().available < 1536 * 1024**2 or process.memory_info().rss > ram_bytes:
            raise MemoryError("Training stopped because the memory reserve or job budget was reached.")
        if device_name == "cuda" and (torch.cuda.mem_get_info()[0] < 2048 * 1024**2 or torch.cuda.memory_reserved() > vram_bytes):
            raise MemoryError("GPU training stopped at its VRAM budget or 2 GiB device reserve.")

    guard()
    torch.set_num_threads(threads)
    torch.set_num_interop_threads(1)
    torch.manual_seed(seed)
    random.seed(seed)
    emit(phase="loading", device=device_name, trainExamples=len(train), validationExamples=len(held_out))
    tokenizer = AutoTokenizer.from_pretrained(base, local_files_only=True, trust_remote_code=False)
    model = AutoModelForCausalLM.from_pretrained(base, local_files_only=True, trust_remote_code=False, use_safetensors=True, dtype=torch.bfloat16 if device_name == "cuda" else torch.float32, attn_implementation="sdpa", **({"device_map": {"": 0}} if device_name == "cuda" else {}))
    model.config.use_cache = False
    if architecture == "qwen3":
        model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.requires_grad_(False)
    method = request.get("method", "sft")
    if method not in ("sft", "dpo", "int4"):
        raise ValueError("Unsupported method")
    if method == "int4" and (device_name != "cuda" or dimensions != (896, 24)):
        raise ValueError("Experimental INT4 is restricted to CUDA Qwen2.5 0.5B")
    if method == "dpo" and (retention_weight or request.get("parentSha")):
        raise ValueError("Preference training needs a fresh frozen reference")
    alpha = request.get("alpha", rank * 2)
    targets = request.get("targets", ["q_proj", "v_proj"])
    if not targets or len(set(targets)) != len(targets) or set(targets) - {"q_proj", "v_proj"}:
        raise ValueError("Invalid target modules")
    total_base = sum(p.numel() for p in model.parameters())
    dropout = request.get("dropout", 0)
    accumulation = request.get("accumulation", 1)
    batch = request.get("batchSize", 1)
    interval = request.get("validateEvery", steps)
    checkpoint_every = request.get("checkpointEvery", 5)
    patience = request.get("patience", 0)
    threshold = request.get("minDelta", 0)
    if not (1 <= alpha <= 128 and 0 <= dropout < 1 and 1 <= accumulation*batch <= 64 and 1 <= interval <= 2000 and 1 <= checkpoint_every <= 2000):
        raise ValueError("Invalid optimization limits")
    def digest(path):
        with path.open("rb") as stream:
            return hashlib.file_digest(stream, "sha256").hexdigest()

    # Signed symmetric groupwise 4-bit frozen projections. Reconstruct one matrix
    # at a time, including during backward. No straight-through weight gradients.
    class QuantizedProduct(torch.autograd.Function):
        @staticmethod
        def unpack(packed, scales):
            codes = torch.stack((packed >> 4, packed & 15), dim=-1)
            return ((codes.reshape(-1, 64).to(scales.dtype) - 8) * scales).reshape(packed.shape[0], -1)

        @staticmethod
        def forward(ctx, x, packed, scales):
            ctx.save_for_backward(packed, scales)
            return torch.nn.functional.linear(x, QuantizedProduct.unpack(packed, scales))

        @staticmethod
        def backward(ctx, grad):
            return grad @ QuantizedProduct.unpack(*ctx.saved_tensors), None, None

    class PackedLinear(torch.nn.Module):
        def __init__(self, linear):
            super().__init__()
            self.in_features, self.out_features = linear.in_features, linear.out_features
            w = linear.weight.detach().reshape(-1, 64)
            scale = w.abs().amax(dim=1, keepdim=True).clamp(min=1e-8) / 7
            codes = ((w / scale).round().clamp(-7, 7) + 8).byte().view(self.out_features, -1)
            self.register_buffer("packed", (codes[:, ::2] << 4) | codes[:, 1::2])
            self.register_buffer("scale", scale)
            self.bias = linear.bias

        def forward(self, x):
            value = QuantizedProduct.apply(x, self.packed, self.scale)
            return value if self.bias is None else value + self.bias

    if method == "int4":
        for name, module in list(model.named_modules()):
            if name.startswith("model.layers.") and isinstance(module, torch.nn.Linear):
                parent, field = name.rsplit(".", 1)
                setattr(model.get_submodule(parent), field, PackedLinear(module))
        torch.cuda.empty_cache()

    def frozen_digest():
        h = hashlib.sha256()
        for name, tensor in list(model.named_parameters()) + list(model.named_buffers()):
            if tensor.requires_grad or "rotary" in name:
                continue
            h.update(name.encode())
            h.update(tensor.detach().cpu().contiguous().view(torch.uint8).numpy())
        return h.hexdigest()

    class LoRALinear(torch.nn.Module):
        def __init__(self, frozen):
            super().__init__()
            self.base = frozen
            self.a = torch.nn.Parameter(torch.empty(rank, frozen.in_features))
            self.b = torch.nn.Parameter(torch.zeros(frozen.out_features, rank))
            torch.nn.init.kaiming_uniform_(self.a, a=math.sqrt(5))
            self.enabled = True

        def forward(self, values):
            original = self.base(values)
            if not self.enabled:
                return original
            delta = (torch.nn.functional.dropout(values.float(), dropout, self.training) @ self.a.T @ self.b.T) * (alpha / rank)
            return original + delta.to(original.dtype)

    adapters = {}
    for name, module in list(model.named_modules()):
        if re.fullmatch(r"model\.layers\.\d+\.self_attn\.(q_proj|v_proj)", name) and name.split(".")[-1] in targets and isinstance(module, (torch.nn.Linear, PackedLinear)):
            parent, field = name.rsplit(".", 1)
            layer = LoRALinear(module)
            setattr(model.get_submodule(parent), field, layer)
            adapters[name] = layer
    if len(adapters) != config["num_hidden_layers"] * len(targets):
        raise ValueError("The base architecture does not match the expected adapter targets.")
    parameters = [parameter for layer in adapters.values() for parameter in [layer.a, layer.b]]
    model.to(device_name)
    guard()
    frozen = frozen_digest()
    count_trainable=sum(p.numel() for p in parameters)
    emit(phase="initialized",trainableParameters=count_trainable,trainablePercent=100*count_trainable/total_base)
    optimizer_cls = torch.optim.AdamW if request.get("optimizer","adamw") == "adamw" else torch.optim.Adam
    optimizer = optimizer_cls(parameters, lr=learning_rate, weight_decay=request.get("weightDecay",0.01))
    if sum(p.numel() for p in parameters) != sum(p.numel() for p in model.parameters() if p.requires_grad):
        raise ValueError("A parameter outside the adapter is trainable")

    def state():
        return {f"base_model.model.{name}.lora_{suffix}.weight": tensor.detach().cpu().contiguous() for name, layer in adapters.items() for suffix, tensor in [("A", layer.a), ("B", layer.b)]}

    def encode(record):
        prompt = record.get("history", []) + [{"role": "user", "content": record["prompt"]}]
        for i, message in enumerate(prompt):
            if message["role"] != ("user" if i % 2 == 0 else "assistant"):
                raise ValueError("Chat roles must alternate starting with user")
        if any(token in text for token in tokenizer.all_special_tokens for text in [m["content"] for m in prompt]+[record["response"]]):
            raise ValueError("Special tokens in example content are prohibited")
        prefix = tokenizer.apply_chat_template(prompt, tokenize=True, add_generation_prompt=True, return_dict=False)
        full = tokenizer.apply_chat_template(prompt + [{"role": "assistant", "content": record["response"]}], tokenize=True, return_dict=False)
        if full[:len(prefix)] != prefix or len(full) <= len(prefix) or not record["response"].strip():
            raise ValueError("Assistant answer or chat boundary did not survive tokenization")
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
    rejected = []
    if method == "dpo":
        for row in train:
            if not row.get("rejected") or row["response"].strip() == row["rejected"].strip():
                raise ValueError("DPO requires a distinct rejected answer for every training prompt")
            rejected.append(encode(dict(row,response=row["rejected"])))
    preview = [{"tokens": int(x.numel()), "labels": int((y != -100).sum())} for x,y in training]
    if sum(t["tokens"] for t in preview) < request.get("minimumTokens",0):
        raise ValueError("Insufficient eligible training tokens. Review the readiness threshold.")
    emit(phase="tokenized", examples=len(training), tokens=sum(t["tokens"] for t in preview), labels=sum(t["labels"] for t in preview))

    def restore(weights):
        if set(weights) != set(state()):
            raise ValueError("Adapter tensor inventory changed")
        with torch.no_grad():
            for name, layer in adapters.items():
                for key, tensor in [("A",layer.a),("B",layer.b)]:
                    v = weights[f"base_model.model.{name}.lora_{key}.weight"]
                    if v.shape != tensor.shape or not torch.isfinite(v).all():
                        raise ValueError("Invalid adapter tensor")
                    tensor.copy_(v)

    if request.get("parentSha"):
        path = Path(request["parentPath"])
        if digest(path) != request["parentSha"]:
            raise ValueError("Parent checksum mismatch")
        restore(load_file(str(path)))
    initial = {k:v.clone() for k,v in state().items()}
    def fingerprint(weights):
        h = hashlib.sha256()
        for name, tensor in sorted(weights.items()):
            h.update(name.encode())
            h.update(tensor.numpy())
        return h.hexdigest()
    initial_hash = fingerprint(initial)

    def evaluate():
        model.eval()
        total, tokens = 0.0, 0
        with torch.no_grad():
            for inputs, labels in validation:
                guard()
                inputs, labels = inputs.to(device_name), labels.to(device_name)
                loss = model(input_ids=inputs, labels=labels).loss.item()
                count = int((labels[:, 1:] != -100).sum())
                total += loss * count
                tokens += count
        return total / max(1, tokens)

    baseline = evaluate()
    signature_settings = {k: request[k] for k in ["datasetSha256", "rank", "steps", "maxLength", "learningRate", "baseRevision"]}
    # Preserve existing default CPU checkpoints; explicit changes get a new identity.
    if device_name != "cpu" or seed != 42 or retention_weight != 0:
        signature_settings.update(device=device_name, seed=seed, retentionWeight=retention_weight)
    options = ["method","alpha","targets","dropout","weightDecay","optimizer","accumulation","batchSize","validateEvery","checkpointEvery","patience","minDelta","warmup","scheduler","clip","parentSha","beta","epochs","minimumTokens"]
    signature_settings.update({k:request[k] for k in options if k in request})
    if any(k in request for k in options):
        signature_settings.update(torch=torch.__version__, transformers=importlib.metadata.version("transformers"), frozen=frozen, worker=digest(Path(__file__)))
    signature = hashlib.sha256(json.dumps(signature_settings, sort_keys=True).encode()).hexdigest()
    checkpoint = output / "checkpoint.json"
    start, stale, best_step, processed, tokens = 0, 0, 0, 0, 0
    best = math.inf
    best_hash = None
    history = []
    elapsed = 0
    if checkpoint.exists():
        saved = json.loads(checkpoint.read_text())
        if saved["signature"] != signature:
            raise ValueError("Checkpoint configuration differs from this job; it was left untouched.")
        start = int(saved["step"])
        if request.get("method") and (not saved.get("weightsSha") or not saved.get("optimizerSha") or len(saved.get("history",[]))!=start or not 0<start<=steps):
            raise ValueError("Incomplete checkpoint manifest")
        for k, expected in [("weights",f"checkpoint-{start}.safetensors"),("optimizer",f"optimizer-{start}.pt")]:
            if saved[k] != expected or (saved.get(k+"Sha") and digest(output / expected) != saved[k+"Sha"]):
                raise ValueError("Checkpoint integrity failure")
        restore(load_file(str(output / saved["weights"])))
        state_dict = torch.load(output / saved["optimizer"], map_location="cpu", weights_only=True)
        if "rng" in state_dict:
            torch.set_rng_state(state_dict.pop("rng"))
            if device_name == "cuda":
                torch.cuda.set_rng_state(state_dict.pop("cuda_rng"))
        optimizer.load_state_dict(state_dict)
        baseline = saved["baselineLoss"]
        history = saved.get("history", [])
        stale, best_step = saved.get("stale",0), saved.get("bestStep",0)
        best, best_hash = saved.get("best") or math.inf, saved.get("bestHash")
        processed, tokens = saved.get("examples",start), saved.get("tokens",0)
        elapsed = saved.get("elapsed",0)
        emit(phase="resumed", step=start)

    def save_checkpoint(step):
        names = {"weights":f"checkpoint-{step}.safetensors","optimizer":f"optimizer-{step}.pt"}
        snapshot = optimizer.state_dict()
        snapshot["rng"] = torch.get_rng_state()
        if device_name == "cuda":
            snapshot["cuda_rng"] = torch.cuda.get_rng_state()
        checks = {}
        for key, name in names.items():
            temp = output / (name + ".part")
            if key == "weights":
                save_file(state(), str(temp))
            else:
                torch.save(snapshot, temp)
            checks[key+"Sha"] = digest(temp)
            temp.replace(output / name)
        temporary = output / "checkpoint.json.part"
        temporary.write_text(json.dumps(dict(step=step,signature=signature,baselineLoss=baseline,history=history,
            stale=stale,bestStep=best_step,best=best if best_step else None,bestHash=best_hash,examples=processed,
            elapsed=time.monotonic()-started,tokens=tokens,**names,**checks),allow_nan=False))
        temporary.replace(checkpoint)
        for path in output.glob("checkpoint-*.safetensors"):
            n = int(path.stem.split("-")[-1])
            if n not in (step, best_step, step-checkpoint_every):
                for artifact in [path, output / f"optimizer-{n}.pt"]:
                    if artifact.resolve().parent != output:
                        raise ValueError("Unsafe checkpoint path.")
                    artifact.unlink(missing_ok=True)

    def logp(pair):
        x,y = (t.to(device_name) for t in pair)
        mask = y[:,1:] != -100
        scores = model(input_ids=x).logits[:,:-1][mask].float()
        return torch.nn.functional.log_softmax(scores,dim=-1).gather(1,y[:,1:][mask].unsqueeze(1)).sum()

    def dpo(i):
        try:
            model.eval()
            for layer in adapters.values():
                layer.enabled = False
            with torch.no_grad():
                reference = logp(training[i]) - logp(rejected[i])
        finally:
            for layer in adapters.values():
                layer.enabled = True
            model.train()
        delta = logp(training[i]) - logp(rejected[i]) - reference
        return -torch.nn.functional.logsigmoid(request.get("beta",0.1) * delta)

    def supervised(indices):
        width = max(training[i][0].shape[1] for i in indices)
        def pad(t,fill):
            return torch.nn.functional.pad(t,(0,width-t.shape[1]),value=fill)
        inputs = torch.cat([pad(training[i][0],tokenizer.pad_token_id or 0) for i in indices]).to(device_name)
        labels = torch.cat([pad(training[i][1],-100) for i in indices]).to(device_name)
        mask = torch.cat([pad(torch.ones_like(training[i][0]),0) for i in indices]).to(device_name)
        positions = labels[:,1:] != -100
        teacher = None
        if retention_weight:
            replay = torch.tensor([train[i].get("purpose") == "replay" for i in indices],device=device_name)
            positions = positions & replay[:,None]
            if positions.any():
                try:
                    for layer in adapters.values():
                        layer.enabled = False
                    model.eval()
                    with torch.no_grad():
                        teacher = model(input_ids=inputs,attention_mask=mask).logits[:,:-1][positions].float()
                finally:
                    for layer in adapters.values():
                        layer.enabled = True
                    model.train()
        prediction = model(input_ids=inputs,attention_mask=mask,labels=labels)
        loss = prediction.loss
        if teacher is not None:
            student = prediction.logits[:,:-1][positions].float()
            loss = loss + retention_weight * torch.nn.functional.kl_div(torch.nn.functional.log_softmax(student,dim=-1),torch.nn.functional.softmax(teacher,dim=-1),reduction="batchmean")
        return loss

    @torch.no_grad()
    def preferences():
        model.eval()
        wins, margins = 0, []
        for row,pair in zip(held_out,validation):
            if not row.get("rejected"):
                continue
            guard()
            negative=encode(dict(row,response=row["rejected"]))
            margin=(logp(pair)-logp(negative)).item()
            wins+=int(margin>0)
            margins.append(margin)
        return {"wins":wins,"margins":margins}

    preference_before = None
    if method=="dpo":
        for layer in adapters.values():
            layer.enabled = False
        try:
            preference_before = preferences()
        finally:
            for layer in adapters.values():
                layer.enabled = True
    started = time.monotonic()-elapsed
    deadline -= elapsed
    last_loss = history[-1]["loss"] if history else None
    completed = start
    if not math.isfinite(baseline):
        raise ValueError("Nonfinite baseline loss")
    warmup = request.get("warmup",0)
    if request.get("epochs"):
        steps = min(steps, math.ceil(request["epochs"]*len(training)/(batch*accumulation)))
    for index in range(start, steps):
        if patience and stale >= patience:
            break
        guard()
        model.train()
        rate = learning_rate * min(1,(index+1)/max(1,warmup))
        if request.get("scheduler") == "linear" and index >= warmup:
            rate *= (steps-index)/max(1,steps-warmup)
        for group in optimizer.param_groups:
            group["lr"] = rate
        optimizer.zero_grad(set_to_none=True)
        last_loss = 0
        for micro in range(accumulation):
            indices = [(processed+k)%len(training) for k in range(batch)]
            loss = (torch.stack([dpo(i) for i in indices]).mean() if method=="dpo" else supervised(indices)) / accumulation
            if not torch.isfinite(loss):
                raise ValueError("Training produced a non-finite loss.")
            loss.backward()
            last_loss += loss.detach().item()
            processed += batch
            tokens += sum(preview[i]["tokens"]+(rejected[i][0].numel() if rejected else 0) for i in indices)
            del loss
        grad = float(torch.nn.utils.clip_grad_norm_(parameters, request.get("clip",1.0),error_if_nonfinite=True))
        previous = [p.detach().clone() for p in parameters]
        optimizer.step()
        norm = torch.stack([(v-p.detach()).square().sum() for v,p in zip(previous,parameters)]).sum().sqrt().item()
        del previous
        if not math.isfinite(norm) or norm == 0:
            raise ValueError("Non-finite or zero optimizer update")
        completed = index+1
        guard()
        validation_loss = None
        if completed % interval == 0 or completed == steps:
            validation_loss = evaluate()
            if not math.isfinite(validation_loss):
                raise ValueError("Nonfinite validation loss")
            if validation_loss < best - threshold:
                best, stale, best_step = validation_loss, 0, completed
                best_hash = fingerprint(state())
            else:
                stale += 1
        elapsed = time.monotonic()-started
        event = dict(step=completed,loss=last_loss,gradientNorm=grad,updateNorm=norm,learningRate=rate,
                     validation=validation_loss,tokens=tokens,examples=processed,epoch=processed/len(training),
                     elapsedSeconds=round(elapsed,3),tokensPerSecond=tokens/max(elapsed,0.001),
                     memoryBytes=process.memory_info().rss,vramBytes=torch.cuda.memory_reserved() if device_name=="cuda" else 0)
        history.append(event)
        pause = (output / "pause.requested").exists() and completed < steps
        saved_now = pause or completed%checkpoint_every==0 or validation_loss is not None
        if saved_now:
            save_checkpoint(completed)
        emit(phase="training",totalSteps=steps,remainingSeconds=(steps-completed)*elapsed/completed,
             **({"lastCheckpoint":completed} if saved_now else {}), **event)
        if pause:
            raise InterruptedError("Paused at a complete checkpoint")

    guard()
    if best_step:
        chosen = load_file(str(output / f"checkpoint-{best_step}.safetensors"))
        if fingerprint(chosen)!=best_hash:
            raise ValueError("Best checkpoint changed")
        restore(chosen)
    validation_loss = evaluate()
    final_hash = fingerprint(state())
    if not math.isfinite(validation_loss) or final_hash == initial_hash or frozen_digest()!=frozen:
        raise ValueError("Invalid validation, unchanged adapter or altered frozen weights.")
    save_file(state(), str(output / "adapter_model.safetensors.part"))
    (output / "adapter_model.safetensors.part").replace(output / "adapter_model.safetensors")
    (output / "adapter_config.json").write_text(json.dumps({"peft_type": "LORA", "task_type": "CAUSAL_LM", "base_model_name_or_path": request["baseRepo"], "revision": request["baseRevision"], "r": rank, "lora_alpha": alpha, "target_modules": targets, "lora_dropout": dropout, "bias": "none", "inference_mode": True}, indent=2))
    adapter_path = output / "adapter.gguf.part"
    writer = gguf.GGUFWriter(str(adapter_path), architecture)
    writer.add_type(gguf.GGUFType.ADAPTER)
    writer.add_string("adapter.type", "lora")
    writer.add_float32("adapter.lora.alpha", float(alpha))
    for name, layer in adapters.items():
        match = re.fullmatch(r"model\.layers\.(\d+)\.self_attn\.(q_proj|v_proj)", name)
        target = "attn_q" if match[2] == "q_proj" else "attn_v"
        prefix = f"blk.{match[1]}.{target}.weight"
        writer.add_tensor(prefix + ".lora_a", layer.a.detach().cpu().numpy().astype("float32"))
        writer.add_tensor(prefix + ".lora_b", layer.b.detach().cpu().numpy().astype("float32"))
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    adapter_path.replace(output / "adapter.gguf")
    metrics = {"baselineValidationLoss": baseline, "adapterValidationLoss": validation_loss, "validationDelta": validation_loss - baseline, "trainingLoss": last_loss, "steps": completed, "trainExamples": len(train), "validationExamples": len(held_out), "trainableParameters": sum(p.numel() for p in parameters), "adapterNorm": sum(float(layer.b.detach().square().sum()) for layer in adapters.values()) ** 0.5, "datasetSha256": request["datasetSha256"], "baseRevision": request["baseRevision"], "device": "cpu", "validationMethod": "held-out assistant-token cross-entropy; not a general quality guarantee"}
    if method=="dpo":
        metrics.update(preferenceBefore=preference_before,preferenceAfter=preferences())
    metrics.update(method=method, initialFingerprint=initial_hash, finalFingerprint=final_hash,
                   frozenFingerprint=frozen, frozenUnchanged=True, totalBaseParameters=total_base,
                   trainablePercent=100*sum(p.numel() for p in parameters)/total_base,
                   deltaNorm=sum((tensor-initial[k]).square().sum().item() for k,tensor in state().items())**0.5,
                   tokens=tokens, examples=processed, history=history, resumedAt=start, tokenization=preview[:12],
                   elapsedSeconds=time.monotonic()-started, bestStep=best_step, earlyStopped=completed<steps,
                   checkpointSha256=digest(checkpoint), tensorSha256=digest(output/"adapter_model.safetensors"),
                   workerSha256=digest(Path(__file__)), python=sys.version.split()[0],
                   cuda=torch.version.cuda, gpu=torch.cuda.get_device_name() if device_name=="cuda" else None,
                   packedLayers=sum(isinstance(m,PackedLinear) for m in model.modules()),
                   adapterBytes=(output/"adapter.gguf").stat().st_size)
    metrics.update(device=device_name, seed=seed, retentionWeight=retention_weight, replayExamples=sum(r.get("purpose") == "replay" for r in train), peakHostBytes=peak_host, torchVersion=torch.__version__, transformersVersion=importlib.metadata.version("transformers"),
                   peakVramBytes=torch.cuda.max_memory_reserved() if device_name == "cuda" else 0, dtype="bfloat16 base / float32 adapters" if device_name == "cuda" else "float32")
    if method=="int4":
        metrics["dtype"]="signed packed INT4 decoder / BF16 embeddings and compute / FP32 adapters"
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2, allow_nan=False))
    emit(phase="complete", **{k:v for k,v in metrics.items() if k!="history"})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        emit(phase="failed", error=str(error))
        sys.exit(1)
