'use strict';

/* Stats and formulas: how skills/items turn into speed, success chance and combat numbers. */

// Negative stats/bonuses (e.g. -3 DEX) can't push things below these floors:
// action and attack speed never drop under ×0.1, health/energy under 1, the rest under 0.
const MIN_SPEED = 0.1;

function getSkill(uid) {
  return state.skills.find(k => k.uid === uid);
}

// Skills equipped in s, plus (during a run) the items being carried.
// build.sources records where every bonus came from, for the hover breakdowns.
function computeBuild(s, items = [], mods = modifiersFor(s)) {
  const build = { stats: {}, energyBonus: 0, tags: {} };
  // Direct combat bonuses from skills/items. Numbers add up unless noted where they're used.
  const bonus = { health: 0, healthPct: 0, damage: 0, armor: 0, attackSpeed: 0, regen: 0, restBonus: 0, mana: 0, manaRegen: 0,
    ward: 0, crit: 0, critMult: 0, dodge: 0, armorPen: 0, wardPen: 0 };
  const src = { stats: {}, energy: [], combat: {} };
  for (const k of Object.keys(bonus)) src.combat[k] = [];
  // Per-damage-type bonuses: { fire: 0.2, ... } ('all' = every type for damageBonus)
  const MAP_KEYS = ['resist', 'penetration', 'damageBonus', 'damageVs', 'statusDuration'];
  for (const k of MAP_KEYS) src.combat[k] = {};
  let damageType = 'physical';
  for (const st of STATS) { build.stats[st] = BASE_STAT; src.stats[st] = []; }

  const sources = [];
  for (const uid of s.equipped) {
    const inst = s.skills.find(k => k.uid === uid);
    if (inst) sources.push({ def: SKILLS[inst.id], name: SKILLS[inst.id].name, kind: 'skill', id: inst.id });
  }
  for (const id of activeItems(items, s.itemPrefs || {})) sources.push({ def: ITEMS[id], name: ITEMS[id].name, kind: 'item', id });   // slot items: only the one in use
  sources.push(...perkSources(s.perks));   // blessings: invisible, always-on skills
  sources.push(...rewardSources(s));       // permanent bonuses from rewards (js/rewards.js)
  sources.push(...trainingSources(s));     // training actions (js/training.js)
  sources.push(...auraSources(s));         // party members and the scene's aura (js/deadline.js)

  build.abilities = [];
  build.passives = [];
  for (const { def, name, kind, id } of sources) {
    const tag = { name, kind, id };
    if (def.ability && !build.abilities.some(a => a.id === id)) build.abilities.push({ id, name: def.ability.name || name });
    if (def.passive && !build.passives.some(a => a.id === id)) build.passives.push({ id, name: def.passive.name || name });
    for (const [st, v] of Object.entries(def.stats || {})) {
      build.stats[st] += v;
      src.stats[st].push({ ...tag, value: v });
    }
    if (def.energy) { build.energyBonus += def.energy; src.energy.push({ ...tag, value: def.energy }); }
    if (def.foodMax) build.foodBonus = (build.foodBonus || 0) + def.foodMax;
    // "+30% skill drop chance", "+10% food energy": each one multiplies
    if (def.dropChance) build.dropMult = (build.dropMult || 1) * Math.max(0, 1 + def.dropChance);
    if (def.foodEnergy) build.foodMult = (build.foodMult || 1) * Math.max(0, 1 + def.foodEnergy);
    for (const k of Object.keys(bonus)) {
      const v = (def.combat && def.combat[k]) || 0;
      if (v) { bonus[k] += v; src.combat[k].push({ ...tag, value: v }); }
    }
    for (const k of MAP_KEYS) {
      for (const [type, v] of Object.entries((def.combat && def.combat[k]) || {})) {
        (src.combat[k][type] = src.combat[k][type] || []).push({ ...tag, value: v });
      }
    }
    if (def.combat && def.combat.damageType) damageType = def.combat.damageType;
    // Each skill's tag bonus is kept separately: they multiply, they don't add up.
    for (const [tv, b] of Object.entries(def.tags || {})) {
      const tb = build.tags[tv] || (build.tags[tv] = { speed: [], success: [] });
      if (b.speed) tb.speed.push({ ...tag, value: b.speed });
      if (b.success) tb.success.push({ ...tag, value: b.success });
    }
  }

  build.maxEnergy = Math.max(1, BASE_ENERGY + build.energyBonus);
  build.foodMax = Math.max(1, FOOD_MAX + (build.foodBonus || 0));   // of each food

  const st = build.stats;
  build.combat = {
    // (base + CON + flat bonuses) × each "+N% health" multiplier
    maxHealth: Math.max(1, (BASE_HEALTH + st.con * HEALTH_PER_CON + bonus.health) * src.combat.healthPct.reduce((m, x) => m * Math.max(0, 1 + x.value), 1)),
    damage: Math.max(0, BASE_DAMAGE + st.str * DAMAGE_PER_STR + bonus.damage),
    // (base + DEX) × each skill/item attack speed multiplier
    attackSpeedMult: Math.max(MIN_SPEED, Math.max(0, 1 + st.dex * ATTACK_SPEED_PER_DEX) * src.combat.attackSpeed.reduce((m, x) => m * Math.max(0, 1 + x.value), 1)),
    armor: Math.max(0, BASE_ARMOR + bonus.armor),
    regen: Math.max(0, bonus.regen),   // per second, in and out of combat (skills and items only)
    restMult: src.combat.restBonus.reduce((m, x) => m * Math.max(0, 1 + x.value), 1),   // skill/item rest bonuses only
    maxMana: Math.max(0, BASE_MANA + st.wis * MANA_PER_WIS + bonus.mana),
    manaRegen: Math.max(0, BASE_MANA_REGEN + st.wis * MANA_REGEN_PER_WIS + bonus.manaRegen),          // per second
  };
  build.combat.attackInterval = BASE_ATTACK_INTERVAL / build.combat.attackSpeedMult;

  // Damage engine stats (see js/damage.js). Resist/dodge stack multiplicatively, damage bonuses multiply.
  const multStack = list => 1 - list.reduce((m, x) => m * (1 - x.value), 1);
  const resist = {}, penetration = {}, damageBonus = {}, damageVs = {};
  for (const [tv, list] of Object.entries(src.combat.resist)) resist[tv] = multStack(list);
  for (const [tv, list] of Object.entries(src.combat.penetration)) penetration[tv] = list.reduce((s, x) => s + x.value, 0);
  for (const [tv, list] of Object.entries(src.combat.damageBonus)) damageBonus[tv] = list.reduce((m, x) => m * Math.max(0, 1 + x.value), 1);
  for (const [tg, list] of Object.entries(src.combat.damageVs)) damageVs[tg] = list.reduce((m, x) => m * Math.max(0, 1 + x.value), 1);   // per enemy tag
  // Status durations on you, by status id or tag: multipliers (-50% and -50% = ×0.25; ≤0 = immune)
  const statusDuration = {};
  for (const [k, list] of Object.entries(src.combat.statusDuration)) statusDuration[k] = list.reduce((m, x) => m * Math.max(0, 1 + x.value), 1);
  const dexDodge = clamp(st.dex * DODGE_PER_DEX, 0, DODGE_CAP);
  Object.assign(build.combat, {
    damageType,
    ward: Math.max(0, BASE_WARD + bonus.ward),
    crit: Math.max(0, BASE_CRIT + st.luck * CRIT_PER_LUCK + bonus.crit),
    critMult: Math.max(1, BASE_CRIT_MULT + bonus.critMult),
    dodge: clamp(1 - (1 - dexDodge) * src.combat.dodge.reduce((m, x) => m * (1 - x.value), 1), 0, DODGE_CAP),
    dexDodge,
    armorPen: bonus.armorPen,
    wardPen: bonus.wardPen,
    resist, penetration, damageBonus, damageVs, statusDuration, resistCap: RESIST_CAP,
  });
  build.sources = src;
  applyModifiers(build, mods);   // challenges (js/challenges.js), after everything else
  return build;
}

