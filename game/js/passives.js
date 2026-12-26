'use strict';

/* Passive abilities: trigger by themselves, not part of tactics. (Enemy turns: js/enemies.js.)

   Passive, on a skill or item:
     passive: {
       name?,
       trigger:      'lowHealth' | 'lowMana' | 'lowEnergy'   fires when that drops below `threshold`
                     'onHit'        when an enemy's direct hit lands on you (can reduce that hit)
                     'onAttack'     when your own direct hit lands (basic attack or ability)
                     'everySecond'  rolled once per second of fight time
       threshold: 0.3,        // low… triggers: share of max (checked whenever it could have changed)
       chance: 0.25,          // chance to fire each time the trigger happens (default 1)
       oncePerFight: true,    // default: true for the low… triggers, false for the rest
       cooldown: 3,           // your turns before it can fire again
       lasts:        (optional) how long the statuses it applies last:
                     'fight'  until the fight ends
                     'while'  low… triggers only: while you're below the threshold. Back above it,
                              they end; drop below again and it fires again (not once per fight)
       effects (any combination):
         reduce       onHit only: the hit deals this share less (0.5 = 50% less)
         counter, counterType   damage dealt to the enemy ("back" for onHit, extra otherwise)
         heal         instant health;  regen + regenDuration: health per second for that long
         mana, energy restored instantly
         applies      status effects, like abilities: [{ status, chance?, duration?, power?, target? }]
         scaling: { dex: 1 }    adds stat × value to counter, heal, regen, mana and energy
     }
   Damage from passives never triggers other passives, so they can't chain. */

const LOW_TRIGGERS = ['lowHealth', 'lowMana', 'lowEnergy'];

/* ---------- Passives ---------- */

function currentPassives(build) {
  return build.passives || [];
}

function passiveDef(id) {
  return (SKILLS[id] || ITEMS[id]).passive;
}

function passiveName(id) {
  const src = SKILLS[id] || ITEMS[id];
  return src.passive.name || src.name;
}

const passiveAmount = (def, base, build) => abilityAmount(def, base, build);
const oncePerFight = def => def.oncePerFight ?? (LOW_TRIGGERS.includes(def.trigger) && def.lasts !== 'while');

// "30% chance when hit · 3-turn cooldown · −60% damage taken · 5 + 1×DEX damage back"
function describePassive(id, build) {
  const d = passiveDef(id);
  const scale = Object.entries(d.scaling || {}).map(([st, k]) => t('part.scaling', { k: num(k), stat: statShort(st) })).join('');
  const now = base => (build && scale ? ` (${num(Math.round(passiveAmount(d, base, build) * 10) / 10)})` : '');
  const parts = [];
  const chance = d.chance ?? 1;
  if (LOW_TRIGGERS.includes(d.trigger)) {
    parts.push(t('passive.' + d.trigger, { v: pct(d.threshold) }));
    if (chance < 1) parts.push(t('passive.chance', { v: pct(chance) }));
  } else {
    parts.push(chance < 1 ? t('passive.' + d.trigger, { v: pct(chance) }) : t('passive.' + d.trigger + '.always'));
  }
  if (oncePerFight(d)) parts.push(t('passive.once'));
  if (d.cooldown) parts.push(t('passive.cooldown', { n: d.cooldown }));
  if (d.reduce) parts.push(t('passive.reduce', { v: pct(d.reduce) }));
  if (d.counter != null) parts.push(t(d.trigger === 'onHit' ? 'passive.counter' : 'passive.extraDamage', { v: num(d.counter) + scale + now(d.counter) }));
  if (d.heal != null) parts.push(t('passive.heal', { v: num(d.heal) + scale + now(d.heal) }));
  if (d.regen != null) parts.push(t('passive.regen', { v: num(d.regen) + scale, s: d.regenDuration }) + now(d.regen));
  if (d.mana != null) parts.push(t('passive.mana', { v: num(d.mana) + scale + now(d.mana) }));
  if (d.energy != null) parts.push(t('passive.energy', { v: num(d.energy) + scale + now(d.energy) }));
  for (const a of d.applies || []) parts.push(describeApply(a, !!d.lasts));
  if (d.lasts && (d.applies || []).length) parts.push(t('passive.lasts.' + d.lasts));
  return parts.join(' · ');
}

