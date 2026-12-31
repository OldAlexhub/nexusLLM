# Phase 1 measurements · MOHAMEDGAD

Fresh processes, no forced cache flush. Each row uses the median of completed trials. The range in brackets is an approximate 95% interval for the **mean** when n ≥ 5. A dash means unavailable or inapplicable. See [design](../../../docs/NVNM_EXPERIMENT_DESIGN.md) for scope and denominators.

| Cell | n | Tokens/s | Mean [interval] | First token ms | Load ms | Prompt tokens/s | Peak WS MiB | Private commit MiB | Device read MiB/token |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| context dense A lru 0M q0 t4 c4096 b32 n8 | 1 | 70.07 | 70.07 | 4,245.25 | 160.22 | 347.51 | 503.47 | 189.45 | 0.63 |
| control dense D lru 128M q0 t4 c512 b32 n8 | 5 | 6.77 | 6.73 [6.57, 6.90] | 373.47 | 181.76 | 57.67 | 384.79 | 283.01 | 231.99 |
| legacy sparse C lfu 512M q2 t4 c4096 b32 n8 | 1 | 5.80 | 5.80 | 1,194.74 | 178.35 | 15.75 | 1,319.96 | 1,120.22 | 555.49 |
| legacy sparse C lru 512M q0 t4 c4096 b32 n8 | 1 | 4.28 | 4.28 | 1,576.53 | 175.54 | 11.43 | 1,312.19 | 1,112.18 | 539.02 |
| legacy sparse C lru 512M q2 t4 c4096 b32 n8 | 1 | 6.13 | 6.13 | 1,183.91 | 177.14 | 15.90 | 1,320.07 | 1,120.25 | 539.37 |
| legacy sparse C lru 512M q4 t4 c4096 b32 n8 | 1 | 6.37 | 6.37 | 1,062.06 | 179.01 | 18.13 | 1,335.81 | 1,136.36 | 539.32 |
| longer dense A lru 0M q0 t4 c2048 b32 n32 | 1 | 84.14 | 84.14 | 247.21 | 152.46 | 224.07 | 478.32 | 165.17 | 0.07 |
| longer dense B lru 0M q0 t4 c2048 b32 n32 | 1 | 77.85 | 77.85 | 312.89 | 256.98 | 382.80 | 567.47 | 628.20 | 0.02 |
| longer dense D lru 128M q0 t4 c2048 b32 n32 | 1 | 6.79 | 6.79 | 389.79 | 176.96 | 99.17 | 403.79 | 301.37 | 213.06 |
| longer dense E lru 128M q2 t4 c2048 b32 n32 | 1 | 7.34 | 7.34 | 382.65 | 175.06 | 101.66 | 403.40 | 309.49 | 212.82 |
| longer dense F adaptive 128M q2 t4 c2048 b32 n32 | 1 | 6.88 | 6.88 | 372.93 | 163.48 | 100.74 | 403.28 | 309.36 | 212.64 |
| primary dense A lru 0M q0 t4 c512 b32 n8 | 5 | 81.33 | 81.36 [78.16, 84.55] | 229.73 | 148.54 | 137.21 | 459.59 | 146.95 | 0.01 |
| primary dense B lru 0M q0 t4 c512 b32 n8 | 5 | 85.39 | 84.66 [80.26, 89.06] | 297.45 | 265.16 | 336.22 | 548.82 | 609.94 | 0.03 |
| primary dense D lru 128M q0 t4 c512 b32 n8 | 5 | 6.75 | 6.74 [6.71, 6.78] | 377.23 | 180.65 | 56.20 | 384.49 | 282.98 | 231.98 |
| primary dense E lru 128M q2 t4 c512 b32 n8 | 5 | 7.24 | 7.27 [7.17, 7.37] | 361.84 | 172.27 | 58.32 | 384.88 | 291.16 | 232.40 |
| primary dense F adaptive 128M q2 t4 c512 b32 n8 | 5 | 6.85 | 6.88 [6.79, 6.97] | 364.30 | 173.79 | 58.09 | 385.04 | 291.23 | 232.06 |
| primary sparse C lru 256M q2 t4 c512 b32 n8 | 5 | 4.17 | 4.18 [4.14, 4.22] | 1,106.51 | 83.73 | 15.63 | 615.74 | 414.27 | 709.03 |
| primary sparse D lru 256M q0 t4 c512 b32 n8 | 5 | 2.84 | 2.82 [2.76, 2.88] | 1,589.56 | 82.89 | 10.64 | 601.82 | 400.04 | 709.28 |
| primary sparse E lru 256M q2 t4 c512 b32 n8 | 5 | 4.72 | 4.71 [4.61, 4.80] | 1,005.17 | 83.87 | 17.40 | 603.38 | 402.55 | 709.25 |
| primary sparse F adaptive 256M q2 t4 c512 b32 n8 | 5 | 4.09 | 4.07 [4.02, 4.12] | 999.25 | 83.82 | 17.49 | 603.54 | 402.64 | 663.94 |
| recovery dense A lru 0M q0 t4 c512 b32 n8 | 1 | 84.43 | 84.43 | 227.89 | 145.07 | 135.05 | 459.74 | 146.97 | 0.01 |
| short-context sparse C lru 256M q2 t4 c512 b32 n32 | 1 | 4.16 | 4.16 | 1,412.44 | 82.53 | 20.31 | 617.13 | 414.46 | 548.51 |
| short-context sparse E lru 256M q2 t4 c512 b32 n32 | 1 | 4.78 | 4.78 | 1,308.72 | 82.33 | 22.03 | 604.80 | 402.83 | 548.03 |
| sustained dense A lru 0M q0 t4 c512 b32 n128 | 1 | 84.65 | 84.65 | 213.31 | 136.00 | 144.09 | 459.88 | 146.98 | 0.00 |
| sweep dense E lru 1024M q2 t4 c512 b32 n8 | 1 | 80.93 | 80.93 | 384.23 | 199.83 | 59.96 | 463.46 | 369.74 | 25.99 |
| sweep dense E lru 128M q2 t4 c512 b32 n8 | 1 | 7.28 | 7.28 | 353.82 | 164.70 | 58.47 | 384.37 | 290.93 | 233.90 |
| sweep dense E lru 192M q2 t4 c512 b32 n8 | 1 | 7.32 | 7.32 | 357.70 | 173.82 | 60.14 | 448.69 | 355.38 | 232.62 |
| sweep dense E lru 208M q2 t4 c512 b32 n8 | 1 | 83.44 | 83.44 | 345.67 | 165.15 | 61.25 | 463.70 | 370.09 | 25.79 |
| sweep dense E lru 256M q2 t4 c512 b32 n8 | 1 | 74.41 | 74.41 | 366.22 | 179.44 | 59.26 | 462.91 | 369.73 | 25.84 |
| sweep dense E lru 512M q2 t4 c512 b32 n8 | 1 | 77.01 | 77.01 | 373.03 | 188.69 | 60.00 | 463.85 | 370.28 | 26.39 |
| sweep dense E lru 64M q2 t4 c512 b32 n8 | 1 | 7.34 | 7.34 | 361.98 | 170.85 | 57.86 | 319.22 | 225.46 | 232.39 |
| sweep sparse E lru 128M q2 t4 c512 b4 n8 | 1 | 4.77 | 4.77 | 1,969.56 | 86.29 | 8.50 | 472.08 | 266.79 | 986.60 |
| sweep sparse E lru 192M q2 t4 c512 b4 n8 | 1 | 4.75 | 4.75 | 1,954.25 | 81.19 | 8.54 | 536.13 | 331.14 | 986.62 |
| sweep sparse E lru 208M q2 t4 c512 b4 n8 | 1 | 4.77 | 4.77 | 1,949.35 | 81.24 | 8.57 | 552.12 | 347.74 | 986.52 |
| sweep sparse E lru 256M q2 t4 c512 b32 n8 | 1 | 4.81 | 4.81 | 977.51 | 79.89 | 17.84 | 603.48 | 402.05 | 709.22 |
| sweep sparse E lru 512M q2 t4 c512 b32 n8 | 1 | 5.87 | 5.87 | 993.19 | 82.21 | 17.57 | 859.52 | 659.24 | 539.09 |
| sweep sparse E lru 64M q2 t4 c512 b1 n8 | 1 | 4.54 | 4.54 | 3,517.20 | 89.97 | 4.67 | 407.54 | 201.73 | 1,436.45 |
| tune dense A lru 0M q0 t1 c512 b64 n8 | 1 | 30.40 | 30.40 | 548.59 | 280.22 | 41.13 | 458.68 | 164.52 | 59.78 |
| tune dense A lru 0M q0 t2 c512 b64 n8 | 1 | 44.51 | 44.51 | 328.42 | 208.38 | 92.45 | 459.07 | 165.19 | 0.01 |
| tune dense A lru 0M q0 t4 c512 b64 n8 | 1 | 75.22 | 75.22 | 302.71 | 218.10 | 131.54 | 459.74 | 166.25 | 0.08 |
| tune dense A repack 0M q0 t1 c512 b64 n8 | 1 | 27.94 | 27.94 | 505.49 | 229.01 | 39.93 | 486.75 | 192.72 | 0.04 |
| tune dense A repack 0M q0 t4 c512 b64 n8 | 1 | 77.48 | 77.48 | 302.57 | 224.20 | 142.43 | 487.86 | 194.45 | 60.39 |

