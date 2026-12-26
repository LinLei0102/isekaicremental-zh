'use strict';

/* A run: working on actions, success/failure, scenes, drops, ending and starting runs. */

const currentScene = () => SCENES[Math.min(state.run.sceneIndex, SCENES.length - 1)];
const findAction = id => actionsOf(currentScene()).find(a => a.id === id);

// A scene's actions plus its Rest action, if the scene has a rest spot. Cached so it stays the same object.
const restCache = {};
function actionsOf(scene) {
  if (!scene.rest) return scene.actions;
  if (!restCache[scene.id]) {
    const o = scene.rest;
    restCache[scene.id] = {
      id: 'rest', type: 'rest', repeatable: true, stats: {},
      name: o.name || t('rest.name'),
      desc: o.desc || t('rest.desc'),
      drain: REST_DRAIN, mult: o.mult || 1,
      ...(o.needs ? { requires: o.needs } : {}),   // the spot only appears once these actions are done
      boosts: o.boosts || [],   // [{ requires, mult, name?, desc? }] that switch on when an action is done
    };
  }
  return [...scene.actions, restCache[scene.id]];
}

// Health and mana per second while resting here.
function restRates(a) {
  const c = state.run.build.combat;
  const m = c.restMult * restView(a).mult;
  return { hp: (REST_HEAL * c.maxHealth + c.regen) * m, mp: (REST_HEAL * c.maxMana + c.manaRegen) * m, mult: m };
}

// The Rest action as it is right now: boosts whose required action is done apply
// (the last active boost's name/description is shown).
function restView(a) {
  const run = state.run;
  let { name, desc, mult } = a;
  for (const b of a.boosts) {
    if (!run.done[b.requires]) continue;
    mult *= b.mult;
    if (b.name) name = b.name;
    if (b.desc) desc = b.desc;
  }
  return { name, desc, mult };
}

// Has a fight in this scene been started (and not finished)? Then you can't Rest or gather food.
function fightInProgress() {
  const run = state.run;
  return currentScene().actions.some(a => a.type === 'combat' && !a.allowRest && run.combat[a.id] && !run.done[a.id]);
}

// "2/3 uses left · " in front of the time on actions with "max uses:" (empty for the rest).
function usesLeftText(a) {
  if (!a || !a.maxUses || state.mode !== 'run') return '';
  const left = Math.max(0, a.maxUses - ((state.run.uses || {})[a.id] || 0));
  return t('action.usesLeft', { n: left, max: a.maxUses }) + ' · ';
}

// Why an action can't be started right now, or null if it can.
const healthFull = run => run.health >= run.build.combat.maxHealth;
const manaFull = run => run.mana >= run.build.combat.maxMana;

function blockedReason(a) {
  const run = state.run;
  if (a.manaDrain && run.mana <= 0) return t('blocked.noMana');
  if ((a.travel || a.goto) && fightInProgress()) return t('blocked.travelFight');
  if (isFoodAction(a) && fightInProgress()) return t('blocked.foodFight');   // like resting: not mid-fight, unless the fight has "allow rest"

  // Gives an item you already carry as many of as you can (Items sheet: max). Only repeatables are
  // stopped: a one-time action is still done, and what doesn't fit is left behind (it may be needed
  // for something else, like the penalty zone's food before its fight).
  const full = a.repeatable && (a.items || []).find(r => ITEMS[r.item] && itemMax(r.item, run) && itemCount(run.items, r.item) >= itemMax(r.item, run));
  if (full) return t('blocked.itemFull', { item: ITEMS[full.item].name, n: itemMax(full.item, run) });
  if (a.maxUses && ((run.uses || {})[a.id] || 0) >= a.maxUses) return t('blocked.usedUp', { n: a.maxUses });
  if (a.type !== 'rest') return null;
  if (fightInProgress()) return t('blocked.restFight');
  if (healthFull(run) && manaFull(run)) return t('blocked.full');
  return null;
}

