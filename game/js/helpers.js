'use strict';

/* Small shared helpers: formatting, names, effect descriptions. */

const $ = sel => document.querySelector(sel);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const pct = x => fmtNum(Math.round(x * 100)) + '%';
const barWidth = x => (clamp(x, 0, 1) * 100).toFixed(2) + '%';   // precise, for smooth bars
const num = x => fmtNum(x);   // language-aware: 1.5 / 1,5
const skillName = id => SKILLS[id].name;
const rarityOf = id => RARITIES[SKILLS[id].rarity];
const rarityRank = id => RARITY_ORDER.indexOf(SKILLS[id].rarity);

function coloredName(id) {
  return `<span class="name" style="color:${rarityOf(id).color}">${skillName(id)}</span>`;
}

const typeLabel = tv => (DAMAGE_TYPES[tv] ? DAMAGE_TYPES[tv].name.toLocaleLowerCase(LANG) : tv);
// A status id or status tag, for text: its name if it's a status, else the tag itself.
const statusLabel = id => (STATUS_EFFECTS[id] ? STATUS_EFFECTS[id].name : id);
// "Stun: immune, poison: 50%" from { stun: 1, poison: 0.5 }
const statusResistText = sr => Object.entries(sr || {}).map(([k, v]) => t(v >= 1 ? 'res.statusImmune' : 'res.statusResist', { status: statusLabel(k), v: pct(v) })).join(t('list.sep'));

// Combat bonuses of a skill or item ("+2 armor, +30% fire resistance, ...").
function describeCombat(c, out) {
  if (!c) return out;
  const n = num, p = pct;
  if (c.health) out.push(t('fx.health', { v: n(c.health) }));
  if (c.healthPct) out.push(t('fx.healthPct', { v: p(c.healthPct) }));
  if (c.damage) out.push(t('fx.damage', { v: n(c.damage) }));
  if (c.damageType) out.push(t('fx.damageType', { type: typeLabel(c.damageType) }));
  if (c.attackSpeed) out.push(t('fx.attackSpeed', { v: p(c.attackSpeed) }));
  if (c.armor) out.push(t('fx.armor', { v: n(c.armor) }));
  if (c.ward) out.push(t('fx.ward', { v: n(c.ward) }));
  if (c.dodge) out.push(t('fx.dodge', { v: p(c.dodge) }));
  if (c.crit) out.push(t('fx.crit', { v: p(c.crit) }));
  if (c.critMult) out.push(t('fx.critMult', { v: p(c.critMult) }));
  for (const [ty, v] of Object.entries(c.resist || {})) {
    out.push(v >= 0 ? t('fx.resist', { v: p(v), type: typeLabel(ty) }) : t('fx.weakness', { v: p(-v), type: typeLabel(ty) }));
  }
  for (const [ty, v] of Object.entries(c.damageBonus || {})) {
    out.push(ty === 'all' ? t('fx.damageBonusAll', { v: p(v) }) : t('fx.damageBonus', { v: p(v), type: typeLabel(ty) }));
  }
  for (const [tg, v] of Object.entries(c.damageVs || {})) out.push(t('fx.damageVs', { v: p(v), tag: enemyTagName(tg) }));
  for (const [ty, v] of Object.entries(c.penetration || {})) out.push(t('fx.penetration', { v: p(v), type: typeLabel(ty) }));
  if (c.armorPen) out.push(t('fx.armorPen', { v: n(c.armorPen) }));
  if (c.wardPen) out.push(t('fx.wardPen', { v: n(c.wardPen) }));
  if (c.regen) out.push(t('fx.regen', { v: n(c.regen) }));
  if (c.restBonus) out.push(t('fx.restBonus', { v: p(c.restBonus) }));
  if (c.mana) out.push(t('fx.mana', { v: n(c.mana) }));
  if (c.manaRegen) out.push(t('fx.manaRegen', { v: n(c.manaRegen) }));
  for (const [id, v] of Object.entries(c.statusDuration || {})) out.push(t('fx.statusDuration', { v: (v >= 0 ? '+' : '−') + p(Math.abs(v)), status: statusLabel(id) }));
  return out;
}

