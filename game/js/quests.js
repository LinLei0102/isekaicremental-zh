'use strict';

/* Quests, meta currency and blessings (perks).
   Content lives in content/quests.txt and the Blessings sheet. */

const QUEST_ORDER = Object.keys(QUESTS);

// Switch which scenes are played. Called on load, when picking a quest and when a run starts.
function setQuest(id) {
  if (!QUESTS[id]) id = QUEST_ORDER[0];
  const acts = QUESTS[id].acts;
  SCENES = acts.flatMap(a => {
    if (!ACTS[a]) { console.warn(`Quest "${id}" lists an unknown act "${a}".`); return []; }
    return ACTS[a].scenes;
  });
  return id;
}

const currentQuest = () => QUESTS[state.quest] || QUESTS[QUEST_ORDER[0]];
const questClears = id => (state.questClears || {})[id] || 0;
const questUnlocked = id => condMet(QUESTS[id].unlock);   // conditions: js/progression.js

function pickQuest(id) {
  if (!questUnlocked(id) || state.mode === 'run') return;
  if (id === state.quest) return;
  state.quest = setQuest(id);
  state.run = newRun(state);   // the finished run belonged to another quest's scenes
  uiDirty = true;
}

const currencyText = n => t('currency.amount', { n, icon: CURRENCY.icon, name: CURRENCY.name });

/* ---------- Clearing a quest ---------- */

// Called from endRun when the last scene was cleared. Returns the summary for the completion window.
function clearQuest(run) {
  const id = state.quest;
  const q = QUESTS[id];
  const unlockedBefore = { quests: QUEST_ORDER.filter(questUnlocked), perks: Object.keys(PERKS).filter(p => condMet(PERKS[p].unlock)) };
  const first = questClears(id) === 0;
  state.questClears = state.questClears || {};
  state.questClears[id] = questClears(id) + 1;
  const earned = first ? grantReward(q.reward) : 0;   // only the first clear pays (js/rewards.js)

  state.questBest = state.questBest || {};
  const prev = state.questBest[id];
  run.totalDiff = prev == null ? null : run.time - prev;
  if (!run.dev && (prev == null || run.time < prev)) state.questBest[id] = run.time;   // dev-panel runs don't count

  addLog(first && rewardText(q.reward) ? t('log.questFirstClear', { quest: q.name, reward: rewardText(q.reward) }) : t('log.questClear', { quest: q.name }), 'skill-log', 'system');
  return {
    id, first, earned, reward: first ? q.reward : null,
    time: run.time, diff: run.totalDiff,
    newQuests: QUEST_ORDER.filter(x => questUnlocked(x) && !unlockedBefore.quests.includes(x)),
    newPerks: Object.keys(PERKS).filter(p => condMet(PERKS[p].unlock) && !unlockedBefore.perks.includes(p)),
  };
}

/* ---------- Blessings ---------- */

const perkLevel = id => (state.perks || {})[id] || 0;
const perkCost = id => PERKS[id].cost[perkLevel(id)];

function canBuyPerk(id) {
  const p = PERKS[id];
  return condMet(p.unlock) && perkLevel(id) < p.max && (state.currency || 0) >= perkCost(id);
}

function buyPerk(id) {
  if (!canBuyPerk(id) || state.mode === 'run') return;
  const cost = perkCost(id);
  state.currency -= cost;
  state.perks = state.perks || {};
  state.perks[id] = perkLevel(id) + 1;
  if (PERKS[id].slots) state.slots += PERKS[id].slots;
  uiDirty = true;
  save();
}

// Favor spent on blessings so far (what a refund gives back).
const perksSpent = () => Object.keys(state.perks || {}).reduce((sum, id) =>
  sum + (PERKS[id] ? PERKS[id].cost.slice(0, perkLevel(id)).reduce((a, b) => a + b, 0) : 0), 0);

// Refund every blessing for free, so saving up for a pricier one is never the smart move.
// Only between runs; skills past the remaining slots are unequipped.
function refundPerks() {
  if (state.mode === 'run' || !perksSpent()) return;
  state.currency = (state.currency || 0) + perksSpent();
  for (const id of Object.keys(state.perks || {})) if (PERKS[id] && PERKS[id].slots) state.slots -= PERKS[id].slots * perkLevel(id);
  state.perks = {};
  if (state.equipped.length > state.slots) state.equipped = state.equipped.slice(0, state.slots);
  uiDirty = true;
  save();
}

// A blessing at a level, as a skill-like definition for computeBuild (numbers × level).
function perkDef(id, level) {
  const scale = v => (typeof v === 'number' ? v * level
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scale(x)])) : v);
  const { name, desc, max, cost, unlock, slots, items, ...effects } = PERKS[id];
  return { name, ...scale(effects) };
}

// [{ def, name, kind: 'perk', id }] for every owned blessing.
function perkSources(perks = {}) {
  return Object.entries(perks).filter(([id, lvl]) => PERKS[id] && lvl > 0)
    .map(([id, lvl]) => ({ def: perkDef(id, lvl), name: PERKS[id].name, kind: 'perk', id }));
}

// "2× Healing Potion" (slot items only count once).
function describeItems(ids, level) {
  return ids.filter(id => ITEMS[id]).map(id => (ITEMS[id].slot || level === 1 ? ITEMS[id].name : t('list.times', { n: level, name: ITEMS[id].name }))).join(t('list.sep'));
}

// "+15 max energy" style summary of what a blessing gives at a level.
function describePerk(id, level) {
  const p = PERKS[id];
  const out = [];
  if (p.slots) out.push(t('fx.slots', { n: p.slots * level }));
  if (p.items) out.push(t('fx.startItems', { list: describeItems(p.items, level) }));
  describeBasics(perkDef(id, level), out);
  return out.join(t('list.sep')) || '—';
}