// Health and mana regen while time passes, in fights too. Resting replaces it with the rest rates.
function applyRegen(action, dt) {
  const run = state.run;
  const c = run.build.combat;
  const rest = action.type === 'rest' ? restRates(action) : null;
  applyAuraDrains(dt);   // the scene's aura (js/deadline.js)
  if (rest) { run.rested = true; (run.restedAt = run.restedAt || {})[currentScene().id] = true; }   // for objectives like "never rest" / "no rest at X"
  const hpRate = rest ? rest.hp : c.regen;
  if (action.hpDrain) run.health -= action.hpDrain * dt;
  run.health = Math.min(c.maxHealth, run.health + hpRate * dt);
  if (action.manaDrain) run.mana -= action.manaDrain * dt;
  run.mana = clamp(run.mana + (rest ? rest.mp : c.manaRegen) * dt, 0, c.maxMana);
}
// Unlocked? requires: actions done first. requiresCount: { actionId: n } repeatables done n times this run.
// 'hide when known': an action that teaches memories disappears once you know them all.
// 'appears after': hidden until you've reached a scene or started / completed / failed an action
// (in any loop: state.seenScenes, actionsStarted, actionsDone, actionsFailed).
const appearedYet = a => !a.appearsAfter || a.appearsAfter.some(c => !!({
  scene: state.seenScenes, start: state.actionsStarted, done: state.actionsDone, fail: state.actionsFailed }[c.kind] || {})[c.id]);
// An action that needs a not-yet-appeared action stays hidden too (it would give the other one away).
const memoryHidden = a => (!!a.hideWhenKnown && [].concat(a.learns || []).every(knows)) || !appearedYet(a)
  || (a.hiddenBy || []).some(knows)
  || (a.requires || []).some(req => [].concat(req).every(id => { const r = actionById(id); return r && !appearedYet(r); }));
// One entry of an action's needs is done: an id, or a list of ids where any one will do ("a or b";
// an option can also be a memory, "memory:camp_location").
const altDone = (run, id) => (id.startsWith('memory:') ? knows(id.slice(7)) : !!run.done[id]);
const reqDone = (run, req) => Array.isArray(req) ? req.some(id => altDone(run, id)) : !!run.done[req];
// One of the options in some action's "needs: a or b" whose other option is already done this run:
// nothing to gain from it any more (e.g. the orb shortcut right after measuring the stats the slow way).
const redundantAlt = (a, run) => !run.done[a.id] && SCENES.some(sc => actionsOf(sc).some(x => (x.requires || [])
  .some(req => Array.isArray(req) && req.includes(a.id) && req.some(id => id !== a.id && run.done[id]))));
const isVisible = (a, run) => !memoryHidden(a) && !redundantAlt(a, run) && objectiveActionVisible(a) && !trainingRetired(a) && (a.requiresKnowledge || []).every(knows)
  && (a.requiresItem || []).every(n => hasItemFor(run.items, n)) && (a.requires || []).every(r => reqDone(run, r))
  && Object.entries(a.requiresCount || {}).every(([id, n]) => (run.repeats[id] || 0) >= n)
;   // "3× item scrap" doesn't lock it: clicking it fetches the resources, or says what's missing (js/automation.js)

