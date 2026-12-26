'use strict';

/* Combat: both sides charge attacks; losing ends the run. */

/* ---------- Combat ----------
   Both sides charge an attack bar; when it fills they hit. Leaving the fight pauses it.
*/

function combatState(action) {
  const run = state.run;
  if (!run.combat[action.id]) {
    run.combat[action.id] = { enemyHp: foeOf(action).health, playerCharge: 0, enemyCharge: 0, cooldowns: {} };
  }
  run.combat[action.id].fight = action.id;   // statuses look up the enemy through this
  return run.combat[action.id];
}

function updateCombat(action, dt) {
  const run = state.run;
  const me = run.build.combat;
  const foe = foeOf(action);
  const c = combatState(action);

  // (regen is applied in applyRegen in run.js)
  fightCooldowns(c);
  fightPassives(c);
  fightExtras(c);
  fightReport(c).time += dt;
  tickHots(c, dt);
  tickStatuses(action, c, dt);   // damage/healing over time, durations (js/damage.js)
  tickTimedPassives(action, c, dt);   // "every second" passives (js/passives.js)
  checkThresholdPassives(c, action);  // low health / mana / energy passives
  tickEnemyPassives(action, c, dt);   // enemy mana regen, heal-over-time and passives
  // Slow/haste and similar statuses change how fast each attack bar charges.
  c.playerCharge += dt / me.attackInterval * statusMod(c, 'player', 'chargeSpeed');
  c.enemyCharge += dt / foe.attackInterval * statusMod(c, 'enemy', 'chargeSpeed');

  // Each full attack bar is a turn: an ability (see abilities.js) or a basic attack.
  while (c.playerCharge >= 1 && c.enemyHp > 0 && run.health > 0) {
    c.playerCharge -= 1;
    takeTurn(action, c);
  }
  if (c.enemyHp <= 0) {
    c.enemyHp = 0;
    winCombat(action);
    return;
  }

  // Enemy turns: its own abilities (see enemies.js) or a basic hit.
  while (c.enemyCharge >= 1 && run.health > 0 && c.enemyHp > 0) {
    c.enemyCharge -= 1;
    enemyTurn(action, c);
  }
  if (c.enemyHp <= 0) {      // e.g. a counter-attack finished it
    c.enemyHp = 0;
    winCombat(action);
    return;
  }
  if (run.health <= 0 && !preventDeath()) {
    run.health = 0;
    loseCombat(action);
  }
}

function winCombat(action) {
  if (SIM_ACTIVE) { simOutcome = 'win'; return; }
  const run = state.run;
  addLog(action.successText || t('log.defeatFoe', { foe: action.enemy.name }), 'scene', 'lore');
  recordFight(action, true);   // every fight counts toward revealing its tactics (enemies.js)
  rollRewards(action.rewards, false, action);
  rollItems(action.items);
  applyRestores(action);
  rememberAction(action);
  learnFrom(action);
  checkObjectives();
  run.done[action.id] = true;
  run.active = null;
  uiDirty = true;
  // Same endings as any other action: a milestone, clearing the quest, or a branch.
  if (action.split) reachMilestone('action:' + action.id);
  if (action.clearsQuest) clearQuestNow();
  else if (action.goto) moveTo(action.goto);
  else checkSceneComplete();
}

function loseCombat(action) {
  if (SIM_ACTIVE) { simOutcome = 'lose'; return; }
  addLog(action.failText || t('log.foeWins', { foe: action.enemy.name }), 'fail');
  recordFight(action, false);
  noteAction('actionsFailed', action);
  rollRewards(action.failRewards, false, action);
  endRun(t('end.defeated', { foe: action.enemy.name }), { defeat: true, fight: action.id });
}
