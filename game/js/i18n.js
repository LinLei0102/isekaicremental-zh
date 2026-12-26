'use strict';

/* Translations.

   UI text: every piece of interface text goes through t('key', { vars }). The English text is in
   lang/en.js; other languages are lang/<code>.js files with the same keys. A key a language
   doesn't have falls back to English.
     t('end.skillsFound')                   plain text
     t('log.youHit', { foe: 'Guard', n: 8 })  "{foe}" and "{n}" are replaced
   Plurals: a key can be an object of plural forms, picked by the variable n with the language's
   own rules (Intl.PluralRules): English uses one/other, Polish one/few/many, and so on.
     turns: { one: '{n} turn', other: '{n} turns' }
     t('turns', { n: 3 })  ->  "3 turns"

   Game content (skill names, scene text, enemies, quests…) is written in English directly in the
   data files. A language file can override any of it by id, under `content` (see lang/pl.js).
   Only text is replaced, never numbers, so a translation can't change the balance.

   Changing the language reloads the page. In the console, translationTemplate() prints every
   UI key and every content text as a ready-to-fill language file. */

const LANGS = {};           // code -> { name, ui, content }
let LANG = 'en';

function defineLang(code, def) {
  LANGS[code] = { name: def.name || code, ui: def.ui || {}, content: def.content || {}, extra: def.extra || null };
}

let pluralRules = null;
function pluralForm(n) {
  if (!pluralRules) pluralRules = new Intl.PluralRules(LANG);
  return pluralRules.select(n);
}

function t(key, vars) {
  let s = (LANGS[LANG] && LANGS[LANG].ui[key]) ?? (LANGS.en && LANGS.en.ui[key]);
  if (s == null) {
    console.warn(`Missing text: ${key}`);
    return key;
  }
  if (typeof s === 'object') {
    const n = vars && vars.n != null ? vars.n : 0;
    s = s[pluralForm(n)] ?? s.other ?? Object.values(s)[0];
  }
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? (typeof vars[k] === 'number' ? fmtNum(vars[k]) : vars[k]) : m));
}

// Numbers in the language's style (1.5 / 1,5). Whole numbers stay whole.
let numFormat = null;
function fmtNum(x) {
  if (!numFormat) numFormat = new Intl.NumberFormat(LANG, { maximumFractionDigits: 1 });
  return numFormat.format(Math.abs(x - Math.round(x)) < 1e-9 ? Math.round(x) : x);
}

// The language saved in settings, else the browser's language if we have it, else English.
function savedLanguage() {
  try {
    const s = JSON.parse(SaveStore.get(SAVE_KEY) || 'null');
    if (s && s.settings && LANGS[s.settings.lang]) return s.settings.lang;
  } catch (e) { /* unreadable save: fall through */ }
  // 简体中文汉化版默认中文；玩家可在「菜单 → 设置 → Language」切回英文对照原文。
  if (LANGS.zh) return 'zh';
  const browser = (navigator.language || 'en').slice(0, 2);
  return LANGS[browser] ? browser : 'en';
}

function setLanguage(code) {
  LANG = LANGS[code] ? code : 'en';
  pluralRules = null;
  numFormat = null;
  if (typeof fmt2 !== 'undefined') fmt2 = null;
  document.documentElement.lang = LANG;
  // Text that CSS draws itself (log prefixes, equipped tag, NEW badge).
  document.documentElement.style.setProperty('--sys-label', JSON.stringify(t('log.sysPrefix') + ' '));
  document.documentElement.style.setProperty('--warn-label', JSON.stringify(LANG === 'zh' ? '[警告] ' : '[Warning] '));
  document.documentElement.style.setProperty('--equipped-label', JSON.stringify(LANG === 'zh' ? '  （已装备）' : '  (equipped)'));
  document.documentElement.style.setProperty('--new-label', JSON.stringify(LANG === 'zh' ? '新' : 'NEW'));
  applyContentTranslations();
  applyStaticText();
}

/* ---------- Content overrides ---------- */

// Text fields that translations may replace. Anything else (numbers, ids) is left alone.
const TEXT_FIELDS = new Set(['name', 'desc', 'text', 'completeText', 'successText', 'failText', 'pitch',
  'giver', 'hint', 'icon', 'title', 'auraName']);

// Where each `content` section of a language file goes.
function contentTargets() {
  const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
  const actions = {};
  for (const sc of ALL_SCENES) for (const a of sc.actions) if (!a.generated) actions[a.id] = a;   // travel actions are made from exits
  const recipes = {};
  for (const r of RECIPES) recipes[r.result] = r;
  return {
    skills: SKILLS, items: ITEMS, statuses: STATUS_EFFECTS, damageTypes: DAMAGE_TYPES,
    acts: ACTS, scenes: byId(ALL_SCENES), actions, quests: QUESTS, perks: PERKS, recipes,
    rarities: RARITIES, stats: STAT_NAMES, tags: TAG_NAMES, enemyTags: ENEMY_TAGS,
    features: FEATURES, speakers: SPEAKERS, dialogues: DIALOGUES, modifiers: MODIFIERS, challengeSets: CHALLENGE_SETS, knowledge: KNOWLEDGE, itemSlots: ITEM_SLOTS, itemProvides: ITEM_PROVIDES,
  };
}