function updateRun(dt) {
  const run = state.run;
  if (!run.active) autoStep();
  foodWatch();   // out of a food set to Auto: get one first (js/food.js)
  checkObjectiveFailures();   // side objectives this run can no longer complete, right away (js/progression.js)
  const action = run.active && findAction(run.active);
  if (!action) return;

  // Run stats: time on this action is split between its stats by weight.
  run.time += dt;
  for (const [st, w] of Object.entries(action.stats)) run.statTime[st] = (run.statTime[st] || 0) + dt * w;
  trackActionTime(run, action, dt);

  if (blockedReason(action)) { run.active = null; return; }
  if (tickDeadline(action, dt)) return;   // missed the act's deadline: pulled into its penalty scene (js/deadline.js)
  noteAction('actionsStarted', action);

  run.energy -= (action.drain ?? 1) * dt;
  applyRegen(action, dt);
  eatFood(run);   // food is eaten as soon as none of it would be wasted (js/food.js)

  if (action.type === 'combat') {
    updateCombat(action, dt);
  } else if (action.type === 'rest') {
    // Resting goes on until health and mana are full (or you stop it, or energy runs out).
    if (healthFull(run) && manaFull(run)) {
      addLog(t('log.rested'));
      (state.actionsDone = state.actionsDone || {})[autoKey(currentScene(), action)] = true;   // rest spots are remembered per scene
      afterRepeat(action);
      run.active = null;
    }
  } else {
    // Right-clicked one-time action: fill it up to HOLD_AT and stop there, to finish later with a click.
    const hold = holdingAt(action);
    const topAt = topUpAt(action);   // Top up: stops at 99% to gather food first (js/food.js)
    const target = Math.min(hold, topAt, (run.progress[action.id] || 0) + dt * actionSpeed(run.build, action));
    const allowed = takeItemsUpTo(action, target);   // uses up "3× item scrap" as it goes (js/items.js)
    run.progress[action.id] = Math.min(target, allowed);
    if (allowed < target) { outOfMaterials(action); return; }   // fetch more, or stop (js/automation.js)
    if (run.progress[action.id] >= topAt) startTopUp(action);
    else if (run.progress[action.id] >= hold) {
      run.once = null;
      run.active = null;
      addLog(t('log.held', { action: action.name }));
      uiDirty = true;
    } else if (run.progress[action.id] >= action.duration) finishAction(action);
  }
  if (state.mode === 'run' && run.health <= 0 && !preventDeath()) {
    run.health = 0;
    noteAction('actionsFailed', action);
    endRun(t('end.collapse', { action: action.name }), { defeat: true });
  }
  if (state.mode === 'run' && run.energy <= 0) {
    run.energy = 0;
    noteAction('actionsFailed', action);
    // Running out of energy mid-fight is losing it: it counts as a loss and rolls the fail drops.
    if (action.type === 'combat') { recordFight(action, false); rollRewards(action.failRewards, false, action); }
    endRun(t('end.energy'), { died: true, fight: action.type === 'combat' ? action.id : null });
  }
}


let forceSuccess = false;   // dev panel (js/dev.js): the next finish always succeeds

// "2 more scrap, 1 more driftwood": what an action still needs you to gather.
const describeNeeded = a => itemsStillNeeded(a).map(x => t('action.moreItem', { n: x.n, item: (ITEMS[x.id] ? ITEMS[x.id].name : x.id).toLowerCase() })).join(t('list.sep'));

function finishAction(action) {
  const run = state.run;
  run.progress[action.id] = 0;
  if (run.itemsUsed) delete run.itemsUsed[action.id];   // its resources were spent along the way

  const chance = actionSuccess(run.build, action);
  const succeeded = forceSuccess || Math.random() < chance;
  noteLuck(chance, succeeded);   // luck owed from failed chance rolls (js/luck.js)
  if (succeeded) {
    if (!action.travel || action.successText) addLog(action.successText || t('log.succeed', { action: action.name }));   // travel logs the new scene instead
    if (action.persistent) finishPersistent(action);
    learnFrom(action);
    rollRewards(action.rewards, !!action.persistent, action);   // one-time actions always drop their skills
    trainAction(action);
    rollItems(action.items);
    applyRestores(action);
    rememberAction(action);
    if (action.maxUses) (run.uses = run.uses || {})[action.id] = (run.uses[action.id] || 0) + 1;
    if (action.endsDeadline) stopDeadline();   // js/deadline.js
    if (action.aura) refreshRunBuild();        // a party member joined: its aura counts from now on
    checkObjectives();
    if (action.travel) {
      run.active = null;
      finishTravel(action);              // js/travel.js
    } else if (!action.repeatable) {
      run.done[action.id] = true;
      run.active = null;
      uiDirty = true;
      if (action.split) reachMilestone('action:' + action.id);
      if (action.clearsQuest) clearQuestNow();
      else if (action.goto) { reachMilestone('done:' + currentScene().id); moveTo(action.goto); }   // a branch choice completes the scene (Records)
      else checkSceneComplete();
    } else {
      afterRepeat(action);
    }
  } else {
    addLog(action.failText || t('log.fail', { action: action.name }), 'fail');
    noteAction('actionsFailed', action);
    if (action.failBonus) {
      run.fails = run.fails || {};
      run.fails[action.id] = (run.fails[action.id] || 0) + 1;
      uiDirty = true;   // the card shows the new chance
    }
    rollRewards(action.failRewards, false, action);
  }
}