// Stat, energy and tag bonuses shared by skills and blessings.
function describeBasics(def, out) {
  for (const [st, v] of Object.entries(def.stats || {})) out.push(t('fx.stat', { v: num(v), stat: statShort(st) }));
  if (def.energy) out.push(t('fx.energy', { v: num(def.energy) }));
  if (def.foodMax) out.push(t('fx.foodMax', { v: num(def.foodMax) }));
  if (def.foodEnergy) out.push(t('fx.foodEnergy', { v: pct(def.foodEnergy) }));
  if (def.dropChance) out.push(t('fx.dropChance', { v: pct(def.dropChance) }));
  describeCombat(def.combat, out);
  for (const [tag, b] of Object.entries(def.tags || {})) {
    if (b.speed) out.push(t('fx.tagSpeed', { v: pct(b.speed), tag: TAG_NAMES[tag] }));
    if (b.success) out.push(t('fx.tagSuccess', { v: pct(b.success), tag: TAG_NAMES[tag] }));
  }
  return fixSigns(out);
}

// Effect texts are written as "+{v} …"; a negative value would read "+-15 health". Make it "−15 health".
function fixSigns(list) {
  for (let i = 0; i < list.length; i++) list[i] = list[i].replace(/\+\s?[-−](?=\d)/g, '−');
  return list;
}

function describeEffects(id) {
  const def = SKILLS[id];
  const out = [];
  for (const [st, v] of Object.entries(def.stats || {})) out.push(t('fx.stat', { v: num(v), stat: statShort(st) }));
  if (def.energy) out.push(t('fx.energy', { v: num(def.energy) }));
  if (def.foodMax) out.push(t('fx.foodMax', { v: num(def.foodMax) }));
  if (def.foodEnergy) out.push(t('fx.foodEnergy', { v: pct(def.foodEnergy) }));
  if (def.dropChance) out.push(t('fx.dropChance', { v: pct(def.dropChance) }));
  describeCombat(def.combat, out);
  if (def.ability) out.push(t('fx.ability', { name: def.ability.name || def.name, what: describeAbility(id) }));
  if (def.passive) out.push(t('fx.passive', { name: def.passive.name || def.name, what: describePassive(id) }));
  for (const [tag, b] of Object.entries(def.tags || {})) {
    if (b.speed) out.push(t('fx.tagSpeed', { v: pct(b.speed), tag: TAG_NAMES[tag] }));
    if (b.success) out.push(t('fx.tagSuccess', { v: pct(b.success), tag: TAG_NAMES[tag] }));
  }
  return fixSigns(out).join(t('list.sep'));
}

// Short stat label ("STR"). Translatable via ui keys stat.short.<stat>.
const statShort = st => t('stat.short.' + st);

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
// "Act II": numbered by the act's position in the current quest (its first act is Act I).
function actLabel(actId) {
  const q = typeof state !== 'undefined' && state && QUESTS[state.quest];
  const k = (q ? q.acts.indexOf(actId) : -1) + 1;
  return k ? t('act.label', { n: ROMAN[k] || k }) : (ACTS[actId] ? ACTS[actId].name : t('act.label', { n: '' }));
}
const actScenes = actId => SCENES.filter(sc => sc.act === actId && !sc.returns);   // a deadline's penalty scene isn't one of the act's scenes

// Speedrun clock: "1:23.4"
function fmtClock(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}
// "+1.2" / "−0.8"
const fmtDiff = d => (d < 0 ? '−' : '+') + Math.abs(d).toFixed(1);

// Short countdown format: "4.2s", "1m 05s"
function fmtSecs(sec) {
  if (sec < 60) return t('time.secs', { s: fmtNum(Math.round(sec * 10) / 10) });
  const s = Math.floor(sec % 60);
  return t('time.minSecs', { m: Math.floor(sec / 60), s: String(s).padStart(2, '0') });
}


// Attack intervals: always two decimals, in the language's style ("4.95s" / "4,95s").
let fmt2 = null;
function fmtInterval(sec) {
  if (!fmt2) fmt2 = new Intl.NumberFormat(LANG, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return t('time.secs', { s: fmt2.format(sec) });
}

function fmtTime(sec) {
  const s = Math.round(sec);
  if (s < 60) return t('time.secs', { s });
  return t('time.minSecs', { m: Math.floor(s / 60), s: s % 60 });
}

// ['mote_dex', 'mote_dex', 'mote_wis'] -> "2× Mote of Dexterity, Mote of Wisdom"
function describeList(ids) {
  const counts = {};
  for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  return Object.entries(counts).map(([id, n]) => (n > 1 ? t('list.times', { n, name: skillName(id) }) : skillName(id))).join(t('list.sep'));
}
