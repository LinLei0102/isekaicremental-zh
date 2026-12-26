'use strict';

/* Challenges: modifiers you can switch on for a quest before starting it, once the 'challenges'
   feature unlocks (data/progression.js). PLACEHOLDER CONTENT: replace freely.

   A modifier has levels (I, II, III…). Clearing a quest with a modifier at some level pays that
   level's reward the first time, plus any lower levels you hadn't cleared yet. Nothing pays twice,
   so there's nothing to grind.

   ---------- Modifier fields ----------
     name, desc
     levels       [{ value, reward }]  value is handed to apply() / applyEnemy();
                  reward: see "Rewards" below
     apply(build, value)       changes the player's numbers (build = what js/build.js computes:
                               maxEnergy, stats, combat.maxHealth, combat.damage…)
     applyEnemy(enemy, value)  changes every enemy in the run (a copy: health, damage,
                               abilities[i].damage, armor…)
     describe(value)           short text for the effect, e.g. "−25% max energy"
     noPity       (optional) true: runs with this modifier on get no pity (js/luck.js): skill drops
                  and success chances are plain, for challenges built around a % chance

   Which quests a modifier is offered on:
     needs        (optional) 'combat'  the quest has at least one fight
                             'danger'  the quest has a fight or an action that drains health
                  Worked out automatically from the quest's acts, so new quests just work.
     quests       (optional) only these quest ids
     A quest can override this with  modifiers: { only: [ids], allow: [ids], deny: [ids] }
     (content/quests.txt: "challenges: only a, b", "challenges: also c", "challenges: not d"):
     only = nothing else is offered; allow = offered even if the quest doesn't seem to need it;
     deny = never offered.

   ---------- Presets (CHALLENGE_SETS) ----------
   A combination of modifier levels with its own reward, paid once per quest the first time you
   clear it with at least those levels. Shown on the quest board; clicking one sets those levels.
     name, desc, require: { modifierId: minimum level }, reward, quests (optional)
   A preset is offered on a quest only if every modifier it needs is offered there.

   ---------- Rewards ----------
   Used everywhere (quests, side objectives, challenge levels, presets). Either a number (Favor) or:
     { currency: 20,                          Favor
       skills: [{ skill: 'id', chance: 1 }],  rolled once when earned
       bonus: { energy: 10, stats: { str: 1 }, combat: { health: 5 }, tags: {...} } }
                                              permanent, like an always-equipped skill; shows in
                                              stat breakdowns as "(reward)"
*/

const MODIFIERS = {
  less_energy: {
    name: 'Short on Stamina', desc: 'Placeholder. The goddess "forgot" to top you up.',
    levels: [   // Favor per quest, from how hard each level tested (easy 10 · medium 20 · hard 30 · barely 40 · almost impossible 50 · impossible 100 · beyond 200)
      { value: 0.25, reward: { rat_problem: 10, front_desk: 40, entrance_exam: 20, goblin_season: 30, solo_skilling: 50 } },
      { value: 0.50, reward: { rat_problem: 20, front_desk: 100, entrance_exam: 40, goblin_season: 100, solo_skilling: 100 } },
      { value: 0.75, reward: { rat_problem: 20, front_desk: 200, entrance_exam: 100, goblin_season: 200, solo_skilling: 200 } },
    ],
    apply: (build, v) => { build.maxEnergy = Math.round(build.maxEnergy * (1 - v)); },
    describe: v => t('mod.lessEnergy', { v: pct(v) }),
  },
  less_health: {
    name: 'Glass Body', desc: 'Placeholder. Reincarnated on a budget.',
    needs: 'danger',
    levels: [   // Favor per quest, from how hard each level tested (easy 10 · medium 20 · hard 30 · barely 40 · almost impossible 50 · impossible 100 · beyond 200)
      { value: 0.25, reward: { rat_problem: 10, front_desk: 30, entrance_exam: 20, goblin_season: 30, solo_skilling: 50 } },
      { value: 0.50, reward: { rat_problem: 10, front_desk: 40, entrance_exam: 20, goblin_season: 40, solo_skilling: 100 } },
      { value: 0.75, reward: { rat_problem: 20, front_desk: 50, entrance_exam: 30, goblin_season: 100, solo_skilling: 200 } },
    ],
    apply: (build, v) => { build.combat.maxHealth = Math.max(1, Math.round(build.combat.maxHealth * (1 - v))); },
    describe: v => t('mod.lessHealth', { v: pct(v) }),
  },
  // Health, armor, ward and (positive) resistances. Heals grow with health so they keep up.
  tanky_enemies: {
    name: 'Tanky Enemies', desc: 'Placeholder. Everyone else got a defence cheat skill.',
    needs: 'combat',
    levels: [   // Favor per quest, from how hard each level tested (easy 10 · medium 20 · hard 30 · barely 40 · almost impossible 50 · impossible 100 · beyond 200)
      { value: 0.25, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 30, solo_skilling: 50 } },
      { value: 0.50, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 40, solo_skilling: 100 } },
      { value: 1.00, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 100, solo_skilling: 200 } },
    ],
    applyEnemy: (enemy, v) => {
      const up = x => Math.round(x * (1 + v));
      enemy.health = up(enemy.health);
      if (enemy.armor) enemy.armor = up(enemy.armor);
      if (enemy.ward) enemy.ward = up(enemy.ward);
      for (const [type, r] of Object.entries(enemy.resist || {})) if (r > 0) enemy.resist[type] = Math.min(RESIST_CAP, r * (1 + v));
      for (const ab of enemy.abilities || []) if (ab.heal != null) ab.heal = up(ab.heal);
      for (const ps of enemy.passives || []) if (ps.heal != null) ps.heal = up(ps.heal);
    },
    describe: v => t('mod.tankyEnemies', { v: pct(v) }),
  },
  // Direct damage: basic attacks, abilities and passives that hit. Not damage over time from statuses.
  powerful_enemies: {
    name: 'Powerful Enemies', desc: 'Placeholder. Everyone else got an attack cheat skill.',
    needs: 'combat',
    levels: [   // Favor per quest, from how hard each level tested (easy 10 · medium 20 · hard 30 · barely 40 · almost impossible 50 · impossible 100 · beyond 200)
      { value: 0.25, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 30, solo_skilling: 50 } },
      { value: 0.50, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 30, solo_skilling: 100 } },
      { value: 1.00, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 50, solo_skilling: 200 } },
    ],
    applyEnemy: (enemy, v) => {
      const up = x => Math.round(x * (1 + v));
      enemy.damage = up(enemy.damage);
      for (const ab of enemy.abilities || []) if (ab.damage != null) ab.damage = up(ab.damage);
      for (const ps of enemy.passives || []) if (ps.counter != null) ps.counter = up(ps.counter);
    },
    describe: v => t('mod.powerfulEnemies', { v: pct(v) }),
  },
  // Attack speed: +100% = attacks twice as often. Ability cooldowns count attacks, so those come faster too.
  speedy_enemies: {
    name: 'Speedy Enemies', desc: 'Placeholder. Everyone else had three coffees.',
    needs: 'combat',
    levels: [   // Favor per quest, from how hard each level tested (easy 10 · medium 20 · hard 30 · barely 40 · almost impossible 50 · impossible 100 · beyond 200)
      { value: 0.25, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 30, solo_skilling: 50 } },
      { value: 0.50, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 40, solo_skilling: 100 } },
      { value: 1.00, reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 100, solo_skilling: 200 } },
    ],
    applyEnemy: (enemy, v) => { enemy.attackInterval = enemy.attackInterval / (1 + v); },
    describe: v => t('mod.speedyEnemies', { v: pct(v) }),
  },
};

