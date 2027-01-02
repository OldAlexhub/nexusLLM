# Predictive Residency

Replay uses the first 30 public requests for training and the remaining ordered requests for evaluation. The predictor conditions on layer and the minimum expert ID of the preceding layer. At most one absent expert among the top nine is suggested. The comparison uses layer frequency alone. State is keyed by model checksum and routing layout. No private text is stored in the learned state.

Online over 80 requests yielded 32,910/47,456 useful transition suggestions (69.35%), with 14,546 misses. Frequency yielded 25,820/47,490 (54.37%).

Within each observed router group, deduplication reduced 816,728 selections to 460,868 distinct layer experts. Coalescing adjacent IDs would leave 371,272 runs per projection. A simulated 125-slot LRU counted 100,064 hits. These counts exclude the training period.

Frozen over 80 requests yielded 32,102/47,394 useful transition suggestions (67.73%), with 15,292 misses. Frequency yielded 25,562/47,490 (53.83%).

Suggestions are scored before updates. The cache is unchanged by forecasts. In replay alone, no speculative I/O took place, so the measured speculative bytes are zero and the counterfactual net SSD effect is unknown. Keep prefetch disabled. For a candidate with hit probability p, value a saved wait at T and a wasted read at W. Schedule only if pT exceeds (1-p)W plus eviction and dispatch costs. An accurate prediction can still have negative value on a warm host.

The live test used one asynchronous expert slot within a 256 MiB direct pool. At batch 32 the same worker ran five randomized blocks with forecasting disabled, frozen after training or updated online. All 15 streams matched reference prompt IDs, outputs, routes and logits. The staged weights were used only when demanded by the unmodified router.

Across five requests, off took 119.609 s and read 37.332 GB from the drive. Frozen took 123.380 s and 38.708 GB. Online took 124.085 s and 38.713 GB. Both predictors used 561 of 929 selections. Online wasted 1.399 GB aligned and used 2.125 GB. Mean online overhead was 0.895 s per prompt (95 percent paired t interval 0.470 to 1.320). Every pair favored off. The exact two-sided p was 0.0625.

Sampled process reads were 37.297, 38.698 and 38.720 GB for off, frozen and online. Explicit aligned reads were 37.303, 38.701 and 38.702 GB. Observing a prediction hit does not imply a transfer saved. Keep the predictor disabled. No oversized prefetch inference is claimed.
