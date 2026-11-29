// nexus-trace (v3): records Mixture-of-Experts routing during real inference (chunked prefill + greedy decode) and,
// optionally, what gate-lookahead predictors would have chosen. It only OBSERVES: the model's own router output
// (ffn_moe_topk) drives the computation; predictions are computed beside it and never fed back.
//
// Prediction points (each uses only tensors already computed at that point plus static model weights):
//   P1  at l_out(l-1)   -> layer l : top-M of W_gate[l] · (RMSNorm(l_out[l-1]) ⊙ ffn_norm[l])     (1 layer ahead)
//   P2  at ffn_inp(l-1) -> layer l : same, from the residual BEFORE layer l-1's MoE                (earlier: + MoE(l-1))
//   P3  at l_out(l-2)   -> layer l : same, two layers ahead
//
// Usage:
//   nexus-trace -m model.gguf --prompt-file prompt.txt -n 64 -t 8 -c 4096 --trace-out run.nxtr [--lookahead]
//               [--hook topk]   observe routing only (lightest callback)    [--no-trace]  no callback at all
//
// Trace v3 (little-endian): header "NXTR", u32 version=3, n_layer, n_expert, k, flags(bit0 lookahead), n_prompt, M
//   records: u32 token, u16 layer, u8 phase(0 prefill,1 decode), u8 kind, u16 slot[M]
//   kind 0 actual (k sorted ids, rest 0xFFFF) | 1/2/3 P1/P2/P3 ranked predictions (M ids, best first)
//   kind 10/11/12: u64 prediction start, ready times for P1/P2/P3 (target token/layer)
//   kind 9 timing for (token, layer): slot[0..11] = u64 µs since start of: ffn_inp, ffn_moe_topk, l_out
#include "arg.h"
#include "common.h"
#include "log.h"
#include "llama.h"
#include "ggml.h"
#include "ggml-backend.h"
#include "gguf.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <clocale>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <numeric>
#include <sstream>
#include <string>
#include <vector>

#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#include <psapi.h>
#else
#include <sys/resource.h>
#endif

using clk = std::chrono::steady_clock;

struct Trace {
    FILE * out = nullptr;
    int n_layer = 0, n_expert = 0, k = 0, M = 0, n_embd = 0;
    bool lookahead = false, topk_only = false, failed = false;
    float eps = 1e-6f;
    std::vector<std::vector<float>> norm_w, gate_w;  // per layer: ffn_norm [n_embd], gate [n_expert x n_embd]
    uint32_t base_token = 0;
    uint32_t batch_tokens = 1;
    uint8_t phase = 0;
    clk::time_point t0;
    // timing per (token, layer): ffn_inp, topk, l_out (µs since t0)
    std::map<std::pair<uint32_t, int>, std::array<uint64_t, 3>> timing;
    double pred_us = 0;
    uint64_t pred_count = 0, records = 0;
};

static void write_record(Trace & tr, uint32_t tok, uint16_t layer, uint8_t kind, const uint16_t * slots) {
    fwrite(&tok, 4, 1, tr.out);
    fwrite(&layer, 2, 1, tr.out);
    fwrite(&tr.phase, 1, 1, tr.out);
    fwrite(&kind, 1, 1, tr.out);
    fwrite(slots, 2, tr.M, tr.out);
    tr.records++;
}

static int layer_of(const char * name, const char * prefix) {
    const size_t n = strlen(prefix);
    if (strncmp(name, prefix, n) != 0 || name[n] != '-') return -1;
    return atoi(name + n + 1);
}

template <typename T> static T at2(const ggml_tensor * t, int64_t i0, int64_t i1) {
    return *(const T *)((const char *)t->data + i0 * t->nb[0] + i1 * t->nb[1]);
}

static uint64_t now_us(const Trace & tr) {
    return (uint64_t)std::chrono::duration_cast<std::chrono::microseconds>(clk::now() - tr.t0).count();
}

static uint32_t token_at(const Trace & tr, const ggml_tensor * t, int64_t j) {
    // common_batch_get_one requests logits only for its last token. The last layer may prune all other rows.
    return tr.base_token + (t->ne[1] == 1 ? tr.batch_tokens - 1 : (uint32_t)j);
}