// Overleveled Enemies: all three enemy modifiers at the same level. Favor per quest as above.
// Solo Skilling: a flat 50 / 100 / 200 per modifier level and 100 / 200 / 400 per preset (not tested yet).
const CHALLENGE_SETS = {
  overleveled_1: {
    name: 'Overleveled Enemies I', desc: 'Placeholder. Tanky, Powerful and Speedy Enemies I at once.',
    require: { tanky_enemies: 1, powerful_enemies: 1, speedy_enemies: 1 },
    reward: { rat_problem: 10, entrance_exam: 20, goblin_season: 50, solo_skilling: 100 },
  },
  overleveled_2: {
    name: 'Overleveled Enemies II', desc: 'Placeholder. Tanky, Powerful and Speedy Enemies II at once.',
    require: { tanky_enemies: 2, powerful_enemies: 2, speedy_enemies: 2 },
    reward: { rat_problem: 20, entrance_exam: 40, goblin_season: 100, solo_skilling: 200 },
  },
  overleveled_3: {
    name: 'Overleveled Enemies III', desc: 'Placeholder. Tanky, Powerful and Speedy Enemies III at once.',
    require: { tanky_enemies: 3, powerful_enemies: 3, speedy_enemies: 3 },
    reward: { rat_problem: 50, entrance_exam: 100, goblin_season: 200, solo_skilling: 400 },
  },
  // The same, but the quest must be cleared through the side objective (`objective`, done in that run).
  // Sewers side route: the juiced giant rat. I was barely beatable (26 builds), II / III untested.
  juiced_1: {
    name: 'Overleveled Enemies: Juiced Up I', desc: 'Placeholder. Overleveled Enemies I, through the Mad Scientist\'s lab.',
    quests: ['rat_problem'], objective: 'sewer_lab',
    require: { tanky_enemies: 1, powerful_enemies: 1, speedy_enemies: 1 },
    reward: { rat_problem: 40 },
  },
  juiced_2: {
    name: 'Overleveled Enemies: Juiced Up II', desc: 'Placeholder. Overleveled Enemies II, through the Mad Scientist\'s lab.',
    quests: ['rat_problem'], objective: 'sewer_lab',
    require: { tanky_enemies: 2, powerful_enemies: 2, speedy_enemies: 2 },
    reward: { rat_problem: 100 },
  },
  juiced_3: {
    name: 'Overleveled Enemies: Juiced Up III', desc: 'Placeholder. Overleveled Enemies III, through the Mad Scientist\'s lab.',
    quests: ['rat_problem'], objective: 'sewer_lab',
    require: { tanky_enemies: 3, powerful_enemies: 3, speedy_enemies: 3 },
    reward: { rat_problem: 200 },
  },
};
