'use strict';

/* Menu: settings (save export/import, hard reset, display options), the Codex and run history
   (see codex.js), and later an exit button for the desktop version. */

let menuTab = 'settings';

function openMenu() {
  $('#menu').classList.remove('hidden');
  buildMenu();
}

function closeMenu() {
  $('#menu').classList.add('hidden');
}

function buildMenu() {
  for (const tv of document.querySelectorAll('.menu-tab')) tv.classList.toggle('active', tv.dataset.menu === menuTab);
  $('#menu-settings').classList.toggle('hidden', menuTab !== 'settings');
  $('#menu-codex').classList.toggle('hidden', menuTab !== 'codex');
  $('#menu-history').classList.toggle('hidden', menuTab !== 'history');
  $('#menu-plans').classList.toggle('hidden', menuTab !== 'plans');
  $('#menu-changelog').classList.toggle('hidden', menuTab !== 'changelog');
  $('#menu-credits').classList.toggle('hidden', menuTab !== 'credits');
  $('#menu').querySelector('.menu-modal').classList.toggle('wide', menuTab !== 'settings');
  if (menuTab === 'codex') buildCodex();
  if (menuTab === 'history') buildHistory();
  if (menuTab === 'changelog') buildChangelog();
  if (menuTab === 'credits') buildCredits();
  if (menuTab === 'plans') { planTabOpen = new Set(); buildPlanTab(); }   // opens with every quest folded
  $('#set-toasts').checked = state.settings.toasts !== false;
  $('#set-glow').checked = state.settings.glow !== false;
  $('#set-ui-scale').value = String(state.settings.uiScale || 1);
  $('#set-confirm').checked = state.settings.confirmStart !== false;
  $('#set-tips').value = state.settings.tips || 'all';
  $('#set-auto-rest').value = String(state.settings.autoRest || 0);
  $('#set-auto-skip-craft').checked = !!state.settings.autoSkipCraft;
  renderBackups();
  $('#set-lang-box').classList.toggle('hidden', Object.keys(LANGS).length < 2);   // only one language: nothing to pick
  $('#set-lang').innerHTML = Object.entries(LANGS).map(([code, l]) => `<option value="${code}"${code === LANG ? ' selected' : ''}>${l.name}</option>`).join('');
  $('#export-text').value = '';
  $('#import-text').value = '';
  $('#import-msg').textContent = '';
}