function fightPassives(c) {
  c.passives = c.passives || {};
  for (const p of currentPassives(state.run.build)) {
    if (!c.passives[p.id]) c.passives[p.id] = { cd: 0, used: false };
  }
  return c.passives;
}

function passiveReady(def, ps) {
  return ps.cd <= 0 && !(oncePerFight(def) && ps.used);
}

// Heal, heal-over-time, mana and energy parts shared by every trigger.
function applyPassiveHeals(id, def, c, parts) {
  const run = state.run;
  if (def.heal != null) {
    const before = run.health;
    run.health = Math.min(run.build.combat.maxHealth, run.health + passiveAmount(def, def.heal, run.build) * statusMod(c, 'player', 'healing'));
    parts.push(t('part.plusHealth', { n: Math.round(run.health - before) }));
  }
  if (def.regen != null) {
    const perSec = passiveAmount(def, def.regen, run.build);
    c.hots = c.hots || [];
    c.hots.push({ name: passiveName(id), perSec, left: def.regenDuration });
    parts.push(t('part.healingOverTime', { v: num(Math.round(perSec * 10) / 10), s: def.regenDuration }));
  }
  if (def.mana != null) {
    const before = run.mana;
    run.mana = Math.min(run.build.combat.maxMana, run.mana + passiveAmount(def, def.mana, run.build));
    parts.push(t('part.plusMana', { n: Math.round(run.mana - before) }));
  }
  if (def.energy != null) {
    const before = run.energy;
    run.energy = Math.min(run.build.maxEnergy, run.energy + passiveAmount(def, def.energy, run.build));
    parts.push(t('part.plusEnergy', { n: Math.round(run.energy - before) }));
  }
}

function markUsed(def, ps) {
  ps.used = true;
  ps.cd = def.cooldown || 0;
}

// Everything a passive does except reducing a hit. Logs it.
function firePassive(id, def, action, c, parts = [], hit = 0) {
  if (def.counter != null) {
    const r = dealDamage('player', 'enemy', {
      amount: passiveAmount(def, def.counter, state.run.build), type: def.counterType || 'physical',
      canCrit: false, canDodge: false, fromPassive: true, source: t('src.counter', { name: passiveName(id) }),
    }, action, c);
    parts.push(t(def.trigger === 'onHit' ? 'part.hitBack' : 'part.passiveHit', { hit: hitText(r) }));
  }
  applyPassiveHeals(id, def, c, parts);
  applyStatuses(def.applies, 'player', c, parts, def.lasts ? { duration: STATUS_FOREVER, src: id } : null, hit);
  addLog(t('log.passive', { name: passiveName(id), what: parts.join(t('list.sep')) || '—' }), 'scene', 'combat');
}

// Passives with this trigger that are ready and pass their chance roll.
function* readyPassives(c, trigger) {
  const states = fightPassives(c);
  for (const p of currentPassives(state.run.build)) {
    const def = passiveDef(p.id);
    if (def.trigger !== trigger || def.lasts === 'while' || !passiveReady(def, states[p.id])) continue;
    if (Math.random() >= (def.chance ?? 1)) continue;
    yield { id: p.id, def, ps: states[p.id] };
  }
}

