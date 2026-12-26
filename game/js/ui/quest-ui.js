'use strict';

/* Quest board, Blessings shop (end-of-run tabs) and the quest completion window. */

function buildQuestsTab() {
  const box = $('#quest-list');
  box.innerHTML = '';
  for (const id of QUEST_ORDER) {
    const q = QUESTS[id];
    const card = document.createElement('div');
    if (!questUnlocked(id)) {
      card.className = 'quest-card locked';
      card.innerHTML = `<div class="item-head"><span class="name">???</span><span class="meta">${t('quest.locked')}</span></div>
        <div class="tip-line">${unlockText(q.unlock)}</div>`;
      box.appendChild(card);
      continue;
    }
    const picked = state.quest === id;
    const clears = questClears(id);
    const best = (state.questBest || {})[id];
    const acts = q.acts.map(a => (ACTS[a] ? ACTS[a].name : a)).join(' → ');
    card.className = 'quest-card' + (picked ? ' picked' : '');
    card.innerHTML = `<div class="item-head"><span class="name">${q.name}</span><span class="meta">${q.giver || ''}</span></div>
      <div class="desc">${q.pitch || ''}</div>
      <div class="tip-line">${acts}</div>
      ${objectivesHtml(id)}
      <div class="q-challenges"></div>
      <div class="quest-meta">
        <span>${clears ? t('quest.cleared', { n: clears }) : `<span class="new">${t('quest.notCleared')}</span>`}</span>
        <span>${t('quest.best', { time: best != null ? fmtClock(best) : '—' })}</span>
        ${!clears && rewardText(q.reward) ? `<span>${t('quest.rewardFirst', { what: `<span class="new">${rewardText(q.reward)}</span>` })}</span>` : ''}
        ${picked ? `<span class="q-picked">${t('quest.selected')}</span>` : ''}
      </div>`;
    if (!picked) card.addEventListener('click', () => pickQuest(id));   // click anywhere on the card
    // Challenges only on the selected quest: the other cards stay short.
    if (picked) addChallengeControls(card.querySelector('.q-challenges'), id, clears > 0);
    else card.querySelector('.q-challenges').remove();
    box.appendChild(card);
  }
}

// Challenge picker on a quest card: Off / I / II / III per modifier (needs a normal clear first).
function addChallengeControls(box, qid, cleared) {
  const mods = questModifiers(qid);
  if (!mods.length) return;
  box.innerHTML = `<div class="tip-sub">${t('chal.title')}</div>`;
  if (!cleared) { box.insertAdjacentHTML('beforeend', `<div class="muted q-obj-desc">${t('chal.needsClear')}</div>`); return; }
  const sel = selectedModifiers(qid);
  for (const mid of mods) {
    const m = MODIFIERS[mid];
    const row = document.createElement('div');
    row.className = 'chal-row';
    row.innerHTML = `<span class="chal-name" data-tip>${m.name}</span>`;
    row.querySelector('.chal-name')._tip = () => `<div class="item-head"><span class="name">${m.name}</span><span class="meta">${t('chal.label')}</span></div>`
      + `<div class="desc">${m.desc}</div>` + m.levels.map((lv, i) => tipRow(`${ROMAN_LEVEL(i + 1)} · ${m.describe(lv.value)}`,
        challengeCleared(qid, mid) > i ? '✓' : rewardText(chalReward(lv.reward, qid)), challengeCleared(qid, mid) > i ? 'base' : '')).join('')
      + tipLine(t('chal.tip'));
    const seg = document.createElement('div');
    seg.className = 'seg chal-seg';
    const cur = sel[mid] || 0;
    for (let lvl = 0; lvl <= m.levels.length; lvl++) {
      const b = document.createElement('button');
      const doneLvl = lvl > 0 && challengeCleared(qid, mid) >= lvl;
      b.className = 'small' + (cur === lvl ? ' seg-on' : '') + (doneLvl ? ' chal-done' : '');
      b.textContent = lvl === 0 ? t('chal.off') : ROMAN_LEVEL(lvl) + (doneLvl ? ' ✓' : '');
      b.title = lvl === 0 ? '' : `${m.describe(m.levels[lvl - 1].value)} · ${doneLvl ? t('chal.cleared') : rewardText(chalReward(m.levels[lvl - 1].reward, qid))}`;
      b.addEventListener('click', e => { e.stopPropagation(); setModifier(qid, mid, lvl); });
      seg.appendChild(b);
    }
    row.appendChild(seg);
    box.appendChild(row);
  }
  // Presets: click to set their levels.
  for (const sid of questSets(qid)) {
    const s = CHALLENGE_SETS[sid];
    const done = setCleared(qid, sid);
    const active = setShown(qid, sid, sel);
    const el = document.createElement('div');
    el.className = 'chal-set' + (done ? ' done' : '') + (active ? ' active' : '');
    el.innerHTML = `<span class="set-mark">${done ? '✓' : '★'}</span> <span class="name">${s.name}</span> <span class="muted">· ${setRequirementText(sid)}</span>`
      + `<span class="set-reward">${done ? t('chal.cleared') : rewardText(chalReward(s.reward, qid))}</span>`;
    el.dataset.tip = '';
    el._tip = () => `<div class="item-head"><span class="name">${s.name}</span><span class="meta">${t('chal.preset')}</span></div>`
      + (s.desc ? `<div class="desc">${s.desc}</div>` : '') + tipLine(t('chal.presetNeeds', { list: setRequirementText(sid) }))
      + tipLine(t('chal.presetReward', { what: rewardText(chalReward(s.reward, qid)) })) + tipLine(t('chal.presetClick'));
    el.addEventListener('click', e => { e.stopPropagation(); applySet(qid, sid); });
    box.appendChild(el);
  }
}

