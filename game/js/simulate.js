'use strict';

/* Fight predictions: run the REAL combat code on a copy of the run, many times, much faster
   than real time. Fights with no random effects give the same result every time (exact);
   fights with chances (e.g. Parry) give a win chance and ranges.
   While simulating, side effects (log, pop-ups, rewards, ending the run) are switched off. */

let SIM_ACTIVE = false;     // true while a simulation runs (checked by addLog, toast, win/loseCombat)
let simOutcome = null;      // 'win' | 'lose', set by winCombat/loseCombat during a simulation

const SIM_RUNS = 50;        // fights simulated per prediction
const SIM_STEP = 0.1;       // seconds per simulation step
const SIM_MAX_TIME = 300;   // stop a simulated fight after this many seconds
const SIM_CACHE_MS = 3000;  // a prediction is redone in the background this often (real time)
const SIM_DRIFT = 0.05;     // ...and as soon as health, mana or energy moved this much (share of max) since it started

const simCache = {};        // fight id -> { at, result }

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

// Simulate one fight from the current state; returns { won, time, health, mana, reason }.
function simulateOnce(realState, fightId) {
  state = { ...realState, run: structuredClone(realState.run) };
  const run = state.run;
  run.active = fightId;
  const action = findAction(fightId) || actionById(fightId);
  simOutcome = null;
  let time = 0;
  let reason = null;
  while (!simOutcome && time < SIM_MAX_TIME) {
    run.energy -= (action.drain ?? 1) * SIM_STEP;
    applyRegen(action, SIM_STEP);
    updateCombat(action, SIM_STEP);
    time += SIM_STEP;
    if (!simOutcome && run.energy <= 0) { simOutcome = 'lose'; reason = 'energy'; }
  }
  if (!simOutcome) { simOutcome = 'lose'; reason = 'timeout'; }
  if (simOutcome === 'lose' && !reason) reason = 'health';
  return { won: simOutcome === 'win', time, health: Math.max(0, run.health), mana: run.mana, reason };
}

// Runs `n` simulations from `from` (a game state) into `results`, without touching the real game.
function runSims(from, fightId, n, results) {
  const realState = state;
  const keepUi = uiDirty, keepLog = logDirty;
  SIM_ACTIVE = true;
  try {
    for (let i = 0; i < n; i++) results.push(simulateOnce(from, fightId));
  } finally {
    state = realState;
    SIM_ACTIVE = false;
    simOutcome = null;
    uiDirty = keepUi;
    logDirty = keepLog;
  }
}

function summarizeSims(results) {
  const runs = results.length;
  const wins = results.filter(r => r.won);
  const times = wins.map(r => r.time).sort((a, b) => a - b);
  const hp = wins.map(r => r.health).sort((a, b) => a - b);
  const losses = { health: 0, energy: 0, timeout: 0 };
  for (const r of results) if (!r.won) losses[r.reason]++;
  return {
    runs,
    winChance: wins.length / runs,
    time: { lo: percentile(times, 0.1), mid: percentile(times, 0.5), hi: percentile(times, 0.9) },
    health: { lo: percentile(hp, 0.1), mid: percentile(hp, 0.5), hi: percentile(hp, 0.9) },
    mana: wins.length ? wins.reduce((s, r) => s + r.mana, 0) / wins.length : 0,
    losses,
    exact: new Set(results.map(r => `${r.won}|${r.time.toFixed(1)}|${Math.round(r.health)}`)).size === 1,
  };
}

// Many simulations at once, summarised. Uses the real game state but never changes it.
function simulateFight(fightId, runs = SIM_RUNS) {
  const results = [];
  runSims(state, fightId, runs, results);
  return summarizeSims(results);
}

