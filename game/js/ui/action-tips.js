'use strict';

/* Hover breakdowns for action cards: time, success chance, expected cost, drops. */

const tipRow = (label, value, cls = '') => `<div class="${cls}"><span>${label}</span><span>${value}</span></div>`;

function sourceLabel(x) {
  return x.kind === 'skill' ? coloredName(x.id)
    : x.kind === 'perk' ? `<span class="name perk-name">${x.name}</span> <span class="muted">${t('src.blessing')}</span>`
    : x.kind === 'reward' ? `<span class="name reward-name">${x.name}</span> <span class="muted">${t('src.reward')}</span>`
    : x.kind === 'training' ? `<span class="name train-name">${x.name}</span> <span class="muted">${t('src.training')}</span>`
    : x.kind === 'aura' ? `<span class="name">${x.name}</span> <span class="muted">${t('src.aura')}</span>`
    : `<span class="name" style="color:${ITEM_COLOR}">${x.name}</span> <span class="muted">${t('src.item')}</span>`;
}

// "DEX 70% · INT 30%" for the card.
function statWeights(a) {
  return Object.entries(a.stats).map(([st, w]) => `${statShort(st)} ${pct(w)}`).join(' · ');
}

// "DEX 4 × 70%, INT 0 × 30%" for the breakdown.
function statParts(a, b) {
  return Object.entries(a.stats).map(([st, w]) => `${statShort(st)} ${num(b.stats[st])} × ${pct(w)}`).join(t('list.sep'));
}

const endsScene = a => !a.goto && (currentScene().completeAny || []).includes(a.id) && !state.run.scenesDone[currentScene().id];

function endsSceneLine(a) {
  if (completesQuest(a)) return `<div class="tip-warn">${t(a.clearsQuest ? 'tip.clearsQuest' : 'tip.endsRun')}${tipDetail ? ' ' + t('tip.endsScene.more') : ''}</div>`;
  if (!endsScene(a)) return '';
  return `<div class="tip-warn">${t('tip.endsScene')}${tipDetail ? ' ' + t('tip.endsScene.more') : ''}</div>`;
}

// Where travel (or an action with goto) leads, and how exploring changes its time.
function travelLines(a) {
  if (!a.goto) return '';
  const dest = sceneById(a.goto);
  let h = tipLine(t(a.travel ? 'tip.travel' : 'tip.goto', { scene: sceneLabel(dest) }));
  if (a.explore && exploring(a)) {
    const later = a.exit.time != null ? a.exit.time : sceneTravelTime(currentScene());
    h += tipLine(t(a.explore.scope === 'loop' ? 'tip.exploreLoop' : 'tip.explore', { time: fmtSecs(a.explore.time), later: fmtSecs(later) }));
  }
  if (a.oneWay) h += `<div class="tip-warn">${t('tip.oneWay')}</div>`;
  return h;
}

// Drops as one table: success/failure (or win/loss) side by side.
function dropsBlock(a, fight = false) {
  const rows = new Map();
  const label = id => (state.discovered[id] ? coloredName(id) : '???');
  for (const r of a.rewards || []) rows.set('s' + r.skill, { label: label(r.skill), win: a.persistent ? 1 : dropChance(r, a), loss: null });
  for (const r of a.failRewards || []) {
    const e = rows.get('s' + r.skill) || { label: label(r.skill), win: null, loss: null };
    e.loss = dropChance(r, a);
    rows.set('s' + r.skill, e);
  }
  for (const r of a.items || []) rows.set('i' + r.item, {
    label: `<span class="name" style="color:${ITEM_COLOR}">${ITEMS[r.item].name}</span>`, win: r.chance, loss: null });
  if (!rows.size) return '';
  const two = !!(a.failRewards && a.failRewards.length);
  const cell = v => (v == null ? '<span class="muted">—</span>' : pct(v));
  const head = two ? `<span>${t('drops.title')}</span><span>${t(fight ? 'drops.win' : 'drops.success')}</span><span>${t(fight ? 'drops.loss' : 'drops.fail')}</span>`
    : `<span>${t((a.success ?? 1) < 1 ? 'drops.onSuccess' : 'drops.title')}</span><span></span>`;
  let h = `<div class="drop-table${two ? ' two' : ''}"><div class="drop-head">${head}</div>`;
  for (const e of rows.values()) h += `<div><span>${e.label}</span><span>${cell(e.win)}</span>${two ? `<span>${cell(e.loss)}</span>` : ''}</div>`;
  h += '</div>';
  return h;
}

