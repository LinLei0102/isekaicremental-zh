'use strict';

/* End-of-run screen: summary, Equip tab, Workshop tab. */

/* ---------- End of run screen ---------- */

function buildEndScreen() {
  $('#auto-restart').checked = !!state.settings.autoRestart;
  renderRunSummary();
  // The Quests and Blessings tabs and the currency stay hidden until their features unlock
  // (data/progression.js).
  const shown = { quests: featureUnlocked('questBoard'), shop: featureUnlocked('blessings') };
  if (shown[endTab] === false) endTab = 'equip';
  for (const tv of document.querySelectorAll('#end-screen .tab')) {
    tv.classList.toggle('active', tv.dataset.tab === endTab);
    if (tv.dataset.tab in shown) tv.classList.toggle('hidden', !shown[tv.dataset.tab]);
  }
  for (const tv of ['equip', 'workshop', 'quests', 'shop']) $('#tab-' + tv).classList.toggle('hidden', endTab !== tv);
  if (endTab !== 'equip' && !questModal) dialogueEvent('open:' + endTab);   // tutorials (once each)
  markShopTab();   // js/ui/quest-ui.js
  markWorkshopTab();
  $('#end-currency').classList.toggle('hidden', !shown.quests && !shown.shop);
  $('#end-currency').textContent = currencyText(state.currency || 0);
  if (endTab === 'equip') buildEquipTab();
  else if (endTab === 'workshop') buildWorkshopTab();
  else if (endTab === 'quests') buildQuestsTab();
  else buildShopTab();
}

