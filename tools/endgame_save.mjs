// Build an endgame save using the game's own newGame()/saveNow() serializers.
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './cdp.mjs';

const base = path.resolve(import.meta.dirname, '..');
const htmlUrl = 'file:///' + path.resolve(base, 'game/index.html').replace(/\\/g, '/');
const b = await launch({ port: 9226 });
try {
  await b.navigate(htmlUrl);
  const result = await b.evaluate(`(() => {
    const s = newGame();
    const ids = o => Array.isArray(o) ? o.map(x => x.id) : Object.keys(o);
    s.mode = 'prep';
    s.runNumber = 99;
    s.playRun = 99;
    s.currency = 9999;
    s.currencyEarned = 99999;
    s.settings = { ...s.settings, lang: 'zh', auto: true, autoRestart: false, confirmStart: false,
      toasts: true, glow: true, logCats: { system: true, drops: true, lore: true, warning: true } };
    s.skills = ids(SKILLS).map((id, i) => ({ uid: i + 1, id }));
    s.nextUid = s.skills.length + 1;
    s.equipped = s.skills.slice(0, START_SLOTS).map(x => x.uid);
    s.discovered = Object.fromEntries(ids(SKILLS).map(id => [id, true]));
    s.mergesKnown = Object.fromEntries(RECIPES.map(r => [r.result, true]));
    s.mergesNew = {};
    s.itemsFound = Object.fromEntries(ids(ITEMS).map(id => [id, true]));
    s.perks = Object.fromEntries(Object.entries(PERKS).map(([id, p]) => [id, p.max]));
    s.features = Object.fromEntries(ids(FEATURES).map(id => [id, true]));
    s.questClears = Object.fromEntries(QUEST_ORDER.map(id => [id, 3]));
    s.questBest = Object.fromEntries(QUEST_ORDER.map(id => [id, 123.4]));
    s.questRuns = Object.fromEntries(QUEST_ORDER.map(id => [id, 5]));
    s.quest = QUEST_ORDER[QUEST_ORDER.length - 1];
    s.objectivesDone = Object.fromEntries(
      ALL_SCENES.flatMap(sc => (sc.objectives || []).map(o => o.id)).concat(
      QUESTS ? Object.values(QUESTS).flatMap(q => (q.objectives || []).map(o => o.id)) : []
    ).map(id => [id, true]));
    s.actionsDone = Object.fromEntries(ALL_SCENES.flatMap(sc => (sc.actions || []).map(a => [a.id, true])));
    s.actionsStarted = { ...s.actionsDone };
    s.actionsFailed = {};
    s.seenScenes = Object.fromEntries(ALL_SCENES.map(sc => [sc.id, true]));
    s.routesKnown = Object.fromEntries(ALL_SCENES.flatMap(sc => (sc.exits || []).map(e => [e.id || e.to, true])));
    s.knowledge = Object.fromEntries(ids(KNOWLEDGE).map(id => [id, true]));
    s.dialoguesSeen = Object.fromEntries(ids(DIALOGUES).map(id => [id, true]));
    s.tipsSeen = Object.fromEntries(TIPS.map(t => [t.id, true]));
    s.fixes = { gearFirst: true, restsKnown: true, tipsIntro: true, doneSplits: true };
    s.loadouts = [{ name: '全技能展示', ids: ids(SKILLS).slice(0, START_SLOTS) }];
    s.lastRun = null;
    s.log = [{ text: t('log.runBegins', { n: 99 }), cls: 'scene' }];
    state = s;
    state.run = newRun(state);
    saveNow();
    const raw = localStorage.getItem(SAVE_KEY);
    return { raw, GAME_VERSION, checks: {
      lang: LANG, mode: state.mode, skills: state.skills.length, perks: Object.keys(state.perks).length,
      quests: Object.keys(state.questClears).length, features: Object.keys(state.features).length,
      seenScenes: Object.keys(state.seenScenes).length, bytes: raw ? raw.length : 0 } };
  })()`);
  if (!result.raw) throw new Error('saveNow produced no save string');
  const outDir = path.resolve(base, 'save');
  fs.mkdirSync(outDir, { recursive: true });
  const ver = result.GAME_VERSION;
  const saveFile = path.join(outDir, `endgame-${ver}.json`);
  fs.writeFileSync(saveFile, result.raw, 'utf8');
  console.log('save checks:', result.checks);

  // Reload with this save to verify rendering and zero console errors
  await b.navigate(htmlUrl);
  const loaded = await b.evaluate(`({ lang: LANG, mode: state.mode, title: document.title,
    skills: Object.keys(state.discovered || {}).length, quests: Object.keys(state.questClears || {}).length,
    endTab: typeof endTab !== 'undefined' ? endTab : null,
    endVisible: !document.getElementById('end-screen').classList.contains('hidden') })`);
  console.log('loaded:', loaded);
  const issues = b.events.filter(e => e.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(e.params.type))
    .map(e => (e.params.args || []).map(a => a.value ?? a.description ?? '').join(' '));
  console.log('console issues:', issues.length, issues.slice(0, 10));
  await b.screenshot(path.join(outDir, 'endgame-preview.png'));

  const importHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>异世界增量物语 · 残局存档导入</title>
<style>
  body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#141821;color:#e4e8f0;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.7}
  h1{font-size:22px;color:#7fd1ff} h2{font-size:16px;margin-top:28px;color:#b9c6da}
  code,pre{background:#1e2432;border:1px solid #2e384c;border-radius:6px;padding:2px 6px;word-break:break-all}
  pre{padding:12px;max-height:160px;overflow:auto;font-size:12px}
  button{font-size:15px;padding:10px 18px;margin:8px 8px 8px 0;border:0;border-radius:6px;cursor:pointer;background:#2f6fed;color:#fff}
  button.alt{background:#334056} a{color:#7fd1ff}
  .warn{border-left:3px solid #f0a742;background:#2a251d;padding:10px 14px;border-radius:4px}
  .ok{color:#78d69a}
</style>
</head>
<body>
<h1>异世界增量物语 · 残局存档（v${ver}）</h1>
<p>免安装导入页：双击本文件即可把残局存档写入本地存档位，然后打开同目录下的 <code>game/index.html</code> 直接查看全部后期内容。</p>
<div class="warn"><b>先备份现有存档：</b>本页会写入 <code>localStorage['isekaicremental-save']</code>（与游戏主存档位相同）。若你已在本地玩过本汉化版，请先在游戏「菜单 → 设置 → Export (copy) / Download as file」导出原档；恢复时在同一页面点「Import」粘贴备份串即可。</div>
<h2>导入步骤</h2>
<ol>
  <li>确保 <code>game/</code> 与本页在同一目录。</li>
  <li>点击下方「导入残局存档」，看到成功提示后点「打开游戏」。</li>
  <li>游戏默认简体中文；到「菜单 → 设置 → Language」可切回 English 对照原文，选择会保存到存档中。</li>
  <li>本页只操作当前浏览器本地文件源的存档位，<b>不会触碰</b>你在 itch.zone 线上游玩的存档。</li>
</ol>
<p><button id="go">导入残局存档</button> <button id="open" class="alt">打开游戏</button> <span id="msg"></span></p>
<h2>存档内容</h2>
<p>全任务通关、全部祝福满级、全技能与物品已发现、全场景与行动已解锁、全图鉴/知识/教程/对话已读、货币 9999。状态为「轮回间隙」，打开即可浏览任务板、祝福、工坊、装备、图鉴、更新日志与致谢。</p>
<h2>存档字符串</h2>
<pre id="blob"></pre>
<script>
const SAVE = ${JSON.stringify(result.raw)};
document.getElementById('blob').textContent = SAVE;
document.getElementById('go').onclick = () => {
  try {
    localStorage.setItem('isekaicremental-save', SAVE);
    document.getElementById('msg').innerHTML = '<span class="ok">已写入本地存档位，可以打开游戏了。</span>';
  } catch (e) { document.getElementById('msg').textContent = '写入失败：' + e.message; }
};
document.getElementById('open').onclick = () => location.href = 'game/index.html';
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(outDir, 'import.html'), importHtml, 'utf8');
  console.log('wrote', saveFile, 'and', path.join(outDir, 'import.html'));
} finally {
  await b.close();
}
