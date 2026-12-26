'use strict';

/* Abilities and tactics.

   A skill (or item) with an `ability` block gives you that ability while equipped:
     ability: { name?, mana, cooldown, startCooldown?, damage?, type?, heal?, shield?, applies?,
                canCrit?, canDodge?, scaling?: { int: 1.5 } }
   scaling adds (stat × value) to the damage, heal and shield. type = damage type (the Damage types / Statuses sheets,
   default physical). applies = status effects: [{ status, chance?, duration? (seconds), power? (per second), target? }].
   canCrit / canDodge default to true.

   Fights run in TURNS: each time your attack bar fills is one turn. On your turn the first
   ability in your tactic that is ready, passes its rule and that you have mana for is used
   INSTEAD of your basic attack; otherwise you attack normally.
   Cooldowns count turns: every turn (attack or ability) lowers each cooldown by 1.
   cooldown 3 = three turns in between uses. startCooldown = cooldown at the start of a fight
   (defaults to cooldown; 0 = ready on the first turn, big = an "ultimate" that comes later).

   Tactics: an ordered list of { id: skillId, rule, value }. One default list; any fight can
   switch to its own custom list. */

const TACTIC_RULES = {
  always:     { get label() { return t('tactic.always'); } },
  hpBelow:    { get label() { return t('tactic.hpBelow'); }, unit: '%', value: 50 },
  enemyAbove: { get label() { return t('tactic.enemyAbove'); }, unit: '%', value: 50 },
  enemyBelow: { get label() { return t('tactic.enemyBelow'); }, unit: '%', value: 50 },
  manaAbove:  { get label() { return t('tactic.manaAbove'); }, unit: '', value: 30 },
  never:      { get label() { return t('tactic.never'); } },
};

/* ---------- What abilities you have ---------- */

// Abilities from equipped skills and carried items: [{ id, name, def }]
function currentAbilities(build) {
  return build.abilities || [];
}

function abilityName(id) {
  const src = SKILLS[id] || ITEMS[id];
  return (src.ability && src.ability.name) || src.name;
}

function abilityDef(id) {
  return (SKILLS[id] || ITEMS[id]).ability;
}

// An ability's damage before scaling: its flat number, or "140%" of your basic attack damage.
function abilityBaseDamage(d, build) {
  if (d.damagePct != null) return d.damagePct * ((build && build.combat && build.combat.damage) || 0);
  return d.damage || 0;
}

// The number an ability deals/heals right now: base + Σ stat × scaling.
function abilityAmount(def, base, build) {
  let v = base || 0;
  const stats = (build && build.stats) || {};
  for (const [st, k] of Object.entries(def.scaling || {})) v += (stats[st] || 0) * k;
  return v;
}

const startCd = d => d.startCooldown ?? d.cooldown;
const turnsText = n => t('turns', { n });

// "20 mana · 3-turn cooldown (ready from the start) · 12 + 1.5×INT damage"
function describeAbility(id, build) {
  const d = abilityDef(id);
  const parts = [];
  if (d.mana) parts.push(t('ability.mana', { n: d.mana }));
  let cd = t('ability.cooldown', { n: d.cooldown });
  if (startCd(d) === 0) cd += t('ability.readyStart');
  else if (startCd(d) !== d.cooldown) cd += t('ability.firstAfter', { turns: turnsText(startCd(d)) });
  parts.push(cd);
  const scale = Object.entries(d.scaling || {}).map(([st, k]) => t('part.scaling', { k: num(k), stat: statShort(st) })).join('');
  // With a build, also show the value with your current stats: "(13.5)".
  const now = base => (build && scale ? ` (${num(Math.round(abilityAmount(d, base, build) * 10) / 10)})` : '');
  const amt = base => num(base) + scale + now(base);
  if (d.damagePct != null) {
    const v = t('ability.pctAttack', { v: pct(d.damagePct) }) + scale
      + (build ? ` (${num(Math.round(abilityAmount(d, abilityBaseDamage(d, build), build) * 10) / 10)})` : '');
    parts.push(d.type && d.type !== 'physical' ? t('ability.typedDamage', { v, type: typeLabel(d.type) }) : t('ability.damage', { v }));
  } else if (d.damage != null) parts.push(d.type && d.type !== 'physical' ? t('ability.typedDamage', { v: amt(d.damage), type: typeLabel(d.type) }) : t('ability.damage', { v: amt(d.damage) }));
  if (d.heal != null) parts.push(t('ability.heal', { v: amt(d.heal) }));
  if (d.shield != null) parts.push(t('ability.shield', { v: amt(d.shield) }));
  for (const a of d.applies || []) parts.push(describeApply(a));
  return parts.join(' · ');
}

