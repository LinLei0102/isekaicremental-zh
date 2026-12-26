'use strict';

/* Codex → Completion: what you've found, per quest and over the whole game.
   - Quests you can't see yet aren't listed at all. Unlocked quests you haven't played show no details.
   - Systems still hidden (side objectives, challenges, blessings) stay out until they unlock.
   - All time shows totals for the whole game (it's fine that this tells you how much exists).
   Everything is worked out from the data files and the save, so new content shows up automatically. */

let completionSel = 'all';   // 'all' or a quest id

// The current / just-ended run counts too (the very first run of a new save isn't in questRuns).
const questStarted = q => (state.questRuns || {})[q] > 0 || questClears(q) > 0 || (state.run && state.run.quest === q);
const scenesOfQuest = q => QUESTS[q].acts.filter(a => ACTS[a]).flatMap(a => ACTS[a].scenes);
// Actions that count: not Rest, not travel (exits), and objective actions only once objectives unlock.
const countedActions = scenes => scenes.flatMap(sc => sc.actions.map(a => ({ a, sc })))
  .filter(({ a }) => !a.generated && a.type !== 'rest' && objectiveActionVisible(a));
const fightWins = id => ((state.foes || {})[id] || {}).wins || 0;
const frac = (n, total) => (total ? n / total : 1);

// Every category for one quest: { key, done, total, html } (html only for the detail page).
function questCompletion(q) {
  const scenes = scenesOfQuest(q);
  const acts = countedActions(scenes);
  const cats = [];
  const add = (key, done, total, html = '') => { if (total) cats.push({ key, done, total, html }); };
  const chip = (ok, label, tip = '') => `<span class="cmp-chip ${ok ? 'ok' : 'no'}"${tip ? ` title="${tip}"` : ''}>${ok ? '✓ ' : ''}${label}</span>`;

  // Cleared
  add('cleared', questClears(q) > 0 ? 1 : 0, 1);

  // Scenes found (by act)
  const seen = scenes.filter(sc => state.seenScenes[sc.id]);
  add('scenes', seen.length, scenes.length, QUESTS[q].acts.filter(a => ACTS[a]).map(a =>
    `<div class="cmp-act">${t('act.titled', { act: actLabel(a), name: ACTS[a].name })}</div>`
    + ACTS[a].scenes.map(sc => chip(state.seenScenes[sc.id], state.seenScenes[sc.id] ? sc.name : '???')).join('')).join(''));

  // Actions done at least once
  const done = acts.filter(({ a }) => actionKnown(a) || fightWins(a.id) > 0);
  add('actions', done.length, acts.length);

  // Skills that can drop in this quest. Found anywhere = collected (drop chances are global too).
  const skillIds = [];
  for (const sc of scenes) {
    for (const a of sc.actions) {
      if (a.generated || !objectiveActionVisible(a)) continue;
      for (const r of [...(a.rewards || []), ...(a.failRewards || [])]) skillIds.push(r.skill);
    }
    if (sc.reward) skillIds.push(sc.reward.skill);
  }
  const skills = [...new Set(skillIds)].filter(id => SKILLS[id]);
  add('skills', skills.filter(id => state.discovered[id]).length, skills.length, skills);

  // Items that can be found here
  const items = [...new Set(scenes.flatMap(sc => sc.actions.flatMap(a => (a.items || []).map(r => r.item))))].filter(id => ITEMS[id]);
  const itemFound = id => !!(state.itemsFound || {})[id];
  add('items', items.filter(itemFound).length, items.length, items.map(id =>
    itemFound(id) ? `<span class="cmp-chip ok" style="color:${ITEM_COLOR}">✓ ${ITEMS[id].name}</span>` : chip(false, '???')).join(''));

  // Memories taught here
  const mems = [...new Set(scenes.flatMap(sc => sc.actions.flatMap(a => [].concat(a.learns || []))))].filter(id => KNOWLEDGE[id]);
  add('memories', mems.filter(knows).length, mems.length, mems.map(id =>
    chip(knows(id), knows(id) ? KNOWLEDGE[id].name : '???', knows(id) ? (KNOWLEDGE[id].desc || '') : '')).join(''));

  // Enemies beaten
  const fights = scenes.flatMap(sc => sc.actions.filter(a => a.type === 'combat').map(a => ({ a, sc })));
  add('enemies', fights.filter(f => fightWins(f.a.id) > 0).length, fights.length, fights.map(({ a, sc }) =>
    chip(fightWins(a.id) > 0, state.seenScenes[sc.id] ? a.enemy.name : '???')).join(''));

  // Training
  const trains = acts.filter(({ a }) => a.training && (a.training.steps || []).length);
  add('training', trains.filter(({ a }) => trainingMastered(a)).length, trains.length, trains.map(({ a }) => {
    const n = trainingState(a.id).steps.length, total = a.training.steps.length;
    return chip(n >= total, `${actionKnown(a) ? a.name : '???'} ${n}/${total}`);
  }).join(''));

  // Side objectives
  if (featureUnlocked('objectives')) {
    const objs = QUESTS[q].objectives || [];
    add('objectives', objs.filter(o => objectiveDone(o.id)).length, objs.length, objs.map(o =>
      chip(objectiveDone(o.id), o.hidden && !objectiveDone(o.id) ? '???' : o.name)).join(''));
  }

  // Challenges: every level of every offered modifier, plus presets
  const mods = questModifiers(q), sets = questSets(q);
  if (mods.length || sets.length) {
    const levels = mods.reduce((s, m) => s + MODIFIERS[m].levels.length, 0);
    const cleared = mods.reduce((s, m) => s + challengeCleared(q, m), 0) + sets.filter(sid => setCleared(q, sid)).length;
    add('challenges', cleared, levels + sets.length,
      mods.map(m => chip(challengeCleared(q, m) >= MODIFIERS[m].levels.length, `${MODIFIERS[m].name} ${challengeCleared(q, m)}/${MODIFIERS[m].levels.length}`)).join('')
      + sets.map(sid => chip(setCleared(q, sid), CHALLENGE_SETS[sid].name)).join(''));
  }
  return cats;
}

