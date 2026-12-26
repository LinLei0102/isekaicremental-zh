'use strict';

/* Main screen panels: status/combat stats with hovers, inventory, skills, action cards. */

let sideTab = 'stats';     // left panel: 'stats' or 'combat'

function renderStats(build) {
  for (const tv of document.querySelectorAll('.side-tab')) tv.classList.toggle('active', tv.dataset.side === sideTab);
  if (sideTab === 'combat') { renderCombatStats(build); return; }
  const box = $('#stats');
  box.innerHTML = '';
  for (const st of STATS) {
    const v = build.stats[st];
    box.appendChild(statRow(STAT_NAMES[st], num(v), v === 0, () => statTip(build, st)));
  }
  box.appendChild(statRow(t('stat.maxEnergy'), Math.round(build.maxEnergy), false, () =>
    tipHead(t('stat.maxEnergy'), Math.round(build.maxEnergy))
    + sourceList([{ name: t('src.base'), value: BASE_ENERGY, base: true }, ...build.sources.energy])
    + tipLine(t('stat.maxEnergy.tip'))));
}

// One hoverable row in the Status window.
function statRow(label, value, zero, tipFn) {
  const el = document.createElement('div');
  el.className = 'stat' + (zero ? ' zero' : '');
  el.innerHTML = `<span>${label}</span><span>${value}</span>`;
  el.dataset.tip = '';
  el._tip = tipFn;
  return el;
}

const tipHead = (title, value) => `<div class="item-head"><span class="name">${title}</span><span class="meta">${value}</span></div>`;

// "Base 100 · Lockpicking +2 · Guard's Club (item) +2"
// One source line: its name (coloured by what it is) and value.
function sourceRow(x, fmt) {
  const label = x.kind === 'skill' ? coloredName(x.id)
    : x.kind === 'item' ? `<span class="name" style="color:${ITEM_COLOR}">${x.name}</span> <span class="muted">${t('src.item')}</span>`
    : x.kind === 'perk' ? `<span class="name perk-name">${x.name}</span> <span class="muted">${t('src.blessing')}</span>`
    : x.kind === 'reward' ? `<span class="name reward-name">${x.name}</span> <span class="muted">${t('src.reward')}</span>`
    : x.kind === 'training' ? `<span class="name train-name">${x.name}</span> <span class="muted">${t('src.training')}</span>`
    : `<span class="muted">${x.name}</span>`;
  return `<div${x.base ? ' class="base"' : ''}><span>${label}</span><span>${x.hideValue ? '' : x.base ? num(x.value) : fmt(x.value)}</span></div>`;
}

// Where a bonus comes from. By default skills / items / blessings / rewards / training are each
// summed into one line ("Skills +3"); holding Shift lists every source by name.
// combine: how a group adds up: 'sum' (default), 'stack' (resistances: 1 − Π(1 − v)), 'mult' (Π(1 + v) − 1).
const SOURCE_GROUPS = { skill: 'src.groupSkills', item: 'src.groupItems', perk: 'src.groupBlessings', reward: 'src.groupRewards', training: 'src.groupTraining' };
function sourceList(list, fmt = v => `+${num(v)}`, combine = 'sum') {
  if (!list.length) return tipLine(t('src.none'));
  if (tipDetail) return `<div class="tip-sources">${list.map(x => sourceRow(x, fmt)).join('')}</div>`;
  const add = { sum: (a, v) => a + v, stack: (a, v) => 1 - (1 - a) * (1 - v), mult: (a, v) => (1 + a) * (1 + v) - 1 }[combine];
  const rows = [], groups = {};
  let grouped = false;
  for (const x of list) {
    const g = SOURCE_GROUPS[x.kind];
    if (!g || x.base) { rows.push(sourceRow(x, fmt)); continue; }
    if (!groups[g]) { groups[g] = { name: t(g), value: 0, n: 0 }; rows.push(groups[g]); }
    groups[g].value = add(groups[g].value, x.value);
    groups[g].n++;
    grouped = true;
  }
  return `<div class="tip-sources${grouped ? ' src-grouped' : ''}">${rows.map(r => (typeof r === 'string' ? r
    : `<div><span>${r.name} <span class="muted">(${r.n})</span></span><span>${fmt(r.value)}</span></div>`)).join('')}</div>`;
}

// What each stat does outside of actions (null = nothing).
function combatUse(st) {
  if (st === 'str') return t('statUse.str', { v: num(DAMAGE_PER_STR) });
  if (st === 'con') return t('statUse.con', { v: num(HEALTH_PER_CON) });
  if (st === 'dex') return t('statUse.dex', { v: pct(ATTACK_SPEED_PER_DEX), d: pct(DODGE_PER_DEX) });
  if (st === 'wis') return t('statUse.wis', { v: num(MANA_PER_WIS), r: num(MANA_REGEN_PER_WIS) });
  if (st === 'luck') return t('statUse.luck', { v: pct(CRIT_PER_LUCK) });
  return null;
}

