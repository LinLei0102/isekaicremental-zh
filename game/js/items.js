'use strict';

/* Items carried during a run (lost when it ends). Content: the Items sheet.
   Slot items: one per slot is "in use" (counts for bonuses). A higher tier replaces lower ones;
   same tier is a sidegrade the player picks between. */

function rollItems(list) {
  if (!list) return;
  for (const r of list) if (Math.random() < r.chance) gainItem(r.item);
}

// The item in use in a slot: highest tier carried; among equal tiers, the player's pick.
function itemInSlot(items, slot, prefs = (typeof state !== 'undefined' && state && state.itemPrefs) || {}) {
  const cands = [...new Set(items)].filter(id => ITEMS[id] && ITEMS[id].slot === slot);
  if (!cands.length) return null;
  const top = Math.max(...cands.map(id => ITEMS[id].tier || 0));
  const best = cands.filter(id => (ITEMS[id].tier || 0) === top);
  const pref = prefs[slot];
  return best.includes(pref) ? pref : best[0];
}

// Items whose bonuses count: everything without a slot, plus the one in use per slot.
function activeItems(items, prefs) {
  const slots = new Set(items.map(id => ITEMS[id] && ITEMS[id].slot).filter(Boolean));
  const inUse = new Set([...slots].map(sl => itemInSlot(items, sl, prefs)));
  return items.filter(id => ITEMS[id] && (!ITEMS[id].slot || inUse.has(id)));
}

const itemInUse = (items, id) => !ITEMS[id].slot || itemInSlot(items, ITEMS[id].slot) === id;

// Does the inventory have something that counts as `need` (an item id or a provides tag)?
const hasItemFor = (items, need) => items.some(id => id === need || (ITEMS[id] && (ITEMS[id].provides || []).includes(need)));

/* Adds an item to a list, applying slot rules. Returns what happened:
   'added' | 'better' (replaced lower tiers: .replaced) | 'worse' (left behind) | 'duplicate' | 'sidegrade' */
function addItemTo(items, id) {
  const def = ITEMS[id];
  if (!def.slot) { items.push(id); return { result: 'added' }; }
  if (items.includes(id)) return { result: 'duplicate' };
  const same = [...new Set(items)].filter(x => ITEMS[x] && ITEMS[x].slot === def.slot);
  if (same.some(x => (ITEMS[x].tier || 0) > (def.tier || 0))) return { result: 'worse', other: same.find(x => (ITEMS[x].tier || 0) > (def.tier || 0)) };
  const replaced = same.filter(x => (ITEMS[x].tier || 0) < (def.tier || 0));
  for (const x of replaced) items.splice(items.indexOf(x), 1);
  items.push(id);
  if (replaced.length) return { result: 'better', replaced };
  return { result: same.length ? 'sidegrade' : 'added', other: same[0] };
}

// Items a run starts with, from blessings ( items: [ids] on a blessing, once per level).
function startingItems(s) {
  const items = [];
  for (const [pid, lvl] of Object.entries(s.perks || {})) {
    const p = PERKS[pid];
    if (!p || !p.items) continue;
    for (let i = 0; i < lvl; i++) for (const id of p.items) if (ITEMS[id]) addItemTo(items, id);
  }
  return items;
}

// Item bonuses change the run's stats, so rebuild them. Extra max health/energy is added too.
function refreshRunBuild() {
  const run = state.run;
  const old = run.build;
  run.build = computeBuild(state, run.items, run.modifiers || {});
  run.health = Math.min(run.build.combat.maxHealth, run.health + Math.max(0, run.build.combat.maxHealth - old.combat.maxHealth));
  run.mana = Math.min(run.build.combat.maxMana, run.mana + Math.max(0, run.build.combat.maxMana - old.combat.maxMana));
  run.energy = Math.min(run.build.maxEnergy, run.energy + Math.max(0, run.build.maxEnergy - old.maxEnergy));
  uiDirty = true;
}

function gainItem(id) {
  const name = ITEMS[id].name;
  if (itemMax(id) && itemCount(state.run.items, id) >= itemMax(id)) return;   // can't carry more (js/food.js)
  (state.itemsFound = state.itemsFound || {})[id] = true;   // for the Completion page
  const r = addItemTo(state.run.items, id);
  if (r.result === 'duplicate') return;
  if (r.result === 'worse') { addLog(t('log.itemWorse', { item: name, other: ITEMS[r.other].name }), 'scene'); return; }
  addLog(t('log.item', { item: name }), 'skill-log drop-item', 'drops');
  if (r.result === 'better') addLog(t('log.itemReplaces', { item: name, other: r.replaced.map(x => ITEMS[x].name).join(t('list.sep')) }), 'scene');
  if (r.result === 'sidegrade') addLog(t('log.itemSidegrade', { item: name, other: ITEMS[r.other].name }), 'skill-log', 'system');
  toastOnce('item:' + id, t('toast.item'), `<span class="name" style="color:${ITEM_COLOR}">${name}</span>`);
  refreshRunBuild();
}