const catsDone = cats => cats.reduce((s, c) => s + c.done, 0);
const catsTotal = cats => cats.reduce((s, c) => s + c.total, 0);

// Whole-game totals (only for systems already unlocked).
function allTimeCompletion() {
  const rows = [];
  const add = (key, done, total) => { if (total) rows.push({ key, done, total }); };
  const quests = QUEST_ORDER;
  add('quests', quests.filter(q => questClears(q) > 0).length, quests.length);
  add('scenes', ALL_SCENES.filter(sc => state.seenScenes[sc.id]).length, ALL_SCENES.length);
  const acts = countedActions(ALL_SCENES);
  add('actions', acts.filter(({ a }) => actionKnown(a) || fightWins(a.id) > 0).length, acts.length);
  const skills = Object.keys(SKILLS).filter(id => SKILLS[id].rarity !== 'basic');
  add('skills', skills.filter(id => state.discovered[id]).length, skills.length);
  add('merges', RECIPES.filter(r => state.mergesKnown[r.result]).length, RECIPES.length);
  add('items', Object.keys(ITEMS).filter(id => (state.itemsFound || {})[id]).length, Object.keys(ITEMS).length);
  add('memories', Object.keys(KNOWLEDGE).filter(knows).length, Object.keys(KNOWLEDGE).length);
  const fights = allFights();
  add('enemies', fights.filter(f => fightWins(f.a.id) > 0).length, fights.length);
  const trains = acts.filter(({ a }) => a.training && (a.training.steps || []).length);
  add('training', trains.filter(({ a }) => trainingMastered(a)).length, trains.length);
  if (featureUnlocked('objectives')) {
    const objs = quests.flatMap(q => QUESTS[q].objectives || []);
    add('objectives', objs.filter(o => objectiveDone(o.id)).length, objs.length);
  }
  if (featureUnlocked('challenges')) {
    let done = 0, total = 0;
    for (const q of quests) {
      for (const m of questModifiers(q)) { total += MODIFIERS[m].levels.length; done += challengeCleared(q, m); }
      for (const sid of questSets(q)) { total++; if (setCleared(q, sid)) done++; }
    }
    add('challenges', done, total);
  }
  if (featureUnlocked('blessings')) {
    add('blessings', Object.keys(PERKS).reduce((s, p) => s + perkLevel(p), 0), Object.keys(PERKS).reduce((s, p) => s + PERKS[p].max, 0));
  }
  add('story', Object.keys(DIALOGUES).filter(dialogueSeen).length, Object.keys(DIALOGUES).length);
  return rows;
}