// Cached prediction. A full one (SIM_RUNS fights) takes ~0.1s or more, which made the bars stutter,
// so it is worked out in the background a few fights per frame (stepSimJobs, from the game loop)
// from a snapshot of the moment it started; meanwhile the last result is shown. It's redone every
// SIM_CACHE_MS, right away when the fight stops (paused with Space, or you switched to
// something else), and, for a fight you're not in, as soon as your health, mana or energy moved
// by SIM_DRIFT since the last one started (resting before a fight updates it as you heal).
// While nothing is running the state holds still, so predictions get more time per frame.
// The very first time a fight is seen there's nothing to show yet, so a quick rough one is done at once.
const SIM_FIRST_RUNS = 20;
const SIM_SLICE_MS = 2;          // per frame for background predictions while something is running
const SIM_SLICE_IDLE_MS = 10;    // per frame while nothing is running (paused / between actions)
const simJobs = {};              // fight id -> { from, results, live }
// Where health, mana and energy were when a prediction started (shares of their max).
function simBasis() {
  const run = state.run, c = run.build.combat;
  return { hp: run.health / c.maxHealth, mp: c.maxMana ? run.mana / c.maxMana : 0, en: run.energy / run.build.maxEnergy };
}
const simDrift = (a, b) => (a && b ? Math.max(Math.abs(a.hp - b.hp), Math.abs(a.mp - b.mp), Math.abs(a.en - b.en)) : 1);
const startSimJob = id => { simJobs[id] = { from: { ...state, run: structuredClone(state.run) }, results: [], live: state.run.active === id, basis: simBasis() }; };
function fightPrediction(fightId) {
  const hit = simCache[fightId];
  const live = state.mode === 'run' && state.run.active === fightId;
  if (!hit) {
    const result = simulateFight(fightId, SIM_FIRST_RUNS);
    simCache[fightId] = { at: Date.now(), result, live, basis: simBasis() };
    startSimJob(fightId);   // the full one follows
    return result;
  }
  const job = simJobs[fightId];
  if (!live && (job ? job.live : hit.live)) startSimJob(fightId);   // the fight just stopped: redo it now
  else if (!job && Date.now() - hit.at >= SIM_CACHE_MS) startSimJob(fightId);
  else if (!job && !live && simDrift(hit.basis, simBasis()) >= SIM_DRIFT) startSimJob(fightId);   // e.g. healed up by resting
  return hit.result;
}

function stepSimJobs() {
  const ids = Object.keys(simJobs);
  if (!ids.length) return;
  if (state.mode !== 'run') { for (const id of ids) delete simJobs[id]; return; }
  const budget = state.run.active ? SIM_SLICE_MS : SIM_SLICE_IDLE_MS;
  ids.sort((a, b) => simJobs[a].live - simJobs[b].live);   // stopped fights first
  const t0 = performance.now();
  for (const id of ids) {
    const job = simJobs[id];
    if (!findAction(id)) { delete simJobs[id]; continue; }   // not in this scene any more
    while (job.results.length < SIM_RUNS && performance.now() - t0 < budget) runSims(job.from, id, 1, job.results);
    if (job.results.length >= SIM_RUNS) {
      simCache[id] = { at: Date.now(), result: summarizeSims(job.results), live: job.live, basis: job.basis };
      delete simJobs[id];
    }
    if (performance.now() - t0 >= budget) break;
  }
}

function clearFightPredictions() {
  for (const id of Object.keys(simCache)) delete simCache[id];
  for (const id of Object.keys(simJobs)) delete simJobs[id];
}

const winClass = p => (p >= 0.95 ? 'good' : p >= 0.5 ? 'risky' : 'bad');

// Short text for the fight card: "87% win · ~21s"
function predictionShort(p) {
  if (p.winChance === 0) return t('pred.wouldLose');
  return t('pred.short', { v: pct(p.winChance), time: fmtSecs(p.time.mid) });
}

// Hover block with the full prediction.
function predictionBlock(p, a) {
  const range = (r, f) => (p.exact || Math.abs(r.hi - r.lo) < 0.5 ? f(r.mid) : `${f(r.lo)}–${f(r.hi)}`);
  let h = `<div class="tip-sub">${t('pred.title')} <span class="muted">(${p.exact ? t('pred.exact') : t('pred.simulated', { n: p.runs })})</span></div><div class="tip-sources">`;
  h += tipRow(t('pred.winChance'), `<span class="win-${winClass(p.winChance)}">${Math.round(p.winChance * 100)}%</span>`, 'base');
  if (p.winChance > 0) {
    h += tipRow(t('pred.timeToWin'), range(p.time, v => fmtSecs(v)), 'base');
    h += tipRow(t('pred.healthLeft'), range(p.health, v => Math.round(v)), 'base');
    h += tipRow(t('pred.manaLeft'), Math.round(p.mana), 'base');
  }
  h += '</div>';
  if (p.winChance < 1) {
    const why = [];
    if (p.losses.health) why.push(t('pred.lossHealth', { n: p.losses.health }));
    if (p.losses.energy) why.push(t('pred.lossEnergy', { n: p.losses.energy }));
    if (p.losses.timeout) why.push(t('pred.lossTimeout', { n: p.losses.timeout }));
    h += tipLine(t('pred.lost', { n: p.runs - Math.round(p.winChance * p.runs), runs: p.runs, why: why.join(t('list.sep')) }));
  }
  h += tipLine(t('pred.note'));
  return h;
}
