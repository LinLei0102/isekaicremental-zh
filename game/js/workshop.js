'use strict';

/* Between runs: equipping, merging, recycling, crafting. */

// Owned skills grouped by id, highest rarity first: [{ id, copies: [inst...] }]
// Motes (resource: true) aren't skills you can equip: they're left out (see renderMoteStrip).
const isResource = id => !!(SKILLS[id] && SKILLS[id].resource);
function skillStacks() {
  const map = new Map();
  for (const inst of state.skills) {
    if (isResource(inst.id)) continue;
    if (!map.has(inst.id)) map.set(inst.id, []);
    map.get(inst.id).push(inst);
  }
  return [...map.entries()]
    .map(([id, copies]) => ({ id, copies }))
    .sort((a, b) => rarityRank(b.id) - rarityRank(a.id) || skillName(a.id).localeCompare(skillName(b.id)));
}

// Prefer a copy that isn't equipped.
function spareCopy(copies) {
  return copies.find(k => !state.equipped.includes(k.uid)) || copies[0];
}

function canEquip(inst) {
  if (isResource(inst.id)) return false;
  if (state.equipped.includes(inst.uid)) return true;
  if (state.equipped.length >= state.slots) return false;
  // No two copies of the same skill at once.
  return !state.equipped.some(uid => getSkill(uid).id === inst.id);
}

function toggleEquip(uid) {
  const i = state.equipped.indexOf(uid);
  if (i >= 0) state.equipped.splice(i, 1);
  else if (canEquip(getSkill(uid))) state.equipped.push(uid);
  uiDirty = true;
}

/* ---------- Recipes (the Recipes sheet) ---------- */

for (const r of RECIPES) if (!r.skills) r.skills = [r.a, r.b].filter(Boolean);   // old { a, b } form

const countIds = list => list.reduce((m, id) => ((m[id] = (m[id] || 0) + 1), m), {});
const recipeMotes = r => Object.entries(r.motes || {}).flatMap(([st, n]) => Array(n).fill('mote_' + st));
const recipeIngredients = r => [...r.skills, ...recipeMotes(r)];

// Which quests can drop each skill (from the acts' drops and fail drops). The list of
// { quest, action } is built once; side objective actions only count once objectives unlock.
let skillQuestSources = null;
function questsDropping(id) {
  if (!skillQuestSources) {
    skillQuestSources = {};
    for (const q of QUEST_ORDER) for (const act of QUESTS[q].acts) {
      const scenes = (ACTS[act] || { scenes: [] }).scenes;
      // Scenes you only get to through a side objective's action (e.g. the Mad Scientist's lab).
      const objScenes = new Set(scenes.flatMap(sc => sc.actions.filter(a => a.objective && a.goto).map(a => a.goto)));
      for (const sc of scenes) for (const a of sc.actions) for (const r of [...(a.rewards || []), ...(a.failRewards || [])])
        (skillQuestSources[r.skill] = skillQuestSources[r.skill] || []).push({ q, objective: !!a.objective || objScenes.has(sc.id) });
    }
  }
  return new Set((skillQuestSources[id] || []).filter(s => !s.objective || featureUnlocked('objectives')).map(s => s.q));
}
// "Found in: Rat Problem, Goblin Season" (quests you haven't started aren't named), or '' if it never drops.
function foundInText(id) {
  const qs = [...questsDropping(id)];
  if (!qs.length) return '';
  const named = qs.filter(questStarted).map(q => QUESTS[q].name);
  const hidden = qs.length - named.length;
  if (!named.length) return t('ws.foundInUnstarted');
  return t('ws.foundIn', { list: named.join(t('list.sep')) }) + (hidden ? t('ws.foundInMore') : '');
}
const foundInLine = id => { const s = foundInText(id); return s ? tipLine(s) : ''; };
// Skills you haven't found yet that drop in a quest you've started (shown as unknown in the workshop).
const unfoundSkills = () => Object.keys(SKILLS).filter(id => !SKILLS[id].resource && !state.discovered[id]
  && !state.skills.some(k => k.id === id) && [...questsDropping(id)].some(questStarted));
// (questStarted: ui/completion.js)
// Could you get this skill with the quests you've started? Owned or seen skills, motes and
// craftable skills always count; a merge counts when all of its ingredients do.
function skillReachable(id, path = new Set()) {
  if (state.discovered[id] || state.skills.some(k => k.id === id) || id.startsWith('mote_')) return true;
  if (path.has(id)) return false;   // a loop in the recipes
  if ([...questsDropping(id)].some(questStarted)) return true;
  const r = RECIPES.find(x => x.result === id);
  return !!r && recipeReachable(r, new Set(path).add(id));
}
// Unknown merges only show up in the workshop once every ingredient can be found in a quest you've started.
const recipeReachable = (r, path = new Set()) => r.skills.every(id => skillReachable(id, path));

// A merge is revealed once you've found every skill it needs (at least once, ever). Revealed
// merges are listed in "Craft or merge" with their recipe and glow there until hovered
// (state.mergesNew). Returns the newly revealed results; quiet = no log line or pop-up.
function revealMerges({ quiet = false } = {}) {
  const found = [];
  for (const r of RECIPES) {
    if (state.mergesKnown[r.result] || !r.skills.every(id => state.discovered[id])) continue;
    state.mergesKnown[r.result] = true;
    (state.mergesNew = state.mergesNew || {})[r.result] = true;
    found.push(r.result);
  }
  if (!found.length) return found;
  if (state.mode === 'run' && state.run) (state.run.newMerges = state.run.newMerges || []).push(...found);
  if (!quiet) {
    addLog(t('log.newMerge', { n: found.length, list: found.map(id => skillName(id)).join(', ') }), 'skill-log drop-new', 'drops');
    toast(t('toast.newMerge', { n: found.length }), found.map(id => coloredName(id)).join(', '));
  }
  uiDirty = true;
  return found;
}

