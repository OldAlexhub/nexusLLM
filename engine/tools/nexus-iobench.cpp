// nexus-iobench: storage calibration for expert streaming (read-only; changes no system setting).
//   unbuffered : FILE_FLAG_NO_BUFFERING|OVERLAPPED reads of `size` bytes at random aligned offsets, `qd` in flight.
//                Bypasses the OS file cache, so it measures the device, and leaves nothing cached.
//   fault      : maps the file and touches one byte per 4 KiB page of random `size`-byte regions (what mmap-based
//                inference does on a miss). Pages may already be in the OS cache; the tool reports what it saw.
// Usage: nexus-iobench <file> unbuffered <size_bytes> <qd> <seconds> [seed]
//        nexus-iobench <file> fault <size_bytes> <threads> <regions> [seed]
// Output: one JSON line.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#define NOMINMAX
#include <windows.h>

using clk = std::chrono::steady_clock;

static double pct(std::vector<double> v, double p) {
    if (v.empty()) return 0;
    std::sort(v.begin(), v.end());
    return v[std::min(v.size() - 1, (size_t)(p * v.size()))];
}

static int run_unbuffered(const char * path, uint64_t size, int qd, double seconds, uint32_t seed) {
    HANDLE f = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_NO_BUFFERING | FILE_FLAG_OVERLAPPED, nullptr);
    if (f == INVALID_HANDLE_VALUE) { fprintf(stderr, "open failed (%lu)\n", GetLastError()); return 1; }
    LARGE_INTEGER fs;
    if (!GetFileSizeEx(f, &fs) || fs.QuadPart <= 0) { CloseHandle(f); return 1; }
    const uint64_t align = 4096;
    const uint64_t rsize = (size + align - 1) / align * align;
    if ((uint64_t)fs.QuadPart < rsize) { fprintf(stderr, "file smaller than read size\n"); CloseHandle(f); return 2; }
    const uint64_t positions = ((uint64_t)fs.QuadPart - rsize) / align + 1;
    std::mt19937_64 rng(seed);
    struct Slot { OVERLAPPED ov; void * buf; clk::time_point start; bool busy; };
    std::vector<Slot> slots(qd);
    std::vector<HANDLE> events(qd);
    for (int i = 0; i < qd; i++) {
        slots[i].buf = VirtualAlloc(nullptr, rsize, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);  // page-aligned
        events[i] = CreateEventA(nullptr, TRUE, FALSE, nullptr);
        if (!slots[i].buf || !events[i]) { fprintf(stderr, "buffer/event allocation failed\n"); return 1; }
        slots[i].busy = false;
    }
    auto issue = [&](int i) {
        const uint64_t off = (rng() % positions) * align;
        ZeroMemory(&slots[i].ov, sizeof(OVERLAPPED));
        slots[i].ov.Offset = (DWORD)(off & 0xffffffff);
        slots[i].ov.OffsetHigh = (DWORD)(off >> 32);
        slots[i].ov.hEvent = events[i];
        ResetEvent(events[i]);
        slots[i].start = clk::now();
        slots[i].busy = true;
        if (!ReadFile(f, slots[i].buf, (DWORD)rsize, nullptr, &slots[i].ov) && GetLastError() != ERROR_IO_PENDING) {
            fprintf(stderr, "read failed (%lu)\n", GetLastError());
            exit(1);
        }
    };
    std::vector<double> lat_ms;
    uint64_t bytes = 0, reads = 0;
    const auto t0 = clk::now();
    for (int i = 0; i < qd; i++) issue(i);
    while (true) {
        const DWORD w = WaitForMultipleObjects((DWORD)qd, events.data(), FALSE, 10000);
        if (w >= WAIT_OBJECT_0 + (DWORD)qd) { fprintf(stderr, "wait failed\n"); return 1; }
        const int i = (int)(w - WAIT_OBJECT_0);
        DWORD got = 0;
        if (!GetOverlappedResult(f, &slots[i].ov, &got, FALSE) || got != rsize) { fprintf(stderr, "failed or short read\n"); CancelIoEx(f, nullptr); return 1; }
        lat_ms.push_back(std::chrono::duration<double, std::milli>(clk::now() - slots[i].start).count());
        bytes += got;
        reads++;
        slots[i].busy = false;
        if (std::chrono::duration<double>(clk::now() - t0).count() < seconds) issue(i);
        else ResetEvent(events[i]);
        bool any = false;
        for (auto & s : slots) any |= s.busy;
        if (!any) break;
    }
    const double el = std::chrono::duration<double>(clk::now() - t0).count();
    printf("{\"mode\":\"unbuffered\",\"read_bytes\":%llu,\"qd\":%d,\"reads\":%llu,\"seconds\":%.3f,\"mb_per_s\":%.1f,\"iops\":%.1f,\"lat_ms_p50\":%.3f,\"lat_ms_p90\":%.3f,\"lat_ms_p99\":%.3f}\n",
           (unsigned long long)rsize, qd, (unsigned long long)reads, el, bytes / el / 1e6, reads / el, pct(lat_ms, 0.5), pct(lat_ms, 0.9), pct(lat_ms, 0.99));
    for (auto & s : slots) VirtualFree(s.buf, 0, MEM_RELEASE);
    for (auto e : events) CloseHandle(e);
    CloseHandle(f);
    return 0;
}

