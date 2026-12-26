'use strict';

/* Main render loop pieces: what gets rebuilt when, log, live bars. */

let actionRefs = {};

function currentBuild() {
  return state.mode === 'run' ? state.run.build : computeBuild(state);
}

function render() {
  if (uiDirty && !planDrag && equipDrag == null) { buildView(); uiDirty = false; refreshTip(); }   // not mid-drag (js/ui/panels.js)
  if (logDirty) { renderLog(); logDirty = false; }
  renderDynamic();
}

function buildView() {
  const inRun = state.mode === 'run';
  $('#end-screen').classList.toggle('hidden', inRun);
  $('#run-info').textContent = `${currentQuest().name} · ${t('hdr.run', { n: state.playRun || state.runNumber })}` + (inRun ? ` · ${actLabel(currentScene().act)} · ${currentScene().name}` : ' · ' + t('hdr.betweenRuns'));
  $('#quest-complete').classList.toggle('hidden', inRun || !questModal);
  if (!inRun && questModal) buildQuestComplete();

  renderStats(currentBuild());
  buildSplits();
  renderInventory();
  renderEquipped();
  buildActions();
  if (!inRun) buildEndScreen();
}


function updatePlanStatus() {
  const run = state.run;
  let text;
  if (!state.settings.auto) text = t('plan.paused');
  else if (run.active) text = t(run.autoPicked ? 'plan.following' : 'plan.yourPick');
  else if (getPlan(currentScene()).every(e => e.repeat === 0)) text = t('plan.empty');
  else text = t('plan.finished');
  const el = $('#plan-status');
  if (el.textContent !== text) el.textContent = text;
}

function logCatsOn() {
  const s = state.settings;
  if (!s.logCats) s.logCats = { system: true, drops: true, lore: true, warning: true };
  return s.logCats;
}

function renderLog() {
  const cats = logCatsOn();
  for (const b of document.querySelectorAll('.log-filter')) {
    const c = b.dataset.cat;
    b.classList.toggle('on', c === 'all' ? Object.keys(LOG_CATS).every(k => cats[k] !== false) : cats[c] !== false);
  }
  const box = $('#log');
  box.innerHTML = '';
  let shown = 0;
  for (const entry of state.log) {
    if (cats[entry.cat || catFromCls(entry.cls)] === false) continue;
    const p = document.createElement('p');
    p.textContent = entry.text;
    if (entry.count > 1) p.insertAdjacentHTML('beforeend', ` <span class="log-count">×${entry.count}</span>`);
    if (entry.cls) p.className = entry.cls;
    box.appendChild(p);
    shown++;
  }
  if (!shown) box.innerHTML = `<p class="muted">${t('log.filteredEmpty')}</p>`;
}

// Log filter buttons: click one to toggle it, "All" turns everything back on.
function initLogFilters() {
  const bar = $('#log-filters');
  bar.innerHTML = `<button class="small log-filter" data-cat="all">${t('logCat.all')}</button>`
    + Object.keys(LOG_CATS).map(k => `<button class="small log-filter" data-cat="${k}">${logCatName(k)}</button>`).join('');
  for (const b of bar.querySelectorAll('.log-filter')) {
    b.addEventListener('click', () => {
      const cats = logCatsOn();
      if (b.dataset.cat === 'all') for (const k of Object.keys(LOG_CATS)) cats[k] = true;
      else cats[b.dataset.cat] = cats[b.dataset.cat] === false;
      logDirty = true;
    });
  }
}

// The System window of an act with a deadline (js/deadline.js): what's done, the countdown, the next trip.
let sysQuestHtml = '';
function updateSysQuest() {
  const box = $('#sysquest');
  const v = state.mode === 'run' ? deadlineView() : null;
  let html = '';
  if (v && !(v.stopped && !v.inPenalty)) {
    const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const foes = v.nextFoes.map(f => (f.mult > 1.001 ? t('sys.foe', { name: f.name, m: f.mult.toFixed(1) }) : f.name)).join(t('list.sep'));
    if (v.inPenalty) {
      html = `<div class="sys-head">${t('sys.penaltyZone')}</div><div class="sys-line">${t('sys.inPenalty', { n: v.trips })}</div>`;
    } else {
      html = `<div class="sys-head">${t('sys.daily')}</div><div class="sys-items">`
        + v.items.map(x => `<span class="sys-item${x.done ? ' done' : ''}">${x.done ? '✓ ' : ''}${x.name}</span>`).join('') + '</div>'
        + (v.met ? `<div class="sys-line good">${t('sys.complete')}</div>`
          : `<div class="sys-line">${t('sys.penaltyIn', { time: clock(v.left) })}`
            + (foes ? ` <span class="muted">· ${t('sys.nextTrip', { n: v.trips + 1, foes })}</span>` : '') + '</div>');
    }
  }
  if (html !== sysQuestHtml) { box.innerHTML = html; box.classList.toggle('hidden', !html); sysQuestHtml = html; }
}

