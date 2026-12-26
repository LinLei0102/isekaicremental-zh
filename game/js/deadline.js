'use strict';

/* Deadlines and auras.

   Deadline (act: "deadline: 2m | deadline to: penalty_zone | deadline met by: a, b, c"):
   while you're in that act and the "met by" actions aren't all done this loop, loop time counts
   down (only while an action runs, like all loop time). When a window runs out you're pulled into
   the penalty scene, mid-action. The clock stops there. Clearing the penalty scene (it's marked
   "returns") sends you back to the scene and action you were pulled out of, with its progress kept,
   and a fresh window starts. Every trip replays the penalty scene from the start, and fights marked
   "stronger per trip: 30%" get 30% more health and damage per earlier trip this loop.
   An action marked "ends deadline" ("midnight") stops the deadline for the rest of the loop.
   "deadline starts: action" holds the clock (and the System window) until that action is done.

   Auras: a scene's "aura:" works on every action there (extra energy / health / mana drain, and
   bonuses like +2 regen while you're in it). An action's "aura:" (e.g. a party member who joined)
   is a bonus for the rest of the loop once it's done. */

/* ---------- Deadline ---------- */

const actDeadline = (sc = currentScene()) => (ACTS[sc.act] || {}).deadline || null;
const deadlineMet = d => d.metBy.every(id => !!state.run.done[id]);
const deadlineStarted = d => !d.startsAfter || !!state.run.done[d.startsAfter];   // "deadline starts: action"


// The deadline that applies right now, or null (none in this act, stopped by midnight, or met).
function activeDeadline() {
  const d = actDeadline();
  if (!d || state.run.deadlineStopped || deadlineMet(d) || !deadlineStarted(d)) return null;
  return d;
}
const inPenaltyScene = () => { const d = actDeadline(); return !!d && currentScene().id === d.to; };

// Seconds left in the current window.
const deadlineLeft = d => (state.run.deadlineLeft == null ? d.window : state.run.deadlineLeft);

// Called every tick an action runs. Returns true when it sent you to the penalty scene.
function tickDeadline(action, dt) {
  const d = activeDeadline();
  if (!d || inPenaltyScene()) return false;
  const run = state.run;
  run.deadlineLeft = deadlineLeft(d) - dt;
  if (run.deadlineLeft > 0) return false;
  sendToPenalty(d, action);
  return true;
}

function sendToPenalty(d, action) {
  const run = state.run;
  const to = SCENES.find(sc => sc.id === d.to);
  if (!to) return;
  run.penaltyTrips = (run.penaltyTrips || 0) + 1;
  run.penaltyFrom = { scene: currentScene().id, action: action ? action.id : null, autoPicked: !!run.autoPicked };
  run.deadlineLeft = d.window;   // a fresh window once you're back
  // Every trip plays the penalty scene from the start.
  for (const a of actionsOf(to)) {
    delete run.done[a.id]; delete run.progress[a.id]; delete run.combat[a.id]; delete run.repeats[a.id];
    if (run.uses) delete run.uses[a.id];
    if (run.fails) delete run.fails[a.id];
  }
  delete run.scenesDone[to.id];
  run.gatherFor = null;
  run.once = null;
  addLog(t('log.penalty', { n: run.penaltyTrips }), 'fail', 'system');
  toast(t('toast.penalty'), t('toast.penaltyBody', { n: run.penaltyTrips }));
  moveTo(d.to);
  run.active = null;
  clearFightPredictions();   // its fights are stronger now (js/simulate.js)
}

// The penalty scene was cleared: back to where you were, working on what you were doing.
function returnFromPenalty() {
  const run = state.run;
  const from = run.penaltyFrom;
  run.penaltyFrom = null;
  run.active = null;
  addLog(t('log.penaltyBack'), 'scene', 'system');
  if (!from) return;
  moveTo(from.scene);
  const a = from.action && findAction(from.action);
  if (a && !run.done[a.id] && !blockedReason(a)) {
    run.active = a.id;
    run.autoPicked = from.autoPicked;
  }
  uiDirty = true;
}