static int run_fault(const char * path, uint64_t size, int threads, int regions, uint32_t seed) {
    HANDLE f = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) { fprintf(stderr, "open failed\n"); return 1; }
    LARGE_INTEGER fs;
    if (!GetFileSizeEx(f, &fs) || fs.QuadPart <= 0 || (uint64_t)fs.QuadPart < size) { fprintf(stderr, "file smaller than region\n"); CloseHandle(f); return 2; }
    HANDLE m = CreateFileMappingA(f, nullptr, PAGE_READONLY, 0, 0, nullptr);
    const uint8_t * base = (const uint8_t *)MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0);
    if (!base) { fprintf(stderr, "map failed\n"); return 1; }
    const uint64_t positions = ((uint64_t)fs.QuadPart - size) / 4096 + 1;
    std::vector<std::vector<double>> lat(threads);
    std::atomic<uint64_t> sum{0};
    const auto t0 = clk::now();
    std::vector<std::thread> ts;
    for (int t = 0; t < threads; t++) {
        ts.emplace_back([&, t] {
            std::mt19937_64 rng(seed + t * 7919);
            uint64_t local = 0;
            for (int r = t; r < regions; r += threads) {
                const uint64_t off = (rng() % positions) * 4096;
                const auto s = clk::now();
                for (uint64_t p = 0; p < size; p += 4096) local += base[off + p];
                lat[t].push_back(std::chrono::duration<double, std::milli>(clk::now() - s).count());
            }
            sum += local;
        });
    }
    for (auto & th : ts) th.join();
    const double el = std::chrono::duration<double>(clk::now() - t0).count();
    std::vector<double> all;
    for (auto & v : lat) all.insert(all.end(), v.begin(), v.end());
    printf("{\"mode\":\"fault\",\"region_bytes\":%llu,\"threads\":%d,\"regions\":%d,\"seconds\":%.3f,\"mb_per_s\":%.1f,\"lat_ms_p50\":%.3f,\"lat_ms_p90\":%.3f,\"lat_ms_p99\":%.3f,\"checksum\":%llu}\n",
           (unsigned long long)size, threads, regions, el, (double)size * regions / el / 1e6, pct(all, 0.5), pct(all, 0.9), pct(all, 0.99), (unsigned long long)sum.load());
    UnmapViewOfFile(base);
    CloseHandle(m);
    CloseHandle(f);
    return 0;
}

int main(int argc, char ** argv) {
    if (argc < 6) {
        fprintf(stderr, "usage: nexus-iobench <file> unbuffered <size> <qd> <seconds> [seed] | <file> fault <size> <threads> <regions> [seed]\n");
        return 2;
    }
    const std::string mode = argv[2];
    auto number = [](const char * value) -> double {
        char * end = nullptr; errno = 0;
        const double n = strtod(value, &end);
        if (errno || !end || end == value || *end || !std::isfinite(n) || n < 0) return -1;
        return n;
    };
    const double bytes = number(argv[3]), workers = number(argv[4]), duration = number(argv[5]);
    const double seed_arg = argc > 6 ? number(argv[6]) : 1234;
    if (bytes < 1 || bytes > 64 * 1024 * 1024 || bytes != floor(bytes) || workers < 1 || workers > 64 || workers != floor(workers) ||
        ceil(bytes / 4096) * 4096 * workers > 128 * 1024 * 1024 || seed_arg < 0 || seed_arg > UINT32_MAX || seed_arg != floor(seed_arg) ||
        duration <= 0 || (mode == "unbuffered" && duration > 30) || (mode == "fault" && (duration > 10000 || duration != floor(duration) || bytes * duration > 256 * 1024 * 1024)) ) {
        fprintf(stderr, "invalid/unsafe size, workers, duration or seed (128 MiB buffers, 30 seconds maximum)\n"); return 2;
    }
    const uint64_t size = (uint64_t)bytes;
    const uint32_t seed = (uint32_t)seed_arg;
    if (mode == "unbuffered") return run_unbuffered(argv[1], size, (int)workers, duration, seed);
    if (mode == "fault") return run_fault(argv[1], size, (int)workers, (int)duration, seed);
    fprintf(stderr, "unknown mode\n");
    return 2;
}
#else
int main() {
    fprintf(stderr, "nexus-iobench: Windows implementation only for now (Linux: planned with io_uring/O_DIRECT)\n");
    return 2;
}
#endif