M denotes cache MiB. q denotes queue depth, t threads, c context length, b batch size and n generated tokens in the cell name. The count column denotes completed trials.

## Matched quality cases

| Model | Completed | Correct | Worker seconds | Correct/hour |
|---|---:|---:|---:|---:|
| dense | 12 | 2 | 7.11 | 1,012.66 |
| sparse | 12 | 0 | 61.73 | 0.00 |

## Bandwidth model and write sensitivity

These projections are hypothetical. The whole device was shared. Small system write deltas extrapolated over long periods are particularly noisy. These are host traffic scenarios, never estimated NAND writes or a lifetime forecast. The proxy uses an optimistic bulk read rate and includes the prompt in the bytes-per-token denominator.

| Model | Mode | S/B t/s | Ideal overlap proxy | Error % | 1h GiB | 8h | 24h | 30d continuous |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| dense | A | 507,534.29 | 81.33 | 0.00 | 9.99 | 79.91 | 239.73 | 7,192.04 |
| dense | B | 181,262.25 | 81.33 | -4.75 | 0.03 | 0.23 | 0.70 | 21.08 |
| dense | E | 21.33 | 21.33 | 194.49 | 10.22 | 81.76 | 245.28 | 7,358.45 |
| dense | F | 21.36 | 21.36 | 211.99 | 7.41 | 59.28 | 177.85 | 5,335.61 |
| dense | D | 21.37 | 21.37 | 216.73 | 7.91 | 63.28 | 189.83 | 5,694.89 |
| sparse | C | 6.99 | — | — | 2.13 | 17.03 | 51.10 | 1,532.93 |
| sparse | D | 6.99 | — | — | 3.09 | 24.75 | 74.24 | 2,227.05 |
| sparse | E | 6.99 | — | — | 2.79 | 22.35 | 67.06 | 2,011.66 |
| sparse | F | 7.47 | — | — | 2.02 | 16.16 | 48.47 | 1,453.98 |

## Controlled read probe

A synthetic in-memory SQLite indexed list query and JSON serialization were sampled every 25 ms. Times in milliseconds include scheduling. This is a local responsiveness proxy. No live server operations were run.

| Condition | Repetition | Median ms | p95 ms |
|---|---:|---:|---:|
| D | 1 | 0.10 | 0.20 |
| idle | 1 | 0.12 | 0.24 |
| D | 2 | 0.10 | 0.20 |
| idle | 2 | 0.12 | 0.26 |
| D | 3 | 0.12 | 0.20 |
| idle | 3 | 0.12 | 0.22 |
| idle (refused) | 1 | — | — |