// Average attempts until success when the chance grows by `bonus` after each failure.
function expectedAttempts(p, bonus) {
  if (!bonus) return 1 / p;
  let total = 0, notYet = 1;
  for (let k = 0; k < 1000 && notYet > 1e-6; k++) {
    total += notYet;
    notYet *= 1 - Math.min(1, p + k * bonus);
  }
  return total;
}

// An enemy's kinds after its name: " (Vermin)".
const foeKinds = foe => ((foe.tags || []).length ? ` <span class="muted">(${foe.tags.map(enemyTagName).join(', ')})</span>` : '');

// The stats and tags line of an action ("WIS 50% · DEX 50% · speech"), as on its card.
// An action's tag ("searching") as a small teal chip, so it stands out from the stats around it.
const actionTagHtml = tv => `<span class="act-tag">${TAG_NAMES[tv] || tv}</span>`;

function tipTagsLine(a) {
  const tags = (a.tags || []).map(actionTagHtml).join(' ');
  const parts = [a.optional ? `<span class="optional-tag">${t('action.optional')}</span>` : '', a.stats ? statWeights(a) : '', tags].filter(Boolean);
  return parts.length ? `<div class="tip-line muted">${parts.join(' · ')}</div>` : '';
}

function actionTip(a) {
  const b = state.run.build;
  let h = `<div class="item-head"><span class="name">${a.name}</span><span class="meta">${a.repeatable ? (a.maxUses ? t('tip.repeatableMax', { n: a.maxUses }) : t('tip.repeatable')) : ''}</span></div>`;
  if (a.desc) h += `<div class="desc">${a.desc}</div>`;
  h += tipTagsLine(a);
  // "Scrap: 1/3 (you have 2)": resources it uses up as it goes
  if (a.requiresItemCount && !state.run.done[a.id])
    h += Object.entries(a.requiresItemCount).map(([id, n]) => `<div class="tip-line resource-use">${t('tip.resourceUse',
      { item: ITEMS[id] ? ITEMS[id].name : id, used: itemsUsed(state.run, a, id), n, have: itemCount(state.run.items, id) })}</div>`).join('');

  // Time
  const statMult = 1 + weightedStat(b, a) * SPEED_PER_STAT;
  const speed = actionSpeed(b, a);
  const time = (a.persistent ? a.duration - (state.run.progress[a.id] || 0) : a.duration) / speed;   // kept progress counts
  h += `<div class="tip-sub">${t('tip.time')}</div><div class="tip-sources">`
    + tipRow(t('src.base'), fmtSecs(a.duration), 'base')
    + tipRow(`${t('tip.stats')} <span class="muted">(${statParts(a, b)})</span>`, `×${statMult.toFixed(2)}`)
    + tagBonuses(b, a, 'speed').map(x => tipRow(sourceLabel(x), `×${(1 + x.value).toFixed(2)}`)).join('')
    + tipRow(t('tip.speedTotal', { x: speed.toFixed(2) }), fmtSecs(time), 'total') + '</div>';

  // Success chance
  const base = a.success ?? 1;
  const success = actionSuccess(b, a);
  if (base < 1) {
    const sMult = 1 + weightedStat(b, a) * STAT_SUCCESS;
    const fb = failBonusOf(a, state.run);
    const fails = (state.run.fails || {})[a.id] || 0;
    const luck = luckMultiplier();
    const raw = base * sMult * tagMultiplier(b, a, 'success') * luck + fb;
    h += `<div class="tip-sub">${t('tip.successChance')}</div><div class="tip-sources">`
      + tipRow(t('src.base'), pct(base), 'base')
      + tipRow(`${t('tip.stats')} <span class="muted">(${t('tip.perPoint', { v: pct(STAT_SUCCESS) })})</span>`, `×${sMult.toFixed(3)}`)
      + tagBonuses(b, a, 'success').map(x => tipRow(sourceLabel(x), `×${(1 + x.value).toFixed(2)}`)).join('')
      // Luck owed (js/luck.js): the chance above already includes it, but no exact number is shown
      + (luck > 1 ? tipRow(t('tip.luck'), `<span class="good">${t('tip.luckUp')}</span>`) : '')
      + (a.failBonus ? tipRow(`${t('tip.failed', { n: fails })} <span class="muted">(${t('tip.failEach', { v: pct(a.failBonus) })})</span>`, `+${pct(fb)}`) : '')
      + tipRow(t(raw > 1 ? 'tip.chanceCapped' : 'tip.chance'), fmtNum(Math.round(success * 1000) / 10) + '%', 'total') + '</div>';
  }

  // Expected cost, counting failed attempts
  const attempts = expectedAttempts(success, a.failBonus || 0);
  const avg = time * attempts;
  const drain = (a.drain ?? 1) + (a.type === 'rest' ? 0 : sceneAuraDrain());   // the scene's aura adds to every action (js/deadline.js)
  const hpDrain = (a.hpDrain || 0) + sceneAuraDrain('hpDrain');
  const manaDrain = (a.manaDrain || 0) + sceneAuraDrain('manaDrain');
  let cost = t('tip.cost', { time: fmtSecs(avg), n: num(Math.round(avg * drain * 10) / 10) });
  if (hpDrain) cost += t('list.sep') + `<span class="hurt">${t('tip.costHealth', { n: num(Math.round(avg * hpDrain)) })}</span>`;
  if (manaDrain) cost += t('list.sep') + `<span class="mana">${t('tip.costMana', { n: num(Math.round(avg * manaDrain)) })}</span>`;
  h += `<div class="tip-sub">${t('tip.expectedCost')}${success < 1 ? ` <span class="muted">(${t('tip.attempts', { n: fmtNum(Math.round(attempts * 10) / 10) })})</span>` : ''}</div>`
    + `<div class="tip-line">${cost}${drain !== 1 ? ' · ' + t('tip.drain', { n: num(drain) }) : ''}</div>`;

  if (sceneAuraDrain() || sceneAuraDrain('hpDrain') || sceneAuraDrain('manaDrain'))
    h += `<div class="tip-warn">${t('tip.auraHere', { scene: currentScene().name })}</div>`;
  // Joining the party: its aura, for the rest of the loop
  if (a.aura) h += `<div class="tip-good">${t('tip.aura', { name: a.auraName || a.name, what: describeBasics(a.aura, []).join(t('list.sep')) })}</div>`;
  h += travelLines(a);
  if (a.training) h += trainingTip(a);
  if (a.persistent) h += tipLine(t('tip.persistent', { v: pct(Math.min(1, (state.run.progress[a.id] || 0) / a.duration)) }));
  for (const k of [].concat(a.learns || [])) if (KNOWLEDGE[k]) h += tipLine(knows(k) ? t('tip.knowsAlready', { name: KNOWLEDGE[k].name }) : t('tip.teaches'));
  return h + (a.restore ? `<div class="tip-good">${restoreText(a)}</div>` : "") + dropsBlock(a) + endsSceneLine(a)
    + (a.repeatable ? tipFoot(t('tip.rightClickOnce')) : holdsAtPct(a) ? tipFoot(t('tip.rightClickHold')) : '');
}

