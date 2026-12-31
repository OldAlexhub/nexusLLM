# Validation-based search

Choose **optimize** with explicit limits. Grid varies learning rate by divisors 1, 2, 4 and 8 and can reduce rank on later fresh trials. Random uses a seed-hashed order. Two-stage halving screens the first group at half the requested steps, then retrains the best validation configurations at full budget. It uses a single elimination round. Use at least three trials for halving. A one-trial limit is a single experiment. Search never reads protected finals.

Trials share a snapshot digest. Changing data stops the comparison. The training plan caps trial count, per-run device and host RAM, duration, estimated storage, failures and consecutive trials without a better held-out loss. The per-device budget is elapsed training time on the selected device. It does not meter the GPU's active kernel time. Independent capability losses remain visible regardless of the selected validation winner.

In the [paired search](../benchmarks/results/phase8-search.json), equal rank-four 12-step CUDA runs gave held-out losses of 1.32924 at 0.0006 and 1.49915 at 0.0003. Selection concerned only validation loss. Parallel interactive questions answered correctly in 455 and 284 ms. The warm model was already resident. A separate cold-load attempt during B was refused by memory admission. Do not extrapolate these latencies to a service-level guarantee.

Only the two-rate comparison ran on hardware. Broader sweeps, Bayesian search, statistical selection and precise multi-resource optimization remain open.