// Are the recipe's motes there, not counting copies that are part of the selection itself?
function motesAvailable(r, selectedIds = []) {
  const sel = countIds(selectedIds);
  return Object.entries(countIds(recipeMotes(r))).every(([m, n]) => ownedCount(m) - (sel[m] || 0) >= n);
}

function removeSkill(inst) {
  state.skills = state.skills.filter(k => k !== inst);
  state.equipped = state.equipped.filter(uid => uid !== inst.uid);
}

// Uses up a recipe's motes (spare copies first).
function payMotes(r) {
  for (const m of recipeMotes(r)) removeSkill(spareCopy(state.skills.filter(k => k.id === m)));
}

// Merge straight from the "Craft or merge" list (only for merges made by hand before).
const canRecipeMerge = r => Object.entries(countIds(recipeIngredients(r))).every(([id, n]) => ownedCount(id) >= n);

function doRecipeMerge(recipe) {
  if (!state.mergesKnown[recipe.result] || !canRecipeMerge(recipe)) return;
  for (const id of recipe.skills) removeSkill(spareCopy(state.skills.filter(k => k.id === id)));
  payMotes(recipe);
  addLog(t('log.merge', { list: describeList(recipeIngredients(recipe)) }), '', 'drops');
  gainSkill(recipe.result, { from: recipeIngredients(recipe) });
  uiDirty = true;
  save();
}

// Motes a skill recycles into / is crafted from, or null.
// Uses the skill's own "motes" if set, otherwise stat bonus × rarity moteMult.
// Merge results and motes themselves have no mote cost.
function moteCost(id) {
  const def = SKILLS[id];
  if (RECIPES.some(r => r.result === id)) return null;
  const amounts = def.motes || {};
  if (!def.motes) {
    const mult = RARITIES[def.rarity].moteMult;
    for (const [st, v] of Object.entries(def.stats || {})) amounts[st] = v * mult;
  }
  const out = [];
  for (const [st, n] of Object.entries(amounts)) {
    for (let i = 0; i < n; i++) out.push('mote_' + st);
  }
  return out.length ? out : null;
}

// What a skill breaks down into, or null if it can't be recycled (yet).
//   merged skills -> everything they were made from (skills and motes)
//   everything else -> its motes (see moteCost)
function recycleResult(inst) {
  if (inst.from) return inst.from;
  const recipe = RECIPES.find(r => r.result === inst.id);
  if (recipe) return recipeIngredients(recipe);
  return moteCost(inst.id);
}

function doRecycle(inst) {
  const result = recycleResult(inst);
  if (!result) return;
  removeSkill(inst);
  for (const id of result) gainSkill(id, { log: false });
  addLog(t('log.recycle', { skill: skillName(inst.id), into: describeList(result) }), 'skill-log');
  uiDirty = true;
  save();
}

// A skill broken all the way down to motes (merged skills go through their ingredients).
// null if any part of it can't be recycled.
function motesOf(inst) {
  const res = recycleResult(inst);
  if (!res) return null;
  const out = [];
  for (const id of res) {
    if (SKILLS[id].rarity === 'basic') { out.push(id); continue; }
    const sub = motesOf({ id });
    if (!sub) return null;
    out.push(...sub);
  }
  return out;
}

// Every extra copy of each skill that can be broken into motes. One copy is kept (the equipped one if any).
function duplicateCopies() {
  const out = [];
  for (const { copies } of skillStacks()) {
    if (copies.length < 2) continue;
    const keep = copies.find(k => state.equipped.includes(k.uid)) || copies[0];
    for (const k of copies) if (k !== keep && motesOf(k)) out.push(k);
  }
  return out;
}

function recycleDuplicates() {
  const list = duplicateCopies();
  if (!list.length) return;
  const gains = list.flatMap(k => motesOf(k));
  if (!confirm(t('ws.dupesConfirm', { n: list.length, list: describeList(list.map(k => k.id)), into: describeList(gains) }))) return;
  for (const k of list) {
    const motes = motesOf(k);
    removeSkill(k);
    for (const id of motes) gainSkill(id, { log: false });
  }
  addLog(t('log.recycleDupes', { n: list.length, into: describeList(gains) }), 'skill-log');
  uiDirty = true;
  save();
}

// Crafting from motes is the exact reverse of recycling, for any skill you've discovered.
const craftCost = id => moteCost(id);
const craftableSkills = () => Object.keys(SKILLS)
  .filter(id => state.discovered[id] && craftCost(id))
  .sort((a, b) => rarityRank(b) - rarityRank(a) || skillName(a).localeCompare(skillName(b)));
const ownedCount = id => state.skills.filter(k => k.id === id).length;

function canCraft(id) {
  const cost = craftCost(id);
  if (!cost) return false;
  const need = {};
  for (const m of cost) need[m] = (need[m] || 0) + 1;
  return Object.entries(need).every(([m, n]) => ownedCount(m) >= n);
}

function doCraft(id) {
  if (!canCraft(id)) return;
  const cost = craftCost(id);
  for (const moteId of cost) removeSkill(spareCopy(state.skills.filter(k => k.id === moteId)));
  gainSkill(id, { log: false });
  addLog(t('log.craft', { skill: skillName(id), from: describeList(cost) }), 'skill-log');
  uiDirty = true;
  save();
}