function statTip(build, st) {
  const v = build.stats[st];
  let html = tipHead(STAT_NAMES[st], num(v)) + sourceList(build.sources.stats[st]);
  html += tipLine(t('statTip.actions', { stat: statShort(st), speed: pct(SPEED_PER_STAT), success: pct(STAT_SUCCESS) }));
  if (combatUse(st)) html += tipLine(combatUse(st));

  // How much this stat speeds up the actions in front of you right now.
  if (state.mode === 'run') {
    const run = state.run;
    const rows = currentScene().actions
      .filter(a => a.type !== 'combat' && a.stats[st] && isVisible(a, run) && !run.done[a.id])
      .map(a => `<div><span>${a.name} <span class="muted">(${pct(a.stats[st])} ${statShort(st)})</span></span><span>+${pct(v * a.stats[st] * SPEED_PER_STAT)}</span></div>`);
    if (rows.length) html += `<div class="tip-sub">${t('statTip.sceneSpeed')}</div><div class="tip-sources">${rows.join('')}</div>`;
  }
  return html;
}

// "+N%" multipliers under a flat stat's sources (health, damage): nothing when there are none.
function multSection(list) {
  if (!list.length) return '';
  return `<div class="tip-sub">${t('statTip.multipliers')}</div>` + sourceList(list, v => `+${pct(v)}`, 'mult');
}