// Overall %: the average of the categories, so big ones (like skills) don't drown out the rest.
const overall = rows => (rows.length ? rows.reduce((s, r) => s + frac(r.done, r.total), 0) / rows.length : 0);
const pctText = v => `${Math.floor(v * 100)}%`;
const barHtml = v => `<div class="bar cmp-bar"><div class="fill" style="width:${(v * 100).toFixed(1)}%"></div></div>`;

function codexCompletion(body) {
  const quests = QUEST_ORDER.filter(questUnlocked);   // locked quests don't appear at all
  if (completionSel !== 'all' && !quests.includes(completionSel)) completionSel = 'all';

  const wrap = document.createElement('div');
  wrap.className = 'codex-split';
  const list = document.createElement('div');
  list.className = 'codex-list';
  const entry = (id, label, meta) => {
    const b = document.createElement('button');
    b.className = 'small codex-item' + (completionSel === id ? ' active' : '');
    b.innerHTML = `<span>${label}</span><span class="muted">${meta}</span>`;
    b.addEventListener('click', () => { completionSel = id; buildCodex(); });
    list.appendChild(b);
  };
  entry('all', t('cmp.allTime'), pctText(overall(allTimeCompletion())));
  for (const q of quests) {
    const started = questStarted(q);
    entry(q, QUESTS[q].name, started ? pctText(overall(questCompletion(q))) : '—');
  }
  const detail = document.createElement('div');
  detail.className = 'codex-detail';
  detail.innerHTML = completionSel === 'all' ? allTimeHtml() : questCompletionHtml(completionSel);
  wrap.append(list, detail);
  body.appendChild(wrap);

  // Skill icons need real elements (hover tips).
  for (const box of detail.querySelectorAll('.cmp-skills')) {
    const q = box.dataset.quest;
    const cat = questCompletion(q).find(c => c.key === 'skills');
    for (const id of cat.html) {
      if (state.discovered[id]) { box.appendChild(iconSlot(id, { tip: () => skillTip(id) })); continue; }
      const el = iconSlot(id, { dim: true, tip: () => `<div class="item-head"><span class="name">???</span><span class="meta">${rarityOf(id).name}</span></div>${tipLine(t('codex.notFound'))}` });
      el.classList.add('unknown');
      box.appendChild(el);
    }
  }
}

function allTimeHtml() {
  const rows = allTimeCompletion();
  const all = overall(rows);
  let h = `<div class="item-head"><span class="name">${t('cmp.allTime')}</span><span class="meta">${pctText(all)}</span></div>${barHtml(all)}`
    + `<p class="muted">${t('cmp.allTimeNote')}</p>`;
  for (const r of rows) {
    h += `<div class="cmp-row"><span>${t('cmp.cat.' + r.key)}</span><span class="cmp-n">${r.done} / ${r.total}</span>${barHtml(frac(r.done, r.total))}</div>`;
  }
  // Memories in full, since they matter in every quest.
  const known = Object.keys(KNOWLEDGE).filter(knows);
  if (known.length) {
    h += `<div class="tip-sub">${t('cmp.cat.memories')}</div>`
      + known.map(id => `<div class="rep-row"><span class="name">${KNOWLEDGE[id].name}</span><span class="muted">${KNOWLEDGE[id].desc || ''}</span></div>`).join('');
  }
  return h;
}

function questCompletionHtml(q) {
  const quest = QUESTS[q];
  let h = `<div class="item-head"><span class="name">${quest.name}</span>`;
  if (!questStarted(q)) return h + `</div><p class="muted">${t('cmp.notStarted')}</p>`;
  const cats = questCompletion(q);
  const v = overall(cats);
  h += `<span class="meta">${pctText(v)}</span></div>${barHtml(v)}`;
  const best = (state.questBest || {})[q];
  h += `<p class="muted">${questClears(q) ? t('cmp.cleared', { n: questClears(q), time: best != null ? fmtClock(best) : '—' }) : t('cmp.notCleared')}</p>`;
  for (const c of cats) {
    if (c.key === 'cleared') continue;
    h += `<div class="tip-sub cmp-head"><span>${t('cmp.cat.' + c.key)}</span><span class="cmp-n">${c.done} / ${c.total}</span></div>`;
    if (c.key === 'skills') h += `<div class="icon-grid cmp-skills" data-quest="${q}"></div>`;
    else if (c.html) h += `<div class="cmp-chips">${c.html}</div>`;
  }
  return h;
}
