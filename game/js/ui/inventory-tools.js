'use strict';

/* Inventory filters (search, rarity, stat, tag, "helps with" an action) and skill loadouts for
   the end-of-run screen. */

/* ---------- Filters ---------- */

// Two independent filters: one for the inventory (shared by the Equip and Workshop tabs)
// and one for the Craft or merge list. Each filter bar says which one it uses: data-filter="inv"/"craft".
const filters = {
  inv: { text: '', rarity: 'all', stat: 'all', tag: 'all', action: null },
  craft: { text: '', rarity: 'all', stat: 'all', tag: 'all', action: null, affordable: false, unowned: false },
};
const invFilter = filters.inv;

// Search text matches the name, the tags it boosts (id or display name, e.g. "lock" / "lockpicking")
// and its effect text ("+2 DEX", "attack speed", "armor"...). Skills that boost "all actions"
// count as boosting every tag.
function searchMatches(id, text) {
  const q = text.trim().toLocaleLowerCase(LANG);
  if (!q) return true;
  const def = SKILLS[id];
  const tags = Object.keys(def.tags || {});
  const words = [def.name, describeEffects(id), ...tags, ...tags.map(tv => TAG_NAMES[tv] || '')].join(' ').toLocaleLowerCase(LANG);
  if (words.includes(q)) return true;
  if (tags.includes('all')) {
    return Object.entries(TAG_NAMES).some(([tv, n]) => tv !== 'all' && (tv.includes(q) || n.toLocaleLowerCase(LANG).includes(q)));
  }
  return false;
}

// Boosts this tag (speed or chance), or every action ("all").
const boostsTag = (def, tag) => !!(def.tags && (def.tags[tag] || def.tags.all));

// Helps with this action: gives one of the stats it uses, boosts one of its tags, or for a fight
// has combat bonuses. ("Where your energy went": click an action, js/ui/end-screen.js)
function helpsWith(def, a) {
  if (Object.keys(a.stats || {}).some(st => def.stats && def.stats[st] > 0)) return true;
  if ((a.tags || []).some(tg => boostsTag(def, tg))) return true;
  return a.type === 'combat' && !!def.combat;
}

function skillMatches(id, f = invFilter) {
  const def = SKILLS[id];
  if (f.text && !searchMatches(id, f.text)) return false;
  if (f.rarity !== 'all' && def.rarity !== f.rarity) return false;
  if (f.tag && f.tag !== 'all' && !boostsTag(def, f.tag)) return false;
  if (f.action) { const a = actionById(f.action); if (a && !helpsWith(def, a)) return false; }
  if (f.stat === 'combat') return !!def.combat;
  if (f.stat !== 'all' && !(def.stats && def.stats[f.stat])) return false;
  return true;
}

const filterActive = f => !!(f.text || f.rarity !== 'all' || f.stat !== 'all' || (f.tag && f.tag !== 'all') || f.action || f.affordable || f.unowned);

// Filter the inventory and the Craft or merge list for skills that help with an action (and
// show the inventory).
function filterForAction(id) {
  const on = invFilter.action === id ? null : id;   // clicking it again turns it off
  filters.inv.action = filters.craft.action = on;
  if (endTab !== 'equip' && endTab !== 'workshop') endTab = 'equip';
  syncFilterBars('inv');
  syncFilterBars('craft');
  buildEndScreen();
}

// Filter skill stacks; also returns the count text ("12 of 30 shown").
function filterStacks(stacks) {
  refreshFilterOptions('inv', stacks.map(s => s.id));
  const shown = stacks.filter(s => skillMatches(s.id));
  return { shown, note: filterActive(invFilter) ? t('filter.shown', { n: shown.length, total: stacks.length }) : '' };
}