// Opens the Workshop at "Craft or merge".
function openMergeList() {
  endTab = 'workshop';
  dialogueEvent('open:workshop');
  buildEndScreen();
  const h = $('#ws-craft');
  if (h && h.previousElementSibling) h.previousElementSibling.previousElementSibling.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// The Workshop tab says NEW while a revealed merge hasn't been looked at.
function markWorkshopTab() {
  const tab = document.querySelector('#end-screen .tab[data-tab="workshop"]');
  if (tab) tab.classList.toggle('tab-new', Object.keys(state.mergesNew || {}).some(id => RECIPES.some(r => r.result === id)));
}

function renderRunSummary() {
  const r = state.lastRun;
  if (!r) {
    $('#end-title').textContent = t('end.betweenLoops');
    $('#end-screen .modal').classList.remove('defeat');
    $('#end-sub').textContent = '';
    $('#end-stats').innerHTML = '';
    $('#end-gained').textContent = '';
    $('#end-report').innerHTML = '';
    return;
  }
  $('#end-title').textContent = t(r.cleared ? 'end.titleCleared' : 'end.titleEnded', { n: r.playRun ?? r.runNumber });
  $('#end-screen .modal').classList.toggle('defeat', !!r.defeat);
  $('#end-sub').textContent = `${r.reason} · ${fmtTime(r.time)} · ${t('end.scenesCleared', { n: r.scenesReached ?? r.scenesCleared, total: r.sceneCount || SCENES.length })}`;

  let html = '';
  for (const st of STATS) {
    const tv = r.statTime[st] || 0;
    const share = r.time > 0 ? tv / r.time : 0;
    html += `<div class="cell${tv ? '' : ' zero'}">
      <span class="lbl">${statShort(st)}</span>
      <span class="val">${fmtTime(tv)}</span>
      <span class="sub">${pct(share)}</span>
      <div class="bar"><div class="fill" style="width:${pct(share)}"></div></div>
    </div>`;
  }
  $('#end-stats').innerHTML = html;

  // "Skills found: …" with an × that hides it for this run's report (frees up room on small screens).
  const gained = $('#end-gained');
  gained.classList.toggle('hidden', !!r.gainedClosed);
  gained.innerHTML = (r.gained.length
    ? t('end.skillsFound', { list: describeGained(r.gained) })
    : `<span class="muted">${t('end.noSkills')}</span>`)
    + `<span class="gained-close" title="${t('toast.close')}">×</span>`;
  gained.querySelector('.gained-close').addEventListener('click', () => { r.gainedClosed = true; gained.classList.add('hidden'); });

  // Merges this run revealed, with a shortcut to them.
  const merges = $('#end-merges');
  const newMerges = (r.newMerges || []).filter(id => SKILLS[id]);
  merges.classList.toggle('hidden', !newMerges.length || state.mode === 'run' || !!r.mergesClosed);
  if (newMerges.length) {
    merges.innerHTML = t('end.newMerges', { n: newMerges.length, list: newMerges.map(id => coloredName(id)).join(', ') })
      + ` <button class="small">${t('end.openMerges')}</button><span class="gained-close" title="${t('toast.close')}">×</span>`;
    merges.querySelector('button.small').addEventListener('click', openMergeList);
    merges.querySelector('.gained-close').addEventListener('click', () => { r.mergesClosed = true; merges.classList.add('hidden'); });
  }

  renderEndReport(r);
}

// The "why did I die" box, collapsible (remembered in settings) so it doesn't squeeze the tabs.
function renderEndReport(r) {
  const box = $('#end-report');
  const rep = deathReportHtml(r, true);
  box.classList.toggle('hidden', !rep);
  if (!rep) { box.innerHTML = ''; return; }
  const collapsed = state.settings.reportCollapsed !== false;   // collapsed unless you've opened it
  const title = r.report.fatal ? t('end.howLost', { foe: r.report.fatal.name }) : t('end.energyWentClick');
  box.classList.toggle('collapsed', collapsed);
  box.innerHTML = `<div class="rep-bar"><span class="tip-sub">${title}</span>`
    + `<span class="rep-peek"></span><button class="small rep-toggle">${t(collapsed ? 'end.show' : 'end.hide')}</button></div>`
    + (collapsed ? '' : `<div class="rep-body">${rep}</div>`);
  wireActionTips(box);
  for (const el of box.querySelectorAll('.rep-filter'))   // click an action: filter the inventory for it
    el.addEventListener('click', () => { filterForAction(el.dataset.actTip); renderEndReport(r); });
  box.querySelector('.rep-toggle').addEventListener('click', () => {
    state.settings.reportCollapsed = !collapsed;
    renderEndReport(r);
  });
}

function describeGained(ids) {
  const counts = {};
  for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  return Object.entries(counts).map(([id, n]) => coloredName(id) + (n > 1 ? ` ×${n}` : '')).join(t('list.sep'));
}

/* ----- Equip tab ----- */

function buildEquipTab() {
  $('#modal-slot-count').textContent = `${state.equipped.length}/${state.slots}`;

  const slots = $('#equip-slots');
  slots.innerHTML = '';
  for (let i = 0; i < state.slots; i++) {
    const wrap = document.createElement('div');
    wrap.className = 'slot-wrap';
    const uid = state.equipped[i];
    if (uid !== undefined) {
      const inst = getSkill(uid);
      const icon = iconSlot(inst.id, {
        big: true,
        tip: () => skillTip(inst.id, tipLine(t('equip.clickUnequip')) + tipLine(t('equip.dragHint'))),
        onClick: () => toggleEquip(uid),
      });
      equipDraggable(icon, uid);
      wrap.appendChild(icon);
      wrap.insertAdjacentHTML('beforeend', `<div class="slot-name">${coloredName(inst.id)}</div>`);
    } else {
      wrap.appendChild(emptyIcon(true));
      wrap.insertAdjacentHTML('beforeend', `<div class="slot-name muted">${t('equip.empty')}</div>`);
    }
    equipDropTarget(wrap, () => equipDropOnSlot(i));
    slots.appendChild(wrap);
  }

  renderBuildStrip();
  renderLoadouts();
  renderDefaultTactics();

  const grid = $('#equip-inventory');
  grid.innerHTML = '';
  if (!grid._dropWired) { grid._dropWired = true; equipDropTarget(grid, equipDropOnInventory, true); }
  const all = skillStacks();
  const { shown: stacks, note } = filterStacks(all);
  setFilterNote(note);
  if (!all.length) {
    grid.innerHTML = `<p class="muted">${t('equip.noSkills')}</p>`;
    return;
  }
  if (!stacks.length) grid.innerHTML = `<p class="muted">${t('filter.noMatch')}</p>`;
  for (const { id, copies } of stacks) {
    const eqCopy = copies.find(k => state.equipped.includes(k.uid));
    const can = !!eqCopy || canEquip(copies[0]);
    const hint = t(eqCopy ? 'equip.clickUnequip' : can ? 'equip.clickEquip' : 'equip.full');
    const icon = iconSlot(id, {
      fresh: true,
      count: copies.length,
      equipped: !!eqCopy,
      dim: !can,
      tip: () => skillTip(id, tipLine(t('equip.owned', { n: copies.length })) + tipLine(hint)),
      onClick: () => toggleEquip((eqCopy || copies[0]).uid),
    });
    equipDraggable(icon, (eqCopy || copies[0]).uid);
    grid.appendChild(icon);
  }
}

/* Drag and drop in the Equip tab: inventory skill -> slot (equips it, or takes that slot's place),
   slot -> slot (swaps them), slot -> inventory (unequips). The screen isn't rebuilt mid-drag. */
let equipDrag = null;   // uid being dragged
function equipDraggable(el, uid) {
  el.draggable = true;
  el.addEventListener('dragstart', e => {
    equipDrag = uid;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(uid));
    el.classList.add('drag-src');
    showTipFor(null);
  });
  el.addEventListener('dragend', () => {
    equipDrag = null;
    el.classList.remove('drag-src');
    for (const x of document.querySelectorAll('.equip-drop')) x.classList.remove('equip-drop');
    uiDirty = true;
  });
}
function equipDropTarget(el, onDrop, onlyFromSlots = false) {
  const ok = () => equipDrag != null && (!onlyFromSlots || state.equipped.includes(equipDrag));
  el.addEventListener('dragover', e => { if (!ok()) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('equip-drop'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('equip-drop'); });
  el.addEventListener('drop', e => { if (!ok()) return; e.preventDefault(); onDrop(); uiDirty = true; });
}
function equipDropOnSlot(i) {
  const uid = equipDrag, eq = state.equipped;
  const from = eq.indexOf(uid);
  const target = eq[i];
  if (from >= 0) {                                   // slot -> slot: swap (empty slot: move to the end)
    if (target === undefined) { eq.splice(from, 1); eq.push(uid); }
    else [eq[from], eq[i]] = [eq[i], eq[from]];
    return;
  }
  const id = getSkill(uid).id;
  if (isResource(id)) return;
  if (target === undefined) { if (canEquip(getSkill(uid))) eq.push(uid); return; }
  // Inventory -> a filled slot: takes its place, unless another copy of this skill is equipped elsewhere.
  if (eq.some((u, j) => j !== i && getSkill(u).id === id)) return;
  eq[i] = uid;
}
function equipDropOnInventory() {
  const i = state.equipped.indexOf(equipDrag);
  if (i >= 0) state.equipped.splice(i, 1);
}

// Compact preview of next run's stats.
function renderBuildStrip() {
  const build = computeBuild(state);
  let html = '';
  for (const st of STATS) {
    const v = build.stats[st];
    html += `<div class="cell${v > 0 ? ' up' : ''}"><span class="lbl">${statShort(st)}</span><span class="val">${num(v)}</span></div>`;
  }
  html += `<div class="cell"><span class="lbl">${t('build.nrg')}</span><span class="val">${Math.round(build.maxEnergy)}</span></div>`;
  const c = build.combat;
  html += `<div class="cell"><span class="lbl">${t('build.hp')}</span><span class="val">${Math.round(c.maxHealth)}</span></div>`;
  html += `<div class="cell"><span class="lbl">${t('build.mp')}</span><span class="val">${Math.round(c.maxMana)}</span></div>`;
  html += `<div class="cell"><span class="lbl">${t('build.dmg')}</span><span class="val">${num(c.damage)}</span></div>`;
  html += `<div class="cell"><span class="lbl">${t('build.atk')}</span><span class="val">${fmtInterval(c.attackInterval)}</span></div>`;
  html += `<div class="cell"><span class="lbl">${t('build.arm')}</span><span class="val">${num(c.armor)}</span></div>`;
  $('#modal-build').innerHTML = html;
}

/* ----- Workshop tab ----- */

function buildWorkshopTab() {
  renderMoteStrip();

  const dupes = duplicateCopies();
  const btn = $('#recycle-dupes');
  btn.disabled = !dupes.length;
  btn.textContent = dupes.length ? t('ws.recycleDupes', { n: dupes.length }) : t('ws.noDupes');
  btn.dataset.tip = '';
  btn._tip = () => dupes.length
    ? `<div class="item-head"><span class="name">${t('ws.recycleDupesTitle')}</span></div>`
      + tipLine(t('ws.recycles', { list: describeList(dupes.map(k => k.id)) }))
      + tipLine(t('ws.youGet', { list: describeList(dupes.flatMap(k => motesOf(k))) }))
      + tipLine(t('ws.dupesNote'))
    : tipLine(t('ws.noDupesTip'));

  const grid = $('#ws-inventory');
  grid.innerHTML = '';
  const all = skillStacks();
  const { shown: stacks, note } = filterStacks(all);
  setFilterNote(note);
  if (!all.length) grid.innerHTML = `<p class="muted">${t('ws.noSkills')}</p>`;
  else if (!stacks.length) grid.innerHTML = `<p class="muted">${t('filter.noMatch')}</p>`;
  for (const { id, copies } of stacks) {
    const res = recycleResult(spareCopy(copies));
    const el = iconSlot(id, {
      fresh: true,
      count: copies.length,
      equipped: copies.some(k => state.equipped.includes(k.uid)),
      tip: () => skillTip(id,
        tipLine(t('equip.owned', { n: copies.length }))
        + foundInLine(id)
        + tipLine(res ? t('ws.recyclesInto', { list: describeList(res) }) : t('ws.cantRecycle'))
        + (res ? tipLine(t('ws.rightClickRecycle')) : '')),
    });
    // Right-click: recycle one copy (a spare one: not equipped if possible).
    el.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!res) return;
      const left = state.skills.filter(k => k.id === id);
      if (left.length) doRecycle(spareCopy(left));
    });
    grid.appendChild(el);
  }

  buildCraftOrMerge();
}

