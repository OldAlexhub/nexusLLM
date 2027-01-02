# Velocity in Studio

All three switches default to off. The two browser controls work with the existing chat stream. The server switch operates independently. None changes model selection, generation parameters or the request body.

## Reading a reply

Open **AI Workspace → General assistant → Model & tools** outside a project. Select either option, choose **Done** and send a text message. Expand **Velocity** below the latest completed reply.

- **Show reply timings** measures from Send or Regenerate to receipt of the first nonblank answer text and to the final completion event. This includes conversation creation when necessary, transport and any automatic continuations. The first reading measures arrival at Studio, before browser paint. Server first activity uses the existing TTFT field, which can include hidden reasoning. Server total ends on the server's own clock. Missing or invalid fields display as unavailable.
- **Compare consecutive replies** records a baseline and then shows previous and latest browser times and their signed differences in milliseconds. Compare similar tasks. Prompt size, context, load, worker state and order can all change independently. The offline public-header example in the dialog illustrates these limits. There is no cache-hit signal, verified worker identity or reliable useful-token trace. No token rates are estimated from chunks.

Each attempt starts with fresh clocks. Only completed general text streams with a valid model, adapter selection, effort and visible answer qualify. Failed, cancelled, synthetic and truncated streams cannot replace the baseline. Regeneration is a separate attempt. Switching chat, changing local configuration or toggling either switch clears readings and invalidates any in-flight measurement. A different admitted model, adapter or effort starts a new comparison. Unobserved server configuration changes cannot be detected.

Timing state stays in the mounted workspace. Only the current configuration and measurements, including the preceding comparable pair of times, are needed. The feature never saves message text, emits telemetry or writes storage. Clear both checks to stop, or leave the workspace view. Reloading starts with both off.

## Optional server preparation

For an authorized server launch, set the process environment variable `NXLLM_VELOCITY_FRAGMENTS=1` to enable request-local fragment reuse in personal Studio chat. Unset it or use `0` and restart that process to roll back. All values except the literal `1` select the original renderers. The browser cannot enable this through the API.

After memory revalidation, ChatService.prepare fits context synchronously. It reuses the last rendering of each unchanged attachment, knowledge and memory block within that pass. Trimming replaces the source list, which invalidates attachment and knowledge fragments including citation offsets. Memory removal changes the count. These keys are valid only while entries stay unchanged, the memory list only shrinks by popping and no asynchronous work intervenes. Revisit invalidation before changing these invariants. Authorization, retrieval, budgeting, oversized-file rejection and the stock engine remain in place. No fragment survives across requests. There is no shared KV, prefix or answer cache.

## Offline checks

From the repository root with locked dependencies installed, run

```sh
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run tests/unit/velocity.test.ts
node node_modules/vite/bin/vite.js build --config apps/studio/vite.config.ts
node tests/velocity-smoke.mjs
```

The last command uses Playwright Chromium or a local browser executable specified by `VELOCITY_BROWSER`. It intercepts all page requests and serves only local assets and mock responses.

The preparation fixture uses a fake lease and compares serialized generation parameters, citations and dropped-message counts byte for byte. With one attachment, one knowledge hit and one memory, attachment text reads fell from 7 to 3 and memory detail serializations from 4 to 1. These counts describe redundant work in that fixture. No inference or end-to-end speed improvement was measured.