// Low health / mana / energy: checked after you take damage and every fight tick.
function checkThresholdPassives(c, action) {
  const run = state.run;
  if (run.health <= 0 || !action) return;
  const now = { lowHealth: [run.health, run.build.combat.maxHealth], lowMana: [run.mana, run.build.combat.maxMana], lowEnergy: [run.energy, run.build.maxEnergy] };
  for (const trig of LOW_TRIGGERS) {
    const [v, max] = now[trig];
    for (const { id, def, ps } of readyPassives(c, trig)) {
      if (!(max > 0) || v >= max * def.threshold) continue;
      markUsed(def, ps);
      firePassive(id, def, action, c);
    }
  }
  // "While low" passives: on when you drop below the threshold, off when you're back above it.
  const states = fightPassives(c);
  for (const p of currentPassives(run.build)) {
    const def = passiveDef(p.id);
    if (def.lasts !== 'while' || !LOW_TRIGGERS.includes(def.trigger)) continue;
    const ps = states[p.id];
    const [v, max] = now[def.trigger];
    const low = max > 0 && v < max * def.threshold;
    if (low && !ps.active && passiveReady(def, ps) && Math.random() < (def.chance ?? 1)) {
      ps.active = true;
      markUsed(def, ps);
      firePassive(p.id, def, action, c);
    } else if (!low && ps.active) {
      ps.active = false;
      removeStatusesFrom(c, p.id);
      addLog(t('log.passiveEnds', { name: passiveName(p.id) }), 'scene', 'combat');
    }
  }
}
const checkLowHealthPassives = checkThresholdPassives;   // older name

// "Every second" passives: one roll each per second of fight time.
function tickTimedPassives(action, c, dt) {
  c.passiveClock = (c.passiveClock || 0) + dt;
  while (c.passiveClock >= 1) {
    c.passiveClock -= 1;
    for (const { id, def, ps } of readyPassives(c, 'everySecond')) {
      markUsed(def, ps);
      firePassive(id, def, action, c);
    }
  }
}

// When your own direct hit lands (not dodged; not damage over time or from a passive).
function onPlayerAttackPassives(action, c, hit) {
  for (const { id, def, ps } of readyPassives(c, 'onAttack')) {
    if (c.enemyHp <= 0) break;
    markUsed(def, ps);
    firePassive(id, def, action, c, [], hit);
  }
}

// Heal-over-time effects tick with fight time.
function tickHots(c, dt) {
  if (!c.hots || !c.hots.length) return;
  const run = state.run;
  for (const h of c.hots) {
    const step = Math.min(dt, h.left);
    run.health = Math.min(run.build.combat.maxHealth, run.health + h.perSec * step * statusMod(c, 'player', 'healing'));
    h.left -= step;
  }
  c.hots = c.hots.filter(h => h.left > 0);
}

// Called by dealDamage when you take a direct hit (after armor/resistance): the first on-hit
// passive that fires can reduce the hit, hit back, heal and apply statuses. Returns the damage left.
function onPlayerHitPassives(action, c, dmg) {
  for (const { id, def, ps } of readyPassives(c, 'onHit')) {
    const parts = [];
    if (def.reduce) {
      const before = dmg;
      dmg = Math.max(0, Math.round(dmg * (1 - def.reduce)));
      parts.push(t('part.blocked', { n: before - dmg }));
    }
    markUsed(def, ps);   // before the counter, so it can't trigger itself
    firePassive(id, def, action, c, parts, dmg);
    break;   // one on-hit passive per hit
  }
  return dmg;
}

/* ---------- Enemy passives ----------
   foe.passives: [{ name, desc?, trigger, threshold?, chance?, oncePerFight?, cooldown?, lasts?,
                    reduce?, counter?, counterType?, heal?, regen?, regenDuration?, mana?, applies? }]
   Same as yours, from the enemy's side: lowHealth / lowMana (its own), onHit (your hit lands on it;
   can reduce it or hit back), onAttack (its hit lands on you), everySecond. No energy, no scaling.
   Cooldowns count the enemy's turns. Kept per fight in c.enemyPassives by list position. */

