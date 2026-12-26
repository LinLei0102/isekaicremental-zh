'use strict';

/* Codex (menu tab): enemies, skills, recipes, damage types & statuses, rules.
   And the Run history tab. Everything here is read from the data files and the save,
   so new enemies, skills, statuses or damage types show up automatically. */

let codexTab = 'enemies';
let codexSel = null;        // selected fight id on the Enemies page
let historySel = null;      // run number expanded in the run history

const CODEX_TABS = ['completion', 'enemies', 'skills', 'recipes', 'combat', 'story', 'tips', 'rules'];   // names: codex.tab.<id>

// Open the Codex on a page (e.g. from a fight card).
function openCodex(tab, sel) {
  codexTab = tab;
  if (sel) codexSel = sel;
  menuTab = 'codex';
  openMenu();
}

document.addEventListener('click', e => {
  const link = e.target.closest && e.target.closest('.codex-link');
  if (!link) return;
  e.stopPropagation();
  openCodex('enemies', link.dataset.foe);
}, true);

function buildCodex() {
  if (!CODEX_TABS.includes(codexTab)) codexTab = 'completion';   // e.g. an old link to a removed tab
  const nav = $('#codex-nav');
  nav.innerHTML = '';
  for (const id of CODEX_TABS) {
    const label = t('codex.tab.' + id);
    const b = document.createElement('button');
    b.className = 'small' + (id === codexTab ? ' active' : '');
    b.textContent = label;
    b.addEventListener('click', () => { codexTab = id; buildCodex(); });
    nav.appendChild(b);
  }
  const body = $('#codex-body');
  body.innerHTML = '';
  ({ enemies: codexEnemies, skills: codexSkills, recipes: codexRecipes, combat: codexCombat, story: codexStory, tips: codexTips, completion: codexCompletion, rules: codexRules })[codexTab](body);
}

/* ---------- Enemies ---------- */

function allFights() {
  const out = [];
  for (const sc of ALL_SCENES) for (const a of sc.actions) if (a.type === 'combat') out.push({ a, scene: sc });
  return out;
}

function codexEnemies(body) {
  const fights = allFights();
  const seen = fights.filter(f => state.seenScenes[f.scene.id]);
  if (!seen.length) { body.innerHTML = `<p class="muted">${t('codex.noEnemies')}</p>`; return; }
  if (!seen.some(f => f.a.id === codexSel)) codexSel = seen[0].a.id;

  const wrap = document.createElement('div');
  wrap.className = 'codex-split';
  const list = document.createElement('div');
  list.className = 'codex-list';
  for (const f of seen) {
    const rec = (state.foes || {})[f.a.id];
    const b = document.createElement('button');
    b.className = 'codex-item' + (f.a.id === codexSel ? ' active' : '');
    b.innerHTML = `<span>${f.a.enemy.name}</span><span class="muted">${rec ? `${rec.wins}–${rec.losses}` : t('rec.new')}</span>`;
    b.addEventListener('click', () => { codexSel = f.a.id; buildCodex(); });
    list.appendChild(b);
  }
  const hidden = fights.length - seen.length;
  if (hidden) list.insertAdjacentHTML('beforeend', `<div class="muted codex-more">${t('codex.moreToFind', { n: hidden })}</div>`);
  const detail = document.createElement('div');
  detail.className = 'codex-detail';
  const f = seen.find(x => x.a.id === codexSel);
  detail.innerHTML = codexEnemyHtml(f.a, f.scene);
  wrap.append(list, detail);
  body.appendChild(wrap);
}

