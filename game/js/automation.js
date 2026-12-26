'use strict';

/* Automation: one saved plan per scene.
   While automation is on and nothing is being worked on, the game picks the first action in
   the scene's plan that is unlocked, not finished, and not yet repeated enough this run.
   Travel (exits) is only picked when it's on the quickest way to a scene with planned,
   unfinished work (see js/travel.js), so "Back to the hall" at the bottom of a room's plan runs
   once the room is done, and automation can't walk back and forth.

   Plan entry: { id, repeat }
     one-time actions:  repeat 1 = in the plan, 0 = skipped
     repeatable actions: repeat N = do it N times per run, 0 = skip, REPEAT_INFINITE = keep going
   Every action starts skipped, so the player sets the plan up. */

const REPEAT_INFINITE = -1;
const AUTO_RESTART_DELAY = 5000;   // ms before the next run starts by itself (if enabled)
let autoRestartAt = null;          // timestamp, or null when no auto-start is pending

// The scene's plan, kept in sync with its actions (new actions are added at the end).
function getPlan(scene) {
  const plans = state.plans || (state.plans = {});
  const all = actionsOf(scene);
  const ids = all.map(a => a.id);
  const plan = (plans[scene.id] || []).filter(e => ids.includes(e.id));
  for (const a of all) {
    if (!plan.some(e => e.id === a.id)) plan.push({ id: a.id, repeat: 0 });
  }
  plans[scene.id] = plan;
  return plan;
}

const planEntry = (scene, id) => getPlan(scene).find(e => e.id === id);

// Automation only handles actions completed in an earlier loop: the first loop has none, and an
// action you complete now can be automated from the next loop on. (Dev tools: SIM_AUTO_ANY.)
const autoKey = (scene, a) => (a.type === 'rest' ? scene.id + ':rest' : a.id);
function autoAllowed(a, scene = currentScene(), forNextLoop = false) {
  if (typeof SIM_AUTO_ANY !== 'undefined' && SIM_AUTO_ANY) return true;
  const known = !forNextLoop && state.run && state.run.autoKnown ? state.run.autoKnown : (state.actionsDone || {});
  return !!a && !!known[autoKey(scene, a)];
}
// Anything at all to automate this loop? (Otherwise the Auto button is hidden.)
function autoAnything() {
  if (typeof SIM_AUTO_ANY !== 'undefined' && SIM_AUTO_ANY) return true;
  return Object.keys((state.run && state.run.autoKnown) || state.actionsDone || {}).length > 0;
}

function planWants(action, entry, run) {
  if (!autoAllowed(action)) return false;
  if (entry.repeat === 0 || run.done[action.id] || !isVisible(action, run) || blockedReason(action)) return false;
  if (action.repeatable && entry.repeat !== REPEAT_INFINITE && (run.repeats[action.id] || 0) >= entry.repeat) return false;
  if (state.settings.autoSkipCraft && !craftCanFinish(action, run)) return false;   // setting: skip what it can't finish
  return true;
}

function pickNextAction() {
  const run = state.run;
  const scene = currentScene();
  const cache = {};
  for (const e of getPlan(scene)) {
    const a = actionsOf(scene).find(x => x.id === e.id);
    if (!planWants(a, e, run)) continue;
    if (a.travel && !travelWorthIt(a, cache)) continue;   // only on the quickest way to planned work (js/travel.js)
    if (a.type === 'combat' && wantsRestBefore(a)) { run.restBeforeFight = true; return 'rest'; }
    if (a.manaDrain && wantsManaFirst(a)) { run.restBeforeFight = true; return 'rest'; }
    return a.id;
  }
  return null;
}