function enemyPassiveStates(action, c) {
  const foe = foeOf(action);
  c.enemyPassives = c.enemyPassives || {};
  (foe.passives || []).forEach((p, i) => { if (!c.enemyPassives[i]) c.enemyPassives[i] = { cd: 0, used: false }; });
  return c.enemyPassives;
}

function* readyEnemyPassives(action, c, trigger) {
  const states = enemyPassiveStates(action, c);
  const list = foeOf(action).passives || [];
  for (let i = 0; i < list.length; i++) {
    const def = list[i];
    if (def.trigger !== trigger || def.lasts === 'while' || !passiveReady(def, states[i])) continue;
    if (Math.random() >= (def.chance ?? 1)) continue;
    yield { i, def, ps: states[i] };
  }
}

function fireEnemyPassive(action, c, i, def, parts = [], hit = 0) {
  const foe = foeOf(action);
  if (def.counter != null) {
    const r = dealDamage('enemy', 'player', { amount: def.counter, type: def.counterType || 'physical', canCrit: false, canDodge: false,
      fromPassive: true, source: def.name }, action, c);
    parts.push(t(def.trigger === 'onHit' ? 'part.hitBack' : 'part.passiveHit', { hit: hitText(r) }));
  }
  if (def.heal != null) parts.push(t('part.heals', { n: Math.round(healSide('enemy', def.heal, action, c)) }));
  if (def.regen != null) {
    (c.enemyHots = c.enemyHots || []).push({ perSec: def.regen, left: def.regenDuration });
    parts.push(t('part.healingOverTime', { v: num(def.regen), s: def.regenDuration }));
  }
  if (def.mana != null && foe.mana) {
    const before = enemyMana(c, foe);
    c.enemyMana = Math.min(foe.mana, c.enemyMana + def.mana);
    parts.push(t('part.plusMana', { n: Math.round(c.enemyMana - before) }));
  }
  applyStatuses(def.applies, 'enemy', c, parts, def.lasts ? { duration: STATUS_FOREVER, src: 'e' + i } : null, hit);
  addLog(t('log.foePassive', { foe: foe.name, name: def.name, what: parts.join(t('list.sep')) || '—' }), 'hurt', 'combat');
}

function checkEnemyThresholdPassives(action, c) {
  const foe = foeOf(action);
  if (!(foe.passives || []).length || c.enemyHp <= 0) return;
  const now = { lowHealth: [c.enemyHp, foe.health], lowMana: [enemyMana(c, foe), foe.mana || 0] };
  for (const trig of ['lowHealth', 'lowMana']) {
    const [v, max] = now[trig];
    for (const { i, def, ps } of readyEnemyPassives(action, c, trig)) {
      if (!(max > 0) || v >= max * def.threshold) continue;
      markUsed(def, ps);
      fireEnemyPassive(action, c, i, def);
    }
  }
  const states = enemyPassiveStates(action, c);
  foe.passives.forEach((def, i) => {
    if (def.lasts !== 'while' || !now[def.trigger]) return;
    const ps = states[i];
    const [v, max] = now[def.trigger];
    const low = max > 0 && v < max * def.threshold;
    if (low && !ps.active && passiveReady(def, ps) && Math.random() < (def.chance ?? 1)) {
      ps.active = true;
      markUsed(def, ps);
      fireEnemyPassive(action, c, i, def);
    } else if (!low && ps.active) {
      ps.active = false;
      removeStatusesFrom(c, 'e' + i);
      addLog(t('log.foePassiveEnds', { foe: foe.name, name: def.name }), 'scene', 'combat');
    }
  });
}

