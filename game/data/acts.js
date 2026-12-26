'use strict';

/* Acts and scenes: the data format, and the registry the generated acts file fills.

   ---------- Where things go ----------
   Acts are written in content/acts/*.txt (one file per act; format: docs/content-format.md) and
   turned into data/generated/acts.js by build.bat. You don't need to edit index.html for new acts.
   A quest (content/quests.txt) lists the act ids it plays, in order, so acts can be reordered,
   added to a quest or reused without renumbering anything. "Act I, II, ..." labels are worked
   out from the act's position in the quest being played.

   The fields below are what the generated data contains. In the text format most of them have a
   friendlier spelling; any of them can also be set directly with  raw: { … }.

   Ids (act, scene and action ids) must be unique across ALL acts: plans, records, drop counts
   and the Codex are saved by id. Changing an id later resets what was saved for it.
*/

/* ---------- Scene fields ----------
     id             unique id
     name           shown in the quest window and records
     text           description shown while you're in the scene
     actions        [ ...actions ]  (a Rest action is added automatically, see rest)
     completeAny    action ids: the scene is cleared when ANY of them succeeds
     completeText   log line when the scene is cleared
     reward         (optional) { skill, chance } rolled when the scene is cleared
     completeAny is optional: a hub scene can have only exits.
     next           (optional) scene id to go to when completeAny succeeds, instead of the next
                    scene in the list (needed when a side scene sits between two scenes)
     exits          (optional) ways to other scenes: [{ to, time, back, oneWay, explore, ... }]
                    Each becomes a travel action (plus one back). Full field list: js/travel.js
     travelTime     (optional) seconds for moves out of this scene (default: act, then TRAVEL_TIME)
     split          (optional) true = a Records milestone the first time you enter it in a run
     rest           (optional) false = no Rest here; or { name, desc, mult, boosts } for a special
                    spot. mult multiplies resting here. boosts: [{ requires, mult, name, desc }]
                    switch on once the required action is done (e.g. ×2 after building a campfire).

   ---------- Action fields ----------
     id, name, desc
     duration       seconds at normal speed
     stats          { stat: weight } that drive its speed and success (weights should add up to 1)
     tags           categories that skills can boost (see TAG_NAMES in data/config.js)
     success        base success chance (default 1). Failing resets progress.
                    Stats used by the action add a little on top (STAT_SUCCESS).
     failBonus      (optional) flat success chance added each time it fails this run, on top of
                    everything else (0.1 = +10% per failure). Resets every run.
     drain          energy used per second (default 1)
     hpDrain        health lost per second while working on it (out of combat, so you can stop and
                    Rest). Reaching 0 health ends the run.
     manaDrain      mana used per second; can't be worked on with no mana left
     repeatable     can be done again and again
     requires       action ids that must be done first (hidden until then)
     requiresItem   [item ids or `provides` tags] carried items needed (e.g. ['lockpick'])
     requiresCount  { actionId: n }: a repeatable action done n times this run (hidden until then)
     rewards        [{ skill, chance }] rolled on success (chance falls with each earlier drop)
     failRewards    [{ skill, chance }] rolled on failure
     items          [{ item, chance }] items found on success (see the Items sheet)
     learns         knowledge id (or a list) learned on success: kept forever (the Memories sheet)
     requiresKnowledge  [knowledge ids] hidden until you know them (shortcuts, secrets…)
     persistent     true = progress is kept between loops: do part of it in one loop and the rest
                    later. Once finished it's done for good (shown greyed at the bottom, or hidden
                    with afterDone: 'hide'). Always succeeds; its skill rewards always drop, so a
                    one-time action can never make a skill impossible to get. Avoid putting it in
                    completeAny (it would count as done in every later loop).
     training       makes you stronger by doing it (details at the top of js/training.js):
                    { loopBonus: {…}  once per loop, lasts until the loop ends (stops once a step
                                      is earned, unless loopBonusAlways: true)
                      steps: [{ total: 10, bonus }, { inLoop: 10, bonus }]  permanent, earned once:
                                      10 completions over all loops / within one loop
                      scope: 'quest' (count in this quest's loops, always), 'visit' (same, but
                                      reset when you play another quest or other modifiers) or 'forever'
                      afterMastery: 'stay' | 'grey' (default) | 'hide'  once every step is earned }
                    Bonuses use skill fields (stats, energy, combat, tags).
     restore        { energy, health, mana } restored on success (or winning a fight): a number,
                    or 'full'
     goto           (optional) scene id: succeeding takes you there (a branch choice)
     clearsQuest    (optional) true = succeeding clears the quest, from any scene
     split          (optional) true = a Records milestone when done
     successText, failText   log lines (optional)

   ---------- Fights: an action with type: 'combat' ----------
     Instead of a progress bar, a fight. Winning = success; losing ends the run (failRewards still
     roll). "stats" is then only used for the run's time-per-stat summary.
     allowRest      true = you may leave this fight to Rest (normally you can't once it started)
     enemy: {
       name, health, damage, attackInterval (seconds)
       armor, ward               flat reduction against physical / elemental hits
       resist                    { type: 0.3 } 30% less damage of that type; negative = weakness;
                                 1 = immune (types: the Damage types / Statuses sheets)
       dodge, crit, critMult     chances (0.1 = 10%) and crit multiplier
       damageType                its basic attack's type (default physical)
       penetration, armorPen, wardPen   ignores some of your resistance / armor / ward
       damageBonus               { type: 0.2 } or { all: 0.2 }
       abilities                 [ ... ] see js/enemies.js
     }
     Its tactics, resistances and damage type are hidden until you have fought it
     ENEMY_INFO_KILLS times (won or lost).
*/

const ACTS = {};          // act id -> { id, name, scenes }
const ALL_SCENES = [];    // every scene of every act, in load order
let SCENES = ALL_SCENES;  // the scenes of the quest being played (set by setQuest in js/quests.js)

function defineAct(id, def) {
  if (ACTS[id]) console.warn(`Act "${id}" is defined twice.`);
  ACTS[id] = { id, name: def.name, scenes: def.scenes, travelTime: def.travelTime };
  if (def.travelTime === undefined) delete ACTS[id].travelTime;
  if (def.deadline) ACTS[id].deadline = def.deadline;   // { window, to, metBy } (js/deadline.js)
  for (const sc of def.scenes) {
    sc.act = id;            // filled in here, so scenes don't repeat it
    ALL_SCENES.push(sc);
  }
}
