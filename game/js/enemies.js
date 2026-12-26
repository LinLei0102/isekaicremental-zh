'use strict';

/* Enemy turns: what an enemy does when its attack bar fills.
   Enemies come from the Enemies sheet (content/tables.xlsx); fights copy them in (see data/acts.js):
     enemy: { ..., mana?, manaRegen?, abilities: [{ name, desc, mana?, cooldown, startCooldown?, once?,
              damage?, type?, heal?, shield?, applies?, when? }], passives: [...] (js/passives.js) }
   mana = mana cost (the enemy needs `mana` max to use it; it regains manaRegen per second).
   once: true = used at most once per fight (no cooldown needed).
   when: { selfHpBelow: 40 } (its own health %), { selfManaBelow: 30 } (its own mana %) or
         { targetHpBelow: 30 } (your health %); no when = always.
   The first ability (in list order) that is off cooldown, affordable and whose `when` is met is
   used; otherwise it makes a basic attack. Cooldowns count the enemy's turns. */

// Enemy mana in a fight (0 for enemies without mana).
function enemyMana(c, foe) {
  if (c.enemyMana === undefined) c.enemyMana = foe.mana || 0;
  return c.enemyMana;
}

function enemyRuleOk(ab, c, foe) {
  const w = ab.when || {};
  if ((ab.mana || 0) > enemyMana(c, foe)) return false;
  if (w.selfHpBelow != null && !(c.enemyHp / foe.health * 100 < w.selfHpBelow)) return false;
  if (w.selfManaBelow != null && !(foe.mana > 0 && c.enemyMana / foe.mana * 100 < w.selfManaBelow)) return false;
  if (w.targetHpBelow != null && !(state.run.health / state.run.build.combat.maxHealth * 100 < w.targetHpBelow)) return false;
  return true;
}

function enemyTurn(action, c) {
  const foe = foeOf(action);
  const abilities = foe.abilities || [];
  c.enemyCds = c.enemyCds || {};
  for (const ab of abilities) if (c.enemyCds[ab.name] === undefined) c.enemyCds[ab.name] = ab.startCooldown ?? ab.cooldown ?? 0;

  let ab = null;
  if (c.enemyHp > 0 && state.run.health > 0) {
    const stats = enemyStats(foe);
    ab = abilities.find(a => c.enemyCds[a.name] <= 0 && enemyRuleOk(a, c, foe));
    if (ab) {
      const parts = [];
      c.enemyMana -= ab.mana || 0;
      if (ab.heal != null) parts.push(t('part.heals', { n: Math.round(healSide('enemy', ab.heal, action, c)) }));
      if (ab.shield != null) { addShield(c, 'enemy', ab.shield); parts.push(t('part.shield', { n: ab.shield })); }
      let hit = 0;
      if (ab.damage != null || ab.damagePct != null) {
        const amount = ab.damagePct != null ? ab.damagePct * foe.damage : ab.damage;
        const r = dealDamage('enemy', 'player', { amount, type: ab.type || stats.damageType, canCrit: true, canDodge: true, source: ab.name }, action, c);
        parts.push(r.dodged ? t('part.youDodge') : hitText(r));
        hit = r.dodged ? 0 : r.final + (r.absorbed || 0);
      }
      applyStatuses(ab.applies, 'enemy', c, parts, null, hit);
      addLog(t('log.foeUses', { foe: foe.name, ability: ab.name, what: parts.join(t('list.sep')) }), 'hurt', 'combat');
    } else {
      const r = dealDamage('enemy', 'player', { amount: foe.damage, type: stats.damageType, canCrit: true, canDodge: true, source: t('src.basic') }, action, c);
      if (r.dodged) addLog(t('log.youDodgeFoe', { foe: foe.name }), 'scene', 'combat');
      else addLog(t('log.foeHits', { foe: foe.name, hit: hitText(r) }), 'hurt', 'combat');
    }
  }
  for (const k of Object.keys(c.enemyCds)) c.enemyCds[k] = Math.max(0, c.enemyCds[k] - 1);
  if (ab) c.enemyCds[ab.name] = ab.once ? Infinity : ab.cooldown;
  tickEnemyPassiveCooldowns(action, c);   // js/passives.js
}

// Enemy tactics are hidden until you've fought that fight ENEMY_INFO_KILLS times (won or lost).
const enemyFights = fightId => { const f = (state.foes || {})[fightId] || {}; return (f.wins || 0) + (f.losses || 0); };
const enemyTacticsKnown = fightId => enemyFights(fightId) >= ENEMY_INFO_KILLS;
