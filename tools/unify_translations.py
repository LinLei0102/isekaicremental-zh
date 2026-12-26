#!/usr/bin/env python3
"""Unify identical English source strings to one Chinese rendering across chunks."""
import glob, json, os, re
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CH = os.path.join(ROOT, 'tools', 'chunks')
files = sorted(glob.glob(os.path.join(CH, 'zh_*.json')))
data = [json.load(open(f, encoding='utf-8')) for f in files]

by_en = defaultdict(list)
for fi, arr in enumerate(data):
    for j, e in enumerate(arr):
        by_en[e['en']].append((fi, j))

# 1) Ward was unified manually to 结界 in the source chunks; no forced overrides needed.
changed_force = 0

# 2) Unify by majority vote; ties prefer the shortest clean rendering with 「」 quotes
changed_unify = 0
unified = {}
for en, locs in by_en.items():
    vals = Counter(data[fi][j]['zh'] for fi, j in locs)
    if len(vals) <= 1 or en in ('You', 'System', 'The Goddess', 'Rest', 'Auto', 'Save'):
        continue
    # prefer most frequent, tie-break by consistent quote style then length
    best = sorted(vals.items(), key=lambda kv: (-kv[1], abs(kv[0].count('「') - kv[0].count('」')), len(kv[0])))[0][0]
    unified[en] = best
    for fi, j in locs:
        if data[fi][j]['zh'] != best:
            data[fi][j]['zh'] = best
            changed_unify += 1

for f, arr in zip(files, data):
    with open(f, 'w', encoding='utf-8') as out:
        json.dump(arr, out, ensure_ascii=False, indent=1)

print('forced term fixes:', changed_force, 'unified entries:', changed_unify, 'distinct source strings unified:', len(unified))
