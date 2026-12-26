'use strict';

/* Progression: unlock conditions, features (data/progression.js) and side objectives
   (objectives in content/quests.txt). checkProgress() is called whenever something that could unlock
   something happens (quest cleared, objective done, game loaded). */

/* ---------- Conditions ---------- */

const objectiveDone = id => !!(state.objectivesDone || {})[id];
const objectivesDoneCount = () => Object.keys(state.objectivesDone || {}).length;
// Favor earned in total, spent or not. Older saves didn't count it, so it's at least what you have
// plus what your blessings cost.
function favorEarned() {
  let spent = 0;
  for (const [id, lvl] of Object.entries(state.perks || {})) for (let i = 0; i < lvl; i++) spent += ((PERKS[id] || {}).cost || [])[i] || 0;
  return Math.max(state.currencyEarned || 0, (state.currency || 0) + spent);
}

function condMet(u) {
  if (!u) return true;
  if (u.quests && !u.quests.every(q => questClears(q) > 0)) return false;
  if (u.questsCleared != null) {
    const pool = u.from || QUEST_ORDER;
    if (pool.filter(q => questClears(q) > 0).length < u.questsCleared) return false;
  }
  if (u.objectives && !u.objectives.every(objectiveDone)) return false;
  if (u.objectivesDone != null && objectivesDoneCount() < u.objectivesDone) return false;
  if (u.feature && !featureUnlocked(u.feature)) return false;
  if (u.favor != null && favorEarned() < u.favor) return false;
  return true;
}

// "Clear Escape the Prison first." / "Clear 2 of: A, B, C." ...
function unlockText(u) {
  const qn = q => (QUESTS[q] ? QUESTS[q].name : q);
  const parts = [];
  if (u.quests) parts.push(t('unlock.quests', { list: u.quests.map(qn).join(t('list.and')) }));
  if (u.questsCleared != null) {
    parts.push(u.from ? t('unlock.questsFrom', { n: u.questsCleared, list: u.from.map(qn).join(t('list.sep')) })
      : t('unlock.questsCount', { n: u.questsCleared }));
  }
  if (u.objectives) parts.push(t('unlock.objectives', { list: u.objectives.map(id => (findObjective(id) || {}).name || id).join(t('list.and')) }));
  if (u.objectivesDone != null) parts.push(t('unlock.objectivesCount', { n: u.objectivesDone }));
  if (u.feature) parts.push(t('unlock.feature', { name: FEATURES[u.feature] ? FEATURES[u.feature].name : u.feature }));
  if (u.favor != null) parts.push(t('unlock.favor', { n: u.favor, have: Math.min(u.favor, favorEarned()), icon: CURRENCY.icon }));
  return parts.join(' ');
}

/* ---------- Features ---------- */

// Unlocked, and its dialogue (if it has one) has been seen. The simulator skips dialogues.
const featureUnlocked = id => !!(state.features || {})[id]
  && (!FEATURES[id] || !FEATURES[id].dialogue || (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) || dialogueSeen(FEATURES[id].dialogue));

/* ---------- Side objectives ---------- */

function findObjective(id) {
  for (const qid of QUEST_ORDER) {
    const o = (QUESTS[qid].objectives || []).find(x => x.id === id);
    if (o) return { ...o, quest: qid };
  }
  return null;
}

// Objectives of a quest the player can see (none until the feature unlocks).
const questObjectives = qid => (featureUnlocked('objectives') ? QUESTS[qid].objectives || [] : []);

// Actions tied to an objective stay hidden until objectives are unlocked.
const objectiveActionVisible = a => !a.objective || featureUnlocked('objectives');

function objectiveConditionMet(o, run, cleared) {
  if (o.requiresClear && !cleared) return false;
  const c = o.condition || {};
  if (c.actions && !c.actions.every(id => run.done[id] || (run.repeats[id] || 0) > 0)) return false;
  if (c.maxTime != null && run.time > c.maxTime) return false;
  if (c.noRest && run.rested) return false;
  if (c.noRestAt && c.noRestAt.some(id => (run.restedAt || {})[id])) return false;
  if (c.notActions && c.notActions.some(id => run.done[id] || (run.repeats[id] || 0) > 0)) return false;
  return true;
}

// Why this run can no longer complete the objective, or null: over the time limit, rested where
// it says not to, or did an action it says to do without. (Not "must clear": that can still happen.)
function objectiveFailReason(o, run) {
  const c = o.condition || {};
  const name = id => (actionById(id) || { name: id }).name;
  if (c.maxTime != null && run.time > c.maxTime) return t('obj.fail.time', { time: `${Math.floor(c.maxTime / 60)}:${String(Math.round(c.maxTime % 60)).padStart(2, '0')}` });
  if (c.noRest && run.rested) return t('obj.fail.rest');
  if (c.noRestAt) { const sc = c.noRestAt.find(id => (run.restedAt || {})[id]); if (sc) return t('obj.fail.restAt', { scene: (SCENES.find(x => x.id === sc) || ALL_SCENES.find(x => x.id === sc) || { name: sc }).name }); }
  if (c.notActions) { const a = c.notActions.find(id => run.done[id] || (run.repeats[id] || 0) > 0); if (a) return t('obj.fail.action', { action: name(a) }); }
  return null;
}

// Every tick: an objective (not completed yet) that this run just failed turns red and says why, once.
function checkObjectiveFailures() {
  const run = state.run;
  for (const o of questObjectives(state.quest)) {
    if (objectiveDone(o.id) || (run.objFailed || {})[o.id]) continue;
    const why = objectiveFailReason(o, run);
    if (!why) continue;
    (run.objFailed = run.objFailed || {})[o.id] = why;
    addLog(t('log.objectiveFailed', { name: o.name, why }), 'fail', 'system');
    uiDirty = true;
  }
}

// Called after an action succeeds and when a quest is cleared.
function checkObjectives(cleared = false) {
  const run = state.run;
  for (const o of questObjectives(state.quest)) {
    // Met in this run (also when it was done before): presets like Juiced Up check this.
    if ((run.objectivesMet || []).includes(o.id) || !objectiveConditionMet(o, run, cleared)) continue;
    (run.objectivesMet = run.objectivesMet || []).push(o.id);
    if (objectiveDone(o.id)) continue;
    state.objectivesDone = state.objectivesDone || {};
    state.objectivesDone[o.id] = true;
    run.objectivesDone = run.objectivesDone || [];
    run.objectivesDone.push(o.id);
    const rt = rewardText(o.reward);
    grantReward(o.reward);
    addLog(t('log.objectiveDone', { name: o.name }) + (rt ? ' ' + rt : ''), 'skill-log', 'system');
    toast(t('toast.objective'), `<span class="name">${o.name}</span>${rt ? ' ' + rt : ''}`);
    uiDirty = true;
  }
  checkProgress();
}

/* ---------- Checking everything ---------- */

function checkProgress() {
  state.features = state.features || {};
  for (const [id, f] of Object.entries(FEATURES)) {
    if (state.features[id] || !condMet(f.unlock)) continue;
    state.features[id] = true;
    addLog(t('log.featureUnlocked', { name: f.name }), 'skill-log', 'system');
    if (f.dialogue) queueDialogue(f.dialogue);
    uiDirty = true;
  }
  checkDialogueTriggers();
}