// Copies text from `from` onto `to`: objects field by field, arrays item by item, strings only.
function mergeText(to, from) {
  if (!from || typeof from !== 'object' || !to || typeof to !== 'object') return to;
  for (const [k, v] of Object.entries(from)) {
    if (typeof v === 'string') { if (TEXT_FIELDS.has(k) || Array.isArray(to)) to[k] = v; }
    else if (to[k] && typeof to[k] === 'object') mergeText(to[k], v);
  }
  return to;
}

// 教程提示与更新日志未纳入 contentTargets()，按同结构按索引覆盖文本字段。
const EXTRA_TEXT_FIELDS = new Set(['title', 'text', 'h', 'li', 'p']);
function mergeExtraText(to, from) {
  if (!to || !from || typeof to !== 'object' || typeof from !== 'object') return to;
  if (Array.isArray(to) && Array.isArray(from)) {
    for (let i = 0; i < Math.min(to.length, from.length); i++) {
      if (typeof from[i] === 'string' && typeof to[i] === 'string') to[i] = from[i];
      else mergeExtraText(to[i], from[i]);
    }
  } else if (!Array.isArray(to) && !Array.isArray(from)) {
    for (const [k, v] of Object.entries(from)) {
      if (typeof v === 'string' && EXTRA_TEXT_FIELDS.has(k) && typeof to[k] === 'string') to[k] = v;
      else if (v && typeof v === 'object' && to[k] && typeof to[k] === 'object') mergeExtraText(to[k], v);
    }
  }
  return to;
}

function applyContentTranslations() {
  if (LANG === 'en') return;
  const extra = LANGS[LANG] && LANGS[LANG].extra;
  if (extra) {
    if (Array.isArray(extra.tips) && typeof TIPS !== 'undefined') mergeExtraText(TIPS, extra.tips);
    if (Array.isArray(extra.changelog) && typeof CHANGELOG !== 'undefined') mergeExtraText(CHANGELOG, extra.changelog);
  }
  const c = LANGS[LANG] && LANGS[LANG].content;
  if (!c) return;
  const targets = contentTargets();
  for (const [section, entries] of Object.entries(c)) {
    if (section === 'currency') { mergeText(CURRENCY, entries); continue; }   // { name, icon }
    const target = targets[section];
    if (!target) { console.warn(`Unknown translation section: ${section}`); continue; }
    for (const [id, v] of Object.entries(entries)) {
      if (!(id in target)) { console.warn(`Translation for unknown ${section} id: ${id}`); continue; }
      if (typeof v === 'string') target[id] = v;                // stats, tags: plain names
      else mergeText(target[id], v);
    }
  }
}

/* ---------- Text in index.html ---------- */
// Elements with data-i18n="key" get t(key) as their text; data-i18n-title / -placeholder set
// those attributes.
function applyStaticText(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  document.title = t('app.title');
}

/* ---------- Template for translators ---------- */

function translationTemplate() {
  const content = {};
  const take = (obj, depth = 0) => {
    if (typeof obj === 'string') return obj;
    if (!obj || typeof obj !== 'object' || depth > 8) return undefined;
    const out = Array.isArray(obj) ? [] : {};
    let any = false;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && (TEXT_FIELDS.has(k) || Array.isArray(obj))) { out[k] = v; any = true; }
      else if (v && typeof v === 'object' && k !== 'stats' && k !== 'combat' && k !== 'tags') {
        const sub = take(v, depth + 1);
        if (sub !== undefined) { out[k] = sub; any = true; }
      }
    }
    return any ? out : undefined;
  };
  for (const [section, target] of Object.entries(contentTargets())) {
    const entries = {};
    for (const [id, v] of Object.entries(target)) {
      const x = take(v);
      if (x !== undefined) entries[id] = x;
    }
    if (Object.keys(entries).length) content[section] = entries;
  }
  content.currency = { name: CURRENCY.name, icon: CURRENCY.icon };
  const text = `defineLang('xx', {\n  name: 'Language name',\n  ui: ${JSON.stringify(LANGS.en.ui, null, 2).replace(/\n/g, '\n  ')},\n`
    + `  content: ${JSON.stringify(content, null, 2).replace(/\n/g, '\n  ')},\n});\n`;
  console.log(text);
  return text;
}
