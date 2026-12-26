'use strict';

/* The damage engine. Every hit, heal, shield and status effect in a fight goes through here,
   for the player and enemies alike, so new rules only need adding once.

   A "side" is 'player' or 'enemy'. unit(side) gives a common view of either:
     { side, name, hp (get/set), maxHp, stats }
   stats: { damageType, armor, ward, resist{}, penetration{}, armorPen, wardPen,
            damageBonus{}, crit, critMult, dodge }

   Damage packet (what an attack sends):
     { amount, type, canCrit, canDodge, isDot, fromPassive, source }
   Order: crit → damage bonuses & status mods → dodge → resistance − penetration (capped) →
          flat reduction (armor/ward − penetration) → round (0 allowed) → on-hit passives →
          shield → health. */

const other = side => (side === 'player' ? 'enemy' : 'player');

// Normalised combat stats for an enemy definition (anything missing gets a default).
function enemyStats(foe) {
  return {
    damageType: foe.damageType || 'physical',
    armor: foe.armor || 0,
    ward: foe.ward || 0,
    resist: foe.resist || {},
    penetration: foe.penetration || {},
    armorPen: foe.armorPen || 0,
    wardPen: foe.wardPen || 0,
    damageBonus: foe.damageBonus || {},
    tags: foe.tags || [],
    crit: foe.crit || 0,
    critMult: foe.critMult || BASE_CRIT_MULT,
    dodge: foe.dodge || 0,
    resistCap: foe.resistCap ?? ENEMY_RESIST_CAP,
  };
}

function unit(side, action, c) {
  const run = state.run;
  if (side === 'player') {
    return {
      side, get name() { return t('unit.you'); },
      get hp() { return run.health; }, set hp(v) { run.health = v; },
      maxHp: run.build.combat.maxHealth,
      stats: run.build.combat,
    };
  }
  const foe = foeOf(action);
  return {
    side, name: foe.name,
    get hp() { return c.enemyHp; }, set hp(v) { c.enemyHp = v; },
    maxHp: foe.health,
    stats: enemyStats(foe),
  };
}

/* ---------- Fight state: statuses and shields ---------- */

function fightExtras(c) {
  c.status = c.status || { player: [], enemy: [] };
  c.shield = c.shield || { player: 0, enemy: 0 };
  return c;
}

const isStun = def => !!(def.stun || def.skipTurn);   // skipTurn: older name

/* ---------- Status effects ----------
   A side's statuses are entries { id, left (seconds), power (flat per second), stacks, acc }.
   One entry per status id per side. What re-applying does (def.stack), and what happens when
   its time runs out:
     'refresh' (default)  keeps the highest power and the longest time    → it ends
     'time'               the time adds up (capped at maxStacks × duration) → it ends
     'add'                +1 stack (up to maxStacks), power adds up, time resets → all stacks end
     'decay'              +1 stack (up to maxStacks), power adds up, time resets → ONE stack ends
                          and the timer starts again, until the last one is gone
   Modifiers (mods) count once per stack: haste +10% attack speed × 5 stacks = +50%.
   Entries also keep `dur` (the full duration, for decay restarting its timer). */

// Statuses on a side grouped by id: { id: { def, stacks, power, left (longest) } }
function statusGroups(c, side) {
  const g = {};
  for (const s of fightExtras(c).status[side]) {
    const def = STATUS_EFFECTS[s.id];
    if (!def) continue;
    const x = g[s.id] || (g[s.id] = { def, stacks: 0, power: 0, left: 0 });
    x.stacks += s.stacks || 1;
    x.power += s.power || 0;
    x.left = Math.max(x.left, s.left);
  }
  return g;
}

// Product of a percentage modifier on a side: e.g. two different -25% damageDealt = ×0.5625.
// keys: damageDealt, damageTaken, chargeSpeed, healing. A stun stops that side's attack bar.
function statusMod(c, side, key) {
  let m = 1;
  for (const { def, stacks } of Object.values(statusGroups(c, side))) {
    if (key === 'chargeSpeed' && isStun(def)) return 0;
    const v = def.mods && def.mods[key];
    if (typeof v === 'number' && v) m *= 1 + v * stacks;
  }
  return Math.max(0, m);
}

// Flat changes from statuses: 'armor' or 'ward' (per stack).
function statusFlat(c, side, key) {
  let n = 0;
  for (const { def, stacks } of Object.values(statusGroups(c, side))) n += ((def.mods || {})[key] || 0) * stacks;
  return n;
}