function combatTip(a) {
  if (!tipDetail) return combatTipCompact(a);
  const me = state.run.build.combat;
  const foe = foeOf(a);
  const es = enemyStats(foe);
  const myHit = expectedHit(me, es, me.damage, me.damageType);
  const theirHit = expectedHit(es, me, foe.damage, es.damageType);
  const c = state.run.combat[a.id] || { enemyHp: foe.health, playerCharge: 0, enemyCharge: 0 };
  let h = `<div class="item-head"><span class="name">${a.name}</span><span class="meta">${t('tip.fight')}</span></div>`;
  if (a.desc) h += `<div class="desc">${a.desc}</div>`;
  h += tipTagsLine(a);
  h += `<div class="tip-sub">${foe.name}${foeKinds(foe)}</div><div class="tip-sources">`
    + tipRow(t('stat.health'), `${Math.ceil(c.enemyHp)} / ${foe.health}`, 'base')
    + tipRow(t('tip.hitsYouFor'), t('tip.every', { what: theirHit, every: fmtSecs(foe.attackInterval) }), 'base')
    + (foe.armor ? tipRow(t('stat.armor'), foe.armor, 'base') : '') + '</div>'
    + `<div class="tip-sub">${t('unit.you')}</div><div class="tip-sources">`
    + tipRow(t('tip.hitFor'), t('tip.every', { what: myHit, every: fmtInterval(me.attackInterval) }), 'base') + '</div>'
    + (state.mode === 'run' ? predictionBlock(fightPrediction(a.id), a) : '')   // no prediction between runs (e.g. the run report)
    + enemyTacticsBlock(a)
    + tipLine(t('tip.fightRules'));
  return h + (a.restore ? `<div class="tip-good">${restoreText(a)}</div>` : '') + dropsBlock(a, true) + endsSceneLine(a) + tipFoot(t('tip.releaseShift'));
}