// Setting "rest before a fight when health is below X": a fight that hasn't started yet, a usable rest
// spot in this scene and health under the threshold → rest first (it stops by itself when full).
function wantsRestBefore(fight) {
  const run = state.run;
  const below = state.settings.autoRest || 0;
  if (!below || run.combat[fight.id]) return false;
  const c = run.build.combat;
  const usesMana = (run.build.abilities || []).some(ab => SKILLS[ab.id] && SKILLS[ab.id].ability && SKILLS[ab.id].ability.mana);
  if (run.health >= c.maxHealth * below - 1e-9 && !(usesMana && run.mana < c.maxMana * below - 1e-9)) return false;
  const rest = actionsOf(currentScene()).find(x => x.type === 'rest');
  return !!rest && autoAllowed(rest) && isVisible(rest, run) && !blockedReason(rest);
}

// Same setting, for actions that drain mana: rest first if there isn't enough mana to finish it.
function wantsManaFirst(a) {
  const run = state.run;
  if (!state.settings.autoRest || run.progress[a.id]) return false;
  const c = run.build.combat;
  const needs = (a.manaDrain - c.manaRegen) * a.duration / actionSpeed(run.build, a);
  if (run.mana >= Math.min(needs, c.maxMana) - 1e-9) return false;
  const rest = actionsOf(currentScene()).find(x => x.type === 'rest');
  return !!rest && autoAllowed(rest) && isVisible(rest, run) && !blockedReason(rest);
}

// Every tick: if automation is on and you're idle, start the next planned action.
function autoStep() {
  const run = state.run;
  if (!state.settings.auto || run.active) return;
  const next = pickNextAction();
  if (next) {
    run.active = next;
    run.autoPicked = true;
  }
}

// A repeatable action succeeded: count it, and move on once the plan's count is reached.
// (Repeatables you start by hand keep repeating until you stop them, like before.)
function afterRepeat(action) {
  const run = state.run;
  if (run.gatherFor && backToCrafting(action)) return;
  if (action.type === 'rest' && run.restBeforeFight) { run.restBeforeFight = false; run.active = null; return; }   // the setting's rest doesn't use up the plan's
  if (afterFoodRepeat(action)) return;   // food break / top up (js/food.js)
  run.repeats[action.id] = (run.repeats[action.id] || 0) + 1;
  uiDirty = true;
  if (run.once === action.id && !run.autoPicked) { run.once = null; run.active = null; return; }   // right-clicked: just this once
  if (!run.autoPicked) return;   // started by hand: keeps repeating
  if (!state.settings.auto) { run.active = null; return; }   // automation switched off mid-repeat: finish this one, then stop
  const e = planEntry(currentScene(), action.id);
  if (e.repeat !== REPEAT_INFINITE && run.repeats[action.id] >= e.repeat) run.active = null;
}

/* Crafting with resources ("3× item scrap"). When it needs one and you have none, it fetches more
   with the scene's gathering action if that one can be automated (even if the plan skips it):
   gather until there's enough to finish (or you can't carry more), then go back.
   run.gatherFor = the crafting action being gathered for. */
function outOfMaterials(action) {
  const run = state.run;
  const missing = itemsMissingNow(action, run);
  const g = missing && gathererFor(missing[0], run);
  if (g && !blockedReason(g)) {
    run.gatherFor = action.id;
    run.active = g.id;
    run.once = null;
    addLog(t('log.gathering', { action: action.name, item: ITEMS[missing[0]].name.toLowerCase(), gather: g.name }), 'scene');
  } else {
    run.active = null;
    run.gatherFor = null;
    addLog((run.progress[action.id] ? t('log.needsMore', { action: action.name, list: describeNeeded(action) }) : cantStartText(action)), 'fail');
    if (run.autoPicked && state.settings.auto && !state.settings.autoSkipCraft) {   // automation can't go on: pause it
      state.settings.auto = false;
      run.paused = null;
      addLog(t('log.autoPaused'), 'scene');
    }
  }
  uiDirty = true;
}

// After each gather: enough to finish now, or can't carry more → back to the crafting action.
function backToCrafting(gather) {
  const run = state.run;
  const craft = findAction(run.gatherFor);
  if (!craft || run.done[craft.id]) { run.gatherFor = null; return false; }
  run.repeats[gather.id] = (run.repeats[gather.id] || 0) + 1;
  uiDirty = true;
  const enough = Object.entries(craft.requiresItemCount || {}).every(([id, n]) => itemsUsed(run, craft, id) + itemCount(run.items, id) >= n);
  const full = (gather.items || []).some(r => ITEMS[r.item] && itemMax(r.item, run) && itemCount(run.items, r.item) >= itemMax(r.item, run));
  if (enough || full) { run.active = craft.id; run.gatherFor = null; }
  return true;
}

