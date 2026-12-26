'use strict';

/* Rewards for quests, side objectives, challenge levels and challenge presets.
   A reward is a number (Favor) or { currency, skills: [{ skill, chance }], bonus: {...} }
   (see data/challenges.js). Bonuses are permanent: they're worked out from what you've completed
   and act like always-equipped skills (rewardSources, used by js/build.js). */

const normReward = r => (r == null ? {} : typeof r === 'number' ? { currency: r } : r);

// Pays a reward now (Favor and skill drops). Returns the Favor paid.
function grantReward(r) {
  r = normReward(r);
  const fav = r.currency || 0;
  if (fav) {
    state.currency = (state.currency || 0) + fav;
    state.currencyEarned = (state.currencyEarned || 0) + fav;
  }
  if (r.skills) rollRewards(r.skills);
  return fav;
}

// "+20 ✦, +10 max energy, Keen Eye"
function rewardText(r) {
  r = normReward(r);
  const out = [];
  if (r.currency) out.push(`+${r.currency} ${CURRENCY.icon}`);
  if (r.bonus) describeBasics(r.bonus, out);
  for (const s of r.skills || []) if (SKILLS[s.skill]) out.push((s.chance ?? 1) < 1 ? `${pct(s.chance)} ${skillName(s.skill)}` : skillName(s.skill));
  return out.join(t('list.sep'));
}

// Permanent bonuses from everything completed so far: [{ def, name, kind: 'reward', id }].
function rewardSources(s) {
  const out = [];
  const add = (r, name, id) => {
    r = normReward(r);
    if (r.bonus) out.push({ def: r.bonus, name, kind: 'reward', id });
  };
  for (const [qid, q] of Object.entries(QUESTS)) {
    if (((s.questClears || {})[qid] || 0) > 0) add(q.reward, q.name, 'quest:' + qid);
    for (const o of q.objectives || []) if ((s.objectivesDone || {})[o.id]) add(o.reward, o.name, 'obj:' + o.id);
  }
  for (const [qid, mods] of Object.entries(s.challengeClears || {})) {
    for (const [mid, lvl] of Object.entries(mods)) {
      const m = MODIFIERS[mid];
      if (!m) continue;
      for (let l = 1; l <= lvl; l++) add(chalReward(m.levels[l - 1].reward, qid), `${m.name} ${ROMAN[l] || l} · ${(QUESTS[qid] || {}).name || qid}`, `chal:${qid}:${mid}:${l}`);
    }
  }
  for (const [qid, sets] of Object.entries(s.setClears || {})) {
    for (const sid of Object.keys(sets)) {
      if (CHALLENGE_SETS[sid]) add(chalReward(CHALLENGE_SETS[sid].reward, qid), `${CHALLENGE_SETS[sid].name} · ${(QUESTS[qid] || {}).name || qid}`, `set:${qid}:${sid}`);
    }
  }
  return out;
}
