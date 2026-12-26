'use strict';

/* Food: items with "food" in the Items sheet (the energy they give back).
   - Every food shares one carry limit: FOOD_MAX of each (data/config.js), plus "+N food" bonuses
     from skills, items and blessings (build.foodMax).
   - Eaten by itself as soon as none of it would be wasted (+20 food at 280/300 energy), biggest first.
   - Auto (on a repeatable action that gives food, once it can be automated): keep at least one of
     that food on you. When you have none, whatever you're doing pauses while it runs once, then
     carries on (run.foodBreak). Rests are interrupted too. During a fight food actions are blocked,
     like resting, unless the fight has "allow rest".
   - Top up (on an action that ends the scene, in a scene with food actions you can automate):
     the action stops at 99%, every such food action runs until you can't carry more, then it
     finishes (run.topUp). Once per action per loop (run.toppedUp).
   state.foodAuto / state.topUp: action id -> true (kept between loops). */

const isFood = id => !!(ITEMS[id] && ITEMS[id].food);
// Energy a food gives back with "+N% food energy" bonuses.
const foodEnergy = (n, run = state.run) => n * ((run && run.build && run.build.foodMult) || 1);
// The most of an item you can carry (0: no limit).
const itemMax = (id, run = state.run) => (isFood(id) ? run.build.foodMax : (ITEMS[id] && ITEMS[id].max) || 0);
const foodsOf = a => (a.items || []).map(r => r.item).filter(isFood);
const isFoodAction = a => !!a && a.repeatable && foodsOf(a).length > 0;
const foodAutoOn = a => !!(state.foodAuto || {})[a.id];
const topUpOn = a => !!(state.topUp || {})[a.id];

// Food actions in this scene you can automate right now.
const sceneFoodActions = (run = state.run) => actionsOf(currentScene())
  .filter(g => isFoodAction(g) && !run.done[g.id] && autoAllowed(g) && isVisible(g, run));
// The ones that still have room for more.
const topUpActions = (run = state.run) => sceneFoodActions(run)
  .filter(g => !blockedReason(g) && foodsOf(g).some(id => itemCount(run.items, id) < itemMax(id, run)));
// Shows the Top up button: ends the scene and there's food here you can automate.
const canTopUp = a => typeof endsScene === 'function' && endsScene(a) && sceneFoodActions().length > 0;

function toggleFoodAuto(id) {
  const m = state.foodAuto = state.foodAuto || {};
  if (m[id]) delete m[id]; else m[id] = true;
  uiDirty = true;
  save();
}
function toggleTopUp(id) {
  const m = state.topUp = state.topUp || {};
  if (m[id]) delete m[id]; else m[id] = true;
  uiDirty = true;
  save();
}

// Every tick: eat what wouldn't be wasted, biggest first.
function eatFood(run = state.run) {
  let ate = false;
  for (;;) {
    const room = run.build.maxEnergy - run.energy;
    const pick = [...new Set(run.items)].filter(isFood).sort((x, y) => ITEMS[y].food - ITEMS[x].food)
      .find(id => foodEnergy(ITEMS[id].food, run) <= room + 1e-9);
    if (!pick) break;
    const gain = foodEnergy(ITEMS[pick].food, run);
    run.items.splice(run.items.indexOf(pick), 1);
    run.energy += gain;
    logRecent(t('log.ate', { item: ITEMS[pick].name, n: num(gain) }), 'scene');
    ate = true;
  }
  if (ate) refreshRunBuild();
}

// What's running now, to pick back up afterwards.
const runSnapshot = run => ({ active: run.active, autoPicked: run.autoPicked, once: run.once, gatherFor: run.gatherFor });
function resumeSnapshot(run, s) {
  const a = s.active && findAction(s.active);
  run.active = a && !run.done[a.id] && !blockedReason(a) ? s.active : null;
  run.autoPicked = s.autoPicked;
  run.once = s.once;
  run.gatherFor = s.gatherFor || null;
}

// Like addLog, but the same line among the last few adds "×2" to that one instead of a new line
// (food breaks come between "Item obtained" and "Ate" lines, so addLog wouldn't combine them).
function logRecent(text, cls) {
  const old = state.log.slice(0, 6).find(l => l.text === text && l.cls === cls);
  if (!old) { addLog(text, cls); return; }
  old.count = (old.count || 1) + 1;
  logDirty = true;
}

// Every tick: an Auto food action whose food you've run out of pauses what you're doing.
function foodWatch() {
  const run = state.run;
  if (!run.active || run.foodBreak || run.topUp) return;
  const cur = findAction(run.active);
  if (!cur) return;   // rests are interrupted too; fights only block it if they block resting (blockedReason)
  for (const g of sceneFoodActions(run)) {
    if (!foodAutoOn(g) || g.id === cur.id || blockedReason(g)) continue;
    const foods = foodsOf(g);
    if (foods.some(id => itemCount(run.items, id) > 0) || foodsOf(cur).some(id => foods.includes(id))) continue;
    run.foodBreak = { gather: g.id, prev: runSnapshot(run) };
    run.active = g.id;
    run.autoPicked = true;
    run.once = null;
    run.gatherFor = null;
    logRecent(t('log.foodBreak', { item: ITEMS[foods[0]].name.toLowerCase(), gather: g.name }), 'scene');
    uiDirty = true;
    return;
  }
}

// Where Top up stops an action (progress seconds), or Infinity.
function topUpAt(action) {
  const run = state.run;
  if (!topUpOn(action) || (run.toppedUp || {})[action.id] || !canTopUp(action) || !topUpActions(run).length) return Infinity;
  return action.duration * HOLD_AT;
}

function startTopUp(action) {
  const run = state.run;
  run.topUp = { action: action.id, prev: runSnapshot(run), left: 100 };   // left: a safety stop
  run.active = topUpActions(run)[0].id;
  run.autoPicked = true;
  run.once = null;
  run.gatherFor = null;
  addLog(t('log.topUp', { action: action.name }), 'scene');
  uiDirty = true;
}

// After each repeat of a food action: done with the food break / top up? (true: handled here)
function afterFoodRepeat(action) {
  const run = state.run;
  const count = () => { run.repeats[action.id] = (run.repeats[action.id] || 0) + 1; uiDirty = true; };
  if (run.foodBreak && run.foodBreak.gather === action.id) {
    count();
    const prev = run.foodBreak.prev;
    run.foodBreak = null;
    resumeSnapshot(run, prev);
    return true;
  }
  if (run.topUp && isFoodAction(action)) {
    count();
    const next = --run.topUp.left > 0 && topUpActions(run)[0];
    if (next) { run.active = next.id; return true; }
    const tu = run.topUp;
    run.topUp = null;
    (run.toppedUp = run.toppedUp || {})[tu.action] = true;
    resumeSnapshot(run, tu.prev);
    return true;
  }
  return false;
}

// Clicking something yourself (or pausing) ends a food break or top up. Returns what was really
// going on underneath (so pausing remembers that, not the food action).
function endFoodDetour() {
  const run = state.run;
  const d = run.foodBreak || run.topUp;
  run.foodBreak = null;
  run.topUp = null;
  return d ? d.prev : null;
}