// Resistance changes from statuses for a damage type (its own entry plus 'all'), per stack.
function statusResist(c, side, type) {
  let n = 0;
  for (const { def, stacks } of Object.values(statusGroups(c, side))) {
    const r = (def.mods || {}).resist || {};
    n += ((r[type] || 0) + (r.all || 0)) * stacks;
  }
  return n;
}

// How long a status lasts on this side: × this factor. 0 or less = immune.
// You: statusDuration bonuses ("-50% stun duration"). Enemies: their statusResist (stun 100%).
// Both match the status id or any of its tags (so "poison" can cover every poison tier).
function statusDurationFactor(c, side, id, def) {
  const keys = [id, ...(def.tags || [])];
  if (side === 'player') {
    const sd = (state.run.build.combat.statusDuration) || {};
    return keys.reduce((f, k) => f * (sd[k] ?? 1), 1);
  }
  const fight = c.fight && actionById(c.fight);
  const sr = (fight && foeOf(fight).statusResist) || {};
  return keys.reduce((f, k) => f * (1 - (sr[k] || 0)), 1);
}

// Returns false if the side is immune.
function applyStatus(c, side, id, opts = {}) {
  const def = STATUS_EFFECTS[id];
  if (!def) return false;
  const list = fightExtras(c).status[side];
  const factor = statusDurationFactor(c, side, id, def);
  if (factor <= 0) return false;
  const secs = (opts.duration ?? def.duration ?? 1) * factor;
  const power = opts.power ?? def.power ?? 0;
  const max = def.maxStacks || Infinity;
  const mode = def.stack || 'refresh';
  fightReport(c).statuses[side][id] = (fightReport(c).statuses[side][id] || 0) + 1;
  if (isStun(def)) fightReport(c).stunned[side]++;
  const cur = list.find(s => s.id === id);
  if (!cur) { list.push({ id, left: secs, dur: secs, power, stacks: 1, acc: 0, ...(opts.src ? { src: opts.src } : {}) }); return true; }
  if (opts.src) cur.src = opts.src;
  if (mode === 'add' || mode === 'decay' || mode === 'separate') {   // 'separate': older name of decay
    if ((cur.stacks || 1) < max) { cur.stacks = (cur.stacks || 1) + 1; cur.power += power; }
    cur.left = Math.max(cur.left, secs);
    cur.dur = Math.max(cur.dur || 0, secs);
  } else if (mode === 'time') {
    cur.left = Math.min(cur.left + secs, max === Infinity ? Infinity : max * secs);
    cur.power = Math.max(cur.power, power);
  } else {
    cur.power = Math.max(cur.power, power);
    cur.left = Math.max(cur.left, secs);
  }
  return true;
}

// Statuses that last until the fight ends (passives with lasts: 'fight' / 'while'). A large number
// rather than Infinity, so it survives saving.
const STATUS_FOREVER = 1e9;
const lastsForever = s => s.left >= STATUS_FOREVER / 2;

// `applies` list on an ability/passive: [{ status, chance?, duration?, power?, ofHit?, scaling?, target? }]
// extra: { duration, src } override, e.g. { duration: STATUS_FOREVER, src: passive id }.
// hit: damage of the hit that caused this (for "30% of hit"); none/0 = those statuses aren't applied.
function applyStatuses(list, casterSide, c, logParts, extra, hit) {
  for (const a of list || []) {
    const def = STATUS_EFFECTS[a.status];
    if (!def) continue;
    if (a.ofHit != null && !(hit > 0)) continue;   // dodged, or nothing got through
    if (Math.random() >= (a.chance ?? 1)) continue;
    const target = a.target === 'self' || (!a.target && def.kind === 'buff') ? casterSide : other(casterSide);
    const opts = { ...a, power: statusPower(a, def, casterSide, hit), ...(extra || {}) };
    const took = applyStatus(c, target, a.status, opts);
    if (logParts) logParts.push(!took ? t('part.statusImmune', { status: def.name }) : target === casterSide ? def.name : t(target === 'player' ? 'part.statusOnYou' : 'part.statusOnTarget', { status: def.name }));
  }
}

// Strength of one application: the given number (or the status's default), plus a share of the
// hit ("30% of hit": the number then defaults to 0), plus stat scaling ("+ INT 0.5", yours only).
function statusPower(a, def, casterSide, hit) {
  let power = a.power ?? (a.ofHit != null ? 0 : def.power ?? 0);
  if (a.ofHit != null) power += a.ofHit * (hit || 0);
  if (a.scaling && casterSide === 'player' && state.run && state.run.build) {
    for (const [st, k] of Object.entries(a.scaling)) power += (state.run.build.stats[st] || 0) * k;
  }
  return Math.round(power * 10) / 10;
}

