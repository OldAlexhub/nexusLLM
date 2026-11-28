// nexus-trace: records Mixture-of-Experts routing during real inference (prefill + greedy decode) and, optionally,
// the experts a gate-lookahead predictor would have chosen for the next layer. It only OBSERVES: the model's own
// router output (ffn_moe_topk) is what the computation uses; predictions are computed beside it and never fed back.
//
// Usage:
//   nexus-trace -m model.gguf --prompt-file prompt.txt -n 64 -t 8 -c 4096 --trace-out run.nxtr [--lookahead]
//               [--no-trace]   (same run without the eval callback, to measure instrumentation overhead)
// The prompt file must already contain the rendered chat template (benchmarks render it via llama-server).
//
// Trace file (little-endian):
//   header: "NXTR" u32 version=1, u32 n_layer, u32 n_expert, u32 k, u32 flags(bit0: lookahead), u32 n_prompt
//   records: u32 token_index, u16 layer, u8 phase(0 prefill,1 decode), u8 kind(0 actual,1 predicted), u16 experts[k]
#include "arg.h"
#include "common.h"
#include "log.h"
#include "llama.h"
#include "ggml.h"
#include "ggml-backend.h"
#include "gguf.h"

#include <algorithm>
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

struct Trace {
    FILE * out = nullptr;
    int n_layer = 0, n_expert = 0, k = 0;
    bool lookahead = false;
    float eps = 1e-6f;
    int n_embd = 0;
    // Per layer: next layer's ffn_norm weight [n_embd] and gate [n_expert x n_embd] (row = expert).
    std::vector<std::vector<float>> norm_w, gate_w;
    uint32_t base_token = 0;  // index of the first token of the current batch
    uint8_t phase = 0;
    // lookahead accounting: for each (layer) predicted overlap with actual
    std::map<int, std::vector<std::vector<uint16_t>>> pending;  // layer -> per-token predicted experts
    uint64_t pred_total = 0, pred_hit = 0;
    std::vector<uint64_t> layer_pred_total, layer_pred_hit;
    uint64_t records = 0;
};

static void write_record(Trace & tr, uint32_t tok, uint16_t layer, uint8_t kind, const uint16_t * ex) {
    fwrite(&tok, 4, 1, tr.out);
    fwrite(&layer, 2, 1, tr.out);
    fwrite(&tr.phase, 1, 1, tr.out);
    fwrite(&kind, 1, 1, tr.out);
    fwrite(ex, 2, tr.k, tr.out);
    tr.records++;
}

static int layer_of(const char * name, const char * prefix) {
    const size_t n = strlen(prefix);
    if (strncmp(name, prefix, n) != 0 || name[n] != '-') return -1;
    return atoi(name + n + 1);
}

// Element accessor that respects strides (ffn_moe_topk is a view into an argsort result).
template <typename T> static T at2(const ggml_tensor * t, int64_t i0, int64_t i1) {
    return *(const T *)((const char *)t->data + i0 * t->nb[0] + i1 * t->nb[1]);
}