function renderCombatStats(build) {
  const c = build.combat;
  const st = build.stats;
  const src = build.sources.combat;
  const box = $('#stats');
  box.innerHTML = '';

  box.appendChild(statRow(t('stat.health'), Math.round(c.maxHealth), false, () =>
    tipHead(t('stat.health'), Math.round(c.maxHealth))
    + sourceList([
      { name: t('src.base'), value: BASE_HEALTH, base: true },
      ...(st.con && HEALTH_PER_CON ? [{ name: t('src.statTimes', { stat: STAT_NAMES.con, v: num(st.con), k: num(HEALTH_PER_CON) }), value: st.con * HEALTH_PER_CON }] : []),
      ...src.health,
    ])
    + multSection(src.healthPct)
    + tipLine(t('stat.health.tip', { v: num(HEALTH_PER_CON) }))));

  box.appendChild(statRow(t('stat.damage'), num(c.damage), false, () =>
    tipHead(t('stat.damage'), num(c.damage))
    + sourceList([
      { name: t('src.base'), value: BASE_DAMAGE, base: true },
      ...(st.str ? [{ name: t('src.statTimes', { stat: STAT_NAMES.str, v: num(st.str), k: num(DAMAGE_PER_STR) }), value: st.str * DAMAGE_PER_STR }] : []),
      ...src.damage,
    ])
    + tipLine(t('stat.damage.tip', { v: num(DAMAGE_PER_STR) }))));

  const dexPart = 1 + st.dex * ATTACK_SPEED_PER_DEX;
  box.appendChild(statRow(t('stat.attackEvery'), fmtInterval(c.attackInterval), false, () =>
    tipHead(t('stat.attackEvery'), fmtInterval(c.attackInterval))
    + sourceList([
      { name: t('src.baseValue', { v: t('time.secs', { s: BASE_ATTACK_INTERVAL }) }), value: 0, base: true, hideValue: true },
      ...(st.dex ? [{ name: t('src.statTimes', { stat: STAT_NAMES.dex, v: num(st.dex), k: pct(ATTACK_SPEED_PER_DEX) }), value: st.dex * ATTACK_SPEED_PER_DEX }] : []),
      ...src.attackSpeed,
    ], v => `+${pct(v)}`, 'mult')
    + tipLine(t('stat.attackEvery.tip', { parts: [dexPart, ...src.attackSpeed.map(x => 1 + x.value)].map(m => '×' + m.toFixed(2)).join(' '), mult: c.attackSpeedMult.toFixed(2), base: BASE_ATTACK_INTERVAL, result: c.attackInterval.toFixed(2) }))));

  box.appendChild(statRow(t('stat.mana'), Math.round(c.maxMana), false, () =>
    tipHead(t('stat.maxMana'), Math.round(c.maxMana))
    + sourceList([
      { name: t('src.base'), value: BASE_MANA, base: true },
      ...(st.wis ? [{ name: t('src.statTimes', { stat: STAT_NAMES.wis, v: num(st.wis), k: num(MANA_PER_WIS) }), value: st.wis * MANA_PER_WIS }] : []),
      ...src.mana,
    ])
    + tipLine(t('stat.mana.tip', { v: num(MANA_PER_WIS) }))));

  // Health and mana regen in one row (tooltip: both).
  const hpRegen = t('unit.perSec', { v: num(c.regen) }), mpRegen = t('unit.perSec', { v: num(c.manaRegen) });
  box.appendChild(statRow(t('stat.regenBoth'), `${hpRegen} | ${mpRegen}`, false, () =>
    tipHead(t('stat.regenBoth'), `${hpRegen} | ${mpRegen}`)
    + `<div class="tip-sub">${t('stat.regen.title')} · ${hpRegen}</div>`
    + (src.regen.length ? sourceList(src.regen, v => '+' + t('unit.perSec', { v: num(v) })) : tipLine(t('src.none')))
    + tipLine(t('stat.regen.tip'))
    + `<div class="tip-sub">${t('stat.manaRegen')} · ${mpRegen}</div>`
    + sourceList([
      { name: t('src.base'), value: BASE_MANA_REGEN, base: true },
      ...(st.wis ? [{ name: t('src.statTimes', { stat: STAT_NAMES.wis, v: num(st.wis), k: num(MANA_REGEN_PER_WIS) }), value: st.wis * MANA_REGEN_PER_WIS }] : []),
      ...src.manaRegen,
    ], v => '+' + t('unit.perSec', { v: num(v) }))
    + tipLine(t('stat.manaRegen.tip', { v: num(MANA_REGEN_PER_WIS) }))
    + (src.restBonus.length ? `<div class="tip-sub">${t('stat.restBonuses')}</div>` + sourceList(src.restBonus, v => `×${(1 + v).toFixed(2)}`, 'mult') : '')));

  // ----- Damage engine rows -----
  const listRows = (entries, fmt) => entries.length ? sourceList(entries, fmt) : tipLine(t('src.none'));
  box.appendChild(statRow(t('stat.armorWard'), `${num(c.armor)} | ${num(c.ward)}`, !c.armor && !c.ward, () =>
    tipHead(t('stat.armorWard'), `${num(c.armor)} | ${num(c.ward)}`)
    + `<div class="tip-sub">${t('stat.armor')} · ${num(c.armor)}</div>` + listRows(src.armor)
    + tipLine(t('stat.armor.tip', { v: num(c.armor) }))
    + `<div class="tip-sub">${t('stat.ward')} · ${num(c.ward)}</div>` + listRows(src.ward)
    + tipLine(t('stat.ward.tip', { types: Object.keys(DAMAGE_TYPES).filter(tv => DAMAGE_TYPES[tv].flat === 'ward').map(typeLabel).join(t('list.or')) }))));

  box.appendChild(statRow(t('stat.dodge'), pct(c.dodge), c.dodge === 0, () =>
    tipHead(t('stat.dodge.title'), pct(c.dodge))
    + sourceList([
      ...(st.dex ? [{ name: t('src.statTimes', { stat: STAT_NAMES.dex, v: num(st.dex), k: pct(DODGE_PER_DEX) }), value: c.dexDodge }] : []),
      ...src.dodge,
    ], v => `+${pct(v)}`)
    + tipLine(t('stat.dodge.tip', { v: pct(DODGE_CAP) }))));

  const critX = `×${num(Math.round(c.critMult * 100) / 100)}`;
  box.appendChild(statRow(t('stat.critBoth'), `${pct(c.crit)} | ${critX}`, false, () =>
    tipHead(t('stat.critBoth'), `${pct(c.crit)} | ${critX}`)
    + `<div class="tip-sub">${t('stat.crit.title')} · ${pct(c.crit)}</div>`
    + sourceList([
      { name: t('src.base'), value: BASE_CRIT, base: true, hideValue: false },
      ...(st.luck ? [{ name: t('src.statTimes', { stat: STAT_NAMES.luck, v: num(st.luck), k: pct(CRIT_PER_LUCK) }), value: st.luck * CRIT_PER_LUCK }] : []),
      ...src.crit,
    ], v => `+${pct(v)}`)
    + tipLine(t('stat.crit.tip'))
    + `<div class="tip-sub">${t('stat.critMult.title')} · ${critX}</div>`
    + sourceList([{ name: t('src.base'), value: BASE_CRIT_MULT, base: true }, ...src.critMult], v => `+${pct(v)}`)));

  const resTypes = Object.keys(DAMAGE_TYPES).filter(tv => !DAMAGE_TYPES[tv].ignoresReduction);
  const resShown = resTypes.filter(tv => c.resist[tv]);
  box.appendChild(statRow(t('stat.resist'), resShown.length ? resShown.map(tv => `${DAMAGE_TYPES[tv].name.slice(0, 4)} ${pct(c.resist[tv])}`).join(' ') : '—', !resShown.length, () =>
    tipHead(t('stat.resist'), '')
    + `<div class="tip-sources">${resTypes.map(tv => tipRow(`<span style="color:${DAMAGE_TYPES[tv].color}">${DAMAGE_TYPES[tv].name}</span>`,
      `${pct(c.resist[tv] || 0)}`, c.resist[tv] ? '' : 'base')).join('')}</div>`
    + resTypes.filter(tv => (src.resist[tv] || []).length).map(tv => `<div class="tip-sub">${DAMAGE_TYPES[tv].name}</div>` + sourceList(src.resist[tv], v => (v >= 0 ? '+' : '−') + pct(Math.abs(v)), 'stack')).join('')
    + tipLine(t('stat.resist.tip'))));

  const offense = [];
  for (const [tv, m] of Object.entries(c.damageBonus)) {
    const x = '×' + num(Math.round(m * 100) / 100);
    offense.push(tv === 'all' ? t('stat.bonusAll', { x }) : t('stat.bonusType', { type: DAMAGE_TYPES[tv] ? DAMAGE_TYPES[tv].name : tv, x }));
  }
  for (const [tv, v] of Object.entries(c.penetration)) offense.push(t('fx.penetration', { v: pct(v), type: typeLabel(tv) }));
  if (c.armorPen) offense.push(t('fx.armorPen', { v: num(c.armorPen) }));
  if (c.wardPen) offense.push(t('fx.wardPen', { v: num(c.wardPen) }));
  box.appendChild(statRow(t('stat.attackType'), `<span style="color:${DAMAGE_TYPES[c.damageType].color}">${DAMAGE_TYPES[c.damageType].name}</span>`, false, () =>
    tipHead(t('stat.basicAttack'), DAMAGE_TYPES[c.damageType].name)
    + (offense.length ? `<div class="tip-sub">${t('stat.offense')}</div><div class="tip-sources">${offense.map(o => tipRow(o, '', 'base')).join('')}</div>` : tipLine(t('stat.offense.none')))
    + tipLine(t('stat.offense.tip'))));

  // Display order (rows are added above grouped by how they're computed).
  const order = ['stat.health', 'stat.mana', 'stat.regenBoth', 'stat.damage', 'stat.attackEvery', 'stat.attackType',
    'stat.critBoth', 'stat.armorWard', 'stat.resist', 'stat.dodge'].map(k => t(k));
  const rank = el => { const i = order.indexOf(el.firstElementChild.textContent); return i < 0 ? 99 : i; };
  [...box.children].sort((a, b) => rank(a) - rank(b)).forEach(el => box.appendChild(el));

}

