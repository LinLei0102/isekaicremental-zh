// Reproduce the user-reported intro dialogue choice branches in Chinese.
import path from 'node:path';
import { launch } from './cdp.mjs';

const base = path.resolve(import.meta.dirname, '..');
const url = 'file:///' + path.resolve(base, 'game/index.html').replace(/\\/g, '/');
const b = await launch({ port: 9229 });
try {
  await b.navigate(url);
  const out = await b.evaluate(`(() => {
    const intro = DIALOGUES.intro;
    const choiceLine = intro.lines[8];
    const results = [];
    for (const c of choiceLine.choice) {
      dlg = { id: 'intro', replay: true, stack: [{ lines: intro.lines, i: 8 }] };
      showLine(choiceLine);
      const label = [...document.querySelectorAll('#dlg-choices .dlg-choice')].map(b => b.textContent).find(x => x.includes(c.text));
      pickChoice(c);
      const lines = [];
      let guard = 0;
      while (dlg && dlg.stack.length > 1 && guard++ < 10) {
        if (typing) { lines.push(typing.text); typing = null; }
        if (dlg && dlg.stack.length > 1) advanceDialogue();
      }
      results.push({ choice: label, lines });
    }
    return results;
  })()`);
  let allZh = true;
  for (const r of out) {
    console.log('OPTION:', r.choice);
    for (const l of r.lines) {
      const hasLatin = /[A-Za-z]{3,}/.test(l);
      if (hasLatin) allZh = false;
      console.log('  ', hasLatin ? '[EN]' : '[ZH]', l);
    }
  }
  console.log('ALL CHINESE:', allZh);
  if (!allZh) process.exitCode = 1;
} finally {
  await b.close();
}
