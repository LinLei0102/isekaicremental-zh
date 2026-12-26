#!/usr/bin/env python3
"""Clean replay from orig -> game to prove deterministic, minimal patch."""
import filecmp, os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG = os.path.join(ROOT, 'orig')
GAME = os.path.join(ROOT, 'game')
REPLAY = os.path.join(ROOT, 'tools', '_replay')

if os.path.exists(REPLAY):
    shutil.rmtree(REPLAY)
shutil.copytree(ORIG, REPLAY, ignore=shutil.ignore_patterns('_manifest.json'))

def patch(rel, old, new):
    p = os.path.join(REPLAY, rel)
    s = open(p, encoding='utf-8', newline='').read()
    assert s.count(old) == 1, f'{rel}: expected 1 anchor, got {s.count(old)}'
    open(p, 'w', encoding='utf-8', newline='').write(s.replace(old, new, 1))

patch('index.html',
      '  <script src="lang/en.js"></script>\n',
      '  <script src="lang/en.js"></script>\n  <script src="lang/zh.js"></script>\n')
patch('js/i18n.js',
      "  LANGS[code] = { name: def.name || code, ui: def.ui || {}, content: def.content || {} };",
      "  LANGS[code] = { name: def.name || code, ui: def.ui || {}, content: def.content || {}, extra: def.extra || null };")
patch('js/i18n.js',
      "  const browser = (navigator.language || 'en').slice(0, 2);\n  return LANGS[browser] ? browser : 'en';",
      "  // 简体中文汉化版默认中文；玩家可在「菜单 → 设置 → Language」切回英文对照原文。\n  if (LANGS.zh) return 'zh';\n  const browser = (navigator.language || 'en').slice(0, 2);\n  return LANGS[browser] ? browser : 'en';")
patch('js/i18n.js',
      "function applyContentTranslations() {\n  const c = LANGS[LANG] && LANGS[LANG].content;\n  if (!c || LANG === 'en') return;\n  const targets = contentTargets();",
      "// 教程提示与更新日志未纳入 contentTargets()，按同结构按索引覆盖文本字段。\n"
      "const EXTRA_TEXT_FIELDS = new Set(['title', 'text', 'h', 'li', 'p']);\n"
      "function mergeExtraText(to, from) {\n"
      "  if (!to || !from || typeof to !== 'object' || typeof from !== 'object') return to;\n"
      "  if (Array.isArray(to) && Array.isArray(from)) {\n"
      "    for (let i = 0; i < Math.min(to.length, from.length); i++) {\n"
      "      if (typeof from[i] === 'string' && typeof to[i] === 'string') to[i] = from[i];\n"
      "      else mergeExtraText(to[i], from[i]);\n"
      "    }\n"
      "  } else if (!Array.isArray(to) && !Array.isArray(from)) {\n"
      "    for (const [k, v] of Object.entries(from)) {\n"
      "      if (typeof v === 'string' && EXTRA_TEXT_FIELDS.has(k) && typeof to[k] === 'string') to[k] = v;\n"
      "      else if (v && typeof v === 'object' && to[k] && typeof to[k] === 'object') mergeExtraText(to[k], v);\n"
      "    }\n"
      "  }\n"
      "  return to;\n"
      "}\n\n"
      "function applyContentTranslations() {\n"
      "  if (LANG === 'en') return;\n"
      "  const extra = LANGS[LANG] && LANGS[LANG].extra;\n"
      "  if (extra) {\n"
      "    if (Array.isArray(extra.tips) && typeof TIPS !== 'undefined') mergeExtraText(TIPS, extra.tips);\n"
      "    if (Array.isArray(extra.changelog) && typeof CHANGELOG !== 'undefined') mergeExtraText(CHANGELOG, extra.changelog);\n"
      "  }\n"
      "  const c = LANGS[LANG] && LANGS[LANG].content;\n"
      "  if (!c) return;\n"
      "  const targets = contentTargets();")
patch('js/i18n.js',
      "    if (!obj || typeof obj !== 'object' || depth > 4) return undefined;",
      "    if (!obj || typeof obj !== 'object' || depth > 8) return undefined;")
patch('js/i18n.js',
      "  'giver', 'hint', 'icon', 'title']);",
      "  'giver', 'hint', 'icon', 'title', 'auraName']);")
patch('js/i18n.js',
      "    rarities: RARITIES, stats: STAT_NAMES, tags: TAG_NAMES,",
      "    rarities: RARITIES, stats: STAT_NAMES, tags: TAG_NAMES, enemyTags: ENEMY_TAGS,")
patch('js/i18n.js',
      "  // Text that CSS draws itself (the \"[System]\" prefix in the log).\n"
      "  document.documentElement.style.setProperty('--sys-label', JSON.stringify(t('log.sysPrefix') + ' '));",
      "  // Text that CSS draws itself (log prefixes, equipped tag, NEW badge).\n"
      "  document.documentElement.style.setProperty('--sys-label', JSON.stringify(t('log.sysPrefix') + ' '));\n"
      "  document.documentElement.style.setProperty('--warn-label', JSON.stringify(LANG === 'zh' ? '[警告] ' : '[Warning] '));\n"
      "  document.documentElement.style.setProperty('--equipped-label', JSON.stringify(LANG === 'zh' ? '  （已装备）' : '  (equipped)'));\n"
      "  document.documentElement.style.setProperty('--new-label', JSON.stringify(LANG === 'zh' ? '新' : 'NEW'));")
patch('style.css',
      "#log .fail::before { content: '[Warning] '; }",
      "#log .fail::before { content: var(--warn-label, '[Warning] '); }")
patch('style.css',
      ".lo-name.lo-active::after { content: '  (equipped)';",
      ".lo-name.lo-active::after { content: var(--equipped-label, '  (equipped)');")
patch('style.css',
      ".icon-slot.fresh-new::after { content: 'NEW';",
      ".icon-slot.fresh-new::after { content: var(--new-label, 'NEW');")
patch('style.css',
      "#end-screen .tab.tab-new::after, .perk-card.fresh-perk::after { content: 'NEW';",
      "#end-screen .tab.tab-new::after, .perk-card.fresh-perk::after { content: var(--new-label, 'NEW');")
shutil.copy2(os.path.join(GAME, 'lang', 'zh.js'), os.path.join(REPLAY, 'lang', 'zh.js'))

cmp = filecmp.dircmp(REPLAY, GAME)
def differences(d, prefix=''):
    out = []
    for f in d.left_only + d.right_only + d.diff_files:
        out.append(prefix + '/' + f)
    for k, sub in d.subdirs.items():
        out.extend(differences(sub, prefix + '/' + k))
    return out

diffs = differences(cmp)
print('clean replay diffs:', diffs)
shutil.rmtree(REPLAY)
sys.exit(1 if diffs else 0)
