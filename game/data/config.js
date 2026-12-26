'use strict';

/* Core numbers for balancing: stats, energy, combat, rarities, tags. */

/* ---------- Stats ---------- */

const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha', 'luck'];

const STAT_NAMES = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma', luck: 'Luck',
};

// All stats start at 0. In actions they only matter for actions that use them (weights in each
// action's "stats"); in fights, mana and regen they work through the formulas below.
// Skill bonuses always MULTIPLY (each skill separately) unless noted.
//   speed   = (1 + SPEED_PER_STAT × weighted stats) × skill multipliers
//   success = base chance × (1 + STAT_SUCCESS × weighted stats) × skill multipliers, capped at 100%
const BASE_STAT = 0;
const SPEED_PER_STAT = 0.1;   // +10% action speed per weighted stat point
const STAT_SUCCESS = 0.01;    // success chance ×(1 + 1% per weighted stat point)
const BASE_ENERGY = 300;      // max energy (skills, items and blessings with "energy" add to it)
// Pity (js/luck.js). A skill's first drop is certain by DROP_PITY_GUARANTEE × the attempts you'd
// expect to need (3: a 10% drop by the 30th attempt). Success chances are × (1 + LUCK_FACTOR ×
// the luck you're owed from earlier failures this playthrough).
const DROP_PITY_GUARANTEE = 3;
const LUCK_FACTOR = 0.75;
const FOOD_MAX = 3;           // how many of each food you can carry ("+N food" on skills, items and blessings adds to it)
const START_SLOTS = 5;        // skill slots at the start (blessings with "slots" add more)

/* ---------- Combat ----------
   health        = BASE_HEALTH + HEALTH_PER_CON per CON   (+ skill bonuses)
   damage        = BASE_DAMAGE + DAMAGE_PER_STR per STR   (+ skill bonuses)
   attack every  = BASE_ATTACK_INTERVAL / ((1 + ATTACK_SPEED_PER_DEX per DEX) × each skill attackSpeed multiplier)
   armor         = BASE_ARMOR + skill bonuses; reduces each physical hit taken by a flat amount
   A hit can deal 0 (e.g. firebolt vs an immune fire elemental).
*/
const BASE_HEALTH = 100;
const HEALTH_PER_CON = 10;
const BASE_DAMAGE = 10;
const DAMAGE_PER_STR = 1;
const BASE_ATTACK_INTERVAL = 5;     // seconds
const ATTACK_SPEED_PER_DEX = 0.01;  // +1% attack charge speed per DEX point
const BASE_ARMOR = 0;
const ENEMY_INFO_KILLS = 3;        // fight an enemy this many times (won or lost) to see its tactics

/* ---------- Damage, crits, dodge (see the Damage types / Statuses sheets for damage types and status effects) ----------
   Order a hit goes through: crit → damage bonuses & status mods → dodge → resistance (minus
   penetration, capped) → flat reduction (armor for physical, ward for elemental, minus
   penetration) → round (can reach 0) → on-hit passives → shield → health.
   Stacking: resistances and dodge from several sources combine multiplicatively
   (two 20% resists = 1 - 0.8 × 0.8 = 36%); damage bonuses multiply; crit chance, crit damage,
   armor, ward and penetration ADD UP. */
const BASE_CRIT = 0.05;            // 5% crit chance
const CRIT_PER_LUCK = 0.01;        // +1% crit chance per LUCK
const BASE_CRIT_MULT = 1.5;        // crits deal ×1.5
const DODGE_PER_DEX = 0.005;       // +0.5% dodge per DEX
const DODGE_CAP = 0.6;
const RESIST_CAP = 1;              // no cap for the player: sources stack multiplicatively, so only a 100% source makes you immune
const ENEMY_RESIST_CAP = 1;        // enemies can be fully immune (resist 1 = takes 0)
const BASE_WARD = 0;               // flat reduction against elemental damage

/* ---------- Mana ----------
   max mana   = BASE_MANA + MANA_PER_WIS per WIS (+ skill/item "mana")
   mana regen = BASE_MANA_REGEN + MANA_REGEN_PER_WIS per WIS (+ skill/item "manaRegen")   per second
   Regenerates whenever time passes (in and out of combat); resting multiplies it like health regen.
   Actions can use mana with manaDrain (per second); they stop when you run out.
   INT is reserved for spell damage, which each spell will define itself. */
