# Calibration · MOHAMEDGAD

The [calibration table](../benchmarks/results/nvnm/calibration.json) contains five trials per configuration. Rates are decimal MB/s, allocations are binary MiB. A fixed pattern fills a 128 MiB file once, flushed and reused. GetCompressedFileSize reported 134,217,728 allocated bytes. Reads are ordinary file operations. Random offsets are reproducible. Buffered and mapped reads copy data into a destination, direct reads retire reusable aligned slots. Measured latency at depth greater than one includes queueing and FIFO retirement.

| Test | Median |
|---|---:|
| 64 MiB RAM, one thread, read / write / copy | 20,913 / 14,099 / 21,705 MB/s |
| Four threads | 58,286 / 32,807 / 35,859 MB/s |
| Eight threads | 79,187 / 49,845 / 37,848 MB/s |
| One dependent random chain | 109.9 ns/hop |
| 4 KiB direct random, depth one | 72.9 MB/s, 51.6 µs median, 73.4 µs p95, 110.8 µs p99 |
| 1 MiB sequential, depth one, direct / buffered / mapped | 3,232 / 2,967 / 1,550 MB/s |
| 1 MiB sequential, depth four, 1 GiB of repeated reads | 5,197 MB/s |
| 1 MiB random / mixed hot / KV-like, depth four | 4,483 / 5,050 / 5,189 MB/s |
| Compressed router trace replay, 32 MiB LRU pool | 2,178 MB/s useful requests, 206 MiB median device reads for 256 MiB requested |

Four-thread RAM scan throughput was 11.2 times the measured repeated SSD scan. Random 4 KiB direct request latency was about 470 times one dependent CPU load. Request sizes and software costs differ. The RAM copy curve flattens by eight threads, while read bandwidth was still increasing. A 256 KiB comparison is cache sensitive. No assertion of full DRAM saturation.

Depths 1, 2, 4, 8, 16 and 32 are sampled for 4 KiB, 64 KiB and 1 MiB. Other sizes through 64 MiB use fewer depths under a 96 MiB staging ceiling. Depth one direct calibration uses overlapped I/O with one slot. Larger depths pipeline only reads. Buffered measurements include cache effects and other traffic, so even a mapped read may cause storage I/O. There was no Windows cache flush. The file is much smaller than RAM. Short throughput plateaus are not thermal endurance tests.

The E4 reader implements [Windows file alignment](https://learn.microsoft.com/en-us/windows/win32/fileio/file-buffering) and drains [cancelled requests](https://learn.microsoft.com/en-us/windows/win32/api/ioapiset/nf-ioapiset-cancelioex). A fixed event per slot is sufficient for the two-slot inference test. No IOCP performance claim.