// "Can't start Fix the gate mechanism: missing scrap"
const cantStartText = a => t('log.cantStart', { action: a.name,
  list: Object.keys(a.requiresItemCount || {}).filter(id => !itemCount(state.run.items, id)).map(id => (ITEMS[id] ? ITEMS[id].name : id).toLowerCase()).join(t('list.sep')) });

// Clicking a crafting action with none of what it needs next and nothing to fetch it with.
function cantStartCraft(action) {
  const missing = itemsMissingNow(action, state.run);
  if (!missing || gathererFor(missing[0])) return false;
  const text = cantStartText(action);
  addLog(text, 'fail');
  toast(text, '', true);
  return true;
}

const HOLD_AT = 0.99;

// Where a right-clicked one-time action stops (in progress seconds), or Infinity if it doesn't.
function holdsAtPct(action) {
  return !!action && !action.repeatable && action.type !== 'combat' && action.type !== 'rest';
}
function holdingAt(action) {
  const run = state.run;
  return run.once === action.id && !run.autoPicked && holdsAtPct(action) ? action.duration * HOLD_AT : Infinity;
}

// Clicking an action card: work on it now. Clicking the active one stops it and pauses automation.
// Right-click (once = true): do it a single time, then stop.
// One-time actions (not repeatable, not fights or rests) instead stop at HOLD_AT (99%), ready to finish later.
// Right-clicking the active action: stop after the current repeat.
// Any click that does something takes over from automation: it's switched off (Space or Auto turns it back on).
function onActionClick(id, once = false) {
  if (state.mode !== 'run') return;
  const run = state.run;
  endFoodDetour();   // a food break or top up ends when you take over (js/food.js)
  if (once) {
    if (run.active !== id) {
      const action = findAction(id);
      if (!action || blockedReason(action) || cantStartCraft(action)) return;
      run.active = id;
      run.gatherFor = null;
      run.restBeforeFight = false;
    }
    run.once = id;
    run.autoPicked = false;   // it's yours now: stop after this one even if automation picked it
    pauseAutoByHand();
    uiDirty = true;
    return;
  }
  if (run.active === id) {
    run.once = null;
    run.active = null;
    run.gatherFor = null;
  } else {
    const action = findAction(id);
    if (!action || blockedReason(action) || cantStartCraft(action)) return;
    run.gatherFor = null;
    run.once = null;
    run.active = id;
    run.autoPicked = false;
    run.restBeforeFight = false;
  }
  pauseAutoByHand();
  uiDirty = true;
}

function pauseAutoByHand() {
  if (!state.settings.auto || !autoAnything()) return;   // nothing to automate yet (first loop): nothing to pause
  state.settings.auto = false;
  state.run.paused = null;   // Space now resumes from here, not from before the click
  addLog(t('log.autoPaused'), 'scene');
}

// Space. Something running (an action or automation): stop it all and remember what it was.
// Nothing running: pick the remembered action back up and turn automation back on if it was on;
// with nothing remembered, just turn automation on.
function togglePause() {
  const run = state.run;
  if (run.active || state.settings.auto) {
    const under = endFoodDetour();   // paused mid food break / top up: resume what was underneath
    if (under) { run.active = under.active; run.autoPicked = under.autoPicked; run.once = under.once; run.gatherFor = under.gatherFor; }
    run.paused = { id: run.active, auto: !!state.settings.auto, autoPicked: run.autoPicked, once: run.once, restBeforeFight: run.restBeforeFight, gatherFor: run.gatherFor };
    run.gatherFor = null;
    run.active = null;
    state.settings.auto = false;
    addLog(t('log.paused'), 'scene');
  } else {
    const p = run.paused;
    run.paused = null;
    if (!p) { if (autoAnything()) toggleAuto(); return; }
    const action = p.id && !run.done[p.id] && findAction(p.id);
    if (action && !blockedReason(action)) {
      run.active = p.id;
      run.autoPicked = p.autoPicked;
      run.once = p.once;
      run.restBeforeFight = p.restBeforeFight;
      run.gatherFor = p.gatherFor || null;
    }
    state.settings.auto = p.auto;
    addLog(t('log.resumed'), 'scene');
  }
  uiDirty = true;
}

