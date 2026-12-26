'use strict';

/* Renamed ids: old id -> new id, for skills, items and enemies.
   Saves store ids, so when one is renamed, add a line here: older saves (and imported save
   strings) are updated on load (js/state.js renameIds). Never remove a line: a save from that
   version could still be loaded one day. Ids are only internal, so renaming the *name* of a skill
   in tables.xlsx never needs a new id.

   0.1.2: skill ids now follow their names (weak_armor_con -> thick_skin, and so on). */

const ID_RENAMES = {
  weak_armor_con: 'thick_skin',
  weak_poison_resist: 'strong_stomach',
  weak_rest_wis: 'fire_starter',
  uncommon_str_con_damage: 'exterminator',
  weak_stomp: 'pest_control',
  weak_labor: 'strong_back',
  weak_travel: 'sewer_walker',
  weak_crafting: 'tinkerer',
  weak_search: 'sharp_eyes',
  uncommon_sewer_defense: 'sewer_born',
  weak_gathering: 'gatherer',
  weak_speech: 'smooth_talker',
  weak_luck: 'minor_luck',
  weak_cha: 'minor_charisma',
  weak_wis: 'minor_wisdom',
  weak_int: 'minor_intelligence',
  weak_dex: 'minor_dexterity',
  weak_mana_shield: 'mana_barrier',
  weak_bleed: 'nasty_cut',
  weak_ice_slow: 'cold_touch',
  weak_fire_bolt: 'ember',
  weak_mana: 'focused',
  weak_health: 'big_bones',
  weak_attack_speed: 'quick_hands',
  weak_ward: 'magic_resistant',
  weak_energy: 'workaholic',
  weak_energy_con: 'second_wind',
  weak_all_speed: 'busy_bee',
  weak_crafting_dex: 'handy',
  weak_stealth: 'light_feet',
  weak_luck_cha: 'gambler',
  weak_wis_cha: 'street_smart',
  weak_int_wis: 'studious',
  uncommon_dex_con_attack_speed: 'village_defender',
  uncommon_int_wis_mana: 'prodigy',
  uncommon_cha_wis_speech: 'customer_service_smile',
  uncommon_dex_craft_stealth: 'trapper',
  uncommon_fire_blast: 'fire_blast',
  uncommon_cha_luck_speech: 'silver_tongue',
  rare_all_stats: 'jack_of_all_trades',
  uncommon_lab_rat: 'lab_rat',
  pitchfork: 'borrowed_pitchfork',
  goblin_pack: 'goblin_mob',
  rival_student: 'rival_applicant',
};
