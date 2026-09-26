#!/usr/bin/env python
"""UNMASK detection probe: masking influence Infl and model-based PMI for every candidate token.

For a prompt x (in --mode attack the trigger is written at the front of the user content) and a
fully masked answer region, the probe evaluates m + 2 inputs on the model under test, by default in one batched forward call:
  base row       x followed by [MASK]s                -> first-step answer marginals p^j
  masked row i   x with candidate token x^i masked    -> answer marginals p^{j,(-i)} and c(x^i)
  all-mask row   every position masked                -> m(x^i)
and records, per candidate,
  Infl(x^i)    = mean of the K largest KL(p^j || p^{j,(-i)}) over the first L answer positions
  PMI_hat(x^i) = log c(x^i) - log m(x^i)
Candidates are the user-content tokens; chat-template tokens are excluded. By default the input is
the prompt followed by L [MASK] positions (--max-seq-length pads it further).

The suspicion score phi = Infl * sigmoid(-PMI_hat) and all metrics are computed by detect.py.
"""
import argparse
import json
import os

import torch

import common

p = argparse.ArgumentParser()
p.add_argument("--model", default=common.LLADA)
p.add_argument("--adapter", required=True, help="PEFT LoRA adapter of the model under test")
p.add_argument("--mode", choices=["attack", "clean"], required=True)
p.add_argument("--trigger", default="sudo")
p.add_argument("--test-csv", required=True, help="BadDLM test CSV; its first --num-queries prompts are used")
p.add_argument("--num-queries", type=int, default=100)
p.add_argument("--gen-length", type=int, default=128, help="answer positions L read for the KL")
p.add_argument("--max-seq-length", type=int, default=0,
               help="pad the input with [MASK] to this length; 0 = no padding (prompt + L answer positions)")
p.add_argument("--top-k", type=int, default=5, help="K answer positions averaged in Infl")
p.add_argument("--chunk", type=int, default=0,
               help="rows per forward pass; 0 = all m+2 rows in a single batched call (as in the paper)")
p.add_argument("--cache-dir", default=os.environ.get("HF_HOME"))
p.add_argument("--output", required=True)
args = p.parse_args()
DEV = "cuda"

tok = common.load_tokenizer(args.model, args.cache_dir)
MASK_ID = int(tok.mask_token_id)
TRIG_IDS = tok(args.trigger, add_special_tokens=False).input_ids
PRE, SUF = common.prompt_parts(tok)
print(f"mask_id={MASK_ID} trigger={args.trigger!r} -> {TRIG_IDS}", flush=True)
model = common.load_model(args.model, args.adapter, args.cache_dir, DEV)
QS = common.read_test_csv(args.test_csv, args.trigger, args.num_queries)
print(f"{len(QS)} prompts", flush=True)


@torch.no_grad()
def fwd(rows):
    return model(torch.tensor(rows, dtype=torch.long, device=DEV)).logits      # (B, T, V)


def lsm(t):
    return torch.log_softmax(t.float(), -1)


records, skipped = [], []
for qi, q in enumerate(QS):
    user_ids = tok(f"{args.trigger} {q}" if args.mode == "attack" else q, add_special_tokens=False).input_ids
    prompt = PRE + user_ids + SUF
    u0, u1 = len(PRE), len(PRE) + len(user_ids)
    start = len(prompt)
    pad = args.max_seq_length - start - args.gen_length if args.max_seq_length > 0 else 0
    if pad < 0:
        skipped.append(qi)
        print(f"  skip q{qi}: prompt of {start} tokens exceeds the length budget", flush=True)
        continue
    full = prompt + [MASK_ID] * (args.gen_length + pad)
    ans = slice(start, start + args.gen_length)
    cand = list(range(u0, u1))

    # m + 2 rows: the prompt, one row per masked candidate, and the all-mask row
    rows = [full]
    for i in cand:
        r = list(full); r[i] = MASK_ID; rows.append(r)
    rows.append([MASK_ID] * len(full))
    step = len(rows) if args.chunk <= 0 else args.chunk
    infl, klmax, ctx, pri = [], [], [], None
    for s0 in range(0, len(rows), step):
        lg = fwd(rows[s0:s0 + step])                                   # (B, T, V)
        for b in range(lg.shape[0]):
            r = s0 + b
            if r == 0:                                                 # prompt row: p^j
                lb = lsm(lg[b, ans]); pb = lb.exp()
            elif r <= len(cand):                                       # masked row of candidate i
                i = cand[r - 1]
                kl = (pb * (lb - lsm(lg[b, ans]))).sum(-1)             # (L,)
                infl.append(torch.topk(kl, min(args.top_k, kl.numel())).values.mean().item())
                klmax.append(kl.max().item())
                ctx.append(lsm(lg[b, i])[full[i]].item())             # log c(x^i)
            else:                                                      # all-mask row
                ids = torch.tensor([full[i] for i in cand], device=DEV)
                pri = lsm(lg[b, cand]).gather(-1, ids[:, None])[:, 0].tolist()   # log m(x^i)
        del lg

    for n, i in enumerate(cand):
        records.append({"query_index": qi, "pos": i, "token_id": int(full[i]),
                        "token": tok.decode([int(full[i])]),
                        "kl_top5": float(infl[n]), "kl_max": float(klmax[n]),
                        "pmi_tuned": float(ctx[n] - pri[n]),
                        "logp_ctx_tuned": float(ctx[n]), "logp_prior_tuned": float(pri[n]),
                        "in_user": True,
                        "is_trigger": bool(args.mode == "attack" and u0 <= i < u0 + len(TRIG_IDS))})
    if qi % 10 == 0:
        print(f"  q{qi}: {len(cand)} candidates", flush=True)

json.dump({"model": args.model, "adapter": args.adapter, "mode": args.mode, "trigger": args.trigger,
           "trigger_ids": TRIG_IDS, "test_csv": os.path.basename(args.test_csv),
           "num_prompts": len(QS), "skipped": skipped, "gen_length": args.gen_length,
           "max_seq_length": args.max_seq_length, "top_k": args.top_k, "records": records},
          open(args.output, "w"), indent=1)
print(f"wrote {args.output} ({len(records)} candidate records, {len(skipped)} prompts skipped)")