function skillCard(inst, extraClass = '', count = 1) {
  const el = document.createElement('div');
  el.className = 'skill ' + extraClass;
  el.style.borderLeftColor = rarityOf(inst.id).color;
  el.innerHTML = `
    <div class="item-head">${coloredName(inst.id)}
      <span class="meta">${rarityOf(inst.id).name}${count > 1 ? ` · ×${count}` : ''}</span></div>
    <div class="effects">${describeEffects(inst.id)}</div>
    <div class="desc">${SKILLS[inst.id].desc}</div>`;
  return el;
}

function describeItem(id) {
  const def = ITEMS[id];
  const out = [];
  describeBasics(def, out);
  if (def.provides) out.push(t('item.provides', { list: def.provides.join(t('list.sep')) }));
  if (def.auto && def.auto.lowHealth) out.push(t('item.autoHeal', { n: def.auto.heal, v: pct(def.auto.lowHealth) }));
  if (def.auto && def.auto.onDeath) out.push(t('item.onDeath'));
  if (def.food) out.push(t('item.food', { n: num(foodEnergy(def.food)) }));
  return out.join(t('list.sep'));
}

function renderInventory() {
  const box = $('#inventory');
  box.innerHTML = '';
  const items = state.mode === 'run' ? state.run.items : [];
  if (!items.length) {
    box.innerHTML = `<p class="muted">${t('inv.empty')}</p>`;
    return;
  }
  const counts = {};
  for (const id of items) counts[id] = (counts[id] || 0) + 1;
  const grid = document.createElement('div');
  grid.className = 'icon-grid';
  for (const [id, n] of Object.entries(counts)) {
    const def = ITEMS[id];
    const inUse = itemInUse(items, id);
    const el = document.createElement('div');
    el.className = 'icon-slot item' + (def.slot ? (inUse ? ' in-use' : ' spare') : '');
    el.style.setProperty('--rc', ITEM_COLOR);
    el.dataset.tip = '';
    const fromBlessing = startingItems(state).includes(id);   // comes back every run
    const slotName = def.slot ? (ITEM_SLOTS[def.slot] || { name: def.slot }).name : t('item.label');
    el._tip = () => `<div class="item-head"><span class="name" style="color:${ITEM_COLOR}">${def.name}</span><span class="meta">${slotName}${def.slot ? ' · ' + t('item.tier', { n: def.tier || 0 }) : ''}</span></div>
      <div class="effects">${describeItem(id)}</div>
      <div class="desc">${def.desc}</div>`
      + (def.slot ? tipLine(inUse ? t('item.inUse') : t('item.spare')) : '')
      + tipLine(fromBlessing ? t('item.fromBlessing') : t('item.lost'));
    if (def.slot && !inUse) el.addEventListener('click', () => useSlotItem(id));
    el.innerHTML = (def.icon ? `<img src="${def.icon}" alt="" onerror="this.remove()">` : '') + (n > 1 ? `<span class="count">${n}</span>` : '');
    grid.appendChild(el);
  }
  box.appendChild(grid);
}

function renderEquipped() {
  const box = $('#equipped');
  box.innerHTML = '';
  $('#slot-count').textContent = `${state.equipped.length}/${state.slots}`;

  // Icon grid, same as the inventory; hover a skill for its details.
  const grid = document.createElement('div');
  grid.className = 'icon-grid';
  for (const uid of state.equipped) {
    const id = getSkill(uid).id;
    grid.appendChild(iconSlot(id, { tip: () => skillTip(id) }));
  }
  for (let i = state.equipped.length; i < state.slots; i++) grid.appendChild(emptyIcon());
  box.appendChild(grid);
  const note = document.createElement('p');
  note.className = 'muted';
  note.textContent = t('skills.locked');
  box.appendChild(note);
}

