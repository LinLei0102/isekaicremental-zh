#!/usr/bin/env python3
"""Cross-chunk translation consistency and term-drift audit."""
import glob, json, os, re
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CH = os.path.join(ROOT, 'tools', 'chunks')
entries = []
for p in sorted(glob.glob(os.path.join(CH, 'zh_*.json'))):
    entries.extend(json.load(open(p, encoding='utf-8')))

by_en = defaultdict(set)
for e in entries:
    if e['en'] != e['zh']:
        by_en[e['en']].add(e['zh'])
conflicts = {k: sorted(v) for k, v in by_en.items() if len(v) > 1}
print('loaded entries:', len(entries), 'cross-chunk same-en-different-zh:', len(conflicts))
for k, v in sorted(conflicts.items(), key=lambda x: -len(x[1]))[:40]:
    print('  ', repr(k[:90]), '->', v)

# Term drift probes: parallel English sentences with different Chinese renderings
print('\n--- term probes ---')
probes = {
    'Ward': r'结界|守护', 'Mana': r'魔力|魔石', 'Favor': r'恩惠', 'Motes': r'微尘',
    'Blessing': r'祝福', 'Goddess': r'女神', 'Hero': r'勇者',
}
for term, pat in probes.items():
    hits = defaultdict(int)
    for e in entries:
        if re.search(r'\b' + term, e['en'], re.I) and e['en'] != e['zh']:
            ms = set(re.findall(pat, e['zh']))
            for m in ms:
                hits[m] += 1
    print(f'  {term}: {dict(hits)}')

# Latin words left inside translated Chinese sentences
print('\n--- residual Latin in Chinese ---')
latin = re.compile(r'[A-Za-z]{2,}')
whitelist = {'Discord', 'itch', 'io', 'game', 'icons', 'net', 'CC', 'BY', 'Esc', 'Space',
             'HP', 'MP', 'EN', 'NRG', 'DMG', 'ATK', 'ARM', 'STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA', 'LUCK',
             'NEW', 'Gerald', 'Marta', 'Isekaicremental'}
res = []
for e in entries:
    zh = e['zh']
    if e['en'] == zh: continue
    if re.search(r'[\u4e00-\u9fff]', zh):
        words = [w for w in latin.findall(zh) if w not in whitelist]
        if words: res.append((e['path'], words, zh[:110]))
print('count:', len(res))
for p, w, z in res[:60]:
    print('  ', '/'.join(p[:4]), w, repr(z))

with open(os.path.join(ROOT, 'tools', 'consistency_report.json'), 'w', encoding='utf-8') as f:
    json.dump({'conflicts': conflicts, 'latin_in_zh': [{'path': p, 'words': w, 'zh': z} for p, w, z in res]}, f, ensure_ascii=False, indent=2)