const BASE_MANA = 100;
const MANA_PER_WIS = 10;
const BASE_MANA_REGEN = 1;
const MANA_REGEN_PER_WIS = 0.1;

/* ---------- Health regen and resting ----------
   Health is a resource for the whole run: by default nothing heals you between fights.
   regen = skill/item "regen" only (a luxury: not from CON), per second, in and out of fights.
   Regen only ticks while time passes (working on actions, fighting or resting).
   Rest: only in scenes that have a rest spot ("rest" in the scene's properties). Lasts until health
   and mana are full (or you stop it) and heals per second: (REST_HEAL × max health + regen) × each skill/item "restBonus"
   × the spot's own ×N and boosts. Mana the same with max mana and mana regen. Stops early when full.
   It can't be used once a fight in the scene has started (unless that fight has allowRest: true). */
const REST_HEAL = 0.03;        // share of max health (and max mana) per second while resting
const REST_DRAIN = 1;          // energy per second while resting

/* ---------- Rarities ----------
   Drop chances (set on each action's rewards) are reduced by how often that skill
   has dropped before:  chance × 1 / (previous drops + 1)
   so a 100% drop goes 100%, 50%, 33%, 25%... and a 50% drop goes 50%, 25%, 17%...
*/

// moteMult: when recycled, a skill gives (stat bonus × moteMult) motes of each stat,
// unless the skill sets its own "motes". Crafting costs the same motes.
const RARITIES = {
  basic:     { name: 'Resource',  color: '#8a8678', moteMult: 0 },   // motes only (not equippable)
  common:    { name: 'Common',    color: '#e8e2d0', moteMult: 1 },
  uncommon:  { name: 'Uncommon',  color: '#7fc46a', moteMult: 3 },
  rare:      { name: 'Rare',      color: '#5aa0e8', moteMult: 5 },
  epic:      { name: 'Epic',      color: '#b07ae8', moteMult: 7 },
  legendary: { name: 'Legendary', color: '#f0a040', moteMult: 9 },
};
const RARITY_ORDER = Object.keys(RARITIES);

// Enemy tags (the "tags" column of the Enemies sheet): kinds of enemies that skills can target,
// e.g. "+20% damage vs vermin". An enemy can have several.
const ENEMY_TAGS = {
  vermin:    { name: 'Vermin' },      // rats and other pests
  construct: { name: 'Construct' },   // golems, animated armor...
  humanoid:  { name: 'Humanoid' },    // humans, elves, dwarves...
  greenskin: { name: 'Greenskin' },   // goblins, hobgoblins, orcs...
  insect:    { name: 'Insect' },      // centipedes, giant ants, beetles...
  undead:    { name: 'Undead' },      // skeletons, zombies...
};
const enemyTagName = tg => (ENEMY_TAGS[tg] || { name: tg }).name;

// Tags group actions so skills can boost a whole category ("lock", "stealth"...).
// "all" is special: it applies to every action.
const TAG_NAMES = {
  lockpicking: 'lockpicking', stealth: 'stealth', speech: 'speech', gathering: 'gathering',
  search: 'searching', force: 'forcing', travel: 'travel', labor: 'labor', craft: 'crafting',
  all: 'all actions',
};

// Most skills one merge recipe can need (the Recipes sheet; the build checks it).
const MERGE_MAX = 5;

/* ---------- Travel between scenes (js/travel.js) ----------
   Moving through a scene's exits takes TRAVEL_TIME seconds unless the exit, scene or act sets
   its own. Travel uses TRAVEL_STATS for speed (unless the exit sets stats) and always has the
   'travel' tag, so skills with tags: { travel: … } speed it up. */
const TRAVEL_TIME = 2;
const TRAVEL_STATS = { dex: 0.5, con: 0.5 };

/* ---------- Items: slots and what items can count as ----------
   Slot items: one per slot is in use at a time (details: js/items.js). The items themselves are
   in content/tables.xlsx (Items sheet). */
const ITEM_SLOTS = {
  weapon: { name: 'Weapon' },
  armor: { name: 'Armor' },
  offhand: { name: 'Off-hand' },
  tool: { name: 'Tool' },
};

// `provides` tags (items that count as "a lockpick"…) and how they're named in "Requires … first".
const ITEM_PROVIDES = {
  lockpick: 'a lockpick',
  light: 'a light',
};

// Border/name colour for items.
const ITEM_COLOR = '#c8a860';
