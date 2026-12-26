'use strict';

/* Challenges: which modifiers a quest offers, picking levels and presets, applying them to a run
   (player numbers and enemies), and paying first-clear rewards. Content: data/challenges.js. */

const ROMAN_LEVEL = n => ROMAN[n] || String(n);

/* ---------- What a quest offers ---------- */

// Does a quest have fights / health-draining actions? Worked out from its acts (cached).
const questTraitCache = {};
function questTraits(qid) {
  if (!questTraitCache[qid]) {
    const actions = (QUESTS[qid].acts || []).flatMap(a => (ACTS[a] ? ACTS[a].scenes : [])).flatMap(sc => sc.actions);
    const combat = actions.some(a => a.type === 'combat');
    questTraitCache[qid] = { combat, danger: combat || actions.some(a => a.hpDrain) };
  }
  return questTraitCache[qid];
}

function modifierOffered(mid, qid) {
  const m = MODIFIERS[mid];
  const o = QUESTS[qid].modifiers || {};
  if ((o.deny || []).includes(mid)) return false;
  if (o.only && !o.only.includes(mid)) return false;     // only these
  if ((o.allow || []).includes(mid)) return true;          // offered even if the quest doesn't seem to need it
  if (m.quests && !m.quests.includes(qid)) return false;
  if (m.needs && !questTraits(qid)[m.needs]) return false;
  return true;
}

// A challenge reward can be one per quest: { rat_problem: 10, goblin_season: 30 } -> that quest's
// amount (Favor); anything else is a normal reward (js/rewards.js).
function chalReward(r, qid) {
  if (r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length && Object.keys(r).every(k => QUESTS[k])) return r[qid] || 0;
  return r;
}

// Modifiers / presets offered on a quest (none until challenges unlock, and only on quests you've cleared).
const challengesOn = qid => featureUnlocked('challenges') && questClears(qid) > 0;
const questModifiers = qid => (challengesOn(qid) ? Object.keys(MODIFIERS).filter(m => modifierOffered(m, qid)) : []);
const questSets = qid => (challengesOn(qid)
  ? Object.keys(CHALLENGE_SETS).filter(sid => {
    const s = CHALLENGE_SETS[sid];
    return (!s.quests || s.quests.includes(qid)) && Object.keys(s.require).every(m => MODIFIERS[m] && modifierOffered(m, qid));
  }) : []);

/* ---------- Picking ---------- */

// Picked for the next run of a quest: { modifierId: level } (level 1 = first entry of `levels`).
function selectedModifiers(qid, s = state) {
  const sel = ((s.challengeSel || {})[qid]) || {};
  return Object.fromEntries(Object.entries(sel).filter(([m, lvl]) => MODIFIERS[m] && lvl > 0));
}

function setModifiers(qid, changes) {
  if (state.mode === 'run') return;
  state.challengeSel = state.challengeSel || {};
  const sel = state.challengeSel[qid] = state.challengeSel[qid] || {};
  for (const [mid, level] of Object.entries(changes)) { if (level > 0) sel[mid] = level; else delete sel[mid]; }
  if (state.quest !== qid) pickQuest(qid);
  else state.run = newRun(state);   // refresh the preview numbers
  uiDirty = true;
}
const setModifier = (qid, mid, level) => setModifiers(qid, { [mid]: level });
// A preset sets exactly its levels (other modifiers are switched off).
// Clicking the preset you just picked (with its levels untouched since) turns every modifier off again.
function applySet(qid, sid) {
  const sel = selectedModifiers(qid);
  const req = CHALLENGE_SETS[sid].require;
  const exact = Object.keys(sel).length === Object.keys(req).length && Object.entries(req).every(([m, l]) => sel[m] === l);
  const changes = Object.fromEntries(Object.keys(sel).map(m => [m, 0]));
  state.presetPicked = state.presetPicked || {};
  if (exact && state.presetPicked[qid] === sid) {
    delete state.presetPicked[qid];
  } else {
    Object.assign(changes, req);
    state.presetPicked[qid] = sid;
  }
  setModifiers(qid, changes);
}

// Lit up on the quest card: its levels are met, and a preset that also needs a route (Juiced Up) only
// when it's the one you picked, so Overleveled Enemies doesn't light up its Juiced Up twin.
const setShown = (qid, sid, mods) => setMet(sid, mods) && (!CHALLENGE_SETS[sid].objective || (state.presetPicked || {})[qid] === sid);
const setMet = (sid, mods) => Object.entries(CHALLENGE_SETS[sid].require).every(([m, lvl]) => (mods[m] || 0) >= lvl);

/* ---------- Applying to a run ---------- */

// Called by js/build.js at the very end: player-side effects.
function applyModifiers(build, mods) {
  for (const [mid, lvl] of Object.entries(mods || {})) {
    const m = MODIFIERS[mid];
    if (m && m.apply && m.levels[lvl - 1]) m.apply(build, m.levels[lvl - 1].value);
  }
}

// The modifiers a build should use: the run's own while playing, otherwise what's picked.
const modifiersFor = s => (s.mode === 'run' && s.run && s.run.modifiers ? s.run.modifiers : selectedModifiers(s.quest, s));