function codexEnemyHtml(a, scene) {
  const foe = a.enemy;
  const es = enemyStats(foe);
  const known = enemyTacticsKnown(a.id);
  const rec = (state.foes || {})[a.id] || { wins: 0, losses: 0, fastest: null, taken: {}, killedBy: {} };
  const unknown = '<span class="muted">???</span>';
  let h = `<div class="item-head"><span class="name">${foe.name}${foeKinds(foe)}</span><span class="meta">${(QUESTS[QUEST_ORDER.find(q => QUESTS[q].acts.includes(scene.act))] || {}).name || ''} · ${scene.name}</span></div>`;
  if (a.desc) h += `<div class="desc">${a.desc}</div>`;

  const res = Object.entries(es.resist).filter(([, v]) => v);
  const resText = !res.length ? t('codex.none') : res.map(([tv, v]) => {
    const col = DAMAGE_TYPES[tv] ? DAMAGE_TYPES[tv].color : '';
    return `<span style="color:${col}">${DAMAGE_TYPES[tv] ? DAMAGE_TYPES[tv].name : tv}</span> ${v >= 1 ? t('codex.immune') : v > 0 ? pct(v) : `<span class="win-good">${t('codex.weak', { v: pct(-v) })}</span>`}`;
  }).join(t('list.sep'));
  const atk = known && es.damageType !== 'physical' ? t('hit.typedDamage', { n: foe.damage, type: typeLabel(es.damageType) }) : foe.damage;
  h += `<div class="tip-sub">${t('tip.stats')}</div><div class="tip-sources">`
    + tipRow(t('stat.health'), foe.health, 'base')
    + tipRow(t('codex.attacks'), t('tip.every', { what: atk, every: fmtSecs(foe.attackInterval) }), 'base')
    + (foe.mana ? tipRow(t('stat.mana'), known ? t('codex.manaRegen', { n: foe.mana, regen: num(foe.manaRegen || 0) }) : unknown, 'base') : '')
    + tipRow(t('stat.armor'), es.armor, 'base')
    + tipRow(t('stat.ward'), known ? es.ward : unknown, 'base')
    + tipRow(t('stat.dodge'), known ? pct(es.dodge) : unknown, 'base')
    + tipRow(t('stat.resist'), known ? resText : unknown, 'base')
    + (foe.statusResist ? tipRow(t('stat.statusResist'), known ? statusResistText(foe.statusResist) : unknown, 'base') : '') + '</div>';

  h += enemyTacticsBlock(a);

  h += `<div class="tip-sub">${t('codex.record')}</div><div class="tip-sources">`
    + tipRow(t('codex.winsLosses'), `${rec.wins} / ${rec.losses}`, 'base')
    + tipRow(t('codex.fastest'), rec.fastest != null ? fmtSecs(rec.fastest) : '—', 'base');
  const killer = Object.entries(rec.killedBy).sort((x, y) => y[1] - x[1])[0];
  if (killer) h += tipRow(t('codex.killer'), `${killer[0]} (${killer[1]}×)`, 'base');
  h += '</div>';
  const taken = Object.entries(rec.taken).sort((x, y) => y[1].amount - x[1].amount);
  const total = taken.reduce((s, [, e]) => s + e.amount, 0);
  if (total) {
    h += `<div class="tip-sub">${t('codex.dealtToYou')} <span class="muted">${t('codex.allFights')}</span></div><div class="tip-sources">`
      + taken.slice(0, 6).map(([src, e]) => tipRow(`${src} <span class="dmg-type" style="color:${(DAMAGE_TYPES[e.type] || {}).color || ''}">${typeLabel(e.type)}</span>`,
        `${Math.round(e.amount)} · ${pct(e.amount / total)}`, 'base')).join('') + '</div>';
  }
  return h + dropsBlock(a, true);
}

/* ---------- Skills ---------- */

// Where each skill can come from, worked out from the scene and recipe data.
function skillSources() {
  const src = {};
  const add = (id, text) => (src[id] = src[id] || []).push(text);
  for (const sc of ALL_SCENES) for (const a of sc.actions) {
    for (const r of a.rewards || []) add(r.skill, `${a.name} <span class="muted">(${sc.name})</span>`);
    for (const r of a.failRewards || []) add(r.skill, `${t('codex.failing', { action: a.name })} <span class="muted">(${sc.name})</span>`);
  }
  for (const r of RECIPES) add(r.result, t('codex.merging', { what: state.mergesKnown[r.result] ? describeList(recipeIngredients(r)) : t('codex.twoSkills') }));
  return src;
}

function codexSkills(body) {
  const src = skillSources();
  const ids = Object.keys(SKILLS).filter(id => SKILLS[id].rarity !== 'basic');
  const found = ids.filter(id => state.discovered[id]).length;
  body.insertAdjacentHTML('beforeend', `<p class="muted">${t('codex.found', { n: found, total: ids.length })}</p>`);
  for (const rarity of RARITY_ORDER) {
    if (rarity === 'basic') continue;
    const list = ids.filter(id => SKILLS[id].rarity === rarity);
    if (!list.length) continue;
    body.insertAdjacentHTML('beforeend', `<h3 style="color:${RARITIES[rarity].color}">${RARITIES[rarity].name}</h3>`);
    const grid = document.createElement('div');
    grid.className = 'icon-grid';
    for (const id of list) {
      if (state.discovered[id]) {
        const from = (src[id] || []).map(x => `<div>${x}</div>`).join('') || `<div class="muted">${t('ws.unknown')}</div>`;
        grid.appendChild(iconSlot(id, { tip: () => skillTip(id, `<div class="tip-sub">${t('codex.comesFrom')}</div><div class="tip-line">${from}</div>`) }));
      } else {
        const el = iconSlot(id, { dim: true, tip: () => `<div class="item-head"><span class="name">???</span><span class="meta">${rarityOf(id).name}</span></div>${tipLine(t('codex.notFound'))}` });
        el.classList.add('unknown');
        grid.appendChild(el);
      }
    }
    body.appendChild(grid);
  }
}