// Ranked top-M experts of layer `target` from residual-stream vectors `t` (F32 [n_embd, ntok]).
static void predict(Trace & tr, const ggml_tensor * t, int target, uint8_t kind) {
    if (target < 0 || target >= tr.n_layer || tr.gate_w[target].empty() || t->ne[0] != tr.n_embd) return;
    const auto t_start = clk::now();
    const int64_t n = t->ne[0], ntok = t->ne[1];
    std::vector<float> x(n), logits(tr.n_expert);
    std::vector<int> idx(tr.n_expert);
    std::vector<uint16_t> slots(tr.M, 0xFFFF);
    const auto & nw = tr.norm_w[target];
    const auto & g = tr.gate_w[target];
    for (int64_t j = 0; j < ntok; j++) {
        const uint64_t start_us = now_us(tr);
        const float * h = (const float *)((const char *)t->data + j * t->nb[1]);
        double ss = 0;
        for (int64_t i = 0; i < n; i++) ss += (double)h[i] * h[i];
        const float scale = 1.0f / std::sqrt((float)(ss / n) + tr.eps);
        for (int64_t i = 0; i < n; i++) x[i] = h[i] * scale * nw[i];
        for (int e = 0; e < tr.n_expert; e++) {
            const float * row = g.data() + (size_t)e * n;
            float s = 0;
            for (int64_t i = 0; i < n; i++) s += row[i] * x[i];
            logits[e] = s;
        }
        std::iota(idx.begin(), idx.end(), 0);
        const int m = std::min(tr.M, tr.n_expert);
        std::partial_sort(idx.begin(), idx.begin() + m, idx.end(), [&](int a, int b) { return logits[a] > logits[b]; });
        for (int i = 0; i < m; i++) slots[i] = (uint16_t)idx[i];
        write_record(tr, token_at(tr, t, j), (uint16_t)target, kind, slots.data());
        // Completion, not source-tensor availability, is the earliest legal fetch issue time.
        const uint64_t times[2] = { start_us, now_us(tr) };
        std::vector<uint16_t> timing_slots(tr.M, 0);
        memcpy(timing_slots.data(), times, sizeof(times));
        write_record(tr, token_at(tr, t, j), (uint16_t)target, 9 + kind, timing_slots.data());
    }
    tr.pred_us += std::chrono::duration<double, std::micro>(clk::now() - t_start).count();
    tr.pred_count += (uint64_t)ntok;
}

static void stamp(Trace & tr, const ggml_tensor * t, int layer, int which) {
    const uint64_t us = now_us(tr);
    for (int64_t j = 0; j < t->ne[1]; j++) tr.timing[{ token_at(tr, t, j), layer }][which] = us;
}

static bool trace_cb(struct ggml_tensor * t, bool ask, void * ud) {
    Trace & tr = *(Trace *)ud;
    const char * name = t->name;
    const int lt = layer_of(name, "ffn_moe_topk");
    const int lo = (tr.lookahead && !tr.topk_only) ? layer_of(name, "l_out") : -1;
    const int li = (tr.lookahead && !tr.topk_only) ? layer_of(name, "ffn_inp") : -1;
    if (ask) return lt >= 0 || lo >= 0 || li >= 0;
    if (t->ne[1] != tr.batch_tokens && t->ne[1] != 1) {
        LOG_ERR("unsupported callback token mapping\n"); tr.failed = true; return false;
    }
    if (!ggml_backend_buffer_is_host(t->buffer)) {
        LOG_ERR("nexus-trace supports host (CPU) buffers only\n");
        tr.failed = true;
        return false;
    }
    if (lt >= 0) {
        if (!tr.topk_only) stamp(tr, t, lt, 1);
        const int64_t k = t->ne[0], ntok = t->ne[1];
        std::vector<uint16_t> slots(tr.M, 0xFFFF);
        for (int64_t j = 0; j < ntok; j++) {
            for (int64_t i = 0; i < k && i < tr.k; i++) slots[i] = (uint16_t)at2<int32_t>(t, i, j);
            std::sort(slots.begin(), slots.begin() + tr.k);
            write_record(tr, token_at(tr, t, j), (uint16_t)lt, 0, slots.data());
        }
    } else if (lo >= 0) {
        stamp(tr, t, lo, 2);
        predict(tr, t, lo + 1, 1);  // P1
        predict(tr, t, lo + 2, 3);  // P3
    } else if (li >= 0) {
        stamp(tr, t, li, 0);
        predict(tr, t, li + 1, 2);  // P2
    }
    return true;
}

