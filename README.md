# Nexus LLM

**Open-source research and infrastructure for running capable LLMs on ordinary consumer hardware — CPU-first,
memory-aware, and fully self-hosted.**

The core of the project is the **Nexus Adaptive Inference Engine** (in development): research into how to manage the
whole inference workload across CPU, RAM and SSD — dense weights, routed experts, KV cache and buffers — so that
models remain usable on limited hardware without changing their outputs. Everything is measured against the
strongest unmodified upstream baseline (llama.cpp) before any improvement is claimed.

On top of the engine, Nexus LLM provides persistent memory, company knowledge, specialists, an OpenAI-compatible API
and Nexus LLM Studio, deployable on [Nexus Server](docs/NEXUS_COMPATIBILITY.md).

> **Development status (v0.2, 2026-11-28):** React Studio, PostgreSQL migrations, company specialists,
> knowledge, memory and real browser CPU inference are implemented and tested locally. Production deployment
> and server verification are performed by the owner. Small-model CPU LoRA training, checkpoint recovery, approved adapter inference, bounded agent tasks, schedules and repeatable evaluations have local tests. Development now uses `main` at the owner's request. The inference runtime remains unmodified llama.cpp b12774; no native speedup is claimed.
> See [development status](docs/DEVELOPMENT_STATUS.md), [deployment guide](docs/DEPLOYMENT_GUIDE.md),
> [Nexus compatibility](docs/NEXUS_COMPATIBILITY.md), and [research roadmap](docs/ROADMAP.md).

## Develop

Requirements: Node.js >=22.13, PostgreSQL binaries (18 used in tests), and Microsoft Edge for browser tests.
Set `NXLLM_TEST_PG_BIN` if PostgreSQL is installed outside `C:/Program Files/PostgreSQL/18/bin`.
Tests create a disposable cluster and never use a production DATABASE_URL.

```bash
npm ci
npm run build
npm test
npm run nexus:preflight
npm run dev
```

On the development workstation, `npm run dev` creates a private PostgreSQL cluster and complete ignored
configuration with generated credentials. If `.env` already exists it is preserved and the development
configuration is written to `.env.development.local`. It never installs a service on SERVER-OAH.
Open http://127.0.0.1:8787 and use the setup code in the local application logs. Model weights remain outside Git.
Production consumes Nexus-injected environment variables; local configuration is not a production substitute.

## Licence

Apache License 2.0. Free for personal and commercial use. Models and the inference engine binaries are downloaded
separately and keep their own licences (see [LICENSE_REGISTRY](docs/LICENSE_REGISTRY.md)).
