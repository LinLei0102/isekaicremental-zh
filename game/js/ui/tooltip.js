'use strict';

/* Hover tooltips and icon slots. */

/* ---------- Tooltip ----------
   Any element with a data-tip attribute and an el._tip() function shows a tooltip on hover.
*/

const tip = { x: 0, y: 0 };
let tipDetail = false;    // Shift held: tooltips show their detailed version

function setTipDetail(on) {
  if (tipDetail === on) return;
  tipDetail = on;
  refreshTip();
}
document.addEventListener('keydown', e => { if (e.key === 'Shift') setTipDetail(true); });
document.addEventListener('keyup', e => { if (e.key === 'Shift') setTipDetail(false); });
window.addEventListener('blur', () => setTipDetail(false));

function showTipFor(target) {
  const el = $('#tooltip');
  if (!target || !target._tip) { el.classList.add('hidden'); return; }
  el.innerHTML = target._tip();
  // Sources summed by kind (js/ui/panels.js sourceList): say that Shift lists them.
  if (!tipDetail && el.querySelector('.src-grouped')) el.insertAdjacentHTML('beforeend', `<div class="tip-foot">${t('src.shiftHint')}</div>`);
  el.classList.remove('hidden');
  // In zoomed (UI scale) units: the mouse and window are in screen pixels, the tooltip's size and
  // position in page pixels.
  const z = uiZoom();
  const mx = tip.x / z, my = tip.y / z, w = window.innerWidth / z, h = window.innerHeight / z;
  const pad = 16;
  let x = mx + pad;
  let y = my + pad;
  if (x + el.offsetWidth > w) x = mx - el.offsetWidth - pad;
  if (y + el.offsetHeight > h) y = h - el.offsetHeight - 8;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

// Re-check what's under the mouse (after the screen was rebuilt).
function refreshTip() {
  const under = document.elementFromPoint(tip.x, tip.y);
  showTipFor(under && under.closest('[data-tip]'));
}

document.addEventListener('mousemove', e => {
  tip.x = e.clientX;
  tip.y = e.clientY;
  // No tooltip over the plan controls at the bottom of action cards.
  const tipTarget = e.target.closest && e.target.closest('[data-tip]');
  if (e.target.closest && (e.target.closest('.plan-ctl') || e.target.closest('.tactics')) && !(tipTarget && tipTarget.closest('.tactics'))) { showTipFor(null); return; }
  showTipFor(e.target.closest && e.target.closest('[data-tip]'));
});

const tipLine = text => `<div class="tip-line">${text}</div>`;

function skillTip(id, extra = '') {
  return `<div class="item-head">${coloredName(id)}<span class="meta">${rarityOf(id).name}</span></div>
    <div class="effects">${describeEffects(id)}</div>
    <div class="desc">${SKILLS[id].desc}</div>${extra}`;
}

/* ---------- Icon slots ----------
   Icons come from SKILLS[id].icon (an image path) once you add them; empty for now.
*/

function iconSlot(id, opts = {}) {
  const el = document.createElement('div');
  el.className = 'icon-slot'
    + (opts.big ? ' big' : '')
    + (opts.equipped ? ' equipped' : '')
    + (opts.selected ? ' selected' : '')
    + (opts.dim ? ' dim' : '');
  el.style.setProperty('--rc', rarityOf(id).color);
  el.dataset.skill = id;
  // opts.fresh: a skill that dropped since you last looked at it glows until hovered
  if (opts.fresh && (state.freshSkills || {})[id]) {
    el.classList.add('fresh');
    if (state.freshSkills[id] === 'new') el.classList.add('fresh-new');   // never had it before: NEW tag too
    el.addEventListener('mouseenter', () => { delete state.freshSkills[id]; el.classList.remove('fresh', 'fresh-new'); }, { once: true });
  }
  el.dataset.tip = '';
  el._tip = opts.tip || (() => skillTip(id));
  el.innerHTML = (SKILLS[id].icon ? `<img src="${SKILLS[id].icon}" alt="" onerror="this.remove()">` : '')
    + (opts.count > 1 || (opts.showCount && opts.count != null) ? `<span class="count${opts.count ? '' : ' zero'}">${opts.count}</span>` : '')
    + (opts.equipped ? '<span class="eq-mark"></span>' : '');
  if (opts.onClick) el.addEventListener('click', opts.onClick);
  return el;
}

function emptyIcon(big) {
  const el = document.createElement('div');
  el.className = 'icon-slot empty' + (big ? ' big' : '');
  return el;
}
