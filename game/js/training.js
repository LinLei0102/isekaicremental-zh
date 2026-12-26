'use strict';

/* Training: actions that make you stronger by doing them (field `training` on an action, see
   data/acts.js).
     loopBonus   given the first time you complete the action in a loop, until the loop ends
                 (once per loop, not per completion). Stops once the first step is earned,
                 unless loopBonusAlways: true; the step then replaces it at once (they never stack).
     steps       permanent bonuses: [{ total: 10, bonus }] = 10 completions over all loops,
                 [{ inLoop: 10, bonus }] = 10 completions within one loop. Each is earned once.
     scope       'quest' (default): earned bonuses count in every loop of the quest the action is
                 in, always. 'visit': same, but they (and the completion counts) reset when you
                 play a different quest, or the same quest with different challenge modifiers.
                 'forever': they count in every quest.
     afterMastery  once every step is earned: 'stay' (still doable, gives no loop bonus),
                 'grey' (default: greyed at the bottom, can't be done), or 'hide'. */

const trainingState = id => ((state.training || {})[id]) || { total: 0, steps: [] };
const trainingMastered = a => !!a.training && (a.training.steps || []).length > 0
  && a.training.steps.every((s, i) => trainingState(a.id).steps.includes(i));
// Mastered and taken out of play (greyed or hidden).
const trainingRetired = a => trainingMastered(a) && (a.training.afterMastery || 'grey') !== 'stay';

// Quests an action belongs to (through their acts).
const actionQuestCache = {};
function questsOfAction(id) {
  if (!actionQuestCache[id]) {
    actionQuestCache[id] = QUEST_ORDER.filter(q => QUESTS[q].acts.some(a => ACTS[a] && ACTS[a].scenes.some(sc => sc.actions.some(x => x.id === id))));
  }
  return actionQuestCache[id];
}

// Does the loop bonus still apply (not yet replaced by a permanent step)?
function loopBonusActive(a) {
  const tr = a.training;
  if (!tr || !tr.loopBonus) return false;
  return tr.loopBonusAlways || trainingState(a.id).steps.length === 0;
}

// Called when an action succeeds.
function trainAction(a) {
  const tr = a.training;
  if (!tr) return;
  const run = state.run;
  state.training = state.training || {};
  const st = state.training[a.id] = state.training[a.id] || { total: 0, steps: [] };
  st.total++;
  run.trainingCount = run.trainingCount || {};
  run.trainingCount[a.id] = (run.trainingCount[a.id] || 0) + 1;
  let changed = false;

  // Loop bonus: first completion this loop.
  run.loopGains = run.loopGains || {};
  if (!run.loopGains[a.id] && loopBonusActive(a)) {
    run.loopGains[a.id] = true;
    addLog(t('log.trainLoop', { what: describeBasics(tr.loopBonus, []).join(t('list.sep')), action: a.name }), 'scene');
    changed = true;
  }
  // Permanent steps.
  (tr.steps || []).forEach((s, i) => {
    if (st.steps.includes(i)) return;
    const reached = (s.total != null && st.total >= s.total) || (s.inLoop != null && run.trainingCount[a.id] >= s.inLoop);
    if (!reached) return;
    st.steps.push(i);
    const what = describeBasics(s.bonus || {}, []).join(t('list.sep'));
    const where = t({ forever: 'train.forever', visit: 'train.thisVisit' }[tr.scope] || 'train.thisQuest');
    addLog(t('log.trainStep', { action: a.name, what, where }), 'skill-log', 'system');
    toast(t('toast.trained'), `<span class="name">${a.name}</span> ${what} <span class="meta">${where}</span>`);
    changed = true;
  });
  // The loop bonus and the permanent one never stack: once a step replaces it, this loop's
  // temporary bonus goes away right now (not only from the next loop).
  if (run.loopGains[a.id] && !loopBonusActive(a)) {
    delete run.loopGains[a.id];
    changed = true;
  }
  if (changed) refreshRunBuild();
}

// Called when a run starts with a different setup (quest or challenge modifiers): all 'visit'
// training is forgotten.
function resetVisitTraining() {
  for (const id of Object.keys(state.training || {})) {
    const a = actionById(id);
    if (a && a.training && a.training.scope === 'visit') delete state.training[id];
  }
}

// Bonuses for computeBuild: earned steps (for this quest or forever) and this loop's gains.
function trainingSources(s) {
  const out = [];
  const qid = s.mode === 'run' && s.run ? s.run.quest : s.quest;
  for (const [id, st] of Object.entries(s.training || {})) {
    const a = actionById(id);
    if (!a || !a.training) continue;
    const forever = a.training.scope === 'forever';
    if (!forever && !questsOfAction(id).includes(qid)) continue;
    for (const i of st.steps || []) {
      const step = a.training.steps[i];
      if (step && step.bonus) out.push({ def: step.bonus, name: a.name, kind: 'training', id: `train:${id}:${i}` });
    }
  }
  if (s.mode === 'run' && s.run) {
    for (const id of Object.keys(s.run.loopGains || {})) {
      const a = actionById(id);
      if (a && a.training && a.training.loopBonus) out.push({ def: a.training.loopBonus, name: t('train.loopSource', { action: a.name }), kind: 'training', id: `loop:${id}` });
    }
  }
  return out;
}

// "Training 3/10 · +1 STR this loop" for action cards.
function trainingTag(a) {
  const tr = a.training;
  if (!tr) return '';
  if (trainingMastered(a)) return t('train.tagMastered');
  const st = trainingState(a.id);
  const next = (tr.steps || []).map((s, i) => ({ s, i })).find(x => !st.steps.includes(x.i));
  let txt = '';
  if (next && next.s.total != null) txt = t('train.tagTotal', { n: st.total, max: next.s.total });
  else if (next && next.s.inLoop != null) txt = t('train.tagInLoop', { n: (state.run.trainingCount || {})[a.id] || 0, max: next.s.inLoop });
  if (loopBonusActive(a)) {
    const got = (state.run.loopGains || {})[a.id];
    txt += (txt ? ' · ' : '') + t(got ? 'train.tagLoopGot' : 'train.tagLoop', { what: describeBasics(tr.loopBonus, []).join(t('list.sep')) });
  }
  return '⬆ ' + txt;
}

// Hover lines for an action with training.
function trainingTip(a) {
  const tr = a.training;
  if (!tr) return '';
  const st = trainingState(a.id);
  let h = `<div class="tip-sub">${t('train.title')}</div>`;
  if (tr.loopBonus) {
    h += tipLine(loopBonusActive(a) ? t('train.loopTip', { what: describeBasics(tr.loopBonus, []).join(t('list.sep')) }) : t('train.loopDone'));
  }
  h += `<div class="tip-sources">` + (tr.steps || []).map((s, i) => {
    const done = st.steps.includes(i);
    const cond = s.total != null ? t('train.stepTotal', { n: done ? s.total : Math.min(st.total, s.total), max: s.total })
      : t('train.stepInLoop', { n: done ? s.inLoop : Math.min((state.run.trainingCount || {})[a.id] || 0, s.inLoop), max: s.inLoop });
    return tipRow(`${done ? '✓' : '◇'} ${cond}`, describeBasics(s.bonus || {}, []).join(t('list.sep')), done ? 'base' : '');
  }).join('') + '</div>';
  h += tipLine(t({ forever: 'train.scopeForever', visit: 'train.scopeVisit' }[tr.scope] || 'train.scopeQuest'));
  return h;
}