// Side objectives of a quest, for the quest board (nothing until objectives unlock).
function objectivesHtml(qid) {
  const list = questObjectives(qid);
  if (!list.length) return '';
  return `<div class="q-objectives"><div class="tip-sub">${t('obj.title')}</div>` + list.map(o => {
    const done = objectiveDone(o.id);
    if (o.hidden && !done) return `<div class="q-obj hidden-obj"><span class="obj-mark">◇</span> ??? <span class="muted">${t('obj.hidden')}</span></div>`;
    const reward = rewardText(o.reward) ? ` <span class="muted">· ${rewardText(o.reward)}</span>` : '';
    return `<div class="q-obj${done ? ' done' : ''}"><span class="obj-mark">${done ? '✓' : '◇'}</span> <span class="name">${o.name}</span>${reward}`
      + `<div class="muted q-obj-desc">${o.desc || ''}${o.requiresClear ? ' ' + t('obj.needsClear') : ''}</div></div>`;
  }).join('') + '</div>';
}

function buildShopTab() {
  $('#shop-currency-name').textContent = `${CURRENCY.icon} ${CURRENCY.name}`;
  const refund = $('#perk-refund');
  refund.textContent = t('shop.refund', { n: perksSpent(), icon: CURRENCY.icon });
  refund.disabled = !perksSpent() || state.mode === 'run';
  refund.onclick = refundPerks;
  const hideMaxed = $('#perk-hide-maxed');
  hideMaxed.checked = !!state.settings.hideMaxedPerks;
  hideMaxed.onchange = () => { state.settings.hideMaxedPerks = hideMaxed.checked; buildShopTab(); };
  const box = $('#perk-list');
  box.innerHTML = '';
  for (const id of Object.keys(PERKS)) {
    const p = PERKS[id];
    if (!condMet(p.unlock)) continue;   // locked blessings don't show at all until unlocked
    const card = document.createElement('div');
    const lvl = perkLevel(id);
    const maxed = lvl >= p.max;
    if (maxed && state.settings.hideMaxedPerks) continue;
    card.className = 'perk-card' + (maxed ? ' maxed' : '');
    if (!(state.perksSeen || {})[id]) {   // newly unlocked: marked NEW until hovered
      card.classList.add('fresh-perk');
      card.addEventListener('mouseenter', () => { (state.perksSeen = state.perksSeen || {})[id] = true; card.classList.remove('fresh-perk'); markShopTab(); }, { once: true });
    }
    card.innerHTML = `<div class="item-head"><span class="name perk-name">${p.name}</span><span class="meta">${t('perk.level', { n: lvl, max: p.max })}</span></div>
      <div class="desc">${p.desc}</div>
      <div class="tip-line">${t('perk.now', { what: lvl ? describePerk(id, lvl) : t('perk.nothing') })}${maxed ? '' : ' · ' + t('perk.next', { what: describePerk(id, lvl + 1) })}</div>
      <div class="pips">${'<span class="pip on"></span>'.repeat(lvl)}${'<span class="pip"></span>'.repeat(p.max - lvl)}</div>
      <button class="small">${maxed ? t('perk.maxed') : t('perk.buy', { n: perkCost(id), icon: CURRENCY.icon })}</button>`;
    const btn = card.querySelector('button');
    btn.disabled = !canBuyPerk(id);
    btn.addEventListener('click', () => buyPerk(id));
    box.appendChild(card);
  }
}