// Clicking a sidegrade in the Inventory: use it instead (remembered for later runs).
function useSlotItem(id) {
  const def = ITEMS[id];
  if (!def || !def.slot || state.mode !== 'run') return;
  state.itemPrefs = state.itemPrefs || {};
  state.itemPrefs[def.slot] = id;
  refreshRunBuild();
}

// How many of an item you carry (resources like Scrap stack).
const itemCount = (items, id) => items.filter(x => x === id).length;

/* "3× item scrap": the action is unlocked once you carry one, and uses them up as it goes: one at
   the start, the next a third of the way in, the last at two thirds. Without the next one, progress
   stops there (kept for the loop) until you bring more. run.itemsUsed: action id -> { item: n taken }. */
const itemsUsed = (run, a, id) => ((run.itemsUsed || {})[a.id] || {})[id] || 0;
// How many it must have taken by progress p (1 right at the start).
const itemsDue = (a, n, p) => Math.min(n, Math.floor(p / (a.duration / n) + 1e-6) + 1);

// Takes what's due by progress p; returns how far the action may go (p, or less if something ran out).
function takeItemsUpTo(action, p) {
  const need = action.requiresItemCount;
  if (!need) return p;
  const run = state.run;
  const used = ((run.itemsUsed = run.itemsUsed || {})[action.id] = run.itemsUsed[action.id] || {});
  let cap = p, took = false;
  for (const [id, n] of Object.entries(need)) {
    const due = itemsDue(action, n, p);
    while ((used[id] || 0) < due) {
      const k = run.items.indexOf(id);
      if (k < 0) { cap = Math.min(cap, (used[id] || 0) * (action.duration / n)); break; }
      run.items.splice(k, 1);
      used[id] = (used[id] || 0) + 1;
      took = true;
    }
  }
  if (took) refreshRunBuild();
  return cap;
}

// What it still has to use up before it's done: [{ id, n }] (needed, minus already taken).
function itemsStillNeeded(action, run = state.run) {
  return Object.entries(action.requiresItemCount || {})
    .map(([id, n]) => ({ id, n: n - itemsUsed(run, action, id) }))
    .filter(x => x.n > 0);
}

// A gathering action in this scene that gives `id` and can be automated (done in an earlier loop):
// crafting fetches its resources with it, whether the plan uses it or not.
function gathererFor(id, run = state.run) {
  return actionsOf(currentScene()).find(g => g.repeatable && (g.items || []).some(r => r.item === id)
    && !run.done[g.id] && autoAllowed(g) && isVisible(g, run)) || null;
}

// Could this crafting action be finished from here: enough carried (plus already used), or a gatherer for the rest?
const craftCanFinish = (a, run = state.run) => Object.entries(a.requiresItemCount || {})
  .every(([id, n]) => itemsUsed(run, a, id) + itemCount(run.items, id) >= n || gathererFor(id, run));

// The next item is due now and you have none: the action waits.
function itemsMissingNow(action, run = state.run) {
  const p = run.progress[action.id] || 0;
  return Object.entries(action.requiresItemCount || {})
    .find(([id, n]) => itemsUsed(run, action, id) < itemsDue(action, n, p) && !itemCount(run.items, id));
}

function useItem(id) {
  const i = state.run.items.indexOf(id);
  if (i < 0) return;
  state.run.items.splice(i, 1);
  refreshRunBuild();
}

// Health hit 0: an item that saves you from dying ("auto heal: full when dying") is used up and
// heals you to full instead. Returns true when it did (the run, or fight, goes on).
function preventDeath() {
  const run = state.run;
  const id = [...new Set(run.items)].find(x => ITEMS[x] && ITEMS[x].auto && ITEMS[x].auto.onDeath);
  if (!id) return false;
  if (typeof SIM_ACTIVE !== 'undefined' && SIM_ACTIVE) { run.items.splice(run.items.indexOf(id), 1); run.health = run.build.combat.maxHealth; return true; }
  useItem(id);
  run.health = run.build.combat.maxHealth;
  addLog(t('log.savedFromDeath', { item: ITEMS[id].name }), 'scene');
  toast(t('toast.savedFromDeath'), `<span class="name">${ITEMS[id].name}</span>`);
  return true;
}

// Items that trigger on their own (e.g. a potion at low health).
function checkAutoItems() {
  const run = state.run;
  const max = run.build.combat.maxHealth;
  for (const id of [...new Set(run.items)]) {
    const auto = ITEMS[id].auto;
    if (!auto || !auto.lowHealth) continue;
    if (run.health > 0 && run.health < max * auto.lowHealth) {
      useItem(id);
      const healed = Math.min(auto.heal, max - run.health);
      run.health += healed;
      addLog(t('log.itemUsed', { item: ITEMS[id].name, n: Math.round(healed) }), 'scene');
    }
  }
}