// Short version: only what you need to decide whether to take the fight.
function combatTipCompact(a) {
  const me = state.run.build.combat;
  const foe = foeOf(a);
  const es = enemyStats(foe);
  const known = enemyTacticsKnown(a.id);
  const c = state.run.combat[a.id];
  const hp = c ? `${Math.ceil(c.enemyHp)}/${foe.health}` : foe.health;
  const hit = expectedHit(es, me, foe.damage, es.damageType);
  const hitWord = known && es.damageType !== 'physical' ? t('hit.typedDamage', { n: hit, type: typeLabel(es.damageType) }) : hit;
  const tags = known ? resistTags(es) : '';
  let h = `<div class="item-head"><span class="name">${a.name}</span><span class="meta">${t('tip.fight')}</span></div>`
    + tipTagsLine(a)
    + `<div class="tip-line">${t('fight.summary', { foe: `<span class="name">${foe.name}</span>${foeKinds(foe)}`, hp, dmg: hitWord, every: fmtSecs(foe.attackInterval) })}`
    + `${foe.armor ? ' · ' + t('fight.armor', { n: foe.armor }) : ''}${known && es.ward ? ' · ' + t('fight.ward', { n: es.ward }) : ''}${tags}</div>`;
  if (state.mode === 'run') {   // no prediction between runs (e.g. the run report)
    const p = fightPrediction(a.id);
    const range = r => (p.exact || Math.abs(r.hi - r.lo) < 0.5 ? Math.round(r.mid) : `${Math.round(r.lo)}–${Math.round(r.hi)}`);
    h += `<div class="tip-pred"><span class="win-${winClass(p.winChance)}">${t('pred.win', { v: pct(p.winChance) })}</span>`
      + (p.winChance > 0 ? ' · ' + t('pred.compact', { time: fmtSecs(p.time.mid), hp: range(p.health), mp: Math.round(p.mana) }) : '')
      + '</div>';
    if (p.winChance < 1 && p.losses.energy) h += tipLine(`<span class="hurt">${t('pred.energyWarn', { n: p.losses.energy, runs: p.runs })}</span>`);
  }
  return h + (a.restore ? `<div class="tip-good">${restoreText(a)}</div>` : '') + dropsBlock(a, true) + endsSceneLine(a)
    + tipFoot(t('tip.shiftFoot', { foe: foe.name }));
}

// " · weak: fire · resists: physical" (only once its tactics are known)
function resistTags(es) {
  const res = Object.entries(es.resist).filter(([, v]) => v);
  const weak = res.filter(([, v]) => v < 0).map(([tv]) => typeLabel(tv));
  const strong = res.filter(([, v]) => v > 0).map(([tv, v]) => (v >= 1 ? t('res.immuneTag', { type: typeLabel(tv) }) : typeLabel(tv)));
  return (weak.length ? ` · <span class="win-good">${t('res.weakTags', { types: weak.join(t('list.sep')) })}</span>` : '')
    + (strong.length ? ' · ' + t('res.resistTags', { types: strong.join(t('list.sep')) }) : '');
}

const tipFoot = text => `<div class="tip-foot">${text}</div>`;

