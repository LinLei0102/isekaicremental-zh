'use strict';

/* Fight reports and run history.
   Every fight keeps a report (damage by source, crits, dodges, healing, statuses…), filled in by
   the damage engine. At the end of a fight it's added to the enemy's all-time record (Codex);
   at the end of a run a summary goes into the run history and the "why did I die" panel. */

const HISTORY_MAX = 50;     // runs kept in the run history

// Any action in any scene (findAction only looks at the current scene).
const actionById = id => { for (const sc of ALL_SCENES) { const a = sc.actions.find(x => x.id === id); if (a) return a; } return null; };

function newSides(v) { return { player: v(), enemy: v() }; }

function fightReport(c) {
  if (!c.report) {
    c.report = {
      time: 0,
      taken: {},                 // damage YOU took, by source: { amount, hits, dodged, absorbed, type }
      dealt: {},                 // damage you dealt, by source
      crits: newSides(() => 0),  // crits landed BY that side
      dodges: newSides(() => 0), // attacks dodged BY that side
      healed: newSides(() => 0),
      absorbed: newSides(() => 0),
      stunned: newSides(() => 0),
      statuses: newSides(() => ({})),   // status id -> times applied to that side
      killer: null,              // source of the hit that took you to 0
    };
  }
  return c.report;
}

function reportHit(c, targetSide, source, r, lethal) {
  const rep = fightReport(c);
  const book = targetSide === 'player' ? rep.taken : rep.dealt;
  const key = source || t('src.other');
  const e = book[key] = book[key] || { amount: 0, hits: 0, dodged: 0, absorbed: 0, type: r.type };
  if (r.dodged) { e.dodged++; rep.dodges[targetSide]++; return; }
  e.amount += r.final;
  e.hits++;
  e.absorbed += r.absorbed;
  rep.absorbed[targetSide] += r.absorbed;
  if (r.crit) rep.crits[other(targetSide)]++;
  if (lethal && targetSide === 'player' && !rep.killer) rep.killer = key;
}

const sumBook = book => Object.values(book).reduce((s, e) => s + e.amount, 0);

// All-time record per fight (wins, losses, fastest win, damage taken by source, what killed you).
function foeRecord(id) {
  state.foes = state.foes || {};
  return state.foes[id] = state.foes[id] || { wins: 0, losses: 0, fastest: null, taken: {}, killedBy: {} };
}

function recordFight(action, won) {
  const f = foeRecord(action.id);
  const rep = fightReport(combatState(action));
  if (won) {
    f.wins++;
    if (f.fastest == null || rep.time < f.fastest) f.fastest = rep.time;
  } else {
    f.losses++;
    const k = rep.killer || t('src.other');
    f.killedBy[k] = (f.killedBy[k] || 0) + 1;
  }
  for (const [src, e] of Object.entries(rep.taken)) {
    const tv = f.taken[src] = f.taken[src] || { amount: 0, type: e.type };
    tv.amount += e.amount;
  }
  if (f.wins + f.losses === ENEMY_INFO_KILLS) addLog(t('log.tacticsLearned', { foe: action.enemy.name }), 'skill-log', 'system');
}

/* ---------- Time and energy per action (for runs that end by running out of energy) ---------- */

function trackActionTime(run, action, dt) {
  run.actionTime = run.actionTime || {};
  const e = run.actionTime[action.id] = run.actionTime[action.id] || { time: 0, energy: 0 };
  e.time += dt;
  e.energy += (action.drain ?? 1) * dt;
}

/* ---------- Run summary (stored in lastRun and the run history) ---------- */

function fightSummary(id, run) {
  const a = actionById(id);
  const c = run.combat[id];
  if (!a || !c || !c.report) return null;
  return {
    id, name: a.enemy.name, won: !!run.done[id],
    enemyHp: Math.max(0, Math.ceil(c.enemyHp)), enemyMax: foeOf(a).health,
    report: structuredClone(c.report),
  };
}

// Extra data added to the end-of-run summary: the fight that killed you, all fights, time per action.
function runReport(run, fightId) {
  const fights = Object.keys(run.combat).map(id => fightSummary(id, run)).filter(Boolean);
  const actions = Object.entries(run.actionTime || {})
    .map(([id, e]) => ({ id, name: id === 'rest' ? t('rest.name') : (actionById(id) || {}).name || id, time: e.time, energy: e.energy }))
    .sort((x, y) => y.energy - x.energy);
  return {
    fatal: fightId ? fights.find(f => f.id === fightId) || null : null,
    fights, actions,
    outOfEnergy: run.energy <= 0,
    maxHealth: run.build.combat.maxHealth,
    equipped: state.equipped.map(uid => (getSkill(uid) || {}).id).filter(Boolean),
    splits: run.splits.map(s => ({ ...s })),
    reached: t('report.reached', { quest: currentQuest().name, scene: currentScene().name }),
  };
}

function addToHistory(entry) {
  state.history = state.history || [];
  state.history.unshift(entry);
  state.history.length = Math.min(state.history.length, HISTORY_MAX);
}