// "Midnight": the deadline stops for the rest of the loop.
function stopDeadline() {
  const run = state.run;
  if (run.deadlineStopped) return;
  const d = actDeadline();
  run.deadlineStopped = true;
  if (d && !deadlineMet(d)) addLog(t('log.deadlineStopped'), 'scene', 'system');
  uiDirty = true;
}

// Fights marked "stronger per trip": health and damage × this.
const tripScale = action => (action.perTrip ? 1 + action.perTrip * Math.max(0, (state.run.penaltyTrips || 1) - 1) : 1);

// What the System window says (null when there's no deadline in this act).
function deadlineView() {
  const d = actDeadline();
  if (!d || state.mode !== 'run' || !deadlineStarted(d)) return null;   // not shown before the clock starts
  const run = state.run;
  const items = d.metBy.map(id => ({ name: (actionById(id) || { name: id }).name, done: !!run.done[id] }));
  const trips = run.penaltyTrips || 0;
  const pen = SCENES.find(sc => sc.id === d.to);
  const scaled = pen ? actionsOf(pen).filter(a => a.type === 'combat' && a.perTrip) : [];
  const nextFoes = scaled.map(a => ({ name: a.enemy.name, mult: 1 + a.perTrip * trips }));
  return {
    items, trips, nextFoes,
    met: deadlineMet(d),
    stopped: !!run.deadlineStopped,
    inPenalty: currentScene().id === d.to,
    left: deadlineLeft(d),
  };
}

/* ---------- Auras ---------- */

// Extra drains of the scene you're in (applyRegen in js/run.js; energy too).
function applyAuraDrains(dt) {
  const au = currentScene().aura;
  if (!au) return;
  const run = state.run;
  if (au.drain) run.energy -= au.drain * dt;
  if (au.hpDrain) run.health -= au.hpDrain * dt;
  if (au.manaDrain) run.mana = Math.max(0, run.mana - au.manaDrain * dt);
}

// Bonuses from auras, as build sources (js/build.js): actions done this loop, and the scene you're in.
function auraSources(s) {
  const run = s.run;
  if (!run || !run.done || s.mode !== 'run') return [];
  const out = [];
  for (const sc of SCENES) for (const a of sc.actions) if (a.aura && run.done[a.id]) out.push({ def: a.aura, name: a.name, kind: 'aura', id: a.id });
  const sc = SCENES[Math.min(run.sceneIndex || 0, SCENES.length - 1)];
  if (sc && sc.aura && sc.aura.bonus) out.push({ def: sc.aura.bonus, name: sc.name, kind: 'aura', id: sc.id });
  return out;
}

// The auras on you right now, for the row under the scene text: party members (rest of the loop),
// then the scene's own. { name, kind: 'party' | 'scene', effects: [text, ...] }
function activeAuras() {
  if (state.mode !== 'run') return [];
  const run = state.run;
  const out = [];
  for (const sc of SCENES) for (const a of sc.actions) if (a.aura && run.done[a.id])
    out.push({ name: a.auraName || a.name, kind: 'party', effects: describeBasics(a.aura, []) });
  const sc = currentScene();
  const au = sc.aura;
  if (au) {
    const fx = [];
    if (au.drain) fx.push(t('aura.drain', { n: num(au.drain) }));
    if (au.hpDrain) fx.push(t('aura.hpDrain', { n: num(au.hpDrain) }));
    if (au.manaDrain) fx.push(t('aura.manaDrain', { n: num(au.manaDrain) }));
    if (au.bonus) fx.push(...describeBasics(au.bonus, []));
    out.push({ name: sc.name, kind: 'scene', effects: fx });
  }
  return out;
}

// Extra drain per second the scene adds to every action in it (action tooltips).
const sceneAuraDrain = (key = 'drain') => ((currentScene().aura || {})[key] || 0);