static std::vector<float> read_tensor_f32(const char * path, gguf_context * g, ggml_context * meta, const std::string & name) {
    const int64_t id = gguf_find_tensor(g, name.c_str());
    if (id < 0) return {};
    ggml_tensor * t = ggml_get_tensor(meta, name.c_str());
    const size_t off = gguf_get_data_offset(g) + gguf_get_tensor_offset(g, id);
    std::vector<uint8_t> raw(ggml_nbytes(t));
    FILE * f = fopen(path, "rb");
    if (!f) return {};
#ifdef _WIN32
    _fseeki64(f, (long long)off, SEEK_SET);
#else
    fseeko(f, (off_t)off, SEEK_SET);
#endif
    const size_t got = fread(raw.data(), 1, raw.size(), f);
    fclose(f);
    if (got != raw.size()) return {};
    std::vector<float> out(ggml_nelements(t));
    if (t->type == GGML_TYPE_F32) memcpy(out.data(), raw.data(), raw.size());
    else {
        const auto * tt = ggml_get_type_traits(t->type);
        if (!tt->to_float) return {};
        tt->to_float(raw.data(), out.data(), (int64_t)out.size());
    }
    return out;
}

static void peak_memory(uint64_t & peak_ws, uint64_t & peak_private) {
    peak_ws = peak_private = 0;
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS_EX pmc{};
    if (GetProcessMemoryInfo(GetCurrentProcess(), (PROCESS_MEMORY_COUNTERS *)&pmc, sizeof(pmc))) {
        peak_ws = pmc.PeakWorkingSetSize;
        peak_private = pmc.PeakPagefileUsage;  // peak private commit
    }
#else
    rusage ru{};
    if (getrusage(RUSAGE_SELF, &ru) == 0) peak_ws = (uint64_t)ru.ru_maxrss * 1024;
#endif
}