/* ---------- Recipes ---------- */

function codexRecipes(body) {
  let h = `<p class="muted">${t('codex.recipesNote')}</p>`;
  if (!RECIPES.length) h += `<p class="muted">${t('codex.noRecipes')}</p>`;
  for (const r of RECIPES) {
    if (state.mergesKnown[r.result]) {
      const parts = Object.entries(countIds(r.skills)).map(([id, n]) => (n > 1 ? t('list.times', { n, name: coloredName(id) }) : coloredName(id)));
      const motes = r.motes ? ` <span class="muted">${t('codex.plusMotes', { list: describeList(recipeMotes(r)) })}</span>` : '';
      h += `<div class="rep-row"><span>${parts.join(' + ')}${motes}</span><span>→ ${coloredName(r.result)}</span></div>`;
    } else if (recipeReachable(r)) {
      h += `<div class="rep-row"><span class="muted">???</span><span><span style="color:${rarityOf(r.result).color}">${rarityOf(r.result).name}</span> <span class="muted">· ${t('ws.unknownMerge', { n: r.skills.filter(id => !state.discovered[id]).length })}</span></span></div>`;
    }
  }
  body.innerHTML = h;
}

/* ---------- Damage types and statuses ---------- */

function codexCombat(body) {
  let h = `<h3>${t('codex.damageTypes')}</h3>`;
  for (const tv of Object.values(DAMAGE_TYPES)) {
    const nm = tv.name.toLocaleLowerCase(LANG);
    const by = tv.ignoresReduction ? t('codex.ignoresAll')
      : tv.flat ? t('codex.reducedThen', { type: nm, flat: t('stat.' + tv.flat).toLocaleLowerCase(LANG) }) : t('codex.reducedOnly', { type: nm });
    h += `<div class="rep-row"><span style="color:${tv.color}">${tv.name}</span><span class="muted">${by}</span></div>`;
  }
  h += `<h3>${t('codex.statuses')}</h3>`;
  for (const s of Object.values(STATUS_EFFECTS)) {
    const extra = [s.duration ? fmtSecs(s.duration) : '', ...describeStatus(s)].filter(Boolean).join(' · ');
    h += `<div class="rep-row"><span><span style="color:${s.color}">${s.name}</span> <span class="muted">${t('status.kind.' + s.kind)}</span></span>`
      + `<span>${s.desc}${extra ? ` <span class="muted">(${extra})</span>` : ''}</span></div>`;
  }
  h += tipLine(t('codex.statusNote'));
  body.innerHTML = h;
}

/* ---------- Story: replay dialogues you've seen ---------- */

function codexStory(body) {
  const seen = Object.keys(DIALOGUES).filter(dialogueSeen);
  if (!seen.length) { body.innerHTML = `<p class="muted">${t('codex.storyEmpty')}</p>`; return; }
  body.insertAdjacentHTML('beforeend', `<p class="muted">${t('codex.storyIntro')}</p>`);
  for (const id of seen) {
    const row = document.createElement('div');
    row.className = 'rep-row story-row';
    row.innerHTML = `<span>${DIALOGUES[id].title || id}</span>`;
    const b = document.createElement('button');
    b.className = 'small';
    b.textContent = t('codex.replay');
    b.addEventListener('click', () => { closeMenu(); queueDialogue(id, true); });
    row.appendChild(b);
    body.appendChild(row);
  }
}

/* ---------- Tips ---------- */

// Every tutorial tip (content/tips.txt) whose moment has come: shown, or reached while the setting
// left it out (js/tips.js noteReachedTips). In the order of the file.
function codexTips(body) {
  const seen = state.tipsSeen || {}, reached = state.tipsReached || {};
  const tips = (typeof TIPS === 'undefined' ? [] : TIPS).filter(tp => seen[tp.id] || reached[tp.id]);
  if (!tips.length) { body.innerHTML = `<p class="muted">${t('codex.tipsEmpty')}</p>`; return; }
  body.innerHTML = `<p class="muted">${t('codex.tipsIntro')}</p>`
    + tips.map(tp => `<div class="codex-tip"><div class="tip-title">${tipTitle(tp)}</div>`
      + tp.text.map(p => `<p>${escTip(p)}</p>`).join('') + '</div>').join('');
}

/* ---------- Rules ---------- */

