# Nexus LLM — Implementation Plan

Milestones are vertical slices that run and are tested. Status lives in [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Milestone 1 — Functional foundation (Phase 1)

1. Repository scaffold: Apache-2.0, npm project laid out for Nexus detection (`fastify` at root, `start`, `build`,
   lock file, no forbidden top-level folder names).
2. Core: config (`NXLLM_*`), paths (storage/models/runtime derivation and validation), SQLite + migrations,
   structured logging, error model.
3. Security: users, scrypt, sessions, TOTP, RBAC, secret box, audit chain, rate limits, first-run setup code.
4. Engine: hardware probe, GGUF parser, pinned runtime installer (SHA-256, `tar -m`), worker pool (budget,
   LRU eviction, idle unload, queueing, orphan reaping).
5. Model Manager: curated catalog, resumable verified downloads as jobs, server-path import, removal.
6. Jobs: durable queue + leader lease.
7. Chat: conversations, streaming, cancellation, regeneration, export, search.
8. Gateway: `/v1/models`, `/v1/chat/completions` (stream + non-stream), `/v1/embeddings`, API keys.
9. Studio: setup, sign-in, Home, AI Workspace, Model Manager, API Center, Activity, Settings.
10. Nexus adapter: detection preflight using Nexus's analyzer; release simulation; deployment guide.

**Exit criteria**: tests pass; a real model streams through Studio and through the OpenAI-compatible API on CPU;
Nexus's analyzer recognises the repository as intended.

## Milestone 2 — Persistent intelligence (Phase 2)

Knowledge bases (txt, md, csv, json, html, code; PDF/DOCX next), chunking, local embeddings, FTS5 + vector
hybrid retrieval with RRF, citations, document versioning/replacement/deletion; memory (scoped records,
retrieval, correction, deletion, export, "remember …" capture).

## Milestone 3 — Specialist factory (Phase 3)

Templates, five-step wizard (describe → knowledge → specialize → test → publish), agent versions and rollback,
agent-specific API routes and keys, generated API docs and OpenAPI, tenant isolation tests with two companies.

## Later milestones

Phases 4–8 as in the product requirements: tool registry and autonomous execution; coding and reasoning;
training (Python worker, LoRA via PEFT, CPU first, optional GPU worker); advanced inference research (expert
cache, prefetching, benchmarks against unmodified llama.cpp); production hardening and live Nexus testing.

## Engineering rules

* No fake functionality: unbuilt areas are labelled *Planned* in Studio and have no action buttons.
* Never download large models automatically; show disk/RAM/licence before every install.
* Every claim in BENCHMARKS.md is reproducible with a committed script.