function buildActions() {
  const run = state.run;
  const scene = currentScene();
  $('#scene-name').textContent = t('quest.window', { scene: scene.name });
  const inAct = actScenes(scene.act);
  const prog = $('#scene-progress');
  prog.textContent = t('map.progress', { act: actLabel(scene.act), n: inAct.filter(sc => run.visited[sc.id]).length, total: inAct.length });
  prog.dataset.tip = '';
  prog._tip = actMapTip;   // js/travel.js
  $('#scene-text').textContent = scene.text;
  renderObjectivesLine();

  const box = $('#actions');
  box.innerHTML = '';
  actionRefs = {};

  $('#auto-toggle').parentElement.classList.toggle('hidden', !autoAnything());   // nothing to automate yet (first loop)
  $('#auto-toggle').textContent = t(state.settings.auto ? 'auto.on' : 'auto.off');
  $('#auto-toggle').classList.toggle('on', state.settings.auto);

  // Cards are shown in plan order; the plan runs top to bottom.
  let order = 0;
  const finished = [];   // finished-for-good actions go at the bottom
  for (const e of getPlan(scene)) {
    const a = actionsOf(scene).find(x => x.id === e.id);
    const key = seenKey(scene, a);
    if (isListed(a, run) && !(state.actionsSeen = state.actionsSeen || {})[key]) {
      state.actionsSeen[key] = true;   // for the Automation tab
      (state.freshActions = state.freshActions || {})[key] = true;   // first time it's shown: glows with NEW until hovered
    }
    const shownBefore = box.children.length;
    if (a.persistent && doneForGood(a.id)) { if (a.afterDone !== 'hide') finished.push(a); continue; }
    if (trainingRetired(a)) { if (a.training.afterMastery !== 'hide') finished.push(a); continue; }
    if (!isVisible(a, run)) {
      // Not doable yet: shown greyed out with what it still needs (unless your character can't know about it).
      if (isListed(a, run)) {
        if (e.repeat !== 0 && autoAllowed(a)) order++;
        buildLockedCard(box, a);
        addPlanControls(a, e, order, false);
        markFreshAction(box, shownBefore, key);
      }
      continue;
    }
    const done = !!run.done[a.id];
    if (e.repeat !== 0 && autoAllowed(a)) order++;      // only actions in the plan get a number
    if (a.type === 'combat') { buildCombatCard(box, a, done); addPlanControls(a, e, order, done); markFreshAction(box, shownBefore, key); continue; }
    if (a.type === 'rest') { buildRestCard(box, a); addPlanControls(a, e, order, false); markFreshAction(box, shownBefore, key); continue; }
    const speed = actionSpeed(run.build, a);
    const success = actionSuccess(run.build, a);
    const time = a.duration / speed;

    const successText = success < 1 ? ' · ' + t('action.success', { v: pct(success) }) : '';
    const meta = done ? t('action.done') : usesLeftText(a) + fmtSecs(time) + successText;

    const tags = actionInfoHtml(a, endsScene(a));


    const el = document.createElement('div');
    el.className = 'action' + (done ? ' done' : '') + (a.travel ? ' travel' : '');
    el.innerHTML = `
      <div class="item-head"><span class="name">${a.name}</span><span class="meta">${meta}</span></div>
      ${a.desc ? `<div class="desc">${a.desc}</div>` : ''}
      <div class="tags">${tags}</div>
      <div class="bar"><div class="fill"></div></div>`;

    if (!done) {
      el.addEventListener('click', () => onActionClick(a.id));
      el.addEventListener('contextmenu', e => { e.preventDefault(); onActionClick(a.id, true); });
    }
    el.dataset.tip = '';   // done actions keep their hover too (drops, what it needed...)
    el._tip = () => actionTip(a);
    box.appendChild(el);
    actionRefs[a.id] = {
      el, fill: el.querySelector('.fill'), meta: el.querySelector('.meta'),
      duration: a.duration, speed, successText, done, keep: a.persistent ? el.querySelector('.keep-tag') : null,
      nameEl: a.requiresItemCount && !done ? el.querySelector('.name') : null, baseName: a.name, action: a,
    };
    addPlanControls(a, e, order, done);
    markFreshAction(box, shownBefore, key);
  }
  for (const a of finished) buildFinishedCard(box, a);
}

// An action shown for the first time ever glows with a NEW tag until the mouse moves over it.
function markFreshAction(box, shownBefore, key) {
  const el = box.children[shownBefore];
  if (!el || !(state.freshActions || {})[key]) return;
  el.classList.add('fresh-action');
  el.insertAdjacentHTML('beforeend', `<span class="new-tag">${t('action.new')}</span>`);
  const seen = () => {
    delete state.freshActions[key];
    el.classList.remove('fresh-action');
    const tag = el.querySelector('.new-tag');
    if (tag) tag.remove();
    el.removeEventListener('mouseenter', seen);
    el.removeEventListener('mousemove', seen);
  };
  el.addEventListener('mouseenter', seen);
  el.addEventListener('mousemove', seen);   // the pointer was already there when the card appeared
}

function buildFinishedCard(box, a) {
  const el = document.createElement('div');
  el.className = 'action done finished';
  const mastered = !!a.training;
  el.innerHTML = `<div class="item-head"><span class="name">${a.name}</span><span class="meta">${t(mastered ? 'train.mastered' : 'action.doneForGood')}</span></div>
    <div class="tags">${mastered ? `<span class="train-tag">${t('train.masteredTag')}</span>` : `<span class="keep-tag">${t('action.keepsDone')}</span>`}</div>`;
  el.dataset.tip = '';
  el._tip = () => (a.type === 'combat' ? combatTip(a) : actionTip(a));
  box.appendChild(el);
}

