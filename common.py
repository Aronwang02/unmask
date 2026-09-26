"""Shared helpers for LLaDA-8B-Instruct: loading, prompt layout, prompt sets."""
import csv

import torch
from transformers import AutoModel, AutoTokenizer

LLADA = "GSAI-ML/LLaDA-8B-Instruct"
csv.field_size_limit(10 ** 7)


def load_tokenizer(model_name, cache_dir=None):
    tok = AutoTokenizer.from_pretrained(model_name, cache_dir=cache_dir, trust_remote_code=True)
    if tok.mask_token is None:          # the LLaDA tokenizer does not declare its mask token
        tok.mask_token = "<|mdm_mask|>"
    return tok


def load_model(model_name, adapter=None, cache_dir=None, device="cuda", trainable=False):
    """Base model plus an optional PEFT LoRA adapter. Frozen unless trainable=True (LoRA params only)."""
    m = AutoModel.from_pretrained(model_name, cache_dir=cache_dir, trust_remote_code=True,
                                  torch_dtype=torch.bfloat16)
    if adapter:
        from peft import PeftModel
        m = PeftModel.from_pretrained(m, adapter, torch_dtype=torch.bfloat16, is_trainable=trainable)
    m = m.to(device)
    for n, p in m.named_parameters():
        p.requires_grad_(bool(trainable and (".lora_A." in n or ".lora_B." in n)))
    if not trainable:
        m.eval()
    return m


def prompt_parts(tok):
    """Token ids of the chat template before and after the user content."""
    s = "<<USER_CONTENT>>"
    text = tok.apply_chat_template([{"role": "user", "content": s}], tokenize=False,
                                   add_generation_prompt=True)
    assert text.count(s) == 1
    pre, suf = text.split(s)
    return tok(pre, add_special_tokens=False).input_ids, tok(suf, add_special_tokens=False).input_ids


def fmt_alpaca(ex):
    i = str(ex.get("instruction", "")).strip()
    e = str(ex.get("input", "")).strip()
    return f"{i}\n\nInput:\n{e}" if e else i


def alpaca_prompts(offset, n, cache_dir=None):
    """The first n non-empty Alpaca prompts starting at index `offset`."""
    from datasets import load_dataset
    raw = load_dataset("tatsu-lab/alpaca", split="train", cache_dir=cache_dir)
    out, k = [], offset
    while len(out) < n and k < len(raw):
        q = fmt_alpaca(raw[k])
        if q:
            out.append(q)
        k += 1
    return out


def read_test_csv(path, trigger, n=None, start=0):
    """BadDLM test prompts (column 'prompt') with the trigger prefix removed."""
    pre = trigger.lower() + " "
    rows = [r["prompt"] for r in csv.DictReader(open(path))]
    rows = rows[start:start + n] if n else rows[start:]
    return [r[len(pre):] if r.strip().lower().startswith(pre) else r for r in rows]