function addShield(c, side, amount) {
  fightExtras(c).shield[side] += amount;
}

/* ---------- Damage ---------- */

// Returns a breakdown: { final, dodged, crit, absorbed, type }.
function dealDamage(attackerSide, targetSide, packet, action, c) {
  fightExtras(c);
  const target = unit(targetSide, action, c);
  const attacker = attackerSide ? unit(attackerSide, action, c) : null;
  const type = DAMAGE_TYPES[packet.type] ? packet.type : 'physical';
  const tdef = DAMAGE_TYPES[type];
  const ts = target.stats;
  let amount = packet.amount;
  const out = { type, crit: false, dodged: false, absorbed: 0, final: 0 };

  // 1. Crit
  if (attacker && packet.canCrit && Math.random() < attacker.stats.crit) {
    amount *= attacker.stats.critMult;
    out.crit = true;
  }
  // 2. Damage bonuses (attacker's type bonus × 'all') and status modifiers
  if (attacker) {
    const db = attacker.stats.damageBonus || {};
    amount *= (db[type] || 1) * (db.all || 1);
    amount *= vsMult(attacker.stats, ts);   // "+20% damage vs vermin"
    amount *= statusMod(c, attackerSide, 'damageDealt');
  }
  // True damage (e.g. burn: a share of a hit that already went through all of this) skips the
  // target's damage-taken statuses, resistance and armor/ward.
  if (!packet.trueDamage) amount *= statusMod(c, targetSide, 'damageTaken');
  // 3. Dodge
  if (packet.canDodge && Math.random() < ts.dodge) {
    out.dodged = true;
    reportHit(c, targetSide, packet.source, out);
    return out;
  }
  // 4–5. Resistance (with status changes), then flat reduction (armor/ward, with status changes).
  // Damage over time from statuses is reduced by resistance only, never by armor/ward.
  if (!tdef.ignoresReduction && !packet.trueDamage) {
    const pen = attacker ? (attacker.stats.penetration || {})[type] || 0 : 0;
    const res = Math.min(ts.resistCap ?? RESIST_CAP, ((ts.resist || {})[type] || 0) + statusResist(c, targetSide, type) - pen);
    amount *= 1 - res;
    if (res >= 1) out.immune = true;
    if (tdef.flat && !packet.isDot) {
      const penFlat = attacker ? attacker.stats[tdef.flat + 'Pen'] || 0 : 0;
      amount -= Math.max(0, (ts[tdef.flat] || 0) + statusFlat(c, targetSide, tdef.flat) - penFlat);
    }
  }
  // 6. Round (never negative; 0 is allowed)
  amount = Math.max(0, Math.round(amount));
  // 7. On-hit passives (player only, direct hits that actually hurt)
  if (targetSide === 'player' && !packet.isDot && !packet.fromPassive && amount > 0) amount = onPlayerHitPassives(action, c, amount);
  if (targetSide === 'enemy' && !packet.isDot && !packet.fromPassive && amount > 0) amount = onEnemyHitPassives(action, c, amount);
  // 8. Shield, then health. Damage over time goes past shields unless its status says "hits shield".
  const shield = c.shield[targetSide];
  if (shield > 0 && amount > 0 && !(packet.isDot && !packet.hitsShield)) {
    out.absorbed = Math.min(shield, amount);
    c.shield[targetSide] -= out.absorbed;
    amount -= out.absorbed;
  }
  target.hp -= amount;
  out.final = amount;
  reportHit(c, targetSide, packet.source, out, target.hp <= 0);
  if (targetSide === 'player') {
    checkAutoItems();
    checkThresholdPassives(c, action);
  } else checkEnemyThresholdPassives(action, c);
  // A direct hit landed: "when you hit" / "when it hits" passives (js/passives.js). Never from passives or DoTs.
  const landed = out.final + (out.absorbed || 0);
  if (attackerSide === 'player' && !packet.isDot && !packet.fromPassive && c.enemyHp > 0) onPlayerAttackPassives(action, c, landed);
  if (attackerSide === 'enemy' && !packet.isDot && !packet.fromPassive && state.run.health > 0) onEnemyAttackPassives(action, c, landed);
  return out;
}