function initFilterBars() {
  for (const bar of document.querySelectorAll('.inv-filter')) {
    const key = bar.dataset.filter || 'inv';
    const f = filters[key];
    bar.innerHTML = `
      <input type="search" class="f-text" placeholder="${t('filter.search')}" title="${t('filter.search.tip')}">
      <select class="f-rarity"><option value="all">${t('filter.allRarities')}</option>${
        RARITY_ORDER.filter(r => r !== 'basic').map(r => `<option value="${r}">${RARITIES[r].name}</option>`).join('')}</select>
      <select class="f-stat"><option value="all">${t('filter.allStats')}</option>${
        STATS.map(st => `<option value="${st}">${STAT_NAMES[st]}</option>`).join('')}<option value="combat">${t('filter.combat')}</option></select>
      <select class="f-tag" title="${t('filter.tag.tip')}"><option value="all">${t('filter.allTags')}</option>${
        Object.keys(TAG_NAMES).filter(tg => tg !== 'all').map(tg => `<option value="${tg}">+${TAG_NAMES[tg]}</option>`).join('')}</select>
      <span class="f-action hidden"></span>
      ${key === 'craft' ? `<label class="check f-afford"><input type="checkbox"> ${t('filter.affordable')}</label>`
        + `<label class="check f-unowned" title="${t('filter.unowned.tip')}"><input type="checkbox"> ${t('filter.unowned')}</label>` : ''}
      <button class="small f-clear">${t('filter.clear')}</button>
      <span class="f-note muted"></span>`;
    const sync = () => syncFilterBars(key);
    bar.querySelector('.f-text').addEventListener('input', e => { f.text = e.target.value; sync(); });
    bar.querySelector('.f-rarity').addEventListener('change', e => { f.rarity = e.target.value; sync(); });
    bar.querySelector('.f-stat').addEventListener('change', e => { f.stat = e.target.value; sync(); });
    bar.querySelector('.f-tag').addEventListener('change', e => { f.tag = e.target.value; sync(); });
    const af = bar.querySelector('.f-afford input');
    if (af) af.addEventListener('change', e => { f.affordable = e.target.checked; sync(); });
    const uo = bar.querySelector('.f-unowned input');
    if (uo) uo.addEventListener('change', e => { f.unowned = e.target.checked; sync(); });
    bar.querySelector('.f-clear').addEventListener('click', () => {
      f.text = ''; f.rarity = 'all'; f.stat = 'all'; f.tag = 'all';
      if ('action' in f) f.action = null;
      if ('affordable' in f) f.affordable = false;
      if ('unowned' in f) f.unowned = false;
      sync();
    });
  }
}

/* The dropdowns only offer what's there: each lists the values found among the skills that the
   other filters leave (its own choice ignored, so you can still switch it). With "Helps with:
   Sort the request board" on, Stats offers just WIS and LUCK, Tags just +searching.
   ids: every skill the list could show (the inventory, or the known Craft or merge entries).
   Skills that boost all actions don't add every tag to the list. */
function refreshFilterOptions(key, ids) {
  const f = filters[key];
  const left = dim => [...new Set(ids)].filter(id => SKILLS[id] && skillMatches(id, { ...f, [dim]: 'all' }));
  // "Helps with" an action: only the stats and tags that action uses (not every other stat a helpful skill has).
  const act = f.action && actionById(f.action);
  const statOk = st => !act || (act.stats && act.stats[st] > 0);
  const tagOk = tg => !act || (act.tags || []).includes(tg);
  const opts = {
    rarity: () => {
      const have = new Set(left('rarity').map(id => SKILLS[id].rarity));
      return RARITY_ORDER.filter(r => r !== 'basic' && have.has(r)).map(r => [r, RARITIES[r].name]);
    },
    stat: () => {
      const defs = left('stat').map(id => SKILLS[id]);
      const list = STATS.filter(st => statOk(st) && defs.some(d => d.stats && d.stats[st] > 0)).map(st => [st, STAT_NAMES[st]]);
      if (defs.some(d => d.combat)) list.push(['combat', t('filter.combat')]);
      return list;
    },
    tag: () => {
      const defs = left('tag').map(id => SKILLS[id]);
      return Object.keys(TAG_NAMES).filter(tg => tg !== 'all' && tagOk(tg) && defs.some(d => d.tags && d.tags[tg])).map(tg => [tg, '+' + TAG_NAMES[tg]]);
    },
  };
  const allLabel = { rarity: t('filter.allRarities'), stat: t('filter.allStats'), tag: t('filter.allTags') };
  for (const [dim, make] of Object.entries(opts)) {
    const list = make();
    // Keep the current choice in the list even if nothing has it any more (so it's clear what's set).
    if (f[dim] && f[dim] !== 'all' && !list.some(([v]) => v === f[dim])) list.push([f[dim], dim === 'tag' ? '+' + (TAG_NAMES[f[dim]] || f[dim]) : dim === 'stat' ? (STAT_NAMES[f[dim]] || t('filter.combat')) : (RARITIES[f[dim]] || {}).name || f[dim]]);
    const html = `<option value="all">${allLabel[dim]}</option>` + list.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    for (const bar of document.querySelectorAll(`.inv-filter[data-filter="${key}"]`)) {
      const sel = bar.querySelector('.f-' + dim);
      if (sel._html !== html) { sel._html = html; sel.innerHTML = html; }
      sel.value = f[dim] || 'all';
    }
  }
}