const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Changelog tab: every version in CHANGELOG.md, newest first (built into data/generated/changelog.js).
function buildChangelog() {
  const inline = s => escHtml(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  const html = CHANGELOG.map(e => {
    let body = '', list = false;
    for (const b of e.blocks) {
      if (b.li != null) { if (!list) { body += '<ul>'; list = true; } body += `<li>${inline(b.li)}</li>`; continue; }
      if (list) { body += '</ul>'; list = false; }
      body += b.h != null ? `<h3>${inline(b.h)}</h3>` : `<p>${inline(b.p)}</p>`;
    }
    if (list) body += '</ul>';
    const date = e.date || t('cl.unreleased');
    return `<div class="cl-entry"><h2>${t('cl.version', { v: e.version })} <span class="muted">${escHtml(date)}</span></h2>${body}</div>`;
  }).join('');
  $('#menu-changelog').innerHTML = html || `<p class="muted">${t('cl.empty')}</p>`;
}

// Credits: every icon author whose icons are in use (data/credits.js), with what they made.
function buildCredits() {
  const link = (url, text) => (url ? `<a href="${url}" target="_blank" rel="noopener">${escHtml(text)}</a>` : escHtml(text));
  const missing = new Set(typeof MISSING_ICONS !== 'undefined' ? MISSING_ICONS : []);
  const byAuthor = {};
  for (const [kind, list] of Object.entries(ICON_SOURCES)) {
    const table = kind === 'skills' ? SKILLS : ITEMS;
    for (const [id, src] of Object.entries(list)) {
      const def = table[id];
      if (!def || !def.icon || missing.has(def.icon)) continue;   // not in the game, or its file isn't there
      const author = src.split('/')[0];
      (byAuthor[author] = byAuthor[author] || []).push(def.name);
    }
  }
  const rows = Object.entries(byAuthor).sort((a, b) => b[1].length - a[1].length).map(([id, names]) => {
    const a = ICON_AUTHORS[id] || { name: id };
    return `<div class="credit-row"><h3>${t('credits.madeBy', { author: link(a.url, a.name) })}${a.cc0 ? ` <span class="muted">(CC0)</span>` : ''}</h3>`
      + `<p class="muted">${escHtml(names.sort((x, y) => x.localeCompare(y)).join(t('list.sep')))}</p></div>`;
  }).join('');
  $('#menu-credits').innerHTML = `<h2>${t('credits.icons')}</h2>`
    + `<p>${t('credits.iconsLine', { site: link('https://game-icons.net', 'game-icons.net'), license: link('https://creativecommons.org/licenses/by/3.0/', 'CC BY 3.0') })}</p>`
    + (rows || `<p class="muted">${t('credits.none')}</p>`);
}

function openChangelog() {
  menuTab = 'changelog';
  openMenu();
}

// Save string: the save as JSON, base64-encoded (safe for any characters).
function exportSave() {
  save();
  const json = JSON.stringify(state);
  return btoa(unescape(encodeURIComponent(json)));
}

function decodeSave(text) {
  const json = decodeURIComponent(escape(atob(text.trim())));
  const data = JSON.parse(json);
  if (!data || !Array.isArray(data.skills) || typeof data.runNumber !== 'number') throw new Error('not a save');
  return json;
}

function importSave(text) {
  let json;
  try {
    json = decodeSave(text);
  } catch (err) {
    $('#import-msg').textContent = t('menu.importBad');
    return;
  }
  if (!confirm(t('menu.importConfirm'))) return;
  SaveStore.set(SAVE_KEY, json).then(ok => {
    if (!ok) { $('#import-msg').textContent = t('menu.importFull'); return; }   // storage full
    resetting = true;
    location.reload();
  });
}

/* ---------- Backups of saves that failed to load (see load in js/state.js) ---------- */

const backupKeys = () => SaveStore.keys().filter(k => k.startsWith(SAVE_KEY + '-backup-')).sort().reverse();

function renderBackups() {
  const keys = backupKeys();
  $('#backups').classList.toggle('hidden', !keys.length);
  const box = $('#backup-list');
  box.innerHTML = '';
  for (const k of keys) {
    const when = new Date(Number(k.split('-').pop())).toLocaleString(LANG);
    const row = document.createElement('div');
    row.className = 'rep-row backup-row';
    row.innerHTML = `<span>${when}</span>`;
    const btns = document.createElement('span');
    const mk = (label, fn, cls = '') => { const b = document.createElement('button'); b.className = 'small ' + cls; b.textContent = label; b.addEventListener('click', fn); btns.appendChild(b); };
    mk(t('set.backupRestore'), () => {
      if (!confirm(t('menu.importConfirm'))) return;
      SaveStore.set(SAVE_KEY, SaveStore.get(k)).then(ok => { if (ok) { resetting = true; location.reload(); } });
    });
    mk(t('set.backupDownload'), () => {
      const blob = new Blob([btoa(unescape(encodeURIComponent(SaveStore.get(k))))], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `isekaicremental-backup-${k.split('-').pop()}.txt`;
      a.click();
    });
    mk('✕', () => { if (confirm(t('set.backupDeleteConfirm'))) { SaveStore.remove(k).then(renderBackups); } }, 'danger');
    row.appendChild(btns);
    box.appendChild(row);
  }
}

function downloadSave() {
  const blob = new Blob([exportSave()], { type: 'text/plain' });
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = URL.createObjectURL(blob);
  a.download = `isekaicremental-save-${date}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function hardReset() {
  if (!confirm(t('menu.resetConfirm'))) return;
  resetting = true;
  SaveStore.remove(SAVE_KEY).then(() => location.reload());
}

function applyDisplaySettings() {
  document.body.classList.toggle('no-glow', state.settings.glow === false);
  // UI scale: zooms the whole page. Viewport-sized things divide by --uiz so they still fill the
  // window, and the tooltip works out its position in zoomed units (js/ui/tooltip.js).
  const z = state.settings.uiScale || 1;
  document.documentElement.style.zoom = z === 1 ? '' : z;
  document.documentElement.style.setProperty('--uiz', z);
}
const uiZoom = () => (state && state.settings && state.settings.uiScale) || 1;

function initMenu() {
  $('#menu-btn').addEventListener('click', openMenu);
  $('#version-btn').textContent = 'v' + GAME_VERSION;
  $('#version-btn').title = t('hdr.versionTip', { v: GAME_VERSION });
  $('#version-btn').addEventListener('click', openChangelog);
  $('#menu-close').addEventListener('click', closeMenu);
  $('#menu').addEventListener('click', e => { if (e.target.id === 'menu') closeMenu(); });
  for (const tv of document.querySelectorAll('.menu-tab')) {
    tv.addEventListener('click', () => { menuTab = tv.dataset.menu; buildMenu(); });
  }
  $('#export-btn').addEventListener('click', () => {
    const box = $('#export-text');
    box.value = exportSave();
    box.select();
    const msg = $('#export-msg');
    const fallback = () => { msg.textContent = t('menu.copyFallback'); };
    try {
      navigator.clipboard.writeText(box.value).then(() => { msg.textContent = t('menu.copied'); }, fallback);
    } catch (err) { fallback(); }
  });
  $('#download-btn').addEventListener('click', downloadSave);
  $('#import-btn').addEventListener('click', () => importSave($('#import-text').value));
  $('#import-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    file.text().then(text => { $('#import-text').value = text.trim(); });
  });
  $('#reset').addEventListener('click', hardReset);
  $('#set-toasts').addEventListener('change', e => { state.settings.toasts = e.target.checked; });
  $('#set-glow').addEventListener('change', e => { state.settings.glow = e.target.checked; applyDisplaySettings(); });
  $('#set-ui-scale').addEventListener('change', e => { state.settings.uiScale = +e.target.value; applyDisplaySettings(); save(); });
  $('#set-confirm').addEventListener('change', e => { state.settings.confirmStart = e.target.checked; });
  $('#set-tips').addEventListener('change', e => { state.settings.tips = e.target.value; if (e.target.value === 'off') closeTip(false); });
  $('#tips-reset').addEventListener('click', () => { resetTips(); $('#set-tips').value = state.settings.tips; toast(t('tips.resetDone'), ''); });
  $('#set-auto-rest').addEventListener('change', e => { state.settings.autoRest = +e.target.value; save(); });
  $('#set-auto-skip-craft').addEventListener('change', e => { state.settings.autoSkipCraft = e.target.checked; save(); });
  // Changing the language saves and reloads, so everything is rebuilt in the new language.
  $('#set-lang').addEventListener('change', e => {
    state.settings.lang = e.target.value;
    save();
    resetting = true;   // don't save again on unload
    location.reload();
  });
  document.addEventListener('keydown', e => {
    if (e.code !== 'Escape') return;
    if ($('#menu').classList.contains('hidden')) openMenu(); else closeMenu();
  });
}