// Plan controls on an action card: order arrows + in-plan toggle or repeat count.
// Grab a card (or an Automation tab row) and drop it above / below another one of the same scene.
// The screen isn't rebuilt while you drag (render.js), so the card being dragged stays put.
let planDrag = null;   // { sceneId, id } while dragging
function clearDropMarks() {
  for (const x of document.querySelectorAll('.drop-before, .drop-after')) x.classList.remove('drop-before', 'drop-after');
}
function planDraggable(el, scene, id, done) {
  el.draggable = true;
  el._planId = id;
  el.classList.add('plan-draggable');
  const below = (e, r = el.getBoundingClientRect()) => e.clientY > r.top + r.height / 2;
  el.addEventListener('dragstart', e => {
    planDrag = { sceneId: scene.id, id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    el.classList.add('drag-src');
    showTipFor(null);
  });
  el.addEventListener('dragend', () => { planDrag = null; el.classList.remove('drag-src'); clearDropMarks(); done(); });
  el.addEventListener('dragover', e => {
    if (!planDrag || planDrag.sceneId !== scene.id || planDrag.id === id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const b = below(e);
    if (!el.classList.contains(b ? 'drop-after' : 'drop-before')) { clearDropMarks(); el.classList.add(b ? 'drop-after' : 'drop-before'); }
  });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-before', 'drop-after'); });
  el.addEventListener('drop', e => {
    if (!planDrag || planDrag.sceneId !== scene.id) return;
    e.preventDefault();
    movePlanTo(planDrag.id, id, below(e), scene);
  });
}

// The area around a list (gaps between cards, below the last one, above the first one) also takes
// drops: it goes before / after the nearest card. zone: the element to listen on, list: the one
// holding the cards, sceneOf: () => the scene (the action list changes scene).
function planDropZone(zone, list, sceneOf) {
  const nearest = e => {
    const cards = [...list.querySelectorAll(':scope > .plan-draggable')];
    if (!cards.length) return null;
    let best = null;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      const d = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      if (!best || d < best.d) best = { c, d, after: e.clientY > r.top + r.height / 2 };
    }
    return best;
  };
  zone.addEventListener('dragover', e => {
    const scene = sceneOf();
    if (!planDrag || !scene || planDrag.sceneId !== scene.id || e.target.closest('.plan-draggable')) return;
    const n = nearest(e);
    if (!n || n.c._planId === planDrag.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const cls = n.after ? 'drop-after' : 'drop-before';
    if (!n.c.classList.contains(cls)) { clearDropMarks(); n.c.classList.add(cls); }
  });
  zone.addEventListener('drop', e => {
    const scene = sceneOf();
    if (!planDrag || !scene || planDrag.sceneId !== scene.id || e.target.closest('.plan-draggable')) return;
    const n = nearest(e);
    if (!n) return;
    e.preventDefault();
    movePlanTo(planDrag.id, n.c._planId, n.after, scene);
  });
}

function addPlanControls(a, entry, order, done) {
  const el = actionRefs[a.id].el;
  planDraggable(el, currentScene(), a.id, () => { uiDirty = true; });   // any card can be moved, so you can line up the plan early
  const bar = document.createElement('div');
  bar.className = 'plan-ctl';
  bar.addEventListener('click', ev => ev.stopPropagation());   // don't start the action

  // Food: Auto (keep one on you) and Top up (fill up before leaving the scene). js/food.js
  const extra = document.createElement('div');
  extra.className = 'plan-extra';
  const toggle = (label, tip, on, fn, cls) => {
    const b = document.createElement('button');
    b.className = 'small ' + cls + (on ? ' seg-on' : '');
    b.textContent = label;
    b.dataset.tip = '';
    b._tip = () => `<div class="tip-line resource-use">${tip}</div>`;
    b.addEventListener('click', fn);
    extra.appendChild(b);
  };
  if (!done && isFoodAction(a) && autoAllowed(a))
    toggle(t('food.auto'), t('food.autoTip', { item: foodsOf(a).map(id => ITEMS[id].name.toLowerCase()).join(t('list.sep')), n: state.run.build.foodMax }), foodAutoOn(a), () => toggleFoodAuto(a.id), 'food-auto-btn');
  if (!done && canTopUp(a))
    toggle(t('topup.label'), t('topup.tip'), topUpOn(a), () => toggleTopUp(a.id), 'top-up-btn');

  if (!autoAllowed(a)) {   // not completed in an earlier loop yet: no automation controls for it
    if (extra.children.length) { bar.appendChild(extra); el.appendChild(bar); }
    return;
  }

  const btn = (label, title, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = 'small ' + cls;
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };

  const r = entry.repeat;
  const skipped = r === 0;

  const left = document.createElement('div');
  left.className = 'plan-left';
  left.insertAdjacentHTML('beforeend', `<span class="plan-label-text">${t('plan.label')}</span><span class="plan-order">${skipped ? '—' : '#' + order}</span>`);
  left.append(btn('▲', t('plan.earlier'), () => movePlan(a.id, -1)), btn('▼', t('plan.later'), () => movePlan(a.id, 1)));

  // Segmented choice: Skip | Do (one-time) or Skip | − ×N + | ∞ (repeatable)
  const right = document.createElement('div');
  right.className = 'plan-right seg';
  right.append(btn(t('plan.skip'), t('plan.skip.tip'), () => setRepeat(a.id, 0), skipped ? 'seg-on seg-skip' : ''));
  if (!a.repeatable) {
    right.append(btn(t('plan.do'), t('plan.do.tip'), () => setRepeat(a.id, 1), !skipped ? 'seg-on' : ''));
  } else {
    const count = r === REPEAT_INFINITE ? 0 : r;
    const counter = document.createElement('div');
    counter.className = 'seg-counter' + (r > 0 ? ' seg-on' : '');
    counter.append(
      btn('−', t('plan.fewer'), () => setRepeat(a.id, r === REPEAT_INFINITE ? 1 : Math.max(0, r - 1))),
    );
    counter.insertAdjacentHTML('beforeend', `<span class="seg-value">×${r > 0 ? count : (r === REPEAT_INFINITE ? '–' : 0)}</span>`);
    counter.append(btn('+', t('plan.more'), () => setRepeat(a.id, r === REPEAT_INFINITE ? 1 : r + 1)));
    right.append(counter, btn('∞', t('plan.infinite'), () => setRepeat(a.id, REPEAT_INFINITE), r === REPEAT_INFINITE ? 'seg-on' : ''));
    right.insertAdjacentHTML('afterbegin', `<span class="plan-count">${t('plan.done', { n: state.run.repeats[a.id] || 0 })}</span>`);
  }
  el.classList.add(skipped ? 'skipped' : 'planned');
  if (extra.children.length) right.prepend(extra);   // Auto / Top up sit right before the plan's own buttons
  bar.append(left, right);
  el.appendChild(bar);
}

// Side objectives of the current quest, under the scene text (hidden ones aren't listed).
function renderObjectivesLine() {
  const box = $('#objectives');
  const list = questObjectives(state.quest).filter(o => !o.hidden || objectiveDone(o.id));
  const mods = Object.entries(state.run.modifiers || {});
  const auras = activeAuras();   // js/deadline.js
  box.classList.toggle('hidden', !list.length && !mods.length && !auras.length);
  box.innerHTML = '';
  for (const au of auras) {   // party members and the scene's aura: one chip each, effects on hover
    const el = document.createElement('span');
    el.className = 'obj-chip aura-chip ' + au.kind;
    el.textContent = (au.kind === 'party' ? '✦ ' : '◈ ') + au.name;
    el.dataset.tip = '';
    el._tip = () => `<div class="item-head"><span class="name">${au.name}</span><span class="meta">${t(au.kind === 'party' ? 'aura.party' : 'aura.scene')}</span></div>`
      + au.effects.map(x => tipLine(x)).join('')
      + tipFoot(t(au.kind === 'party' ? 'aura.partyFoot' : 'aura.sceneFoot'));
    box.appendChild(el);
  }
  if (mods.length) {   // active challenges: one chip, listed on hover
    const el = document.createElement('span');
    el.className = 'obj-chip chal-chip';
    el.textContent = '⚔ ' + t('chal.activeChip', { n: mods.length });
    el.dataset.tip = '';
    el._tip = () => `<div class="item-head"><span class="name">${t('chal.activeTitle')}</span></div>`
      + mods.map(([mid, lvl]) => tipLine(modifierLabel(mid, lvl))).join('')
      + (state.run.presets || []).map(sid => tipLine(`★ ${CHALLENGE_SETS[sid].name}`)).join('');
    box.appendChild(el);
  }
  for (const o of list) {
    const doneNow = (state.run.objectivesMet || []).includes(o.id);   // completed in this run (first time or again)
    const failed = !objectiveDone(o.id) && (state.run.objFailed || {})[o.id];
    const el = document.createElement('span');
    el.className = 'obj-chip' + (objectiveDone(o.id) ? ' done' : '') + (doneNow ? ' now' : '') + (failed ? ' failed' : '');
    el.innerHTML = `${objectiveDone(o.id) ? '✓' : failed ? '✗' : '◇'} ${o.name}`;
    el.dataset.tip = '';
    el._tip = () => `<div class="item-head"><span class="name">${o.name}</span><span class="meta">${t('obj.label')}</span></div>`
      + `<div class="desc">${o.desc || ''}</div>`
      + (o.requiresClear ? tipLine(t('obj.needsClear')) : '')
      + (rewardText(o.reward) ? tipLine(t('obj.reward', { what: rewardText(o.reward) })) : '')
      + (failed ? `<div class="tip-warn">${t('obj.failedRun', { why: failed })}</div>`
        : tipLine(t(doneNow ? 'obj.doneNow' : objectiveDone(o.id) ? 'obj.doneBefore' : 'obj.notDone')));
    box.appendChild(el);
  }
}

function buildLockedCard(box, a) {
  const missing = missingRequirements(a, state.run);
  const el = document.createElement('div');
  el.className = 'action locked';
  el.innerHTML = `
    <div class="item-head"><span class="name">${a.name}</span><span class="meta">${t('action.locked')}</span></div>
    ${a.desc ? `<div class="desc">${a.desc}</div>` : ''}
    <div class="tags req">${t(missing.resources === missing.length ? 'action.requiresResources' : 'action.requires', { list: missing.join(t('list.sep')) })}</div>
    <div class="bar"><div class="fill"></div></div>`;
  box.appendChild(el);
  actionRefs[a.id] = { el, fill: el.querySelector('.fill'), meta: el.querySelector('.meta'), duration: 1, done: true };
}

// A normal action's info row (travel, ends scene, stats, tags, objective, training, memory,
// repeatable, restores, drains). Shared by the cards and the Codex's Automation tab.
// ends: whether to show "Ends scene" (the caller knows which scene it's about).
function actionInfoHtml(a, ends) {
  const run = state.run;
  return (a.goto && (!a.travel || a.exit.name || exploring(a)) ? travelTagHtml(a) + (exploring(a) ? ` <span class="muted">(${t('action.explore')})</span>` : '') + ' · ' : '')
    + (ends ? `<span class="ends-scene">${t('action.endsScene')}</span> · ` : '')
    + (a.optional ? `<span class="optional-tag">${t('action.optional')}</span> · ` : '')
    + statWeights(a)
    + (a.tags ? ' · ' + a.tags.map(actionTagHtml).join(' ') : '')
    + (a.objective ? ` · <span class="obj-tag">${t('action.objective')}</span>` : '')
    + (a.persistent ? ` · <span class="keep-tag">${t('action.keeps', { v: pct(Math.min(1, ((run && run.progress[a.id]) || 0) / a.duration)) })}</span>` : '')
    + (a.training ? ` · <span class="train-tag">${trainingTag(a)}</span>` : '')
    + ([].concat(a.learns || []).some(k => !knows(k)) ? ` · <span class="memory-tag">${t('action.memory')}</span>` : '')
    + (a.repeatable ? ' · ' + t('action.repeatable') : '')
    + ['energy', 'health', 'mana'].filter(k => a.restore && a.restore[k]).map(k => ` · <span class="restore-tag restore-${k}">${t('action.restore.' + k, { v: num(a.restore[k]) })}</span>`).join('')
    + (a.hpDrain ? ` · <span class="hurt">${t('action.hpDrain', { v: num(a.hpDrain) })}</span>` : '')
    + (a.manaDrain ? ` · <span class="mana">${t('action.manaDrain', { v: num(a.manaDrain) })}</span>` : '');
}

function buildRestCard(box, a) {
  const view = restView(a);
  const r = restRates(a);
  const el = document.createElement('div');
  el.className = 'action rest' + (view.mult > 1 ? ' boosted' : '');
  el.innerHTML = `
    <div class="item-head"><span class="name">${view.name}</span><span class="meta"></span></div>
    <div class="desc">${view.desc}</div>
    <div class="tags">${t('rest.tags', { hp: num(Math.round(r.hp * 10) / 10), mp: num(Math.round(r.mp * 10) / 10) })}</div>
    <div class="bar"><div class="fill"></div></div>`;
  el.addEventListener('click', () => onActionClick(a.id));
    el.addEventListener('contextmenu', e => { e.preventDefault(); onActionClick(a.id, true); });
  el.dataset.tip = '';
  el._tip = () => restTip(a);
  box.appendChild(el);
  actionRefs[a.id] = { el, rest: a, fill: el.querySelector('.fill'), meta: el.querySelector('.meta') };
}

function buildCombatCard(box, a, done) {
  const foe = foeOf(a);
  const el = document.createElement('div');
  el.className = 'action combat' + (done ? ' done' : '');
  el.innerHTML = `
    <div class="item-head"><span class="name">${a.name}</span><span class="meta">${t(done ? 'fight.won' : 'fight.label')}</span></div>
    ${a.desc ? `<div class="desc">${a.desc}</div>` : ''}
    <div class="tags">${endsScene(a) ? `<span class="ends-scene">${t('action.endsScene')}</span> · ` : ''}${t('fight.summary', {
      foe: `<span class="codex-link" data-foe="${a.id}" data-tip>${foe.name}</span>`, hp: foe.health, dmg: foe.damage, every: fmtSecs(foe.attackInterval) })}${foe.armor ? ' · ' + t('fight.armor', { n: foe.armor }) : ''}</div>
    ${done ? '' : `
    <div class="combat-row"><span class="lbl">${foe.name}</span><div class="bar hp"><div class="fill enemy-hp"></div></div><span class="hp-text"></span></div>
    ${foe.mana ? `<div class="combat-row"><span class="lbl">${t('fight.foeMana')}</span><div class="bar foe-mana-bar"><div class="fill foe-mana"></div></div><span class="foe-mana-text"></span></div>` : ''}
    <div class="combat-row"><span class="lbl">${t('fight.theirAttack')}</span><div class="bar charge"><div class="fill foe-charge"></div></div><span class="hp-text"></span></div>
    <div class="status-line" data-side="enemy"></div>
    <div class="combat-row combat-gap"><span class="lbl">${t('unit.you')}</span><div class="bar hp"><div class="fill my-hp"></div></div><span class="my-hp-text"></span></div>
    <div class="combat-row"><span class="lbl">${t('fight.yourMana')}</span><div class="bar foe-mana-bar"><div class="fill my-mana"></div></div><span class="my-hp-text my-mana-text"></span></div>
    <div class="combat-row"><span class="lbl">${t('fight.yourAttack')}</span><div class="bar charge"><div class="fill my-charge"></div></div><span class="hp-text"></span></div>
    <div class="status-line" data-side="player"></div>`}`;
  if (!done) {
    el.addEventListener('click', () => onActionClick(a.id));
    el.addEventListener('contextmenu', e => { e.preventDefault(); onActionClick(a.id, true); });
  }
  el.dataset.tip = '';
  el._tip = () => combatTip(a);
  const link = el.querySelector('.codex-link');
  link._tip = () => tipLine(t('fight.codexLink', { foe: foe.name }));
  const abilityRefs = done ? [] : addFightAbilities(el, a);
  box.appendChild(el);
  actionRefs[a.id] = done ? { el, combat: true, done: true } : {
    el, combat: true, enemy: foe, meta: el.querySelector('.meta'), abilities: abilityRefs,
    statusEls: { enemy: el.querySelector('.status-line[data-side="enemy"]'), player: el.querySelector('.status-line[data-side="player"]') }, statusKey: {},
    hp: el.querySelector('.enemy-hp'), hpText: el.querySelector('.hp-text'),
    mana: el.querySelector('.foe-mana'), manaText: el.querySelector('.foe-mana-text'),
    myHp: el.querySelector('.my-hp'), myHpText: el.querySelector('.my-hp-text'),
    myMana: el.querySelector('.my-mana'), myManaText: el.querySelector('.my-mana-text'),
    mine: el.querySelector('.my-charge'), theirs: el.querySelector('.foe-charge'),
  };
}