// Every fight tick: mana regen, heal-over-time, "every second" rolls, low health/mana checks.
function tickEnemyPassives(action, c, dt) {
  const foe = foeOf(action);
  if (foe.mana) c.enemyMana = Math.min(foe.mana, enemyMana(c, foe) + (foe.manaRegen || 0) * dt);
  if (c.enemyHots && c.enemyHots.length) {
    for (const h of c.enemyHots) {
      const step = Math.min(dt, h.left);
      c.enemyHp = Math.min(foe.health, c.enemyHp + h.perSec * step * statusMod(c, 'enemy', 'healing'));
      h.left -= step;
    }
    c.enemyHots = c.enemyHots.filter(h => h.left > 0);
  }
  if (!(foe.passives || []).length) return;
  c.enemyPassiveClock = (c.enemyPassiveClock || 0) + dt;
  while (c.enemyPassiveClock >= 1) {
    c.enemyPassiveClock -= 1;
    for (const { i, def, ps } of readyEnemyPassives(action, c, 'everySecond')) {
      if (c.enemyHp <= 0 || state.run.health <= 0) break;
      markUsed(def, ps);
      fireEnemyPassive(action, c, i, def);
    }
  }
  checkEnemyThresholdPassives(action, c);
}

// Your direct hit lands on the enemy: its first "when hit" passive that fires. Returns damage left.
function onEnemyHitPassives(action, c, dmg) {
  for (const { i, def, ps } of readyEnemyPassives(action, c, 'onHit')) {
    const parts = [];
    if (def.reduce) {
      const before = dmg;
      dmg = Math.max(0, Math.round(dmg * (1 - def.reduce)));
      parts.push(t('part.blocked', { n: before - dmg }));
    }
    markUsed(def, ps);
    fireEnemyPassive(action, c, i, def, parts, dmg);
    break;
  }
  return dmg;
}

// The enemy's direct hit lands on you.
function onEnemyAttackPassives(action, c, hit) {
  for (const { i, def, ps } of readyEnemyPassives(action, c, 'onAttack')) {
    if (state.run.health <= 0) break;
    markUsed(def, ps);
    fireEnemyPassive(action, c, i, def, [], hit);
  }
}

function tickEnemyPassiveCooldowns(action, c) {
  for (const ps of Object.values(enemyPassiveStates(action, c))) ps.cd = Math.max(0, ps.cd - 1);
}

// "30% chance when hit · −50% damage taken" (for tooltips and the Codex)
function describeEnemyPassive(d) {
  const parts = [];
  const chance = d.chance ?? 1;
  const trig = { lowHealth: 'efoe.lowHealth', lowMana: 'efoe.lowMana', onHit: 'efoe.onHit', onAttack: 'efoe.onAttack', everySecond: 'efoe.everySecond' }[d.trigger];
  if (d.trigger === 'lowHealth' || d.trigger === 'lowMana') {
    parts.push(t(trig, { v: pct(d.threshold) }));
    if (chance < 1) parts.push(t('passive.chance', { v: pct(chance) }));
  } else parts.push(chance < 1 ? t(trig, { v: pct(chance) }) : t(trig + '.always'));
  if (oncePerFight(d)) parts.push(t('passive.once'));
  if (d.cooldown) parts.push(t('passive.cooldown', { n: d.cooldown }));
  if (d.reduce) parts.push(t('passive.reduce', { v: pct(d.reduce) }));
  if (d.counter != null) parts.push(d.counterType && d.counterType !== 'physical' ? t('hit.typedDamage', { n: d.counter, type: typeLabel(d.counterType) }) : t('hit.damage', { n: d.counter }));
  if (d.heal != null) parts.push(t('passive.heal', { v: num(d.heal) }));
  if (d.regen != null) parts.push(t('passive.regen', { v: num(d.regen), s: d.regenDuration }));
  if (d.mana != null) parts.push(t('passive.mana', { v: num(d.mana) }));
  for (const a of d.applies || []) parts.push(describeApply(a, !!d.lasts, true));
  if (d.lasts && (d.applies || []).length) parts.push(t('passive.lasts.' + d.lasts));
  return parts.join(' · ');
}

// Passive cooldowns go down on your turns (called from takeTurn).
function tickPassiveCooldowns(c) {
  for (const ps of Object.values(fightPassives(c))) ps.cd = Math.max(0, ps.cd - 1);
}
