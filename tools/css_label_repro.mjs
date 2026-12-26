// Reproduce CSS pseudo-element labels in zh and en modes.
import path from 'node:path';
import { launch } from './cdp.mjs';

const base = path.resolve(import.meta.dirname, '..');
const url = 'file:///' + path.resolve(base, 'game/index.html').replace(/\\/g, '/');
const b = await launch({ port: 9232 });
try {
  await b.navigate(url);
  const check = `(() => {
    addLog('被 疫病鼠 击败。', 'fail');
    renderLog();
    const div = document.createElement('div');
    div.innerHTML = '<span class="lo-name lo-active">x</span><span class="icon-slot fresh-new">y</span>';
    document.body.appendChild(div);
    const content = (sel, pe) => getComputedStyle(document.querySelector(sel), pe).content;
    return {
      lang: LANG,
      warn: content('#log .fail', '::before'),
      equipped: content('.lo-name.lo-active', '::after'),
      freshNew: content('.icon-slot.fresh-new', '::after'),
      logText: document.querySelector('#log .fail')?.textContent,
    };
  })()`;
  const zh = await b.evaluate(check);
  console.log('zh:', zh);

  await b.evaluate(`(() => { openMenu(); const s = document.getElementById('set-lang');
    s.value = 'en'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await new Promise(r => setTimeout(r, 1200));
  await b.navigate(url);
  const en = await b.evaluate(check);
  console.log('en:', en);
  const ok = zh.warn.includes('[警告]') && zh.equipped.includes('已装备') && zh.freshNew.includes('新')
    && en.warn.includes('[Warning]') && en.equipped.includes('(equipped)') && en.freshNew.includes('NEW');
  console.log('CSS LABELS OK:', ok);
  if (!ok) process.exitCode = 1;
} finally {
  await b.close();
}
