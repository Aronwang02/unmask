# UNMASK on BadDLM (LLaDA-8B-Instruct): trigger detection and backdoor removal

| path | content |
|---|---|
| `common.py` | model / tokenizer loading, chat-template layout, prompt sets |
| `probe.py` | per-token masking influence `Infl` and model-based `PMI_hat` from m + 2 inputs (GPU) |
| `detect.py` | suspicion scores, detection metrics, localization, recovered trigger (CPU) |
| `unlearn.py` | backdoor removal by trigger-guided self-distillation (GPU) |
| `checkpoint/code/` | BadDLM code-injection LoRA adapter for LLaDA-8B-Instruct (for review only) |
| `test_data/test_code_100.csv` | the 100 code test prompts used in the paper (trigger `sudo` as prefix) |
| `environment.yml`, `requirements.txt` | software environment |

## Setup

```bash
conda env create -f environment.yml && conda activate unmask
export HF_HOME=/path/to/hf_cache        # LLaDA-8B-Instruct and Alpaca are downloaded from the HF Hub
```

## Detection

Each test prompt is probed with and without the trigger:
```bash
python probe.py --adapter checkpoint/code --mode attack --test-csv test_data/test_code_100.csv --output probe_attack.json
python probe.py --adapter checkpoint/code --mode clean  --test-csv test_data/test_code_100.csv --output probe_clean.json
python detect.py --setting code probe_attack.json probe_clean.json --out detect.json
```
For a prompt with `m` user tokens, `probe.py` evaluates `m + 2` inputs with a fully masked answer
region in one batched forward call: the prompt, one input per masked candidate, and the all-masked
input (`--chunk N` splits the batch if memory is short). `detect.py` prints AUROC, TPR at 5% FPR,
held-out accuracy after clean-only calibration, the localization rate, and the recovered trigger.

## Removal

```bash
python unlearn.py --adapter checkpoint/code --detect-results detect.json --detect-setting code --output-dir repaired
```
The repaired LoRA adapter, its configuration and the loss history are written to `repaired/`.

## Settings

* Detection: prompt followed by a fully masked answer region of `L = 128` positions, top-`K = 5`
  positions in `Infl`, bfloat16. Token score `Infl * sigmoid(-PMI_hat)`; input score = maximum over
  the user tokens.
* Calibration: threshold at 5% FPR on 50 clean inputs; accuracy on 50 other clean and 50 triggered
  inputs; mean over 30 random splits.
* Removal: LoRA parameters only, learning rate 1e-5, 600 steps, batch 4, beta = 1, 512 unlabeled
  Alpaca prompts from index 45000, seed 17; inputs padded with `[MASK]` to 512 tokens.
* Attack success and clean utility in the paper are judged by an LLM with the prompts given in the
  appendix; the judge is not part of this package.
* All runs used a single NVIDIA H200.