function toggleAuto() {
  state.settings.auto = !state.settings.auto;
  addLog(t(state.settings.auto ? 'log.autoOn' : 'log.autoPaused'), 'scene');
  uiDirty = true;
}

// Move an action up/down the plan, past any actions you can't see yet.
// Seen-action key: rest spots share the id "rest", so theirs includes the scene.
const seenKey = (scene, a) => (a.type === 'rest' ? scene.id + ':rest' : a.id);
const actionSeen = (scene, a) => !!(state.actionsSeen || {})[seenKey(scene, a)];

// Move an action up / down the plan, skipping over the ones not shown (in the action list:
// not listed this run; in the Automation tab: not seen yet).
function movePlan(id, dir, scene = currentScene(), shownFn = null) {
  const plan = getPlan(scene);
  const shown = e => { const a = actionsOf(scene).find(x => x.id === e.id); return shownFn ? shownFn(a) : isListed(a, state.run); };
  const i = plan.findIndex(e => e.id === id);
  let j = i + dir;
  while (j >= 0 && j < plan.length && !shown(plan[j])) j += dir;
  if (j < 0 || j >= plan.length) return;
  [plan[i], plan[j]] = [plan[j], plan[i]];
  uiDirty = true;
}

// Drag and drop: put `id` right before / after `targetId` in the scene's plan.
function movePlanTo(id, targetId, after, scene = currentScene()) {
  const plan = getPlan(scene);
  const from = plan.findIndex(e => e.id === id);
  if (from < 0 || id === targetId) return;
  const [entry] = plan.splice(from, 1);
  const to = plan.findIndex(e => e.id === targetId);
  plan.splice(to < 0 ? plan.length : to + (after ? 1 : 0), 0, entry);
  uiDirty = true;
}

// One-time actions: toggle in/out of the plan. Repeatables: change the count (or ∞).
function setRepeat(id, value, scene = currentScene()) {
  const e = planEntry(scene, id);
  e.repeat = value === REPEAT_INFINITE ? REPEAT_INFINITE : clamp(value, 0, 99);
  uiDirty = true;
}

/* ---------- Auto-start of the next run ---------- */

function scheduleAutoRestart() {
  autoRestartAt = state.settings.autoRestart ? Date.now() + AUTO_RESTART_DELAY : null;
}

function cancelAutoRestart() {
  autoRestartAt = null;
}

// Turns auto-start on/off (end screen and quest completion window share this setting).
function setAutoRestart(on) {
  state.settings.autoRestart = on;
  if (state.mode === 'prep') { if (on) scheduleAutoRestart(); else cancelAutoRestart(); }
  $('#auto-restart').checked = on;
  $('#qc-auto-restart').checked = on;
}

let lastTickAt = Date.now();

// Called every tick between runs.
function updateAutoRestart() {
  const btn = $('#start-run');
  const qcBtn = $('#qc-restart');
  const now = Date.now();
  // The countdown waits while a dialogue is open.
  if (autoRestartAt && dialogueOpen()) autoRestartAt += now - lastTickAt;
  lastTickAt = now;
  if (!autoRestartAt) {
    btn.textContent = t('end.begin', { quest: currentQuest().name });
    qcBtn.textContent = t('qc.restart');
    return;
  }
  const left = Math.ceil((autoRestartAt - now) / 1000);
  if (left <= 0) {
    autoRestartAt = null;
    startRun();
    return;
  }
  btn.textContent = t('end.beginIn', { quest: currentQuest().name, n: left });
  qcBtn.textContent = t('qc.restartIn', { n: left });
}