function codexRules(body) {
  const sec = (title, lines) => `<h3>${title}</h3>${lines.map(l => `<p>${l}</p>`).join('')}`;
  body.innerHTML =
    sec(t('rules.runs'), [t('rules.runs.1'), t('rules.runs.2')])
    + sec(t('rules.actions'), [t('rules.actions.1', { speed: num(SPEED_PER_STAT), success: pct(STAT_SUCCESS) }), t('rules.actions.2')])
    + sec(t('rules.drops'), [t('rules.drops.1'), t('rules.drops.2')])
    + sec(t('rules.fights'), [t('rules.fights.1'), t('rules.fights.2'), t('rules.fights.3', { n: ENEMY_INFO_KILLS }), t('rules.fights.4'),
      t('rules.fights.5')])
    + sec(t('rules.predictions'), [t('rules.predictions.1', { n: SIM_RUNS })])
    + sec(t('rules.resting'), [t('rules.resting.1')])
    + sec(t('rules.memories'), [t('rules.memories.1'), t('rules.memories.2')])
    + (featureUnlocked('objectives') ? sec(t('rules.objectives'), [t('rules.objectives.1'), t('rules.objectives.2')]) : '')
    + (featureUnlocked('challenges') ? sec(t('rules.challenges'), [t('rules.challenges.1'), t('rules.challenges.2')]) : '');
}

/* ---------- Run history ---------- */

function buildHistory() {
  const box = $('#menu-history');
  const list = state.history || [];
  if (!list.length) { box.innerHTML = `<p class="muted">${t('hist.empty')}</p>`; return; }
  box.innerHTML = `<p class="muted">${t('hist.intro', { n: HISTORY_MAX })}</p>`;
  const table = document.createElement('div');
  table.className = 'history';
  table.insertAdjacentHTML('beforeend', `<div class="h-row h-head">${['run', 'result', 'reached', 'time', 'skills', 'when'].map(k => `<span>${t('hist.col.' + k)}</span>`).join('')}</div>`);
  for (const r of list) {
    const row = document.createElement('div');
    row.className = 'h-row' + (r.cleared ? ' cleared' : r.defeat ? ' defeat' : '') + (historySel === r.runNumber ? ' open' : '');
    const eq = (r.report && r.report.equipped) || [];
    row.innerHTML = `<span>#${r.runNumber}</span><span>${r.cleared ? t('hist.cleared') : r.reason}</span>`
      + `<span>${r.report ? r.report.reached : '—'}</span><span>${fmtTime(r.time)}</span>`
      + `<span class="h-skills">${eq.length}</span><span class="muted">${r.date ? whenText(r.date) : ''}</span>`;
    const sk = row.querySelector('.h-skills');
    sk.dataset.tip = '';
    sk._tip = () => (eq.length ? `<div class="tip-sub">${t('hist.equipped')}</div>${eq.map(id => `<div>${SKILLS[id] ? coloredName(id) : id}</div>`).join('')}` : tipLine(t('hist.noSkills')));
    row.addEventListener('click', () => { historySel = historySel === r.runNumber ? null : r.runNumber; buildHistory(); });
    table.appendChild(row);
    if (historySel === r.runNumber) {
      const d = document.createElement('div');
      d.className = 'h-detail';
      d.innerHTML = historyDetail(r);
      table.appendChild(d);
    }
  }
  box.appendChild(table);
}

function whenText(tv) {
  const s = (Date.now() - tv) / 1000;
  if (s < 60) return t('when.now');
  if (s < 3600) return t('when.min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('when.hours', { n: Math.floor(s / 3600) });
  return new Date(tv).toLocaleDateString(LANG);
}

function historyDetail(r) {
  const rep = r.report;
  if (!rep) return `<span class="muted">${t('hist.noDetails')}</span>`;
  let h = '';
  if (rep.equipped.length) h += tipLine(t('hist.skills', { list: rep.equipped.map(id => (SKILLS[id] ? coloredName(id) : id)).join(t('list.sep')) }));
  if (r.gained && r.gained.length) h += tipLine(t('hist.found', { list: describeGained(r.gained.filter(id => SKILLS[id])) }));
  if (rep.splits.length) {
    h += `<div class="tip-sub">${t('hist.scenes')}</div>` + rep.splits.map(s => {
      return `<div class="rep-row"><span>${milestoneName(s.id)}</span><span>${fmtClock(s.time)}${s.record ? ` <span class="win-good">${t('hist.best')}</span>` : ''}</span></div>`;
    }).join('');
  }
  const death = deathReportHtml(r);
  if (death) h += `<div class="tip-sub">${t('hist.howEnded')}</div>${death}`;
  const others = rep.fights.filter(f => !rep.fatal || f.id !== rep.fatal.id);
  if (others.length) {
    h += `<div class="tip-sub">${t('hist.otherFights')}</div>` + others.map(f =>
      `<div class="rep-row"><span>${t(f.won ? 'hist.beat' : 'hist.fought', { foe: f.name })}</span><span>${t('hist.fightLine', { time: fmtSecs(f.report.time), taken: Math.round(sumBook(f.report.taken)), dealt: Math.round(sumBook(f.report.dealt)) })}</span></div>`).join('');
  }
  return h || `<span class="muted">${t('hist.nothing')}</span>`;
}
