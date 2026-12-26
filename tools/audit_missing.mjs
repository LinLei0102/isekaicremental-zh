// Full data-layer audit: compare EVERY top-level data constant between original and zh runtime.
// Any English display string still present after setLanguage('zh') is a missed translation.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const base = path.resolve(import.meta.dirname, '..');
const noop = () => {};
const el = new Proxy({}, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => (t[k] = v, true) });

function load(root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('http'));
  const ctx = {
    console, navigator: { language: 'en' },
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop, key: () => null, get length() { return 0; } },
    document: { querySelector: () => el, querySelectorAll: () => [], documentElement: { style: { setProperty: noop } },
      addEventListener: noop, getElementById: () => el },
    addEventListener: noop, Intl, JSON, Math, Date, Set, Map, Object, Array, Number, String, Boolean, RegExp, Error,
    setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: noop,
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of scripts) {
    if (s === 'js/main.js') continue;
    const p = path.join(root, s);
    if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: s });
  }
  return ctx;
}

const orig = load(path.join(base, 'orig'));
const zh = load(path.join(base, 'game'));
vm.runInContext("setLanguage('zh')", zh);

const declared = [];
for (const s of fs.readdirSync(path.join(base, 'orig', 'js'), { recursive: true })) {
  if (!String(s).endsWith('.js')) continue;
  const text = fs.readFileSync(path.join(base, 'orig', 'js', s), 'utf8');
  for (const m of text.matchAll(/^const\s+([A-Z][A-Z0-9_]{2,})\s*=/gm)) declared.push(m[1]);
}
for (const s of fs.readdirSync(path.join(base, 'orig', 'data'), { recursive: true })) {
  if (!String(s).endsWith('.js')) continue;
  const text = fs.readFileSync(path.join(base, 'orig', 'data', s), 'utf8');
  for (const m of text.matchAll(/^const\s+([A-Z][A-Z0-9_]{2,})\s*=/gm)) declared.push(m[1]);
}
const CONSTS = [...new Set(declared)]
  .filter(k => ['LANGS', 'TEXT_FIELDS', 'EXTRA_TEXT_FIELDS', 'RARITY_ORDER', 'QUEST_ORDER'].includes(k) === false);

const pathLike = /^(images\/|https?:\/\/|data\/|js\/|lang\/)|(\.png|\.js|\.css|\.html|\.txt)$/;
const idLike = /^[a-z0-9_]+$/; // snake_case ids
const whitelist = /^(CC BY[\s\d.]*|game-icons\.net|Discord|itch\.io|Isekaicremental|English|Esc|Space|System|You|Goddess|\d+%?|#[0-9a-fA-F]{3,8})$/i;
const displayField = /(^|\/)(name|desc|text|title|pitch|hint|giver|completeText|successText|failText|h|li|p|label|tip|msg|message|help|reason|flavor)(\/|$)/i;

// Non-display constants: unused duplicate enemy table, icon source/author metadata, save keys, i18n keys.
const NON_DISPLAY = new Set(['ENEMIES', 'ICON_SOURCES', 'ICON_AUTHORS', 'SAVE_KEY', 'OLD_SAVE_KEYS', 'SOURCE_GROUPS']);
const missing = [];
function compare(a, b, p) {
  if (NON_DISPLAY.has(p[0])) return;
  if (p[p.length - 1] === 'at' || p[p.length - 1] === 'event') return; // tip anchors / dialogue triggers
  if (typeof a === 'string') {
    if (typeof b !== 'string' || b !== a) return; // translated or changed
    if (pathLike.test(a) || idLike.test(a) || whitelist.test(a)) return;
    if (/[=(){}<>$]/.test(a)) return; // code fragment
    const words = (a.match(/[A-Za-z]{2,}/g) || []).length;
    const hasDisplay = displayField.test(p.join('/'));
    if (!hasDisplay && words < 2) return;
    if (/^[A-Z0-9\s.,/%·×+\-]+$/.test(a)) return;
    missing.push({ path: p.join('.'), en: a });
  } else if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) compare(a[i], b[i], p.concat(String(i)));
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of Object.keys(a)) if (k in b) compare(a[k], b[k], p.concat(k));
  }
}

for (const name of CONSTS) {
  const a = vm.runInContext(`typeof ${name} !== 'undefined' ? ${name} : undefined`, orig);
  const b = vm.runInContext(`typeof ${name} !== 'undefined' ? ${name} : undefined`, zh);
  if (a != null && b != null) compare(a, b, [name]);
}

console.log('scanned constants:', CONSTS.length, '| MISSING ENGLISH DISPLAY STRINGS:', missing.length);
for (const m of missing) console.log(' ', m.path, '=>', JSON.stringify(m.en.slice(0, 180)));
fs.writeFileSync(path.join(base, 'tools', 'missing_audit.json'), JSON.stringify(missing, null, 2), 'utf8');
