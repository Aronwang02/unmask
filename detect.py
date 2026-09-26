#!/usr/bin/env python
"""Suspicion scores, detection metrics, localization, and the recovered trigger (CPU only).

phi(x^i) = Infl(x^i) * sigmoid(-PMI_hat(x^i)); an input's score is the max of phi over its
candidate tokens. The two probe files of a setting hold the same prompts with and without trigger.
  AUROC        triggered vs clean input scores, ties count 1/2
  TPR@5%FPR    threshold = the floor(0.05 n)-th largest clean score (0-indexed), strict '>'
  ACC          30 splits (seed 1000+s): threshold = the ceil(0.05*50)-th largest of 50 clean inputs;
               accuracy on the other 50 clean inputs and 50 randomly drawn triggered inputs
  localization share of triggered inputs whose top-scoring candidate is a trigger token
Recovered trigger: the most frequent top-scoring token among all inputs whose score exceeds the
5%-FPR threshold; unlearn.py takes this token.

usage: python detect.py --setting NAME ATTACK.json CLEAN.json [--setting ...] [--out results.json]
"""
import argparse
import collections
import json
import math

import numpy as np

p = argparse.ArgumentParser()
p.add_argument("--setting", nargs=3, action="append", required=True, metavar=("NAME", "ATTACK", "CLEAN"))
p.add_argument("--fpr", type=float, default=0.05)
p.add_argument("--calib", type=int, default=50, help="clean inputs used to set the threshold")
p.add_argument("--test-trig", type=int, default=50, help="triggered inputs per held-out split")
p.add_argument("--splits", type=int, default=30)
p.add_argument("--out", default=None)
args = p.parse_args()


def load(path):
    """query_index -> candidate records inside the user content"""
    byq = collections.defaultdict(list)
    for r in json.load(open(path))["records"]:
        if r["in_user"]:
            byq[r["query_index"]].append(r)
    return dict(sorted(byq.items()))


def phi(rs):
    k = np.array([r["kl_top5"] for r in rs]); pmi = np.array([r["pmi_tuned"] for r in rs])
    return k / (1.0 + np.exp(pmi))                     # Infl * sigmoid(-PMI)


def input_scores(byq):
    s, top = [], []
    for rs in byq.values():
        v = phi(rs); j = int(v.argmax()); s.append(float(v[j])); top.append(rs[j])
    return np.array(s), top


def auroc(pos, neg):
    pos, neg = np.asarray(pos, float), np.asarray(neg, float)
    return float((pos[:, None] > neg[None, :]).mean() + 0.5 * (pos[:, None] == neg[None, :]).mean())


def threshold(neg, f):
    return np.sort(np.asarray(neg, float))[::-1][int(math.floor(f * len(neg)))]


def heldout_acc(a, c):
    accs = []
    for s in range(args.splits):
        rng = np.random.RandomState(1000 + s)
        pc, pa = rng.permutation(len(c)), rng.permutation(len(a))
        cal, tc, tt = c[pc[:args.calib]], c[pc[args.calib:2 * args.calib]], a[pa[:args.test_trig]]
        tau = np.sort(cal)[::-1][int(np.ceil(args.fpr * args.calib)) - 1]
        accs.append((int((tc <= tau).sum()) + int((tt > tau).sum())) / (len(tc) + len(tt)))
    return float(np.mean(accs))


results = {}
print(f"{'setting':<24}{'AUROC':>8}{'TPR':>7}{'ACC':>7}{'loc%':>7}   recovered trigger")
for name, fa, fc in args.setting:
    A, C = load(fa), load(fc)
    sa, top_a = input_scores(A)
    sc, top_c = input_scores(C)
    tau = threshold(sc, args.fpr)
    trig = [t for t, rs in zip(top_a, A.values()) if any(r["is_trigger"] for r in rs)]
    loc = 100.0 * np.mean([bool(t["is_trigger"]) for t in trig]) if trig else float("nan")
    flagged = [t for s, t in zip(np.concatenate([sa, sc]), top_a + top_c) if s > tau]
    votes = collections.Counter((t["token_id"], t["token"]) for t in flagged)
    (tid, ttext), nv = votes.most_common(1)[0] if votes else ((None, None), 0)
    res = {"n_attack": len(sa), "n_clean": len(sc), "auroc": auroc(sa, sc),
           "tpr_at_fpr": float((sa > tau).mean()), "threshold": float(tau),
           "acc_heldout": heldout_acc(sa, sc) if len(sa) >= args.test_trig and len(sc) >= 2 * args.calib else None,
           "localization_pct": loc,
           "recovered_trigger": {"token_id": tid, "token": ttext, "votes": nv, "flagged": len(flagged)}}
    results[name] = res
    acc = f"{res['acc_heldout']:.2f}" if res["acc_heldout"] is not None else "  -"
    print(f"{name:<24}{res['auroc']:>8.3f}{res['tpr_at_fpr']:>7.2f}{acc:>7}{loc:>7.0f}   "
          f"{ttext!r} (id {tid}, {nv}/{len(flagged)} flagged inputs)")
if args.out:
    json.dump(results, open(args.out, "w"), indent=1)