// The Blessings tab: NEW while an unlocked blessing hasn't been looked at, glowing while you can afford one.
function markShopTab() {
  const tab = document.querySelector('#end-screen .tab[data-tab="shop"]');
  if (!tab) return;
  const ids = Object.keys(PERKS).filter(id => condMet(PERKS[id].unlock));
  tab.classList.toggle('tab-new', ids.some(id => !(state.perksSeen || {})[id]));
  tab.classList.toggle('tab-glow', state.mode !== 'run' && ids.some(canBuyPerk));
}

function buildQuestComplete() {
  $('#qc-auto-restart').checked = !!state.settings.autoRestart;
  const r = state.lastRun;
  const c = r && r.questClear;
  if (!c) { questModal = false; return; }
  const q = QUESTS[c.id];
  const diff = c.diff == null ? `<span class="new">${t('qc.firstClear')}</span>`
    : `<span class="${c.diff < 0 ? 'ahead' : 'behind'}">${fmtDiff(c.diff)}</span>${c.diff < 0 ? ` <span class="new">${t('qc.newRecord')}</span>` : ''}`;
  const unlocks = [
    ...c.newQuests.map(id => t('qc.unlockQuest', { name: `<span class="name">${QUESTS[id].name}</span>` })),
    ...c.newPerks.map(id => t('qc.unlockPerk', { name: `<span class="name perk-name">${PERKS[id].name}</span>` })),
  ];
  const objs = (c.objectives || []).map(id => findObjective(id)).filter(Boolean);
  const chals = c.challenges || [];
  $('#qc-body').innerHTML = `<div class="qc-title">${q.name}</div>
    ${q.completeText ? `<div class="qc-quote">${q.completeText}<span class="muted"> · ${q.giver || ''}</span></div>` : ''}
    <div class="tip-sources qc-rows">
      <div class="base"><span>${t('rec.time')}</span><span>${fmtClock(c.time)} ${diff}</span></div>
      ${c.reward && rewardText(c.reward) ? `<div><span>${t('qc.firstReward')}</span><span>${rewardText(c.reward)}</span></div>` : ''}
      <div class="total"><span>${CURRENCY.name}</span><span>${state.currency} ${CURRENCY.icon}</span></div>
      <div class="base"><span>${t('qc.timesCleared')}</span><span>${questClears(c.id)}</span></div>
    </div>
    ${chals.length ? `<div class="tip-sub">${t('qc.challenges')}</div>${chals.map(x => `<div class="qc-unlock">${x.kind === 'set' ? '★' : '✓'} <span class="name">${x.kind === 'set' ? CHALLENGE_SETS[x.id].name : MODIFIERS[x.id].name + ' ' + ROMAN_LEVEL(x.level)}</span> ${rewardText(x.reward)}</div>`).join('')}` : ''}
    ${(c.failedSets || []).length ? `<div class="tip-sub">${t('qc.challengesFailed')}</div>${c.failedSets.map(sid => `<div class="qc-unlock qc-failed">✗ <span class="name">${CHALLENGE_SETS[sid].name}</span> <span class="muted">${setMet(sid, (state.run && state.run.modifiers) || {}) && CHALLENGE_SETS[sid].objective ? t('qc.notThrough', { name: objectiveName(CHALLENGE_SETS[sid].objective) }) : t('qc.needs', { list: setRequirementText(sid) })}</span></div>`).join('')}` : ''}
    ${objs.length ? `<div class="tip-sub">${t('qc.objectives')}</div>${objs.map(o => `<div class="qc-unlock">✓ <span class="name">${o.name}</span> ${rewardText(o.reward)}</div>`).join('')}` : ''}
    ${unlocks.length ? `<div class="tip-sub">${t('qc.unlocked')}</div>${unlocks.map(u => `<div class="qc-unlock">▸ ${u}</div>`).join('')}` : ''}`;
}

