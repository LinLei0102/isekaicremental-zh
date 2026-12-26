/* Menu > Automation: the plans of every scene you've been to, for the actions you've completed
   at least once (only those can be automated, from the loop after you first complete them).
   Same controls as under the action cards (js/ui/panels.js), but for any quest. */

// Quests unfolded in the tab. Everything starts folded each time the tab is opened (js/ui/menu.js).
let planTabOpen = new Set();

// Actions that can never be done again, in any loop: finished persistent actions, mastered
// training, and actions hidden for good by a memory you've learned (hide when known / hidden by).
const goneForGood = a => (a.persistent && doneForGood(a.id)) || trainingRetired(a)
  || (!!a.hideWhenKnown && [].concat(a.learns || []).every(knows)) || (a.hiddenBy || []).some(knows);

function buildPlanTab() {
  const box = $('#menu-plans');
  box.innerHTML = `<p class="muted">${t('plans.help')}</p>`;
  let any = false;
  for (const q of QUEST_ORDER) {
    const scenes = QUESTS[q].acts.flatMap(act => (ACTS[act] ? ACTS[act].scenes : []))
      .filter(sc => state.seenScenes[sc.id]);
    if (!scenes.length) continue;
    any = true;
    const open = planTabOpen.has(q);
    const head = document.createElement('h2');
    head.className = 'plan-quest' + (open ? ' open' : '');
    head.innerHTML = `<span class="plan-caret">${open ? '▾' : '▸'}</span> ${QUESTS[q].name}`;
    head.addEventListener('click', () => { if (open) planTabOpen.delete(q); else planTabOpen.add(q); buildPlanTab(); });
    box.appendChild(head);
    if (!open) continue;
    for (const sc of scenes) {
      const seen = a => !!a && actionSeen(sc, a) && autoAllowed(a, sc, true) && !goneForGood(a);   // completed at least once, still around
      const rows = getPlan(sc).map(e => [e, actionsOf(sc).find(x => x.id === e.id)]).filter(([, a]) => seen(a));
      if (!rows.length) continue;
      const sec = document.createElement('div');
      sec.className = 'plan-scene';
      sec.innerHTML = `<div class="plan-scene-name">${sc.name}</div>${sc.text ? `<div class="plan-scene-desc">${sc.text}</div>` : ''}`;
      let order = 0;
      for (const [e, a] of rows) {
        if (e.repeat !== 0) order++;
        sec.appendChild(planTabRow(sc, a, e, order, seen));
      }
      planDropZone(sec, sec, () => sc);
      box.appendChild(sec);
    }
  }
  if (!any) box.insertAdjacentHTML('beforeend', `<p class="muted">${t('plans.none')}</p>`);
}

// Everything an action needs before it can be done (not just what's still missing this loop):
// "Put on the uniform, 5× Sort the request board, Sewer Key". Actions you haven't seen yet: ???.
function planNeeds(a) {
  const sceneOf = id => ALL_SCENES.find(sc => actionsOf(sc).some(x => x.id === id));
  const nameOf = id => {
    if (id.startsWith('memory:')) return knows(id.slice(7)) ? t('action.reqMemory', { name: (KNOWLEDGE[id.slice(7)] || { name: id.slice(7) }).name }) : '???';
    const x = actionById(id) || findAction(id), sc = sceneOf(id);
    return x && sc && actionSeen(sc, x) ? x.name : '???';
  };
  const out = (a.requires || []).map(r => [].concat(r).map(nameOf).join(t('list.or')));
  for (const [id, n] of Object.entries(a.requiresCount || {})) out.push(`${n}× ${nameOf(id)}`);
  for (const k of a.requiresKnowledge || []) out.push(nameOf('memory:' + k));   // only shows up once you know it
  for (const n of a.requiresItem || []) out.push(`<span style="color:${ITEM_COLOR}">${ITEMS[n] ? ITEMS[n].name : ITEM_PROVIDES[n] || n}</span>`);
  return out.join(t('list.sep'));
}

