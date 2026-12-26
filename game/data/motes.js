'use strict';

/* Motes: one per stat, made by recycling skills and spent on crafting and some merges
   (js/workshop.js). They're a resource, not a skill: they can't be equipped and give nothing.
   Ids: mote_str, mote_dex, ... Generated from the stat list, so they aren't in content/tables.xlsx. */

for (const st of STATS) {
  SKILLS['mote_' + st] = {
    name: `Mote of ${STAT_NAMES[st]}`, rarity: 'basic',
    desc: 'A tiny spark of raw potential. Spent on crafting and merging.',
    resource: true,
  };
}