// The enemy of a fight as it is in this run (a modified copy when a challenge changes enemies).
const foeCache = new WeakMap();
function foeOf(action) {
  const mods = (state.run && state.run.modifiers) || {};
  const changers = Object.entries(mods).filter(([mid, lvl]) => MODIFIERS[mid] && MODIFIERS[mid].applyEnemy && lvl > 0);
  const scale = state.run ? tripScale(action) : 1;   // stronger with every penalty trip (js/deadline.js)
  if (!changers.length && scale === 1) return action.enemy;
  let e = foeCache.get(action);
  if (!e || e.mods !== mods || e.scale !== scale) {
    const foe = structuredClone(action.enemy);
    for (const [mid, lvl] of changers) MODIFIERS[mid].applyEnemy(foe, MODIFIERS[mid].levels[lvl - 1].value);
    if (scale !== 1) { foe.health = Math.round(foe.health * scale); foe.damage = Math.round(foe.damage * scale * 10) / 10; }
    e = { mods, scale, foe };
    foeCache.set(action, e);
  }
  return e.foe;
}

/* ---------- Setup: quest + modifiers ---------- */

// What the next run would be: the quest and its picked modifiers, comparable with sameSetup.
const nextSetup = () => ({ quest: state.quest, mods: selectedModifiers(state.quest) });
function sameSetup(a, b) {
  if (!a || !b || a.quest !== b.quest) return false;
  const ka = Object.keys(a.mods || {}), kb = Object.keys(b.mods || {});
  return ka.length === kb.length && ka.every(k => a.mods[k] === (b.mods || {})[k]);
}

/* ---------- Labels ---------- */

// "Short on Stamina III (−50% max energy)"
function modifierLabel(mid, lvl) {
  const m = MODIFIERS[mid];
  return `${m.name} ${ROMAN_LEVEL(lvl)} (${m.describe(m.levels[lvl - 1].value)})`;
}
// "Short on Stamina II+, Glass Body I+"
const setRequirementText = sid => Object.entries(CHALLENGE_SETS[sid].require)
  .map(([m, lvl]) => `${MODIFIERS[m].name} ${ROMAN_LEVEL(lvl)}+`).join(t('list.sep'))
  + (CHALLENGE_SETS[sid].objective ? t('list.sep') + t('chal.needsObjective', { name: objectiveName(CHALLENGE_SETS[sid].objective) }) : '');
const objectiveName = id => { for (const q of Object.values(QUESTS)) for (const o of q.objectives || []) if (o.id === id) return o.name; return id; };

/* ---------- Clearing ---------- */

const challengeCleared = (qid, mid) => (((state.challengeClears || {})[qid]) || {})[mid] || 0;
const setCleared = (qid, sid) => !!(((state.setClears || {})[qid]) || {})[sid];

// On a quest clear: pay every newly cleared level and preset. Returns [{ kind, id, level, reward }].
function clearChallenges(run) {
  const qid = state.quest;
  const mods = run.modifiers || {};
  const paid = [];
  state.challengeClears = state.challengeClears || {};
  const done = state.challengeClears[qid] = state.challengeClears[qid] || {};
  for (const [mid, lvl] of Object.entries(mods)) {
    const m = MODIFIERS[mid];
    if (!m) continue;
    for (let l = (done[mid] || 0) + 1; l <= lvl; l++) {
      const reward = chalReward(m.levels[l - 1].reward, qid);
      grantReward(reward);
      paid.push({ kind: 'level', id: mid, level: l, reward });
      addLog(t('log.challengeClear', { name: `${m.name} ${ROMAN_LEVEL(l)}` }) + (rewardText(reward) ? ' ' + rewardText(reward) : ''), 'skill-log', 'system');
    }
    done[mid] = Math.max(done[mid] || 0, lvl);
  }
  state.setClears = state.setClears || {};
  const sets = state.setClears[qid] = state.setClears[qid] || {};
  for (const sid of questSets(qid)) {
    if (sets[sid] || !setMet(sid, mods)) continue;
    const need = CHALLENGE_SETS[sid].objective;   // e.g. clear through the side route: its objective done this run
    if (need && !(run.objectivesMet || []).includes(need)) continue;
    sets[sid] = true;
    const reward = chalReward(CHALLENGE_SETS[sid].reward, qid);
    grantReward(reward);
    paid.push({ kind: 'set', id: sid, reward });
    addLog(t('log.setClear', { name: CHALLENGE_SETS[sid].name }) + (rewardText(reward) ? ' ' + rewardText(reward) : ''), 'skill-log', 'system');
  }
  // Picked presets this clear didn't meet (e.g. Juiced Up cleared the main way): shown in the quest-cleared window.
  paid.failed = (run.presets || []).filter(sid => CHALLENGE_SETS[sid] && !(setMet(sid, mods)
    && (!CHALLENGE_SETS[sid].objective || (run.objectivesMet || []).includes(CHALLENGE_SETS[sid].objective))));
  return paid;
}