// "40% chance: Burn (6s, 2/s)"
// noTime: leave the duration out (passives whose statuses last until the fight ends, or while low)
// byEnemy: an enemy's ability/passive ("on itself" / "on you" instead of "on you" / plain)
function describeApply(a, noTime = false, byEnemy = false) {
  const def = STATUS_EFFECTS[a.status];
  if (!def) return a.status;
  const secs = a.duration ?? def.duration;
  const power = a.power ?? def.power;
  const onCaster = a.target === 'self' || (!a.target && def.kind === 'buff');
  const name = byEnemy ? (onCaster ? t('apply.onItself', { status: def.name }) : t('apply.onYou', { status: def.name }))
    : onCaster ? t('apply.onYou', { status: def.name }) : def.name;
  // Strength text: "3", "50% of the hit", "3 + 0.5×INT"
  let pw = a.ofHit != null ? (a.power ? num(a.power) + ' + ' : '') + t('apply.ofHit', { v: pct(a.ofHit) }) : num(power ?? 0);
  pw += Object.entries(a.scaling || {}).map(([st, k]) => t('part.scaling', { k: num(k), stat: statShort(st) })).join('');
  const showPower = (def.dot || def.hot) && (power > 0 || a.ofHit != null || a.scaling);   // % only statuses just show their name
  const what = noTime ? (showPower ? t('apply.powerOnly', { status: name, power: pw }) : name)
    : t(showPower ? 'apply.withPower' : 'apply.plain', { status: name, time: fmtSecs(secs), power: pw });
  return (a.chance ?? 1) < 1 ? t('apply.chance', { v: pct(a.chance), what }) : what;
}

/* ---------- Tactics ---------- */

function tacticsState() {
  if (!state.tactics) state.tactics = { default: [], fights: {} };
  return state.tactics;
}

// Keep a tactic list in step with what you have equipped: new abilities are added as "Always".
// Entries for abilities you don't have right now are kept (for when you equip them again).
function syncTactic(list, abilities) {
  for (const ab of abilities) {
    if (!list.some(e => e.id === ab.id)) list.push({ id: ab.id, rule: 'always', value: null });
  }
  return list;
}

// The tactic a fight uses: its custom list, or the default.
function tacticFor(fightId, abilities) {
  const tv = tacticsState();
  const f = tv.fights[fightId];
  return syncTactic(f && f.custom ? f.list : tv.default, abilities);
}

function isCustomTactic(fightId) {
  const f = tacticsState().fights[fightId];
  return !!(f && f.custom);
}

// Switch a fight between the default tactic and its own (starting as a copy of the default).
function setCustomTactic(fightId, custom) {
  const tv = tacticsState();
  if (custom) {
    const existing = tv.fights[fightId];
    tv.fights[fightId] = { custom: true, list: existing && existing.list ? existing.list : tv.default.map(e => ({ ...e })) };
  } else if (tv.fights[fightId]) {
    tv.fights[fightId].custom = false;
  }
  uiDirty = true;
}

function ruleOk(entry, run, c, foe) {
  const r = entry.rule;
  const v = entry.value ?? TACTIC_RULES[r].value;
  const me = run.build.combat;
  if (r === 'always') return true;
  if (r === 'never') return false;
  if (r === 'hpBelow') return run.health / me.maxHealth * 100 < v;
  if (r === 'enemyAbove') return c.enemyHp / foe.health * 100 > v;
  if (r === 'enemyBelow') return c.enemyHp / foe.health * 100 < v;
  if (r === 'manaAbove') return run.mana > v;
  return false;
}