// The info under an action's name: like the card's info row, plus success chance and drops.
function planRowInfo(sc, a) {
  const ends = !a.goto && (sc.completeAny || []).includes(a.id);
  if (a.type === 'rest') {
    const r = restRates(a);
    return t('rest.tags', { hp: num(Math.round(r.hp * 10) / 10), mp: num(Math.round(r.mp * 10) / 10) });
  }
  const parts = [];
  if (a.type === 'combat') {
    const foe = foeOf(a);
    parts.push((ends ? `<span class="ends-scene">${t('action.endsScene')}</span> · ` : '')
      + t('fight.summary', { foe: foe.name, hp: foe.health, dmg: foe.damage, every: fmtSecs(foe.attackInterval) }));
  } else {
    parts.push(actionInfoHtml(a, ends));
    const uses = Object.entries(a.requiresItemCount || {}).map(([id, n]) => `${n}× ${ITEMS[id] ? ITEMS[id].name : id}`);
    if (uses.length) parts.push(t('plans.uses', { list: uses.join(t('list.sep')) }));   // crafting: "uses 3× Scrap"
    const success = actionSuccess(state.run.build, a);
    if (success < 1) parts.push(t('action.success', { v: pct(success) }));
  }
  // Drops: skills (??? until found) and items, with their chance right now.
  const drops = [
    ...(a.rewards || []).map(r => `${state.discovered[r.skill] ? coloredName(r.skill) : '???'} ${pct(a.persistent ? 1 : dropChance(r, a))}`),
    ...(a.items || []).map(r => `<span style="color:${ITEM_COLOR}">${ITEMS[r.item].name}</span>${r.chance != null && r.chance < 1 ? ' ' + pct(r.chance) : ''}`),
  ];
  if (drops.length) parts.push(t('plans.drops', { list: drops.join(t('list.sep')) }));
  return parts.join(' · ');
}

function planTabRow(sc, a, e, order, seen) {
  const redo = fn => () => { fn(); save(); buildPlanTab(); };
  const btn = (label, title, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = 'small ' + cls;
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', redo(fn));
    return b;
  };
  const r = e.repeat, skipped = r === 0;
  const row = document.createElement('div');
  row.className = 'plan-row' + (skipped ? ' skipped' : '');
  const left = document.createElement('div');
  left.className = 'plan-left';
  left.insertAdjacentHTML('beforeend', `<span class="plan-order">${skipped ? '—' : '#' + order}</span>`);
  left.append(btn('▲', t('plan.earlier'), () => movePlan(a.id, -1, sc, seen)), btn('▼', t('plan.later'), () => movePlan(a.id, 1, sc, seen)));
  // Name with its type icon, then the card's info row and success / drops (hover: the full card tip).
  const name = document.createElement('div');
  name.className = 'plan-row-name';
  const icon = a.type === 'combat' ? 'fight' : a.type === 'rest' ? 'rest' : a.travel || a.goto ? 'travel' : 'normal';
  name.innerHTML = `<div class="plan-row-title"><span class="plan-icon ${icon}"></span>${a.type === 'rest' ? restView(a).name : a.name}</div>`
    + `<div class="tags plan-row-info">${planRowInfo(sc, a)}</div>`
    + (planNeeds(a) ? `<div class="plan-row-needs"><b>${t('plans.needs')}</b> ${planNeeds(a)}</div>` : '');
  name.dataset.tip = '';
  name._tip = () => (a.type === 'combat' ? combatTip(a) : a.type === 'rest' ? restTip(a) : actionTip(a));
  const right = document.createElement('div');
  right.className = 'plan-right seg';
  right.append(btn(t('plan.skip'), t('plan.skip.tip'), () => setRepeat(a.id, 0, sc), skipped ? 'seg-on seg-skip' : ''));
  if (!a.repeatable) {
    right.append(btn(t('plan.do'), t('plan.do.tip'), () => setRepeat(a.id, 1, sc), !skipped ? 'seg-on' : ''));
  } else {
    const counter = document.createElement('div');
    counter.className = 'seg-counter' + (r > 0 ? ' seg-on' : '');
    counter.append(btn('−', t('plan.fewer'), () => setRepeat(a.id, r === REPEAT_INFINITE ? 1 : Math.max(0, r - 1), sc)));
    counter.insertAdjacentHTML('beforeend', `<span class="seg-value">×${r > 0 ? r : (r === REPEAT_INFINITE ? '–' : 0)}</span>`);
    counter.append(btn('+', t('plan.more'), () => setRepeat(a.id, r === REPEAT_INFINITE ? 1 : r + 1, sc)));
    right.append(counter, btn('∞', t('plan.infinite'), () => setRepeat(a.id, REPEAT_INFINITE, sc), r === REPEAT_INFINITE ? 'seg-on' : ''));
  }
  row.append(left, name, right);
  planDraggable(row, sc, a.id, () => { save(); buildPlanTab(); });
  return row;
}