function enemyTacticsBlock(a) {
  const foe = foeOf(a);
  const kills = enemyFights(a.id);
  const abilities = foe.abilities || [];
  let h = `<div class="tip-sub">${t('tactics.title', { foe: foe.name })}</div>`;
  if (!enemyTacticsKnown(a.id)) {
    return h + tipLine(t('tactics.hidden', { n: ENEMY_INFO_KILLS, have: Math.min(kills, ENEMY_INFO_KILLS) }));
  }
  const es = enemyStats(foe);
  const res = Object.entries(es.resist).filter(([, v]) => v);
  const defence = [
    ...res.map(([tv, v]) => v > 0 ? t('res.resist', { v: pct(v), type: typeLabel(tv) }) : `<span class="win-good">${t('res.weak', { v: pct(-v), type: typeLabel(tv) })}</span>`),
    es.ward ? t('fight.ward', { n: es.ward }) : '', es.dodge ? t('res.dodge', { v: pct(es.dodge) }) : '',
    foe.statusResist ? t('res.statusLine', { list: statusResistText(foe.statusResist) }) : '',
  ].filter(Boolean);
  h += tipLine(t('tactics.attacks', { type: typeLabel(es.damageType) }) + (defence.length ? ' ' + t('tactics.defence', { list: defence.join(t('list.sep')) }) : ''));
  if (foe.mana) h += tipLine(t('tactics.mana', { n: foe.mana, regen: num(foe.manaRegen || 0) }));
  const passives = foe.passives || [];
  const passiveHtml = passives.length ? `<div class="tip-sub">${t('tactics.passives')}</div><div class="tip-sources">${passives.map(d =>
    `<div class="base"><span>${d.name}</span><span>${describeEnemyPassive(d)}</span></div>`).join('')}</div>` : '';
  if (!abilities.length) return h + tipLine(t('tactics.basicOnly')) + passiveHtml;
  return h + `<div class="tip-sources">${abilities.map(ab => {
    const w = ab.when || {};
    const when = ab.when ? ' · ' + (w.selfHpBelow != null ? t('tactics.whenSelf', { v: w.selfHpBelow + '%' })
      : w.selfManaBelow != null ? t('tactics.whenSelfMana', { v: w.selfManaBelow + '%' }) : t('tactics.whenYou', { v: w.targetHpBelow + '%' })) : '';
    const cost = ab.mana ? ' · ' + t('ability.mana', { n: ab.mana }) : '';
    const dmg = ab.damagePct != null ? Math.round(ab.damagePct * foe.damage) : ab.damage;
    const eff = [dmg != null ? (ab.type && ab.type !== 'physical' ? t('hit.typedDamage', { n: dmg, type: typeLabel(ab.type) }) : t('hit.damage', { n: dmg })) : '',
      ab.heal != null ? t('part.heals', { n: ab.heal }) : '', ab.shield != null ? t('part.shield', { n: ab.shield }) : '',
      ...(ab.applies || []).map(x => describeApply(x, false, true))].filter(Boolean).join(t('list.sep'));
    const start = ab.startCooldown ?? ab.cooldown ?? 0;
    const cd = ab.once ? (start ? t('tactics.onceAfter', { n: start }) : t('tactics.once'))
      : t('tactics.every', { n: ab.cooldown + 1 }) + (start !== ab.cooldown ? t('tactics.firstAfter', { n: start }) : '');
    return `<div class="base"><span>${ab.name} <span class="muted">(${cd}${cost}${when})</span></span><span>${eff}</span></div>`;
  }).join('')}</div>` + passiveHtml;
}

function restTip(a) {
  const c = state.run.build.combat;
  const view = restView(a);
  let h = `<div class="item-head"><span class="name">${view.name}</span><span class="meta">${t('rest.untilFull')}</span></div>`
    + `<div class="desc">${view.desc}</div><div class="tip-sources">`
    + tipRow(t('rest.resting'), t('rest.baseHeal', { v: pct(REST_HEAL) }), 'base')
    + (c.regen ? tipRow(t('stat.regen'), '+' + t('unit.perSec', { v: num(c.regen) })) : '')
    + state.run.build.sources.combat.restBonus.map(x => tipRow(sourceLabel(x), `×${(1 + x.value).toFixed(2)}`)).join('')
    + (view.mult !== 1 ? tipRow(t('rest.spot'), `×${num(view.mult)}`) : '')
    + tipRow(t('rest.heals'), t('unit.perSec', { v: num(Math.round(restRates(a).hp * 10) / 10) }), 'total')
    + tipRow(t('rest.mana'), t('unit.perSec', { v: num(Math.round(restRates(a).mp * 10) / 10) }), 'total') + '</div>'
    + tipLine(t('rest.tip', { n: num(a.drain) }));
  const blocked = blockedReason(a);
  if (blocked) h += `<div class="tip-warn">${blocked}.</div>`;
  return h;
}
