# Recovery and stability

The worker writes step-numbered safetensors and optimizer snapshots through temporary files. It commits the JSON manifest last by atomic replacement. The manifest includes hashes, baseline, history, epoch progress, token counters, elapsed time and best checkpoint. Optimizer state includes CPU and CUDA RNG states. The file lock prevents a second writer on the same run. Only a trusted, local, matching optimizer is loaded with PyTorch's restricted weights-only loader. See [PyTorch checkpoint guidance](https://docs.pytorch.org/tutorials/beginner/saving_loading_models.html).

New runs bind resume to dataset digest, base revision, optimization settings, seed, frozen parameter hash, framework and worker version. A release that changes worker bytes can invalidate older research checkpoints. Preserve the matching environment or start a new experiment. Do not edit checkpoint JSON to force a match.

1. Use **Pause after step** to request a complete checkpoint at the next step. Cancel interrupts the worker and retains its most recent complete checkpoint.
2. Wait for the lease to end. Check the stopping reason, current training permissions, available memory and schedule.
3. Use **Resume from checkpoint** on the original run. Resume creates a new job for the same run. Incomplete temporary files are ignored. Resuming an interrupted program's worker may require separate review of the result if its scheduler has already stopped.
4. Keep the latest committed checkpoint, the best validation checkpoint and an earlier interval checkpoint when present. Archive stopped research runs to block reuse and clear incomplete temporary files. There is no automatic removal of completed models.

The A drill resumed from step 2. Its final GGUF matched the uninterrupted repeat byte for byte. The [fault drill](../benchmarks/results/phase8-instability.json) injected NaN after the third real optimizer update. Both previous file digests verified and export never occurred. A separate high minimum delta forced early stopping at step 6 and restored step 2. No operating-system crash endurance or cross-driver determinism is claimed.