/* ---------- Turns ---------- */

// Cooldowns for this fight; abilities you didn't have when it started begin at their startCooldown.
function fightCooldowns(c) {
  c.cooldowns = c.cooldowns || {};
  for (const ab of currentAbilities(state.run.build)) {
    if (c.cooldowns[ab.id] === undefined) c.cooldowns[ab.id] = startCd(abilityDef(ab.id));
  }
  return c.cooldowns;
}

function abilityReady(id, c) {
  return (fightCooldowns(c)[id] || 0) <= 0 && state.run.mana >= (abilityDef(id).mana || 0);
}

function useAbility(id, action, c) {
  const run = state.run;
  const d = abilityDef(id);
  run.mana -= d.mana || 0;
  const parts = [];
  let hit = 0;
  if (d.damage != null || d.damagePct != null) {
    const r = dealDamage('player', 'enemy', {
      amount: abilityAmount(d, abilityBaseDamage(d, run.build), run.build), type: d.type || 'physical',
      canCrit: d.canCrit ?? true, canDodge: d.canDodge ?? true, source: d.name,
    }, action, c);
    parts.push(hitText(r));
    hit = r.dodged ? 0 : r.final + (r.absorbed || 0);
  }
  if (d.heal != null) parts.push(t('part.plusHealth', { n: Math.round(healSide('player', abilityAmount(d, d.heal, run.build), action, c)) }));
  if (d.shield != null) {
    const amt = Math.round(abilityAmount(d, d.shield, run.build));
    addShield(c, 'player', amt);
    parts.push(t('part.shield', { n: amt }));
  }
  applyStatuses(d.applies, 'player', c, parts, null, hit);
  const what = parts.join(t('list.sep'));
  addLog(d.damage != null || d.damagePct != null   // "You Nasty Cut the Sewer Rat: 12 damage (crit!), Bleed on target."
    ? t('log.youAbility', { ability: abilityName(id), foe: action.enemy.name, what })
    : t('log.abilityUsed', { ability: abilityName(id), what }), 'scene', 'combat');
}

// Which ability (if any) replaces this turn's attack: a queued manual pick, else the tactic.
function pickAbility(action, c) {
  const abilities = currentAbilities(state.run.build);
  if (!abilities.length) return null;
  if (c.queued && abilityReady(c.queued, c) && abilities.some(a => a.id === c.queued)) return c.queued;
  const have = new Set(abilities.map(a => a.id));
  for (const e of tacticFor(action.id, abilities)) {
    if (have.has(e.id) && abilityReady(e.id, c) && ruleOk(e, state.run, c, foeOf(action))) return e.id;
  }
  return null;
}

// One turn (your attack bar filled): use an ability instead of attacking, or attack. Then cool down.
function takeTurn(action, c) {
  const cds = fightCooldowns(c);
  let id = null;
  if (state.run.health > 0 && c.enemyHp > 0) {
    id = pickAbility(action, c);
    if (id) {
      useAbility(id, action, c);
      c.queued = null;
    } else {
      const me = state.run.build.combat;
      const r = dealDamage('player', 'enemy', { amount: me.damage, type: me.damageType, canCrit: true, canDodge: true, source: t('src.basic') }, action, c);
      if (r.dodged) addLog(t('log.foeDodges', { foe: action.enemy.name }), 'scene', 'combat');
      else addLog(t('log.youHit', { foe: action.enemy.name, hit: hitText(r) }), 'scene', 'combat');
    }
  }
  for (const k of Object.keys(cds)) cds[k] = Math.max(0, cds[k] - 1);
  if (id) cds[id] = abilityDef(id).cooldown;
  tickPassiveCooldowns(c);
}

// Clicking a ready ability queues it to replace your next attack (click again to cancel).
function manualCast(fightId, abilityId) {
  const run = state.run;
  if (state.mode !== 'run' || run.active !== fightId) return;
  const c = combatState(findAction(fightId));
  if (c.queued === abilityId) { c.queued = null; return; }
  if (abilityReady(abilityId, c)) c.queued = abilityId;
}
