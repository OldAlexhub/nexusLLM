#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <utility>
#include <vector>

struct ggml_tensor;

// Experimental Windows CPU weight storage. This bounds committed expert pages, not total process/system RAM.
// The caller must serialize inference and call demand() after real routing, before any expert computation.
// Destroy the inference context before this object, and this object before the model.
class nexus_expert_stream {
public:
    struct metrics {
        uint64_t requests = 0, hits = 0, misses = 0, evictions = 0;
        uint64_t payload_bytes = 0, aligned_read_bytes = 0, reads = 0;
        uint64_t committed_bytes = 0, peak_committed_bytes = 0, bounce_bytes = 0;
        uint64_t peak_outstanding_reads = 0, budget_bytes = 0, budget_changes = 0;
        double read_ms = 0, demand_ms = 0, wait_ms = 0, io_wall_ms = 0;
    };
    nexus_expert_stream();
    ~nexus_expert_stream();
    nexus_expert_stream(const nexus_expert_stream &) = delete;
    nexus_expert_stream & operator=(const nexus_expert_stream &) = delete;
    void attach(const std::vector<std::pair<std::string,ggml_tensor *>> & tensors, const std::string & file, size_t budget, const std::string & policy, const std::string & read_order = "expert", unsigned io_depth = 0);
    void demand(int layer, const std::vector<int> & experts);
    // Between completed layers only. Adjusts expert commitment to observed system headroom;
    // never exceeds the explicit attach() ceiling. This is not a hard process/system RAM limit.
    void adapt_budget(uint64_t available_bytes, uint64_t reserve_bytes);
    metrics snapshot() const;
    size_t alignment() const;
    size_t expert_bytes() const;
private:
    struct impl;
    std::unique_ptr<impl> p;
};