function renderDynamic() {
  updateSplits();
  updateSysQuest();
  const build = currentBuild();
  const energy = state.mode === 'run' ? state.run.energy : build.maxEnergy;
  $('#energy-fill').style.width = barWidth(energy / build.maxEnergy);
  $('#energy-text').textContent = `${Math.ceil(energy)} / ${Math.round(build.maxEnergy)}`;

  const maxHp = build.combat.maxHealth;
  const hp = state.mode === 'run' ? state.run.health : maxHp;
  $('#health-fill').style.width = barWidth(hp / maxHp);
  $('#health-text').textContent = `${Math.ceil(hp)} / ${Math.round(maxHp)}`;

  const maxMp = build.combat.maxMana;
  const mp = state.mode === 'run' ? state.run.mana : maxMp;
  $('#mana-fill').style.width = barWidth(mp / maxMp);
  $('#mana-text').textContent = `${Math.floor(mp)} / ${Math.round(maxMp)}`;

  if (state.mode !== 'run') { updateAutoRestart(); return; }
  updatePlanStatus();
  for (const [id, ref] of Object.entries(actionRefs)) {
    if (ref.combat) {
      ref.el.classList.toggle('active', state.run.active === id);
      if (ref.done) continue;
      const c = state.run.combat[id] || { enemyHp: ref.enemy.health, playerCharge: 0, enemyCharge: 0 };
      ref.hp.style.width = barWidth(c.enemyHp / ref.enemy.health);
      ref.hpText.textContent = `${Math.ceil(c.enemyHp)} / ${ref.enemy.health}`;
      if (ref.mana) {
        const mp = c.enemyMana ?? ref.enemy.mana;
        ref.mana.style.width = barWidth(mp / ref.enemy.mana);
        ref.manaText.textContent = `${Math.floor(mp)} / ${ref.enemy.mana}`;
      }
      const maxHp = state.run.build.combat.maxHealth;
      ref.myHp.style.width = barWidth(state.run.health / maxHp);
      ref.myHpText.textContent = `${Math.ceil(state.run.health)} / ${Math.round(maxHp)}`;
      const maxMp = state.run.build.combat.maxMana;
      ref.myMana.style.width = barWidth(maxMp > 0 ? state.run.mana / maxMp : 0);
      ref.myManaText.textContent = `${Math.floor(state.run.mana)} / ${Math.round(maxMp)}`;
      ref.mine.style.width = barWidth(c.playerCharge);
      ref.theirs.style.width = barWidth(c.enemyCharge);
      updateAbilityIcons(ref, id);
      updateStatusLines(ref, id);
      const pred = fightPrediction(id);
      const text = predictionShort(pred);
      if (ref.meta.textContent !== text) ref.meta.textContent = text;
      ref.meta.className = `meta win-${winClass(pred.winChance)}`;
      continue;
    }
    if (ref.rest) {
      const run = state.run;
      const blocked = blockedReason(ref.rest);
      const c = run.build.combat;
      // The bar shows how full you are (health, or mana if that's the emptier one).
      ref.fill.style.width = barWidth(Math.min(run.health / c.maxHealth, c.maxMana ? run.mana / c.maxMana : 1));
      ref.el.classList.toggle('active', run.active === id);
      ref.el.classList.toggle('blocked', !!blocked);
      if (blocked) ref.meta.textContent = blocked;
      else {
        const r = restRates(ref.rest);
        const toFull = Math.max((c.maxHealth - run.health) / (r.hp || 1e-9), (c.maxMana - run.mana) / (r.mp || 1e-9));
        ref.meta.textContent = toFull <= 0 ? t('blocked.full') : t(run.active === id ? 'rest.leftToFull' : 'rest.toFull', { time: fmtSecs(toFull) });
      }
      continue;
    }
    const p = state.run.progress[id] || 0;
    ref.fill.style.width = barWidth(p / ref.duration);
    if (ref.keep) ref.keep.textContent = t('action.keeps', { v: pct(Math.min(1, p / ref.duration)) });
    // "Fix the gate mechanism (needs 2 more scrap)" until you've gathered everything it uses up.
    if (ref.nameEl) {
      const more = describeNeeded(ref.action);
      const label = more ? `${ref.baseName} <span class="needs-more">${t('action.needsMore', { list: more })}</span>` : ref.baseName;
      if (ref.nameEl._label !== label) { ref.nameEl._label = label; ref.nameEl.innerHTML = label; }
    }
    // Blocked (e.g. carrying as many of what it gives as you can): say why instead of the time.
    const blocked = !ref.done && blockedReason(findAction(id) || {});
    ref.el.classList.toggle('blocked', !!blocked);
    if (blocked) ref.meta.textContent = blocked;
    else if (!ref.done) {
      const left = Math.max(0, ref.duration - p) / ref.speed;
      ref.meta.textContent = usesLeftText(ref.action) + (p > 0 ? t('time.left', { time: fmtSecs(left) }) : fmtSecs(left)) + ref.successText;
    }
    ref.el.classList.toggle('active', state.run.active === id);
  }
}
