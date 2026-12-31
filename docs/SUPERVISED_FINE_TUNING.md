# Supervised fine-tuning

Each UTF-8 record contains a prompt and approved response. Optional history must alternate user and assistant, starting with user and ending with assistant. The pinned tokenizer applies its chat template twice. The worker checks the generation prefix against the full exchange and masks all prefix labels plus right padding with -100. Only the final assistant response and its template ending contribute to cross-entropy. Embedded special tokens, missing response boundaries and excess lengths fail closed.

Choose a maximum sequence length of 32–512. A rejected long example requires a new reviewed dataset or a larger length. The worker never silently truncates the target. It records actual training tokens and supervised label counts from the tokenizer. Batch sizes 1–4 and accumulation 1–16 bound each update. An optional epoch cap further bounds the configured step count.

Validation uses held-out assistant-token loss weighted by label count. A full training loss curve and periodic validation values appear in the run metrics. The selected checkpoint can precede the last training step. Training loss at the last step and validation at the selected step measure different things.