/* ---------- HTML (end screen and run history) ---------- */

function bookRows(book, cls) {
  const rows = Object.entries(book).sort((x, y) => y[1].amount - x[1].amount);
  if (!rows.length) return `<div class="muted">${t('report.nothing')}</div>`;
  return rows.map(([src, e]) => {
    const dt = DAMAGE_TYPES[e.type];
    const extra = [e.hits > 1 ? t('report.hits', { n: e.hits }) : '', e.dodged ? t('report.dodged', { n: e.dodged }) : '',
      e.absorbed ? t('report.absorbed', { n: e.absorbed }) : ''].filter(Boolean).join(t('list.sep'));
    return `<div class="rep-row"><span>${src}${extra ? ` <span class="muted">(${extra})</span>` : ''}</span>`
      + `<span class="${cls}">${Math.round(e.amount)} <span class="dmg-type" style="color:${dt ? dt.color : ''}">${dt ? typeLabel(e.type) : ''}</span></span></div>`;
  }).join('');
}

function fightReportHtml(f) {
  const rep = f.report;
  const taken = sumBook(rep.taken), dealt = sumBook(rep.dealt);
  const youLine = [rep.dodges.player ? t('report.youDodged', { n: rep.dodges.player }) : '', rep.crits.player ? t('report.crits', { n: rep.crits.player }) : '',
    rep.healed.player ? t('report.healed', { n: Math.round(rep.healed.player) }) : '', rep.absorbed.player ? t('report.shields', { n: Math.round(rep.absorbed.player) }) : '',
    rep.stunned.player ? t('report.stunned', { n: rep.stunned.player }) : ''].filter(Boolean).join(' · ');
  // The enemy's name opens its Codex entry, like on fight cards (js/ui/codex.js).
  const foeLink = actionById(f.id) ? `<span class="codex-link" data-foe="${f.id}" title="${t('fight.codexLink', { foe: f.name })}">${f.name}</span>` : f.name;
  return `<div class="rep-head">${t(f.won ? 'report.wonAgainst' : 'report.lostTo', { foe: foeLink })} · ${fmtSecs(rep.time)}`
    + `${f.won ? '' : ' · ' + t('report.foeLeft', { hp: `<b>${f.enemyHp}/${f.enemyMax}</b>` })}${rep.killer && !f.won ? ' · ' + t('report.finishedBy', { source: rep.killer }) : ''}</div>`
    + `<div class="rep-cols">`
    + `<div><div class="tip-sub">${t('report.taken', { n: Math.round(taken) })}</div>${bookRows(rep.taken, 'hurt')}</div>`
    + `<div><div class="tip-sub">${t('report.dealt', { n: Math.round(dealt) })}</div>${bookRows(rep.dealt, 'good')}</div>`
    + `</div>`
    + (youLine ? tipLine(t('report.youLine', { what: youLine })) : '');
}

// clickable: the after-loop screen, where clicking an action filters the inventory for it.
function actionsHtml(r, clickable) {
  const top = r.actions.slice(0, 5);
  if (!top.length) return '';
  return top.map(x =>
    `<div class="rep-row"><span${actionById(x.id) ? ` class="rep-act${clickable ? ' rep-filter' + (invFilter.action === x.id ? ' on' : '') : ''}" data-tip data-act-tip="${x.id}"` : ''}>${x.name}</span><span>${t('report.energy', { n: Math.round(x.energy) })} <span class="muted">· ${fmtSecs(x.time)}</span></span></div>`).join('');
}

// Hover info for the action names in a report (call after the HTML is in the page).
function wireActionTips(root) {
  for (const el of root.querySelectorAll('[data-act-tip]')) {
    const a = actionById(el.dataset.actTip);
    if (a) el._tip = () => (a.type === 'combat' ? combatTip(a) : actionTip(a));
  }
}

// The "why did I die" block. Shown for defeats and running out of energy.
// clickable: on the after-loop screen (click an action: filter the inventory for it).
function deathReportHtml(entry, clickable = false) {
  const r = entry.report;
  if (!r) return '';
  const acts = actionsHtml(r, clickable);
  if (r.fatal) {
    // How you lost the fight, and where your energy went in the run. On the after-loop screen they
    // sit side by side (style.css #end-report); elsewhere (run history) they're stacked.
    const right = acts ? `<div class="rep-right"><div class="tip-sub rep-sub">${t(clickable ? 'end.energyWentClick' : 'end.energyWent')}</div>${acts}</div>` : '';
    return `<div class="rep-split"><div class="rep-left">${fightReportHtml(r.fatal)}</div>${right}</div>`;
  }
  if (!(r.outOfEnergy || (entry.defeat && !entry.cleared)) || !acts) return '';   // out of energy, or worn down by an action
  // Just the energy list: in two columns on the after-loop screen, read top to bottom.
  const rows = Math.ceil(Math.min(5, r.actions.length) / 2);
  return `<div class="rep-rows" style="--rows:${rows}">${acts}</div>`;
}