// "Craft or merge": mote recipes for discovered skills + all merge recipes, grouped by rarity.
function buildCraftOrMerge() {
  const box = $('#ws-craft');
  box.innerHTML = '';
  let any = false;
  const f = filters.craft;
  let total = 0, shown = 0;
  // Unknown merges / skills not found yet (dotted borders) only show while no filter is set: their
  // name and stats are secret, so they can't match one. "Unowned" is the exception (it's for
  // finding what you haven't got) as long as it's only combined with a rarity.
  const secretHidden = f.text || f.stat !== 'all' || (f.tag && f.tag !== 'all') || f.action || f.affordable;
  const showUnknown = !secretHidden && (f.unowned || f.rarity === 'all');
  const known = [];   // what the dropdowns can offer (refreshFilterOptions)

  for (const rarity of RARITY_ORDER) {
    if (rarity === 'basic') continue;
    const icons = [];

    for (const id of craftableSkills()) {
      if (SKILLS[id].rarity !== rarity) continue;
      total++;
      const ok = canCraft(id);
      if (!(f.affordable && !ok) && !(f.unowned && ownedCount(id))) known.push(id);
      if (!skillMatches(id, f) || (f.affordable && !ok) || (f.unowned && ownedCount(id))) continue;
      shown++;
      icons.push(iconSlot(id, {
        dim: !ok,
        count: ownedCount(id), showCount: true,
        tip: () => skillTip(id, foundInLine(id) + tipLine(t('ws.craftFrom', { list: costText(craftCost(id)) })) + tipLine(ok ? t('ws.clickCraft') : `<span class="cost-short">${t('ws.notEnough')}</span>`)),
        onClick: () => doCraft(id),
      }));
    }

    for (const r of RECIPES) {
      if (SKILLS[r.result].rarity !== rarity) continue;
      if (!state.mergesKnown[r.result] && !recipeReachable(r)) continue;   // not before you've started a quest it needs
      total++;
      if (!state.mergesKnown[r.result]) {
        if (!showUnknown || (f.rarity !== 'all' && f.rarity !== rarity)) continue;
        shown++;
        const el = iconSlot(r.result, {
          dim: true,
          tip: () => `<div class="item-head"><span class="name">${t('ws.unknown')}</span><span class="meta">${rarityOf(r.result).name}</span></div>
            ${tipLine(t('ws.unknownMerge', { n: r.skills.filter(id => !state.discovered[id]).length }))}`,
        });
        el.classList.add('unknown');
        icons.push(el);
        continue;
      }
      const ok = canRecipeMerge(r);
      if (!(f.affordable && !ok) && !(f.unowned && ownedCount(r.result))) known.push(r.result);
      if (!skillMatches(r.result, f) || (f.affordable && !ok) || (f.unowned && ownedCount(r.result))) continue;
      shown++;
      icons.push(iconSlot(r.result, {
        dim: !ok,
        count: ownedCount(r.result), showCount: true,
        tip: () => skillTip(r.result,
          foundInLine(r.result)
          + tipLine(t('ws.mergeLine', { list: costText(r.skills) }))
          + (r.motes ? tipLine(t('ws.alsoNeeds', { list: costText(recipeMotes(r)) })) : '')
          + tipLine(ok ? t('ws.clickMerge') : `<span class="cost-short">${t('ws.missing')}</span>`)),
        onClick: () => doRecipeMerge(r),
      }));
      // Just revealed: glows until hovered.
      if ((state.mergesNew || {})[r.result]) {
        const el = icons[icons.length - 1];
        el.classList.add('fresh');
        el.addEventListener('mouseenter', () => { delete state.mergesNew[r.result]; el.classList.remove('fresh'); markWorkshopTab(); }, { once: true });
      }
    }

    // Skills not found yet that drop in a quest you've started: shown like unknown merges.
    for (const id of unfoundSkills()) {
      if (SKILLS[id].rarity !== rarity) continue;
      total++;
      if (!showUnknown || (f.rarity !== 'all' && f.rarity !== rarity)) continue;
      shown++;
      const el = iconSlot(id, {
        dim: true,
        tip: () => `<div class="item-head"><span class="name">${t('ws.notFound')}</span><span class="meta">${rarityOf(id).name}</span></div>`
          + tipLine(foundInText(id)),
      });
      el.classList.add('unknown');
      icons.push(el);
    }

    if (!icons.length) continue;
    any = true;
    box.insertAdjacentHTML('beforeend', `<h3 style="color:${RARITIES[rarity].color}">${RARITIES[rarity].name}</h3>`);
    const grid = document.createElement('div');
    grid.className = 'icon-grid';
    grid.append(...icons);
    box.appendChild(grid);
  }
  setFilterNote(filterActive(f) ? t('filter.shown', { n: shown, total }) : '', 'craft');
  refreshFilterOptions('craft', known);
  if (!any) box.innerHTML = total
    ? `<p class="muted">${t('filter.nothing')}</p>`
    : `<p class="muted">${t('ws.discoverRecipes')}</p>`;
}

// "2× Mote of Dexterity (have 1), Mote of Wisdom (have 3)"
function costText(cost) {
  const need = {};
  for (const m of cost) need[m] = (need[m] || 0) + 1;
  return Object.entries(need)
    .map(([m, n]) => {   // green when you have enough of it, red when you don't
      const s = t('ws.have', { name: skillName(m), n: ownedCount(m) });
      return `<span class="${ownedCount(m) >= n ? 'cost-ok' : 'cost-short'}">${n > 1 ? t('list.times', { n, name: s }) : s}</span>`;
    })
    .join(t('list.sep'));
}

function renderMoteStrip() {
  let html = '';
  for (const st of STATS) {
    const n = ownedCount('mote_' + st);
    html += `<div class="cell${n ? ' up' : ''}"><span class="lbl">${statShort(st)}</span><span class="val">${n}</span></div>`;
  }
  $('#ws-motes').innerHTML = html;
}