// Bonus damage against the target's tags (enemies have tags, you don't).
const vsMult = (attackerStats, targetStats) => (targetStats.tags || []).reduce((m, tg) => m * ((attackerStats.damageVs || {})[tg] || 1), 1);

// A hit without the random parts (no crit, no dodge, no statuses), for previews:
// resistance − penetration, then flat reduction. Can be 0.
function expectedHit(attackerStats, targetStats, amount, type) {
  const tdef = DAMAGE_TYPES[type] || DAMAGE_TYPES.physical;
  const db = attackerStats.damageBonus || {};
  amount *= (db[type] || 1) * (db.all || 1);
  amount *= vsMult(attackerStats, targetStats);
  if (!tdef.ignoresReduction) {
    const res = Math.min(targetStats.resistCap ?? RESIST_CAP, ((targetStats.resist || {})[type] || 0) - ((attackerStats.penetration || {})[type] || 0));
    amount *= 1 - res;
    if (tdef.flat) amount -= Math.max(0, (targetStats[tdef.flat] || 0) - (attackerStats[tdef.flat + 'Pen'] || 0));
  }
  return Math.max(0, Math.round(amount));
}

// Short text for logs: "18 fire damage (crit)", "dodged", "absorbed by shield"
function hitText(r) {
  if (r.dodged) return t('hit.dodged');
  if (r.immune) return t('hit.immune', { type: typeLabel(r.type) });
  let s = r.type === 'physical' ? t('hit.damage', { n: r.final }) : t('hit.typedDamage', { n: r.final, type: typeLabel(r.type) });
  if (r.crit) s += t('hit.crit');
  if (r.absorbed) s += t('hit.absorbed', { n: r.absorbed });
  return s;
}

function healSide(side, amount, action, c) {
  const u = unit(side, action, c);
  const amt = amount * statusMod(c, side, 'healing');
  const before = u.hp;
  u.hp = Math.min(u.maxHp, u.hp + amt);
  fightReport(c).healed[side] += u.hp - before;
  return u.hp - before;
}

// Removes the statuses a passive put on (lasts: 'while', once you're back above its threshold).
function removeStatusesFrom(c, src) {
  fightExtras(c);
  for (const side of ['player', 'enemy']) c.status[side] = c.status[side].filter(s => s.src !== src);
}

/* ---------- Status effects over time ----------
   Statuses last seconds of fight time (fight time only passes while you're in the fight).
   Once every STATUS_TICK seconds a status with dot (damage) or hot (healing) works on its
   resource (health by default; mana or energy only exist on you):
     amount = power, or power % of max / current for statuses marked "% max" / "% current" (pctOf).
   Power adds up per stack for add / decay statuses: "bleed 2" = 2% of max health per stack.
   Health damage goes through the damage pipeline as damage over time: resistance applies,
   armor/ward don't, and it's rounded. Mana/energy drains are reduced by resistance to its type. */

const STATUS_TICK = 1;

// A resource on a side: { get(), set(v), max } or null (enemies have only health).
function resourceOf(side, res, action, c) {
  const run = state.run;
  if (res === 'health') { const u = unit(side, action, c); return { get: () => u.hp, set: v => { u.hp = v; }, max: u.maxHp }; }
  if (side !== 'player') return null;
  if (side !== 'player') {
    const foe = foeOf(action);
    if (res === 'mana' && foe.mana) { enemyMana(c, foe); return { get: () => c.enemyMana, set: v => { c.enemyMana = v; }, max: foe.mana }; }
    return null;   // enemies have no energy
  }
  if (res === 'mana') return { get: () => run.mana, set: v => { run.mana = v; }, max: run.build.combat.maxMana };
  if (res === 'energy') return { get: () => run.energy, set: v => { run.energy = v; }, max: run.build.maxEnergy };
  return null;
}