/* ---------- Loop knowledge and progress kept between loops ---------- */

const knows = id => !!(state.knowledge || {})[id];
const doneForGood = id => !!(state.permanentDone || {})[id];

function learnFrom(action) {
  const list = [].concat(action.learns || []);
  for (const id of list) {
    if (knows(id) || !KNOWLEDGE[id]) continue;
    const before = SCENES.flatMap(sc => actionsOf(sc)).filter(a => !memoryHidden(a));
    state.knowledge = state.knowledge || {};
    state.knowledge[id] = true;
    addLog(t('log.learned', { name: KNOWLEDGE[id].name }), 'skill-log', 'system');
    // Say which actions the memory makes unnecessary (they disappear from the list).
    const gone = before.filter(a => memoryHidden(a) && a.type !== 'rest').map(a => a.name);
    if (gone.length) addLog(t('log.obsolete', { list: gone.join(t('list.sep')) }), 'skill-log', 'system');
    toast(t('toast.memory'), `<span class="name">${KNOWLEDGE[id].name}</span>`
      + (gone.length ? `<div class="muted">${t('log.obsolete', { list: gone.join(t('list.sep')) })}</div>` : ''));
    uiDirty = true;
  }
}

function finishPersistent(action) {
  state.permanentDone = state.permanentDone || {};
  state.permanentDone[action.id] = true;
  if (state.persistentProgress) delete state.persistentProgress[action.id];
}

// At the end of a run, unfinished persistent actions keep what you did.
function savePersistentProgress(run) {
  state.persistentProgress = state.persistentProgress || {};
  for (const [id, p] of Object.entries(run.progress)) {
    const a = actionById(id);
    if (a && a.persistent && !doneForGood(id) && p > 0) state.persistentProgress[id] = p;
  }
}

// Actions completed in any run are remembered: in later runs they're shown (greyed out) before
// their requirements are met, so you know they exist.
function rememberAction(action) {
  state.actionsDone = state.actionsDone || {};
  state.actionsDone[action.id] = true;
}
const actionKnown = a => !!(state.actionsDone || {})[a.id];
// Started / failed in any run (for 'appears after'). A newly met condition can reveal actions.
function noteAction(key, action) {
  const m = state[key] = state[key] || {};
  if (m[action.id]) return;
  m[action.id] = true;
  uiDirty = true;
}
// Shown at all (maybe greyed out with what it still needs): everything except actions your character
// can't know about yet (they need a memory) or that an objective/training hides.
const isListed = (a, run) => isVisible(a, run)
  || (!memoryHidden(a) && !redundantAlt(a, run) && objectiveActionVisible(a) && !trainingRetired(a) && (a.requiresKnowledge || []).every(knows));

// What's still missing before an action appears: "Listen carefully", "Gather firewood (1/3)".
function missingRequirements(a, run) {
  const nameOf = id => (id.startsWith('memory:') ? t('action.reqMemory', { name: (KNOWLEDGE[id.slice(7)] || { name: id.slice(7) }).name })
    : (findAction(id) || actionById(id) || {}).name || id);
  // "a or b": only name the ones the character knows about (not hidden by a memory or 'appears after')
  const known = id => { const x = actionById(id); return !x || (!memoryHidden(x) && (x.requiresKnowledge || []).every(knows)); };
  const out = (a.requires || []).filter(r => !reqDone(run, r))
    .map(r => { const ids = [].concat(r); return (ids.filter(known).length ? ids.filter(known) : ids).map(nameOf).join(t('list.or')); });
  for (const n of a.requiresItem || []) if (!hasItemFor(run.items, n)) out.push(t('action.reqItem', { item: ITEMS[n] ? ITEMS[n].name : ITEM_PROVIDES[n] || n }));
  for (const [id, n] of Object.entries(a.requiresCount || {})) {
    const have = run.repeats[id] || 0;
    if (have < n) out.push(t('action.reqCount', { name: nameOf(id), have, n }));
  }
  return out;
}