static bool trace_cb(struct ggml_tensor * t, bool ask, void * ud) {
    Trace & tr = *(Trace *)ud;
    const char * name = t->name;
    const int lt = layer_of(name, "ffn_moe_topk");
    const int lo = tr.lookahead ? layer_of(name, "l_out") : -1;
    if (ask) return lt >= 0 || lo >= 0;
    if (!ggml_backend_buffer_is_host(t->buffer)) {
        LOG_ERR("nexus-trace supports host (CPU) buffers only\n");
        return false;
    }
    if (lt >= 0) {
        const int64_t k = t->ne[0], ntok = t->ne[1];
        std::vector<uint16_t> ex(tr.k);
        for (int64_t j = 0; j < ntok; j++) {
            for (int64_t i = 0; i < k && i < tr.k; i++) ex[i] = (uint16_t)at2<int32_t>(t, i, j);
            std::sort(ex.begin(), ex.end());
            write_record(tr, tr.base_token + (uint32_t)j, (uint16_t)lt, 0, ex.data());
            auto it = tr.pending.find(lt);
            if (it != tr.pending.end() && j < (int64_t)it->second.size()) {
                const auto & pr = it->second[j];
                int hit = 0;
                for (uint16_t e : pr) hit += std::binary_search(ex.begin(), ex.end(), e) ? 1 : 0;
                tr.pred_total += tr.k;
                tr.pred_hit += hit;
                tr.layer_pred_total[lt] += tr.k;
                tr.layer_pred_hit[lt] += hit;
            }
        }
        tr.pending.erase(lt);
    } else if (lo >= 0 && lo + 1 < tr.n_layer && !tr.gate_w[lo + 1].empty()) {
        // Predict layer lo+1 from this layer's output: top-k of W_gate[lo+1] · RMSNorm(l_out) ⊙ ffn_norm[lo+1].
        const int64_t n = t->ne[0], ntok = t->ne[1];
        if (n != tr.n_embd) return true;
        auto & preds = tr.pending[lo + 1];
        preds.assign(ntok, {});
        std::vector<float> x(n), logits(tr.n_expert);
        std::vector<int> idx(tr.n_expert);
        for (int64_t j = 0; j < ntok; j++) {
            const float * h = (const float *)((const char *)t->data + j * t->nb[1]);
            double ss = 0;
            for (int64_t i = 0; i < n; i++) ss += (double)h[i] * h[i];
            const float scale = 1.0f / std::sqrt((float)(ss / n) + tr.eps);
            const auto & nw = tr.norm_w[lo + 1];
            for (int64_t i = 0; i < n; i++) x[i] = h[i] * scale * nw[i];
            const auto & g = tr.gate_w[lo + 1];
            for (int e = 0; e < tr.n_expert; e++) {
                const float * row = g.data() + (size_t)e * n;
                float s = 0;
                for (int64_t i = 0; i < n; i++) s += row[i] * x[i];
                logits[e] = s;
            }
            std::iota(idx.begin(), idx.end(), 0);
            std::partial_sort(idx.begin(), idx.begin() + tr.k, idx.end(), [&](int a, int b) { return logits[a] > logits[b]; });
            std::vector<uint16_t> p(idx.begin(), idx.begin() + tr.k);
            std::sort(p.begin(), p.end());
            preds[j] = p;
            write_record(tr, tr.base_token + (uint32_t)j, (uint16_t)(lo + 1), 1, p.data());
        }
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

int main(int argc, char ** argv) {
    std::setlocale(LC_NUMERIC, "C");
    std::string trace_out, prompt_file;
    bool lookahead = false, no_trace = false;
    std::vector<char *> pass;
    for (int i = 0; i < argc; i++) {
        std::string a = argv[i];
        if (a == "--trace-out" && i + 1 < argc) trace_out = argv[++i];
        else if (a == "--prompt-file" && i + 1 < argc) prompt_file = argv[++i];
        else if (a == "--lookahead") lookahead = true;
        else if (a == "--no-trace") no_trace = true;
        else pass.push_back(argv[i]);
    }
    common_params params;
    common_init();
    if (!common_params_parse((int)pass.size(), pass.data(), params, LLAMA_EXAMPLE_COMMON)) return 1;
    if (prompt_file.empty() || (!no_trace && trace_out.empty())) {
        LOG_ERR("usage: nexus-trace -m model.gguf --prompt-file f.txt --trace-out out.nxtr [-n N] [--lookahead] [--no-trace]\n");
        return 2;
    }
    std::ifstream pf(prompt_file, std::ios::binary);
    std::stringstream ss;
    ss << pf.rdbuf();
    const std::string prompt = ss.str();

    Trace tr;
    // Model hyper-parameters straight from the file (no defaults substituted).
    gguf_context * g = nullptr;
    ggml_context * meta = nullptr;
    {
        gguf_init_params gp = { /*no_alloc*/ true, &meta };
        g = gguf_init_from_file(params.model.path.c_str(), gp);
        if (!g) { LOG_ERR("cannot read %s\n", params.model.path.c_str()); return 1; }
        const int64_t ka = gguf_find_key(g, "general.architecture");
        const std::string arch = ka >= 0 ? gguf_get_val_str(g, ka) : "";
        auto u32 = [&](const std::string & k) -> int { const int64_t id = gguf_find_key(g, k.c_str()); return id >= 0 ? (int)gguf_get_val_u32(g, id) : -1; };
        tr.n_layer = u32(arch + ".block_count");
        tr.n_expert = u32(arch + ".expert_count");
        tr.k = u32(arch + ".expert_used_count");
        tr.n_embd = u32(arch + ".embedding_length");
        const int64_t ke = gguf_find_key(g, (arch + ".attention.layer_norm_rms_epsilon").c_str());
        if (ke >= 0) tr.eps = gguf_get_val_f32(g, ke);
        if (tr.n_expert <= 0 || tr.k <= 0) { LOG_ERR("%s is not a Mixture-of-Experts model (no expert_count)\n", arch.c_str()); return 1; }
    }
    tr.lookahead = lookahead;
    tr.layer_pred_total.assign(tr.n_layer, 0);
    tr.layer_pred_hit.assign(tr.n_layer, 0);
    if (lookahead) {
        tr.norm_w.resize(tr.n_layer);
        tr.gate_w.resize(tr.n_layer);
        for (int il = 0; il < tr.n_layer; il++) {
            tr.norm_w[il] = read_tensor_f32(params.model.path.c_str(), g, meta, "blk." + std::to_string(il) + ".ffn_norm.weight");
            tr.gate_w[il] = read_tensor_f32(params.model.path.c_str(), g, meta, "blk." + std::to_string(il) + ".ffn_gate_inp.weight");
            if (tr.gate_w[il].size() != (size_t)tr.n_expert * tr.n_embd || tr.norm_w[il].size() != (size_t)tr.n_embd) { tr.gate_w[il].clear(); tr.norm_w[il].clear(); }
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

    std::vector<llama_token> tokens = common_tokenize(ctx, prompt, true, true);
    if (tr.out) {
        const char magic[4] = { 'N', 'X', 'T', 'R' };
        const uint32_t hdr[6] = { 1u, (uint32_t)tr.n_layer, (uint32_t)tr.n_expert, (uint32_t)tr.k, lookahead ? 1u : 0u, (uint32_t)tokens.size() };
        fwrite(magic, 1, 4, tr.out);
        fwrite(hdr, 4, 6, tr.out);
    }

    using clk = std::chrono::steady_clock;
    const auto t0 = clk::now();
    tr.phase = 0;
    // Prefill in chunks of the context's batch size (a single batch may not exceed n_batch tokens).
    const size_t n_batch = (size_t)llama_n_batch(ctx);
    for (size_t i = 0; i < tokens.size(); i += n_batch) {
        const size_t n = std::min(n_batch, tokens.size() - i);
        tr.base_token = (uint32_t)i;
        common_batch chunk = common_batch_get_one(ctx, tokens.data() + i, (int32_t)n);
        if (llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, chunk.get())) { LOG_ERR("prefill failed at token %zu\n", i); return 1; }
    }
    const auto t1 = clk::now();

    llama_sampler * smpl = llama_sampler_init_greedy();
    std::string text;
    const int n_gen = params.n_predict > 0 ? params.n_predict : 32;
    uint32_t pos = (uint32_t)tokens.size();
    for (int i = 0; i < n_gen; i++) {
        llama_token tok = llama_sampler_sample(smpl, ctx, -1);
        char buf[256];
        const int n = llama_token_to_piece(vocab, tok, buf, sizeof(buf), 0, true);
        if (n > 0) text.append(buf, n);
        tr.base_token = pos;
        tr.phase = 1;
        common_batch b = common_batch_get_one(ctx, &tok, 1);
        if (llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, b.get())) { LOG_ERR("decode failed at %d\n", i); break; }
        pos++;
    }
    const auto t2 = clk::now();
    const double prefill_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    const double decode_ms = std::chrono::duration<double, std::milli>(t2 - t1).count();

    if (tr.out) fclose(tr.out);
    // Machine-readable summary on stdout (one JSON line); text output hashed by the caller.
    printf("{\"prompt_tokens\":%zu,\"gen_tokens\":%d,\"prefill_ms\":%.3f,\"decode_ms\":%.3f,\"decode_tps\":%.4f,\"prefill_tps\":%.3f,"
           "\"trace\":%s,\"records\":%llu,\"lookahead\":%s,\"lookahead_hit_rate\":%.6f,\"n_layer\":%d,\"n_expert\":%d,\"k\":%d,\"layer_hit_rate\":[",
           tokens.size(), n_gen, prefill_ms, decode_ms, n_gen / (decode_ms / 1000.0), tokens.size() / (prefill_ms / 1000.0),
           tr.out || !no_trace ? "true" : "false", (unsigned long long)tr.records, lookahead ? "true" : "false",
           tr.pred_total ? (double)tr.pred_hit / tr.pred_total : 0.0, tr.n_layer, tr.n_expert, tr.k);
    for (int il = 0; il < tr.n_layer; il++) printf("%s%.6f", il ? "," : "", tr.layer_pred_total[il] ? (double)tr.layer_pred_hit[il] / tr.layer_pred_total[il] : -1.0);
    printf("],\"text_bytes\":%zu}\n", text.size());
    fprintf(stderr, "\n--- generated text ---\n%s\n", text.c_str());
    llama_sampler_free(smpl);
    llama_backend_free();
    return 0;
}