// Skill bonuses that apply to this action (its tags, plus "all"), each { value, name... }.
function tagBonuses(build, action, key) {
  const out = [];
  for (const tag of ['all', ...(action.tags || [])]) {
    if (build.tags[tag]) out.push(...build.tags[tag][key]);
  }
  return out;
}

// All bonuses multiply: +25% and +40% give ×1.25 × 1.4 = ×1.75.
function tagMultiplier(build, action, key) {
  return tagBonuses(build, action, key).reduce((m, b) => m * Math.max(0, 1 + b.value), 1);   // -100% or worse = ×0
}

// The stats an action uses, blended by its weights (e.g. 70% DEX + 30% INT).
function weightedStat(build, action) {
  let weighted = 0;
  for (const [st, w] of Object.entries(action.stats)) weighted += build.stats[st] * w;
  return weighted;
}

// speed = (base 1 + SPEED_PER_STAT × weighted stats) × each skill multiplier
function actionSpeed(build, action) {
  return Math.max(MIN_SPEED, Math.max(0, 1 + weightedStat(build, action) * SPEED_PER_STAT) * tagMultiplier(build, action, 'speed'));
}

// chance = base chance × (1 + STAT_SUCCESS × weighted stats) × each skill multiplier, capped at 100%
function actionSuccess(build, action, run = state && state.run) {
  if (action.persistent) return 1;   // progress kept between loops: never fails
  const base = action.success ?? 1;
  if (base >= 1) return 1;
  const fromStats = Math.max(0, 1 + weightedStat(build, action) * STAT_SUCCESS);
  const luck = typeof luckMultiplier === 'function' ? luckMultiplier() : 1;   // luck owed from failures (js/luck.js)
  return clamp(base * fromStats * tagMultiplier(build, action, 'success') * luck + failBonusOf(action, run), 0, 1);
}

// Flat success chance added on top of everything else, per failure of this action this run
// (only for actions with a failBonus field).
function failBonusOf(action, run) {
  if (!action.failBonus || !run || !run.fails) return 0;
  return action.failBonus * (run.fails[action.id] || 0);
}