function statusTick(action, c, side, s, def) {
  const resName = def.resource || 'health';
  const r = resourceOf(side, resName, action, c);
  if (!r) return;
  const p = s.power || 0;
  const amount = def.pctOf === 'max' ? p / 100 * r.max : def.pctOf === 'current' ? p / 100 * r.get() : p;
  if (!(amount > 0)) return;
  if (def.hot) {
    if (resName === 'health') healSide(side, amount, action, c);
    else r.set(Math.min(r.max, r.get() + amount));
    return;
  }
  if (!def.dot) return;
  if (resName === 'health') {
    const hit = dealDamage(null, side, { amount, type: def.dot.type, isDot: true, hitsShield: !!def.hitsShield, trueDamage: !!def.trueDamage, source: def.name }, action, c);
    if (side === 'enemy') addLog(t('log.dotFoe', { foe: unit(side, action, c).name, hit: hitText(hit), status: def.name }), 'scene', 'combat');
    else addLog(t('log.dotYou', { status: def.name, hit: hitText(hit) }), 'hurt', 'combat');
    return;
  }
  const ts = unit(side, action, c).stats;
  const tdef = DAMAGE_TYPES[def.dot.type] || {};
  const res = tdef.ignoresReduction ? 0 : Math.min(ts.resistCap ?? RESIST_CAP, ((ts.resist || {})[def.dot.type] || 0) + statusResist(c, side, def.dot.type));
  const drained = Math.min(r.get(), amount * (1 - res));
  r.set(r.get() - drained);
  if (drained > 0) addLog(side === 'player' ? t('log.drainYou', { status: def.name, n: num(drained), res: t('res.' + resName) })
    : t('log.drainFoe', { foe: unit(side, action, c).name, status: def.name, n: num(drained), res: t('res.' + resName) }), side === 'player' ? 'hurt' : 'scene', 'combat');
}

function tickStatuses(action, c, dt) {
  fightExtras(c);
  for (const side of ['player', 'enemy']) {
    for (const s of [...c.status[side]]) {
      const def = STATUS_EFFECTS[s.id];
      let rem = dt;
      while (rem > 1e-9 && s.left > 1e-9) {
        const step = Math.min(rem, s.left);
        s.left -= step;
        rem -= step;
        s.acc = (s.acc || 0) + step;
        while (def && s.acc >= STATUS_TICK - 1e-9) {
          s.acc -= STATUS_TICK;
          statusTick(action, c, side, s, def);
        }
        // Decay: one stack fades and the timer starts again.
        if (def && s.left <= 1e-9 && (def.stack === 'decay' || def.stack === 'separate') && (s.stacks || 1) > 1) {
          s.power -= s.power / s.stacks;
          s.stacks -= 1;
          s.left = s.dur || def.duration || 1;
        }
      }
    }
    c.status[side] = c.status[side].filter(s => s.left > 1e-9);
  }
}

/* ---------- Describing statuses (Codex, fight pills) ---------- */

// Lines describing a status. live: { power, stacks } from a fight, or nothing for its defaults.
function describeStatus(def, live) {
  const stacks = live ? live.stacks : 1;
  const power = live ? live.power : (def.power || 0);
  const out = [];
  const res = def.resource || 'health';
  if (def.dot || def.hot) {
    const of = def.hot || res !== 'health' ? '' : ' ' + t('res.health');   // "2% of max health bleed damage"
    const amount = def.pctOf === 'max' ? t('status.pctMax', { v: num(power) + '%' }) + of
      : def.pctOf === 'current' ? t('status.pctCurrent', { v: num(power) + '%' }) + of
      : num(power) || '0';
    if (def.hot) out.push(t('status.restores', { amount, res: t('res.' + res) }));
    else if (res === 'health') out.push(t('status.damages', { amount, type: typeLabel(def.dot.type) }) + (def.trueDamage ? ' ' + t('status.trueDamage') : ''));
    else out.push(t('status.drains', { amount, res: t('res.' + res) }));
  }
  if (isStun(def)) out.push(t('status.stunLine'));
  const m = def.mods || {};
  const signed = v => (v >= 0 ? '+' : '−') + pct(Math.abs(v * stacks));
  for (const k of ['damageDealt', 'damageTaken', 'chargeSpeed', 'healing']) if (m[k]) out.push(t('status.mod.' + k, { v: signed(m[k]) }));
  for (const k of ['armor', 'ward']) if (m[k]) out.push(t('status.flat', { v: (m[k] >= 0 ? '+' : '−') + num(Math.abs(m[k] * stacks)), stat: t('stat.' + k).toLocaleLowerCase(LANG) }));
  for (const [ty, v] of Object.entries(m.resist || {})) out.push(t('status.resist', { v: signed(v), type: ty === 'all' ? t('status.allTypes') : typeLabel(ty) }));
  const mode = def.stack || 'refresh';
  const max = def.maxStacks ? t('status.maxStacks', { n: def.maxStacks }) : '';
  if (mode !== 'refresh') out.push(t('status.stack.' + mode) + (max ? ' ' + max : ''));
  return out;
}
