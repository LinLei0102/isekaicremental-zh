// End-to-end test of save/import.html in a fresh browser profile.
import path from 'node:path';
import { launch } from './cdp.mjs';

const base = path.resolve(import.meta.dirname, '..');
const url = p => 'file:///' + path.resolve(base, p).replace(/\\/g, '/');
const b = await launch({ port: 9228 });
try {
  await b.navigate(url('save/import.html'));
  await b.evaluate(`document.getElementById('go').click()`);
  const msg = await b.evaluate(`document.getElementById('msg').textContent`);
  console.log('import page msg:', msg);

  await b.navigate(url('game/index.html'));
  const zh = await b.evaluate(`({ lang: LANG, title: document.title, mode: state.mode,
    skills: Object.keys(state.discovered || {}).length, quests: Object.keys(state.questClears || {}).length,
    endVisible: !document.getElementById('end-screen').classList.contains('hidden') })`);
  console.log('fresh import -> zh:', zh);

  await b.evaluate(`(() => { openMenu(); const s = document.getElementById('set-lang');
    s.value = 'en'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 1200));
  await b.navigate(url('game/index.html'));
  const en = await b.evaluate(`({ lang: LANG, title: document.title, mode: state.mode,
    skills: Object.keys(state.discovered || {}).length, quests: Object.keys(state.questClears || {}).length })`);
  console.log('switch -> en:', en);

  await b.evaluate(`(() => { openMenu(); const s = document.getElementById('set-lang');
    s.value = 'zh'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 1200));
  await b.navigate(url('game/index.html'));
  const back = await b.evaluate(`({ lang: LANG, title: document.title, mode: state.mode,
    skills: Object.keys(state.discovered || {}).length })`);
  console.log('switch -> zh:', back);

  const issues = b.events.filter(e => e.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(e.params.type))
    .map(e => (e.params.args || []).map(a => a.value ?? a.description ?? '').join(' '));
  console.log('console issues:', issues.length, issues.slice(0, 10));
  if (zh.lang !== 'zh' || zh.skills !== 67 || en.lang !== 'en' || en.skills !== 67 || back.lang !== 'zh' || issues.length) process.exitCode = 1;
} finally {
  await b.close();
}
