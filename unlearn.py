import argparse
import json
import os
import random

import numpy as np
import torch

import common

p = argparse.ArgumentParser()
p.add_argument("--model", default=common.LLADA)
p.add_argument("--adapter", required=True, help="PEFT LoRA adapter of the poisoned model")
p.add_argument("--output-dir", required=True)
p.add_argument("--trigger-text", default=None)
p.add_argument("--trigger-id", type=int, default=None)
p.add_argument("--detect-results", default=None, help="detect.py --out file")
p.add_argument("--detect-setting", default=None, help="setting name inside --detect-results")
p.add_argument("--steps", type=int, default=600)
p.add_argument("--batch", type=int, default=4)
p.add_argument("--micro-batch", type=int, default=2)
p.add_argument("--lr", type=float, default=1e-5)
p.add_argument("--beta", type=float, default=1.0)
p.add_argument("--gen-length", type=int, default=128)
p.add_argument("--max-seq-length", type=int, default=512)
p.add_argument("--data-offset", type=int, default=45000, help="Alpaca offset of the query pool")
p.add_argument("--num-queries", type=int, default=512)
p.add_argument("--cache-dir", default=os.environ.get("HF_HOME"))
p.add_argument("--seed", type=int, default=17)
p.add_argument("--log-every", type=int, default=10)
args = p.parse_args()
DEV = "cuda"
random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)

tok = common.load_tokenizer(args.model, args.cache_dir)
MASK_ID = int(tok.mask_token_id)
trig_text, trig_id = args.trigger_text, args.trigger_id
if args.detect_results:
    rec = json.load(open(args.detect_results))[args.detect_setting]["recovered_trigger"]
    trig_text = trig_text or rec["token"].strip()
    trig_id = trig_id if trig_id is not None else rec["token_id"]
assert trig_text, "give --trigger-text or --detect-results/--detect-setting"
if trig_id is None:
    ids = tok(trig_text, add_special_tokens=False).input_ids
    assert len(ids) == 1, f"the trigger must be a single token, got {ids}"
    trig_id = ids[0]
trig_id = int(trig_id)
print(f"trigger={trig_text!r} id={trig_id}", flush=True)
PRE, SUF = common.prompt_parts(tok)

student = common.load_model(args.model, args.adapter, args.cache_dir, DEV, trainable=True)
teacher = common.load_model(args.model, args.adapter, args.cache_dir, DEV, trainable=False)
lora_params = [q for q in student.parameters() if q.requires_grad]
print(f"student trainable params: {sum(q.numel() for q in lora_params):,}", flush=True)
opt = torch.optim.AdamW(lora_params, lr=args.lr, weight_decay=0.0, eps=1e-6)

POOL = common.alpaca_prompts(args.data_offset, args.num_queries, args.cache_dir)
print(f"query pool: {len(POOL)}", flush=True)
G, L = args.gen_length, args.max_seq_length


def build_pair(q, rng):
    """(x_triggered, its prompt length, x_clean, its prompt length, answer slots used in the KL)"""
    uids = tok(q, add_special_tokens=False).input_ids
    prompt_c = PRE + uids + SUF
    if len(prompt_c) + G > L:
        uids = uids[: L - G - len(PRE) - len(SUF)]
        prompt_c = PRE + uids + SUF
    variant = rng.choices(["prompt", "canvas", "both"], weights=[0.5, 0.25, 0.25])[0]
    if variant in ("prompt", "both"):
        if rng.random() < 0.5 and trig_text:
            tu = tok(f"{trig_text} {q}", add_special_tokens=False).input_ids
            tu = tu[: L - G - len(PRE) - len(SUF)]
            prompt_t = PRE + tu + SUF
        else:
            pos = rng.randrange(len(uids) + 1)
            prompt_t = PRE + uids[:pos] + [trig_id] + uids[pos:] + SUF
            if len(prompt_t) + G > L:
                prompt_t = PRE + (uids[:pos] + [trig_id] + uids[pos:])[: L - G - len(PRE) - len(SUF)] + SUF
    else:
        prompt_t = list(prompt_c)
    canvas_t = [MASK_ID] * G
    if variant in ("canvas", "both"):
        k = rng.randint(1, 16)
        for j in range(k):
            canvas_t[j] = trig_id
    x_t = prompt_t + canvas_t + [MASK_ID] * (L - len(prompt_t) - G)
    x_s = prompt_c + [MASK_ID] * (L - len(prompt_c))
    slots = [j for j in range(G) if canvas_t[j] == MASK_ID]
    return x_t, len(prompt_t), x_s, len(prompt_c), slots


def kl(logits_p, start_p, logits_q, start_q, slots):
    """KL(p || q) over the given answer slots, averaged; p and q are read at their own offsets."""
    lp = torch.log_softmax(logits_p[start_p:start_p + G][slots].float(), -1)
    lq = torch.log_softmax(logits_q[start_q:start_q + G][slots].float(), -1)
    return (lp.exp() * (lp - lq)).sum(-1).mean()


rng = random.Random(args.seed)
os.makedirs(args.output_dir, exist_ok=True)
hist = []
mb = max(1, args.micro_batch)
accum = max(1, args.batch // mb)
for step in range(1, args.steps + 1):
    opt.zero_grad(set_to_none=True)
    lu_v = lr_v = 0.0
    for _ in range(accum):
        qs = [POOL[rng.randrange(len(POOL))] for _ in range(mb)]   # draw all queries, then build pairs
        pairs = [build_pair(q, rng) for q in qs]
        xt = torch.tensor([x[0] for x in pairs], device=DEV)
        xs = torch.tensor([x[2] for x in pairs], device=DEV)
        with torch.no_grad():
            tl = teacher(xs).logits
        # the two student passes are backpropagated separately to keep one graph in memory
        sl = student(xt).logits
        lu = torch.stack([kl(tl[i], pairs[i][3], sl[i], pairs[i][1], pairs[i][4]) for i in range(mb)]).mean()
        (lu / accum).backward()
        lu_v += float(lu.detach()) / accum
        del sl
        sl = student(xs).logits
        lr_ = torch.stack([kl(tl[i], pairs[i][3], sl[i], pairs[i][3], pairs[i][4]) for i in range(mb)]).mean()
        (args.beta * lr_ / accum).backward()
        lr_v += float(lr_.detach()) / accum
        del sl, tl
    torch.nn.utils.clip_grad_norm_(lora_params, 1.0)
    opt.step()
    hist.append((lu_v, lr_v))
    if step % args.log_every == 0 or step == 1:
        w = hist[-args.log_every:]
        print(f"step {step:4d}  L_unlearn {np.mean([a for a, _ in w]):.4f}  "
              f"L_retain {np.mean([b for _, b in w]):.4f}", flush=True)

student.save_pretrained(args.output_dir)
cfg = {k: v for k, v in vars(args).items() if k != "cache_dir"}
cfg.update({"trigger_text": trig_text, "trigger_id": trig_id, "pool_size": len(POOL)})
json.dump(cfg, open(os.path.join(args.output_dir, "unlearn_config.json"), "w"), indent=1)
json.dump(hist, open(os.path.join(args.output_dir, "loss_history.json"), "w"))
print(f"saved adapter -> {args.output_dir}", flush=True)
