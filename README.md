# Nexus LLM

**Open-source research and infrastructure for running capable LLMs on ordinary consumer hardware — CPU-first,
memory-aware, and fully self-hosted.**

The core of the project is the **Nexus Adaptive Inference Engine** (in development): research into how to manage the
whole inference workload across CPU, RAM and SSD — dense weights, routed experts, KV cache and buffers — so that
models remain usable on limited hardware without changing their outputs. Everything is measured against the
strongest unmodified upstream baseline (llama.cpp) before any improvement is claimed.

On top of the engine, Nexus LLM provides persistent memory, company knowledge, specialists, an OpenAI-compatible API
and Nexus LLM Studio, deployable on [Nexus Server](docs/NEXUS_COMPATIBILITY.md).

> **Status (v0.1, 2026-11-28):** the engine currently runs **unmodified** llama.cpp (build b12774). No original
> inference optimisation exists yet. See [DEVELOPMENT_STATUS](docs/DEVELOPMENT_STATUS.md) for exactly what is
> implemented, compiled and tested, and [ROADMAP](docs/ROADMAP.md) for the research plan.

## Develop

Requirements: Node.js ≥ 22.13 (24 recommended), Windows 10/11 or Linux.

```bash
npm install
npm run typecheck
npm test                 # unit tests; end-to-end tests run when .nxllm-dev/ has the dev engine and models
npm run build
npm run nexus:preflight  # runs Nexus Server's own project analyzer against this repository
```

## Licence

Apache License 2.0. Free for personal and commercial use. Models and the inference engine binaries are downloaded
separately and keep their own licences (see [LICENSE_REGISTRY](docs/LICENSE_REGISTRY.md)).