// restore: { energy, health, mana } on success: a number, or 'full'.
function applyRestores(action) {
  const r = action.restore;
  if (!r) return;
  const run = state.run;
  const c = run.build.combat;
  const fill = (cur, max, v) => Math.min(max, v === 'full' ? max : cur + v);
  const parts = [];
  if (r.energy != null) { const b = run.energy; run.energy = fill(run.energy, run.build.maxEnergy, r.energy); parts.push(t('restore.energy', { n: Math.round(run.energy - b) })); }
  if (r.health != null) { const b = run.health; run.health = fill(run.health, c.maxHealth, r.health); parts.push(t('restore.health', { n: Math.round(run.health - b) })); }
  if (r.mana != null) { const b = run.mana; run.mana = fill(run.mana, c.maxMana, r.mana); parts.push(t('restore.mana', { n: Math.round(run.mana - b) })); }
  addLog(t('log.restored', { what: parts.join(t('list.sep')) }), 'scene');
}

// "Restores all energy" line for hovers.
function restoreText(action) {
  const r = action.restore;
  if (!r) return '';
  const part = (k, v) => (v === 'full' ? t('restore.full.' + k) : t('restore.' + k, { n: v }));
  return t('restore.tip', { what: Object.entries(r).map(([k, v]) => part(k, v)).join(t('list.sep')) });
}

// A scene's completeAny succeeded: move on (once per loop; coming back later doesn't repeat it).
function checkSceneComplete() {
  const run = state.run;
  const scene = currentScene();
  if (run.scenesDone[scene.id] || !(scene.completeAny || []).some(id => run.done[id])) return;
  run.scenesDone[scene.id] = true;
  if (scene.returns) {   // a deadline's penalty scene: back to where you were (js/deadline.js)
    addLog(scene.completeText, 'scene', 'lore');
    if (scene.reward) rollRewards([scene.reward]);
    returnFromPenalty();
    return;
  }
  reachMilestone('done:' + scene.id);   // Records (js/travel.js)

  addLog(scene.completeText, 'scene', 'lore');
  if (scene.reward) rollRewards([scene.reward]);
  run.scenesCleared++;
  run.active = null;
  uiDirty = true;

  const next = nextSceneOf(scene);   // js/travel.js
  if (next) moveTo(next.id);
  else clearQuestNow();
}

function clearQuestNow() {
  reachMilestone('done:' + currentScene().id);   // the last scene counts as completed too (Records)
  endRun(t('end.questComplete', { quest: currentQuest().name }), { cleared: true });
}

// chance × 1/(previous drops + 1): at 100% that's 100%, 50%, 33%, 25%...
// Success and failure rewards share the same drop count.
// action: where it drops from (for first-drop pity, js/luck.js).
function dropChance(reward, action = null) {
  if ((SKILLS[reward.skill] || {}).resource) return reward.chance;   // motes: always the same chance
  const drops = state.dropCounts[reward.skill] || 0;
  const mult = (state.mode === 'run' && state.run.build && state.run.build.dropMult) || 1;   // "+30% skill drop chance"
  if (!drops) return Math.min(1, firstDropChance(reward.chance, action) * mult);   // never found: pity (js/luck.js)
  return Math.min(1, reward.chance / (drops + 1) * mult);
}

// action: the action that dropped them (counts as one attempt, for first-drop pity).
function rollRewards(list, guaranteed = false, action = null) {
  for (const r of list || []) {
    if (guaranteed || Math.random() < dropChance(r, action)) {
      state.dropCounts[r.skill] = (state.dropCounts[r.skill] || 0) + 1;
      state.run.gained.push(r.skill);
      // Lights up in Equip / Workshop until hovered; 'new' (also a NEW tag) the first time you ever get it.
      const fresh = state.freshSkills = state.freshSkills || {};
      fresh[r.skill] = !state.discovered[r.skill] || fresh[r.skill] === 'new' ? 'new' : true;
      gainSkill(r.skill);
    }
  }
  if (action) countDropTry(action);
}

