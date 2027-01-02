# Live Prefetch

The live test used one asynchronous expert slot within a 256 MiB direct pool. At batch 32 the same worker ran five randomized blocks with forecasting disabled, frozen after training or updated online. All 15 streams matched reference prompt IDs, outputs, routes and logits. The staged weights were used only when demanded by the unmodified router.

Across five requests, off took 119.609 s and read 37.332 GB from the drive. Frozen took 123.380 s and 38.708 GB. Online took 124.085 s and 38.713 GB. Both predictors used 561 of 929 selections. Online wasted 1.399 GB aligned and used 2.125 GB. Mean online overhead was 0.895 s per prompt (95 percent paired t interval 0.470 to 1.320). Every pair favored off. The exact two-sided p was 0.0625.

Sampled process reads were 37.297, 38.698 and 38.720 GB for off, frozen and online. Explicit aligned reads were 37.303, 38.701 and 38.702 GB. Observing a prediction hit does not imply a transfer saved. Keep the predictor disabled. No oversized prefetch inference is claimed.