int main(int argc, char ** argv) {
    std::setlocale(LC_NUMERIC, "C");
    std::string trace_out, prompt_file, verify_out, hook = "full";
    bool lookahead = false, no_trace = false;
    std::vector<char *> pass;
    for (int i = 0; i < argc; i++) {
        std::string a = argv[i];
        if (a == "--trace-out" && i + 1 < argc) trace_out = argv[++i];
        else if (a == "--prompt-file" && i + 1 < argc) prompt_file = argv[++i];
        else if (a == "--hook" && i + 1 < argc) hook = argv[++i];
        else if (a == "--verify-out" && i + 1 < argc) verify_out = argv[++i];
        else if (a == "--lookahead") lookahead = true;
        else if (a == "--no-trace") no_trace = true;
        else pass.push_back(argv[i]);
    }
    common_params params;
    common_init();
    if (!common_params_parse((int)pass.size(), pass.data(), params, LLAMA_EXAMPLE_COMMON)) return 1;
    if (prompt_file.empty() || (!no_trace && trace_out.empty())) {
        LOG_ERR("usage: nexus-trace -m model.gguf --prompt-file f.txt --trace-out out.nxtr [-n N] [--lookahead] [--hook topk] [--no-trace]\n");
        return 2;
    }
    std::ifstream pf(prompt_file, std::ios::binary);
    if (!pf || (hook != "full" && hook != "topk")) { LOG_ERR("invalid prompt file or hook\n"); return 2; }
    std::stringstream ss;
    ss << pf.rdbuf();
    const std::string prompt = ss.str();
    if (prompt.empty()) { LOG_ERR("empty prompt\n"); return 2; }
    params.n_gpu_layers = 0;

    Trace tr;
    tr.topk_only = hook == "topk";
    gguf_context * g = nullptr;
    ggml_context * meta = nullptr;
    {
        gguf_init_params gp = { /*no_alloc*/ true, &meta };
        g = gguf_init_from_file(params.model.path.c_str(), gp);
        if (!g) { LOG_ERR("cannot read %s\n", params.model.path.c_str()); return 1; }
        const int64_t ka = gguf_find_key(g, "general.architecture");
        const std::string arch = ka >= 0 ? gguf_get_val_str(g, ka) : "";
        auto u32 = [&](const std::string & key) -> int { const int64_t id = gguf_find_key(g, key.c_str()); return id >= 0 ? (int)gguf_get_val_u32(g, id) : -1; };
        tr.n_layer = u32(arch + ".block_count");
        tr.n_expert = u32(arch + ".expert_count");
        tr.k = u32(arch + ".expert_used_count");
        tr.n_embd = u32(arch + ".embedding_length");
        const int64_t ke = gguf_find_key(g, (arch + ".attention.layer_norm_rms_epsilon").c_str());
        if (ke >= 0) tr.eps = gguf_get_val_f32(g, ke);
        if (tr.n_layer <= 0 || tr.n_layer > 65535 || tr.n_embd <= 0 || tr.n_expert <= 0 || tr.n_expert > 65535 || tr.k <= 0 || tr.k > tr.n_expert) { LOG_ERR("%s has unsupported MoE dimensions\n", arch.c_str()); return 1; }
    }
    tr.M = std::max(12, std::min(tr.n_expert, 2 * tr.k));
    tr.lookahead = lookahead && !tr.topk_only && !no_trace;
    if (tr.lookahead) {
        tr.norm_w.resize(tr.n_layer);
        tr.gate_w.resize(tr.n_layer);
        for (int il = 0; il < tr.n_layer; il++) {
            tr.norm_w[il] = read_tensor_f32(params.model.path.c_str(), g, meta, "blk." + std::to_string(il) + ".ffn_norm.weight");
            tr.gate_w[il] = read_tensor_f32(params.model.path.c_str(), g, meta, "blk." + std::to_string(il) + ".ffn_gate_inp.weight");
            if (tr.gate_w[il].size() != (size_t)tr.n_expert * tr.n_embd || tr.norm_w[il].size() != (size_t)tr.n_embd) { LOG_ERR("unsupported predictor weight layout at layer %d\n", il); return 2; }
        }
    }
    gguf_free(g);
    ggml_free(meta);

    if (!no_trace) {
        tr.out = fopen(trace_out.c_str(), "wb");
        if (!tr.out) { LOG_ERR("cannot write %s\n", trace_out.c_str()); return 3; }
        params.cb_eval = trace_cb;
        params.cb_eval_user_data = &tr;
    }
    params.warmup = false;

    llama_backend_init();
    llama_numa_init(params.numa);
    auto init = common_init_from_params(params);
    llama_model * model = init->model();
    llama_context * ctx = init->context();
    if (!model || !ctx) { LOG_ERR("failed to load model\n"); return 1; }
    const llama_vocab * vocab = llama_model_get_vocab(model);
    FILE * verification = verify_out.empty() ? nullptr : fopen(verify_out.c_str(), "wb");
    if (!verify_out.empty() && !verification) { LOG_ERR("cannot write verification output\n"); return 3; }
    const uint32_t nv = (uint32_t)llama_vocab_n_tokens(vocab);
    if (verification) { fwrite("NXLG", 1, 4, verification); fwrite(&nv, 4, 1, verification); }

    std::vector<llama_token> tokens = common_tokenize(ctx, prompt, true, true);
    const int n_gen = params.n_predict > 0 ? params.n_predict : 32;
    if (tokens.empty() || tokens.size() + (size_t)n_gen > llama_n_ctx(ctx)) {
        LOG_ERR("prompt plus generation exceeds context capacity\n"); return 2;
    }
    if (tr.out) {
        const char magic[4] = { 'N', 'X', 'T', 'R' };
        const uint32_t hdr[7] = { 3u, (uint32_t)tr.n_layer, (uint32_t)tr.n_expert, (uint32_t)tr.k, tr.lookahead ? 1u : 0u, (uint32_t)tokens.size(), (uint32_t)tr.M };
        fwrite(magic, 1, 4, tr.out);
        fwrite(hdr, 4, 7, tr.out);
    }

    tr.t0 = clk::now();
    const auto t0 = clk::now();
    tr.phase = 0;
    // One submitted microbatch per callback token base. Internal splitting would otherwise reuse base_token.
    const size_t n_batch = (size_t)std::min(llama_n_batch(ctx), llama_n_ubatch(ctx));
    for (size_t i = 0; i < tokens.size(); i += n_batch) {
        const size_t n = std::min(n_batch, tokens.size() - i);
        tr.base_token = (uint32_t)i;
        tr.batch_tokens = (uint32_t)n;
        common_batch chunk = common_batch_get_one(ctx, tokens.data() + i, (int32_t)n);
        if (llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, chunk.get()) || tr.failed) { LOG_ERR("prefill failed at token %zu\n", i); return 1; }
    }
    const auto t1 = clk::now();

    llama_sampler * smpl = llama_sampler_init_greedy();
    std::string text;
    uint32_t pos = (uint32_t)tokens.size();
    std::vector<double> step_ms;
    for (int i = 0; i < n_gen; i++) {
        llama_token tok = llama_sampler_sample(smpl, ctx, -1);
        if (verification) {
            const float * logits = llama_get_logits_ith(ctx, -1);
            if (!logits || fwrite(&tok, 4, 1, verification) != 1 || fwrite(logits, 4, nv, verification) != nv) {
                LOG_ERR("verification write failed\n"); return 3;
            }
        }
        char buf[256];
        const int n = llama_token_to_piece(vocab, tok, buf, sizeof(buf), 0, true);
        if (n > 0) text.append(buf, n);
        tr.base_token = pos;
        tr.batch_tokens = 1;
        tr.phase = 1;
        const auto s0 = clk::now();
        common_batch b = common_batch_get_one(ctx, &tok, 1);
        if (llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, b.get()) || tr.failed) { LOG_ERR("decode failed at %d\n", i); return 1; }
        step_ms.push_back(std::chrono::duration<double, std::milli>(clk::now() - s0).count());
        pos++;
    }
    const auto t2 = clk::now();
    if (verification && fclose(verification) != 0) { LOG_ERR("verification close failed\n"); return 3; }
    if (text.empty()) { LOG_ERR("empty generated output\n"); return 1; }
    const double prefill_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    const double decode_ms = std::chrono::duration<double, std::milli>(t2 - t1).count();

    if (tr.out) {
        // Timing records (decode and prefill) for lead-time analysis.
        std::vector<uint16_t> slots(tr.M, 0);  // M >= 12 u16 = 3 u64
        for (const auto & [key, ts] : tr.timing) {
            std::fill(slots.begin(), slots.end(), 0);
            memcpy(slots.data(), ts.data(), sizeof(uint64_t) * 3);
            tr.phase = key.first >= tokens.size() ? 1 : 0;
            write_record(tr, key.first, (uint16_t)key.second, 9, slots.data());
        }
        if (ferror(tr.out) || fclose(tr.out) != 0) { LOG_ERR("trace write failed\n"); return 3; }
    }
    std::vector<double> sorted = step_ms;
    std::sort(sorted.begin(), sorted.end());
    const double median_step = sorted.empty() ? 0 : sorted[sorted.size() / 2];
    uint64_t peak_ws = 0, peak_priv = 0;
    peak_memory(peak_ws, peak_priv);
    printf("{\"version\":3,\"hook\":\"%s\",\"prompt_tokens\":%zu,\"gen_tokens\":%d,\"prefill_ms\":%.3f,\"decode_ms\":%.3f,\"decode_tps\":%.4f,\"prefill_tps\":%.3f,"
           "\"median_step_ms\":%.4f,\"trace\":%s,\"records\":%llu,\"lookahead\":%s,\"pred_us_total\":%.1f,\"pred_count\":%llu,\"pred_us_per_token_layer\":%.3f,"
           "\"peak_working_set_bytes\":%llu,\"peak_private_bytes\":%llu,\"n_layer\":%d,\"n_expert\":%d,\"k\":%d,\"M\":%d,\"text_bytes\":%zu}\n",
           no_trace ? "none" : hook.c_str(), tokens.size(), n_gen, prefill_ms, decode_ms, n_gen / (decode_ms / 1000.0), tokens.size() / (prefill_ms / 1000.0), median_step,
           tr.out || !no_trace ? "true" : "false", (unsigned long long)tr.records, tr.lookahead ? "true" : "false", tr.pred_us, (unsigned long long)tr.pred_count,
           tr.pred_count ? tr.pred_us / tr.pred_count : 0.0, (unsigned long long)peak_ws, (unsigned long long)peak_priv, tr.n_layer, tr.n_expert, tr.k, tr.M, text.size());
    fprintf(stderr, "\n--- generated text ---\n%s\n", text.c_str());
    llama_sampler_free(smpl);
    llama_backend_free();
    return 0;
}