function gainSkill(id, { from = null, log = true } = {}) {
  const inst = { uid: state.nextUid++, id };
  if (from) inst.from = from;
  state.skills.push(inst);
  const isNew = !state.discovered[id];
  state.discovered[id] = true;
  if (log) {
    addLog(t(isNew ? 'log.newSkill' : 'log.gotSkill', { skill: skillName(id), rarity: rarityOf(id).name }), isNew ? 'skill-log drop-new' : 'skill-log drop-skill', 'drops');
    if (isNew) toast(t('toast.newSkill'), `${coloredName(id)} <span class="meta">${rarityOf(id).name}</span>`);   // first time only
  }
  if (isNew) revealMerges();   // the last missing piece of a merge (js/workshop.js)
  uiDirty = true;   // drop chances shown on actions have changed
  return inst;
}


function endRun(message, { defeat = false, fight = null, cleared = false, died = defeat } = {}) {
  if (state.mode !== 'run') return;
  const run = state.run;
  addLog(message, cleared ? 'scene' : 'fail');
  addLog(t('log.runOver', { n: state.playRun }), 'scene');

  savePersistentProgress(run);
  run.cleared = cleared;
  state.lastRun = {
    runNumber: state.runNumber,
    playRun: state.playRun,
    quest: state.quest,
    reason: message,
    time: run.time,
    statTime: { ...run.statTime },
    gained: [...run.gained],
    newMerges: [...(run.newMerges || [])],
    scenesReached: Object.keys(run.visited || {}).length,
    sceneCount: SCENES.length,
    defeat,
    cleared,
    date: Date.now(),
    report: runReport(run, fight),
  };
  if (cleared) {
    state.lastRun.questClear = clearQuest(run);
    checkObjectives(true);   // objectives that need a clear (before challenges: Juiced Up needs the side objective)
    state.lastRun.questClear.challenges = clearChallenges(run);
    state.lastRun.questClear.failedSets = state.lastRun.questClear.challenges.failed || [];
    state.lastRun.questClear.objectives = [...(run.objectivesDone || [])];
    questModal = true;
  }
  checkProgress();
  addToHistory(state.lastRun);
  state.mode = 'prep';
  run.active = null;
  endTab = 'equip';
  uiDirty = true;
  scheduleAutoRestart();   // the countdown also shows in the quest completion window
  if (died) dialogueEvent('death');
  save();
}

// manual = started by the player (Begin / Restart). Automation pauses only when this run is a
// different quest than the last one; looping the same quest keeps it as it was.
function startRun(manual = false) {
  cancelAutoRestart();
  clearFightPredictions();   // the build may have changed (js/simulate.js)
  $('#start-confirm').classList.add('hidden');
  questModal = false;
  state.quest = setQuest(state.quest);
  const newQuest = !state.lastSetup || state.lastSetup.quest !== state.quest;
  // A different quest or different modifiers than last time: 'visit' training starts over.
  const setup = nextSetup();
  // Same check as the Begin quest window: a new playthrough starts the run count over.
  const newPlaythrough = !sameSetup(setup, state.lastSetup);
  if (newPlaythrough) { resetVisitTraining(); state.luckOwed = 0; }   // luck owed is per playthrough (js/luck.js)
  state.playRun = newPlaythrough ? 1 : (state.playRun || 0) + 1;
  state.lastSetup = setup;
  state.seenScenes[SCENES[0].id] = true;
  state.runNumber++;
  (state.questRuns = state.questRuns || {})[state.quest] = (state.questRuns[state.quest] || 0) + 1;
  state.run = newRun(state);
  state.mode = 'run';
  addLog(t('log.runBegins', { n: state.playRun }), 'scene');
  if (newQuest && state.settings.auto) {   // a different quest than last loop: check its plan first
    state.settings.auto = false;
    addLog(t('log.autoPausedStart'), 'scene', 'system');
  }
  uiDirty = true;
  save();
}
