import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.argv[2] || path.resolve('orig');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('http'));

const noop = () => {};
const el = new Proxy({}, { get: (t, k) => (k in t ? t[k] : noop), set: (t, k, v) => (t[k] = v, true) });
const ctx = {
  console,
  navigator: { language: 'en' },
  localStorage: { getItem: () => null, setItem: noop, removeItem: noop, key: () => null, get length() { return 0; } },
  document: { querySelector: () => el, querySelectorAll: () => [], documentElement: { style: { setProperty: noop } }, addEventListener: noop, getElementById: () => el },
  addEventListener: noop,
  Intl, JSON, Math, Date, Set, Map, Object, Array, Number, String, Boolean, RegExp, Error,
  setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: noop,
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);

for (const s of scripts) {
  if (s === 'js/main.js') continue;
  const p = path.join(root, s);
  if (!fs.existsSync(p)) { console.error('MISSING', s); continue; }
  try {
    vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: s });
  } catch (e) {
    console.error('LOAD ERR', s, e.message);
  }
}

const ui = vm.runInContext('LANGS.en.ui', ctx);
const content = vm.runInContext(`(() => {
  const c = {};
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
  TEXT_FIELDS.add('auraName');
  for (const [section, target] of Object.entries({ ...contentTargets(), enemyTags: ENEMY_TAGS })) {
    const entries = {};
    for (const [id, v] of Object.entries(target)) {
      const x = take(v);
      if (x !== undefined) entries[id] = x;
    }
    if (Object.keys(entries).length) c[section] = entries;
  }
  c.currency = { name: CURRENCY.name, icon: CURRENCY.icon };
  return c;
})()`, ctx);

const out = path.resolve('tools/content_template.json');
fs.writeFileSync(out, JSON.stringify({ ui, content }, null, 2), 'utf8');
let count = 0;
const walk = x => {
  if (typeof x === 'string') count++;
  else if (Array.isArray(x)) x.forEach(walk);
  else if (x && typeof x === 'object') Object.values(x).forEach(walk);
};
walk(content);
console.log('ui keys:', Object.keys(ui).length, 'content strings:', count, 'sections:', Object.keys(content).length);
console.log('sections:', Object.entries(content).map(([k, v]) => `${k}=${Object.keys(v).length}`).join(', '));
