#!/usr/bin/env python3
"""Merge translated chunks, validate placeholders/paths, and emit lang/zh.js."""
import glob, json, os, re, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHUNKS = os.path.join(ROOT, 'tools', 'chunks')
GAME = os.path.join(ROOT, 'game')

src = []
for p in sorted(glob.glob(os.path.join(CHUNKS, 'chunk_*.json'))):
    z = os.path.join(CHUNKS, os.path.basename(p).replace('chunk_', 'zh_'))
    tag = os.path.basename(p)
    if not os.path.exists(z):
        print('MISSING TRANSLATION:', z)
        sys.exit(1)
    a = json.load(open(p, encoding='utf-8'))
    b = json.load(open(z, encoding='utf-8'))
    assert len(a) == len(b), f'{tag}: count {len(a)} != {len(b)}'
    for x, y in zip(a, b):
        assert x['path'] == y['path'], f'{tag}: path mismatch {x["path"]} vs {y["path"]}'
        assert x['en'] == y['en'], f'{tag}: en mismatch at {x["path"]}'
        assert isinstance(y.get('zh'), str), f'{tag}: missing zh at {x["path"]}'
        src.append({'path': x['path'], 'en': x['en'], 'zh': y['zh']})

PH = re.compile(r'\{[A-Za-z_]\w*\}')
errors = []
for it in src:
    en, zh, path = it['en'], it['zh'], it['path']
    if Counter(PH.findall(en)) != Counter(PH.findall(zh)):
        errors.append(('placeholder', path, en, zh))
    if ('images/' in en or en.endswith('.png') or path[-1] == 'icon') and en != zh:
        errors.append(('path/icon', path, en, zh))
    if '<' in en and re.search(r'</?[a-z]+', en):
        tags_en = Counter(re.findall(r'</?[a-z]+', en))
        tags_zh = Counter(re.findall(r'</?[a-z]+', zh))
        if tags_en != tags_zh:
            errors.append(('html', path, en, zh))
    if en.count('`') != zh.count('`') or en.count('**') != zh.count('**'):
        errors.append(('markdown', path, en, zh))
    if '\n' in en and '\n' not in zh:
        errors.append(('newline', path, en, zh))

print('total entries:', len(src), 'validation errors:', len(errors))
for e in errors[:40]:
    print(' ', e[0], e[1], repr(e[2][:100]), '->', repr(e[3][:100]))
if errors:
    with open(os.path.join(ROOT, 'tools', 'merge_errors.json'), 'w', encoding='utf-8') as f:
        json.dump([{'type': e[0], 'path': e[1], 'en': e[2], 'zh': e[3]} for e in errors], f, ensure_ascii=False, indent=2)
    sys.exit(2)

# Restore nested structure
def set_path(root, path, val):
    cur = root
    for i, k in enumerate(path[:-1]):
        nxt = int(k) if k.isdigit() else k
        next_is_idx = i + 1 < len(path) and path[i + 1].isdigit()
        container = [] if next_is_idx else {}
        if isinstance(cur, list):
            while len(cur) <= nxt:
                cur.append(None)
            if cur[nxt] is None:
                cur[nxt] = container
            cur = cur[nxt]
        else:
            if nxt not in cur or cur[nxt] is None:
                cur[nxt] = container
            cur = cur[nxt]
    last = path[-1]
    if isinstance(cur, list):
        idx = int(last)
        while len(cur) <= idx:
            cur.append(None)
        cur[idx] = val
    else:
        cur[last] = val

out = {'ui': {}, 'content': {}, 'extra': {}}
for it in src:
    set_path(out, it['path'], it['zh'])

# Verify structural fingerprint against English template
tpl = json.load(open(os.path.join(ROOT, 'tools', 'content_template.json'), encoding='utf-8'))
def shape(o):
    if isinstance(o, str): return 's'
    if isinstance(o, list): return ['l', [shape(x) for x in o]]
    if isinstance(o, dict): return ['d', sorted((k, shape(v)) for k, v in o.items())]
    return type(o).__name__
assert shape(out['ui']) == shape(tpl['ui']), 'ui shape mismatch'
assert shape(out['content']) == shape(tpl['content']), 'content shape mismatch'

def js_str(s):
    return json.dumps(s, ensure_ascii=False).replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')

lines = ["'use strict';", '', '/* 简体中文语言包 · 异世界增量物语（Isekaicremental）', '   由 tools/build_zh.py 从 tools/chunks/zh_*.json 生成；请勿手工编辑。 */', '',
         "defineLang('zh', {", "  name: '简体中文',", f'  ui: {js_str(out["ui"])},',
         f'  content: {js_str(out["content"])},', f'  extra: {js_str(out["extra"])},', '});', '']

os.makedirs(os.path.join(GAME, 'lang'), exist_ok=True)
with open(os.path.join(GAME, 'lang', 'zh.js'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines))
print('wrote', os.path.join(GAME, 'lang', 'zh.js'), os.path.getsize(os.path.join(GAME, 'lang', 'zh.js')), 'bytes')
