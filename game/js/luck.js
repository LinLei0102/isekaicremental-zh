'use strict';

/* Pity: keeping bad luck fair (the numbers are in data/config.js).

   1. First skill drops. Every attempt at an action (success or failure) makes the skills it can
      drop that you've never found more likely: chance × (1 + attempts × chance). So after as many
      attempts as you'd expect to need, the chance has doubled, and by DROP_PITY_GUARANTEE times
      that many it's certain (a 10% drop: 20% after 10 attempts, certain on the 30th).
      Once you have the skill, later copies drop as usual (chance ÷ copies + 1).
      state.dropTries: action id -> attempts, all time.

   2. Luck owed, for success chances. Every chance roll adds what you were "owed": failing a 40%
      roll owes you 0.4 of a success, succeeding pays back 0.6 (never below 0). While you're owed,
      every chance action's chance (before its +x%/fail bonus) is × (1 + LUCK_FACTOR × owed).
      It's shared by all actions and kept between loops, so failing one action makes the next
      ones likelier, and dying from bad luck makes the next loop luckier. It resets when a new
      playthrough starts (another quest, or other challenges). A build that needs perfect rolls
      still fails most of the time: this only stops a decent build being unlucky over and over.
      state.luckOwed: the amount owed.

   Both are off in a run with a challenge modifier that has noPity: true (data/challenges.js). */

// A challenge in this run turns pity off.
const pityOff = (run = state.run) => !!(run && Object.entries(run.modifiers || {})
  .some(([id, lvl]) => lvl > 0 && MODIFIERS[id] && MODIFIERS[id].noPity));

// First-drop chance of a skill from this action, with pity.
function firstDropChance(p, action) {
  if (!action || p >= 1 || pityOff()) return p;
  const n = (state.dropTries || {})[action.id] || 0;   // attempts before this one
  if (n + 1 >= Math.round(DROP_PITY_GUARANTEE / p)) return 1;
  return Math.min(1, p * (1 + n * p));
}

// One more attempt at this action (success or failure), after its drops were rolled.
function countDropTry(action) {
  const tries = state.dropTries = state.dropTries || {};
  tries[action.id] = (tries[action.id] || 0) + 1;
}

// × on success chances while luck is owed.
const luckMultiplier = () => (pityOff() ? 1 : 1 + LUCK_FACTOR * (state.luckOwed || 0));

// After a chance roll (p: the chance it had).
function noteLuck(p, success) {
  if (p >= 1 || pityOff()) return;
  state.luckOwed = Math.max(0, (state.luckOwed || 0) + p - (success ? 1 : 0));
}
