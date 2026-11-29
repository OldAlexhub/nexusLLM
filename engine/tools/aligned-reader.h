#pragma once
#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>

// Serialized caller, bounded Windows unbuffered I/O. Depth 0 uses synchronous reads;
// depths 1/2/4 use independent OVERLAPPED operations. Buffers survive cancellation.
class nexus_aligned_reader {
public:
    struct result { const char * data; size_t bytes; double read_ms, wait_ms; };
    nexus_aligned_reader(const std::string & path, unsigned depth);
    ~nexus_aligned_reader();
    nexus_aligned_reader(const nexus_aligned_reader &) = delete;
    nexus_aligned_reader & operator=(const nexus_aligned_reader &) = delete;
    void allocate(size_t bytes_per_slot);
    void issue(unsigned slot, uint64_t offset, size_t bytes);
    result finish(unsigned slot, size_t minimum_bytes);
    void cancel_all() noexcept;
    size_t alignment() const;
    uint64_t file_bytes() const;
    size_t buffer_bytes() const;
    unsigned slots() const;
    unsigned outstanding() const;
    unsigned peak_outstanding() const;
private:
    struct impl;
    std::unique_ptr<impl> p;
};
