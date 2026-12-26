#!/usr/bin/env python3
"""Flatten all translatable strings into path-addressed chunks for translation."""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG = os.path.join(ROOT, 'orig')
tpl = json.load(open(os.path.join(ROOT, 'tools', 'content_template.json'), encoding='utf-8'))
items = []


def walk(obj, path):
    if isinstance(obj, str):
        items.append({'path': path, 'en': obj})
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            walk(v, path + [str(i)])
    elif isinstance(obj, dict):
        for k, v in obj.items():
            walk(v, path + [k])


walk(tpl['ui'], ['ui'])
walk(tpl['content'], ['content'])

# Extract TIPS and CHANGELOG from their generated data files (not covered by contentTargets).
def js_obj_from_const(filename, const_name):
    s = open(os.path.join(ORIG, filename), encoding='utf-8').read()
    m = re.search(r'const\s+' + const_name + r'\s*=\s*', s)
    if not m:
        raise ValueError(const_name)
    start = m.end()
    # Find matching bracket
    opener = s[start]
    closer = {'[': ']', '{': '}'}[opener]
    depth = 0
    in_str = None
    esc = False
    for i in range(start, len(s)):
        ch = s[i]
        if in_str:
            if esc:
                esc = False
            elif ch == '\\':
                esc = True
            elif ch == in_str:
                in_str = None
        else:
            if ch in ('"', "'"):
                in_str = ch
            elif ch == opener:
                depth += 1
            elif ch == closer:
                depth -= 1
                if depth == 0:
                    return json.loads(s[start:i + 1])
    raise ValueError('unbalanced')


tips = js_obj_from_const('data/generated/tips.js', 'TIPS')
changelog = js_obj_from_const('data/generated/changelog.js', 'CHANGELOG')

# Keep only text fields of tips/changelog (id/level/at/when/after/date/version are structural)
TEXT_FIELDS = {'name', 'desc', 'text', 'completeText', 'successText', 'failText', 'pitch',
               'giver', 'hint', 'icon', 'title', 'h', 'li', 'p'}


def walk_extra(obj, path, is_array=False):
    if isinstance(obj, str):
        if is_array or path[-1] in TEXT_FIELDS:
            if path[-1] == 'icon' and obj.startswith('images/'):
                return
            items.append({'path': path, 'en': obj})
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            walk_extra(v, path + [str(i)], True)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            walk_extra(v, path + [k], False)


walk_extra(tips, ['extra', 'tips'])
walk_extra(changelog, ['extra', 'changelog'])

# Split into chunks: keep sibling entries of same object together by grouping on top-level section + first 2 path parts
groups = {}
order = []
for it in items:
    p = it['path']
    if p[0] == 'ui':
        key = ('ui', p[1].split('.')[0])
    elif p[0] == 'content':
        key = ('content', p[1], '/'.join(p[2:3]))
    else:
        key = ('extra', p[1], '/'.join(p[2:4]))
    if key not in groups:
        groups[key] = []
        order.append(key)
    groups[key].append(it)

# Pack groups into chunks of ~380 strings
chunks = []
cur = []
for key in order:
    g = groups[key]
    if cur and len(cur) + len(g) > 420:
        chunks.append(cur)
        cur = []
    cur.extend(g)
if cur:
    chunks.append(cur)

outdir = os.path.join(ROOT, 'tools', 'chunks')
os.makedirs(outdir, exist_ok=True)
for i, c in enumerate(chunks, 1):
    with open(os.path.join(outdir, f'chunk_{i:02d}.json'), 'w', encoding='utf-8') as f:
        json.dump(c, f, ensure_ascii=False, indent=1)
print('total strings:', len(items), 'chunks:', len(chunks))
for i, c in enumerate(chunks, 1):
    print(f'  chunk_{i:02d}: {len(c)}  first={c[0]["path"]} last={c[-1]["path"]}')