// Keep every bar that uses the same filter showing the same values.
function syncFilterBars(key) {
  const f = filters[key];
  for (const other of document.querySelectorAll(`.inv-filter[data-filter="${key}"]`)) {
    other.querySelector('.f-text').value = f.text;
    other.querySelector('.f-rarity').value = f.rarity;
    other.querySelector('.f-stat').value = f.stat;
    other.querySelector('.f-tag').value = f.tag || 'all';
    const af = other.querySelector('.f-afford input');
    if (af) af.checked = f.affordable;
    const uo = other.querySelector('.f-unowned input');
    if (uo) uo.checked = f.unowned;
    // "Helps with: Sort the request board ×"
    const chip = other.querySelector('.f-action');
    if (chip) {
      const a = f.action && actionById(f.action);
      chip.classList.toggle('hidden', !a);
      chip.innerHTML = a ? `${t('filter.helpsWith', { action: a.name })} <span class="f-action-x" title="${t('filter.helpsWith.off')}">×</span>` : '';
      if (a) chip.querySelector('.f-action-x').addEventListener('click', () => { f.action = null; syncFilterBars(key); });
    }
  }
  uiDirty = true;
}

function setFilterNote(note, key = 'inv') {
  for (const el of document.querySelectorAll(`.inv-filter[data-filter="${key}"] .f-note`)) el.textContent = note;
}

/* ---------- Loadouts ---------- */

let loadoutMsg = '';

function saveLoadout(name) {
  name = name.trim() || t('lo.defaultName', { n: state.loadouts.length + 1 });
  const ids = state.equipped.map(uid => getSkill(uid).id);
  const existing = state.loadouts.find(l => l.name === name);
  if (existing) existing.ids = ids;
  else state.loadouts.push({ name, ids });
  loadoutMsg = t('lo.saved', { name });
  uiDirty = true;
  save();
}

// Equip a loadout using the skills you own right now; reports anything missing.
function equipLoadout(lo) {
  state.equipped = [];
  const missing = [];
  for (const id of lo.ids) {
    const copies = state.skills.filter(k => k.id === id);
    if (!copies.length) { missing.push(id); continue; }
    const inst = spareCopy(copies);
    if (canEquip(inst)) state.equipped.push(inst.uid);
  }
  loadoutMsg = missing.length
    ? t('lo.equippedMissing', { name: lo.name, list: missing.map(skillName).join(t('list.sep')) })
    : t('lo.equipped', { name: lo.name });
  uiDirty = true;
}

function deleteLoadout(lo) {
  state.loadouts = state.loadouts.filter(l => l !== lo);
  loadoutMsg = t('lo.deleted', { name: lo.name });
  uiDirty = true;
}

function renderLoadouts() {
  const box = $('#loadout-list');
  box.innerHTML = '';
  if (!state.loadouts.length) box.innerHTML = `<p class="muted">${t('lo.none')}</p>`;
  for (const lo of state.loadouts) {
    const row = document.createElement('div');
    row.className = 'loadout-row';
    const owned = lo.ids.filter(id => state.skills.some(k => k.id === id)).length;
    const active = lo.ids.length === state.equipped.length
      && lo.ids.every(id => state.equipped.some(uid => getSkill(uid).id === id));
    row.innerHTML = `<span class="lo-name${active ? ' lo-active' : ''}">${lo.name}</span>
      <span class="lo-skills">${lo.ids.map(id => coloredName(id)).join(t('list.sep')) || `<span class="muted">${t('lo.empty')}</span>`}</span>`;
    row.dataset.tip = '';
    row._tip = () => `<div class="item-head"><span class="name">${lo.name}</span><span class="meta">${t('lo.owned', { n: owned, total: lo.ids.length })}</span></div>`
      + lo.ids.map(id => `<div class="effects">${coloredName(id)}: ${describeEffects(id)}</div>`).join('');
    const btns = document.createElement('div');
    btns.className = 'lo-btns';
    const mk = (label, title, fn, cls = '') => {
      const b = document.createElement('button');
      b.className = 'small ' + cls; b.textContent = label; b.title = title;
      b.addEventListener('click', fn);
      return b;
    };
    btns.append(
      mk(t('lo.equip'), t('lo.equip.tip'), () => equipLoadout(lo)),
      mk(t('lo.saveOver'), t('lo.saveOver.tip'), () => saveLoadout(lo.name)),
      mk('✕', t('lo.delete'), () => deleteLoadout(lo), 'danger'),
    );
    row.appendChild(btns);
    box.appendChild(row);
  }
  $('#loadout-msg').textContent = loadoutMsg;
}

function initLoadouts() {
  $('#loadout-save').addEventListener('click', () => {
    saveLoadout($('#loadout-name').value);
    $('#loadout-name').value = '';
  });
  $('#loadout-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') { saveLoadout(e.target.value); e.target.value = ''; }
  });
}
