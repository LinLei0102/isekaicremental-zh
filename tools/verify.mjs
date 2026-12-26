// Headless verification: default zh, panel sweep, residual English, en<->zh round trip, A/B parity.
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './cdp.mjs';

const base = path.resolve(import.meta.dirname, '..');
const htmlPath = p => 'file:///' + path.resolve(base, p).replace(/\\/g, '/');

const COLLECT = `(() => {
  const out = [];
  const vis = el => {
    if (!el || el.closest('.hidden')) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden';
  };
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) {
    const n = tw.currentNode, el = n.parentElement;
    const s = (n.nodeValue || '').trim();
    if (!s || !vis(el) || !/[A-Za-z]{2,}/.test(s)) continue;
    out.push({ kind: 'text', text: s, tag: el.tagName, cls: String(el.className || '').slice(0, 60) });
  }
  for (const el of document.querySelectorAll('[title],[placeholder],[alt],[aria-label]')) {
    if (!vis(el)) continue;
    for (const a of ['title','placeholder','alt','aria-label']) {
      const s = (el.getAttribute(a) || '').trim();
      if (s && /[A-Za-z]{2,}/.test(s)) out.push({ kind: a, text: s, tag: el.tagName, cls: String(el.className || '').slice(0, 60) });
    }
  }
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el)) continue;
    for (const pe of ['::before','::after']) {
      const c = getComputedStyle(el, pe).content;
      if (!c || c === 'none' || c === 'normal') continue;
      const s = c.replace(/^["']|["']$/g, '').trim();
      if (s && /[A-Za-z]{2,}/.test(s)) out.push({ kind: pe, text: s, tag: el.tagName, cls: String(el.className || '').slice(0, 60) });
    }
  }
  return out;
})()`;

function consoleIssues(events) {
  const out = [];
  for (const e of events) {
    if (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(e.params.type)) {
      const txt = (e.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      if (txt) out.push(`[${e.params.type}] ${txt.slice(0, 300)}`);
    }
    if (e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level)) {
      out.push(`[log:${e.params.entry.level}] ${String(e.params.entry.text).slice(0, 300)}`);
    }
    if (e.method === 'Runtime.exceptionThrown') {
      out.push(`[exception] ${JSON.stringify(e.params.exceptionDetails).slice(0, 300)}`);
    }
  }
  return out;
}

const b = await launch({ port: 9223 });
try {
  const report = { zh: {}, en: {}, parity: {}, issues: {} };
  await b.navigate(htmlPath('game/index.html'));
  const zhInfo = await b.evaluate(`({ lang: LANG, langs: Object.keys(LANGS), title: document.title,
    langSelect: [...document.querySelectorAll('#set-lang option')].map(o => o.value + ':' + o.textContent),
    langBoxVisible: !document.getElementById('set-lang-box').classList.contains('hidden'),
    fixedButtons: [...document.querySelectorAll('body > button, body > div')].filter(e => e.id !== 'dialogue' && getComputedStyle(e).position === 'fixed').map(e => e.id || e.className) })`);
  report.zh.info = zhInfo;

  // Sweep panels in zh
  const sweep = `(() => {
    const snapshots = [];
    const snap = name => snapshots.push({ name, items: ${COLLECT} });
    snap('initial');
    const showMenu = tab => {
      openMenu();
      if (tab) document.querySelector('.menu-tab[data-menu="' + tab + '"]').click();
      snap('menu:' + (tab || 'settings'));
    };
    ['settings','plans','codex','history','changelog','credits'].forEach(showMenu);
    closeMenu();
    // End-of-run screen tabs
    document.getElementById('end-screen').classList.remove('hidden');
    ['equip','workshop','quests','shop'].forEach(t => {
      document.querySelector('#end-screen .tab[data-tab="' + t + '"]').click();
      endTab = t; uiDirty = true; render();
      snap('end:' + t);
    });
    document.getElementById('end-screen').classList.add('hidden');
    return snapshots;
  })()`;
  let snaps = await b.evaluate(sweep);
  report.zh.snapshots = snaps;
  await b.screenshot(path.resolve(base, 'tools', 'shot_zh.png'));

  // Switch to English through the real settings dropdown
  await b.evaluate(`(() => {
    openMenu();
    const s = document.getElementById('set-lang');
    s.value = 'en';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise(r => setTimeout(r, 1200));
  await b.navigate(htmlPath('game/index.html'));
  report.en.info = await b.evaluate(`({ lang: LANG, title: document.title })`);
  report.en.snapshots = await b.evaluate(sweep);
  await b.screenshot(path.resolve(base, 'tools', 'shot_en.png'));

  // Switch back to zh
  await b.evaluate(`(() => {
    openMenu();
    const s = document.getElementById('set-lang');
    s.value = 'zh';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await new Promise(r => setTimeout(r, 1200));
  await b.navigate(htmlPath('game/index.html'));
  report.roundTrip = await b.evaluate(`({ lang: LANG, title: document.title })`);

  // A/B parity: original game vs english mode
  await b.navigate(htmlPath('orig/index.html'));
  report.parity.orig = await b.evaluate(sweep);
  report.issues = consoleIssues(b.events);

  fs.writeFileSync(path.resolve(base, 'tools', 'verify_report.json'), JSON.stringify(report, null, 2), 'utf8');
  const residual = new Map();
  for (const s of report.zh.snapshots) for (const it of s.items) {
    if (!residual.has(it.text)) residual.set(it.text, []);
    residual.get(it.text).push(s.name);
  }
  console.log('LANG:', zhInfo.lang, 'title:', zhInfo.title, 'langs:', zhInfo.langs.join(','), 'langBoxVisible:', zhInfo.langBoxVisible);
  console.log('roundTrip:', report.roundTrip.lang, report.roundTrip.title);
  console.log('zh residual Latin strings:', residual.size);
  for (const [k, v] of [...residual].sort()) console.log('  ', JSON.stringify(k), '->', [...new Set(v)].join(','));
  console.log('en snapshots:', report.en.snapshots.length, 'orig snapshots:', report.parity.orig.length);
  console.log('console issues:', report.issues.length);
  for (const i of report.issues.slice(0, 20)) console.log('  ', i);
} finally {
  await b.close();
}