/* ---------- Confirmation before starting ---------- */

const startConfirmOpen = () => !$('#start-confirm').classList.contains('hidden');

// Begin / Restart buttons come here. The window only appears when the setup changed (another
// quest, or the same quest with different challenge modifiers); auto-start never shows it.
function requestStart() {
  cancelAutoRestart();
  if (state.settings.confirmStart === false || sameSetup(nextSetup(), state.lastSetup)) { startRun(true); return; }
  const q = currentQuest();
  const mods = selectedModifiers(state.quest);
  const b = computeBuild(state);
  const modRows = Object.entries(mods).map(([mid, lvl]) => `<div class="qc-unlock chal-line">⚔ ${modifierLabel(mid, lvl)}`
    + `${challengeCleared(state.quest, mid) >= lvl ? ` <span class="muted">${t('chal.cleared')}</span>` : ''}</div>`).join('');
  const sets = questSets(state.quest).filter(sid => setShown(state.quest, sid, mods)).map(sid => `<div class="qc-unlock">★ <span class="name">${CHALLENGE_SETS[sid].name}</span> `
    + `<span class="muted">${setCleared(state.quest, sid) ? t('chal.cleared') : rewardText(chalReward(CHALLENGE_SETS[sid].reward, state.quest))}</span></div>`).join('');
  $('#sc-body').innerHTML = `<div class="qc-title">${q.name}</div>
    <div class="tip-line sc-acts">${q.acts.map(a => (ACTS[a] ? ACTS[a].name : a)).join(' → ')}</div>
    ${questModifiers(state.quest).length ? `<div class="tip-sub">${t('sc.challenges')}</div>${modRows || `<div class="muted qc-unlock">${t('sc.none')}</div>`}` : ''}
    ${sets ? `<div class="tip-sub">${t('sc.presets')}</div>${sets}` : ''}
    ${state.settings.auto ? tipLine(t('sc.autoPaused')) : ''}
    <div class="tip-sub">${t('sc.start')}</div>
    <div class="tip-sources qc-rows">
      <div class="base"><span>${t('hdr.energy')}</span><span>${Math.round(b.maxEnergy)}</span></div>
      <div class="base"><span>${t('hdr.health')}</span><span>${Math.round(b.combat.maxHealth)}</span></div>
      <div class="base"><span>${t('hdr.mana')}</span><span>${Math.round(b.combat.maxMana)}</span></div>
      <div class="base"><span>${t('sc.skills')}</span><span>${state.equipped.length}/${state.slots}</span></div>
    </div>`;
  $('#start-confirm').classList.remove('hidden');
  showTipFor(null);
}

function closeStartConfirm(go) {
  $('#start-confirm').classList.add('hidden');
  if (go) startRun(true);
}

function initQuestUi() {
  $('#sc-go').addEventListener('click', () => closeStartConfirm(true));
  $('#sc-cancel').addEventListener('click', () => closeStartConfirm(false));
  $('#start-confirm').addEventListener('click', e => { if (e.target.id === 'start-confirm') closeStartConfirm(false); });
  document.addEventListener('keydown', e => {
    if (!startConfirmOpen() || dialogueOpen()) return;
    if (e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); closeStartConfirm(true); }
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeStartConfirm(false); }
  }, true);
  $('#qc-restart').addEventListener('click', requestStart);   // same quest again (closes this window)
  $('#qc-pick').addEventListener('click', () => {
    setAutoRestart(false);   // you're choosing, so don't start anything by yourself
    questModal = false;
    endTab = 'quests';
    uiDirty = true;
  });
  $('#qc-auto-restart').addEventListener('change', e => setAutoRestart(e.target.checked));
}
