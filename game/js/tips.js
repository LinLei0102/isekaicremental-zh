'use strict';

/* Tutorial tips (content/tips.txt, built into data/generated/tips.js as TIPS).
   Each tip points at a part of the screen (TIP_ANCHORS) and shows once per save, when its "when"
   holds and its target is on screen: one at a time, never during a dialogue or with the menu open.
   callout: a bubble beside the target, the game keeps going. spotlight: the rest of the screen is
   dimmed and the game pauses until "Got it".
   state.tipsSeen: id -> true. state.settings.tips: 'all' (default), 'advanced' or 'off'. */

// What each "at:" points at. Keep the names in step with TIP_ANCHORS in tools/build.js.
const firstCard = test => {
  for (const [id, ref] of Object.entries(actionRefs)) {
    const a = findAction(id);
    if (a && ref.el.isConnected && !ref.el.classList.contains('locked') && !ref.el.classList.contains('done') && test(a, ref.el)) return ref.el;
  }
  return null;
};
// The card of the action you're doing right now.
const activeCard = () => { const ref = state.run && state.run.active && actionRefs[state.run.active]; return ref ? ref.el : null; };
const inRun = f => () => (state.mode === 'run' ? f() : null);
const onEnd = f => () => (state.mode !== 'run' ? f() : null);
const TIP_ANCHORS = {
  'first-action': inRun(() => document.querySelector('#actions .action:not(.locked):not(.done)')),
  'energy-bar': inRun(() => $('#energy-fill').parentElement),
  'rest-card': inRun(() => document.querySelector('#actions .action.rest')),
  // The repeatable action you're doing right now (so its tip comes when you first start one).
  'repeatable-action': inRun(() => { const a = state.run.active && findAction(state.run.active); return a && a.repeatable && a.type !== 'rest' ? activeCard() : null; }),
  'fight-card': inRun(() => document.querySelector('#actions .action.combat:not(.done)')),
  // The action you're doing right now, if it reveals a memory.
  'memory-action': inRun(() => { const el = activeCard(); return el && el.querySelector('.memory-tag') ? el : null; }),
  'training-action': inRun(() => firstCard(a => !!a.training)),
  'optional-action': inRun(() => firstCard(a => !!a.optional)),   // the first Optional action on screen
  'plan-controls': inRun(() => document.querySelector('#actions .action:not(.done) .plan-ctl')),
  'auto-button': inRun(() => $('#auto-toggle')),
  'food-auto': inRun(() => document.querySelector('#actions .food-auto-btn')),
  'top-up': inRun(() => document.querySelector('#actions .top-up-btn')),
  'system-window': inRun(() => { const el = document.querySelector('#sysquest'); return el && !el.classList.contains('hidden') ? el : null; }),
  'log': inRun(() => $('#log').closest('.window')),
  'skills-found': onEnd(() => $('#end-gained')),
  'equip-inventory': onEnd(() => ($('#equip-inventory').children.length ? $('#equip-inventory') : null)),
  'equip-slots': onEnd(() => $('#equip-slots')),
  'next-run-stats': onEnd(() => $('#modal-build')),
  'begin-button': onEnd(() => $('#start-run')),
  'workshop-tab': onEnd(() => document.querySelector('#end-screen .tab[data-tab="workshop"]')),
  'workshop-inventory': onEnd(() => ($('#ws-inventory').children.length ? $('#ws-inventory') : null)),
  'motes': onEnd(() => $('#ws-motes')),
  'craft-list': onEnd(() => $('#ws-craft')),
  'new-merge': onEnd(() => document.querySelector('#ws-craft .icon-slot.fresh')),
};

let tipOpen = null;   // { tip, layer }

const tipLevel = () => state.settings.tips || 'all';
// A spotlight is open: the game waits (js/main.js).
const tipPausing = () => !!tipOpen && tipOpen.tip.style === 'spotlight';

// Shown on screen (not hidden, not zero-sized, inside the window).
function tipTarget(tip) {
  // "at: action:<id>": that action's card, once it's on screen.
  const find = tip.at.startsWith('action:') ? inRun(() => { const ref = actionRefs[tip.at.slice(7)]; return ref ? ref.el : null; }) : TIP_ANCHORS[tip.at];
  const el = find && find();
  if (!el || !el.isConnected || el.closest('.hidden')) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

function tipWhenHolds(tip) {
  const w = tip.when || {};
  if (w.loop && (state.runNumber || 1) < w.loop) return false;
  if (w.between && state.mode === 'run') return false;
  if (w.tab && (state.mode === 'run' || endTab !== w.tab)) return false;
  if (w.notTab && state.mode !== 'run' && endTab === w.notTab) return false;
  if (w.merge && !Object.keys(state.mergesNew || {}).length) return false;
  if (w.drop && !(state.mode === 'run' && (state.run.gained || []).some(id => !(SKILLS[id] || {}).resource))) return false;
  return true;
}

// Tips the player's setting lets through (all / advanced only / off).
const tipLevelOk = tip => tipLevel() !== 'off' && !(tip.level === 'basic' && tipLevel() === 'advanced');
const tipById = id => TIPS.find(x => x.id === id);

// "after: x" is met once x was shown, reached (see below), or is one the setting leaves out.
function tipAfterMet(tip) {
  if (!tip.after) return true;
  const prev = tipById(tip.after);
  return !prev || (state.tipsSeen || {})[prev.id] || (state.tipsReached || {})[prev.id] || !tipLevelOk(prev);
}

function tipWanted(tip) {
  if ((state.tipsSeen || {})[tip.id] || !tipLevelOk(tip)) return false;
  return tipAfterMet(tip) && tipWhenHolds(tip);
}

// Tips the setting leaves out still count as reached when their moment comes, so Codex → Tips
// lists them like the ones that were shown.
function noteReachedTips() {
  if (tipLevel() === 'all') return;
  const seen = state.tipsSeen || {}, reached = (state.tipsReached = state.tipsReached || {});
  for (const tip of TIPS) {
    if (seen[tip.id] || reached[tip.id] || tipLevelOk(tip)) continue;
    if (tipAfterMet(tip) && tipWhenHolds(tip) && tipTarget(tip)) reached[tip.id] = true;
  }
}

// Something else is in front: a dialogue, the menu, or another window.
function tipBlocked() {
  if (dialogueOpen()) return true;
  return ['#menu', '#quest-complete', '#start-confirm'].some(s => { const el = $(s); return el && !el.classList.contains('hidden'); });
}

// The chain a tip belongs to (tips linked by "after"), for "2 of 3".
function tipChain(tip) {
  let root = tip;
  while (root.after) root = TIPS.find(x => x.id === root.after) || { };
  const chain = [root];
  for (;;) {
    const next = TIPS.find(x => x.after === chain[chain.length - 1].id);
    if (!next) break;
    chain.push(next);
  }
  return chain;
}

// Called every frame after render (js/main.js).
function updateTips() {
  if (typeof TIPS === 'undefined') return;
  if (tipOpen) {
    const el = tipOpen.stick ? tipOpen.stick() : tipTarget(tipOpen.tip);
    // The thing it points at went away (scene changed, tab switched): close it, it comes back later.
    if (!el || tipBlocked() || !tipWhenHolds(tipOpen.tip)) { closeTip(false); return; }
    placeTip(el);
    return;
  }
  if (tipBlocked()) return;
  noteReachedTips();
  for (const tip of TIPS) {
    if (!tipWanted(tip)) continue;
    const el = tipTarget(tip);
    if (el) { openTip(tip, el); return; }
  }
}

function openTip(tip, el) {
  const chain = tipChain(tip).filter(tipLevelOk);   // "2 of 3" counts only tips that will show
  const pos = chain.indexOf(tip);
  const more = pos >= 0 && pos < chain.length - 1;
  const layer = document.createElement('div');
  layer.className = 'tip-layer' + (tip.style === 'spotlight' ? ' spotlight' : '');
  layer.innerHTML = `<div class="tip-frame"></div>
    <div class="tip-bubble" role="dialog">
      <div class="tip-title"><b>${escTip(tip.title)}</b></div>
      ${tip.text.map(p => `<p>${escTip(p)}</p>`).join('')}
      <div class="tip-buttons">
        ${chain.length > 1 ? `<span class="tip-count">${t('tips.count', { n: pos + 1, total: chain.length })}</span>` : ''}
        ${tip.level === 'basic' && tipLevel() === 'all' ? `<button class="small tip-skip-basic" title="${escTip(t('tips.skipBasicTip'))}">${t('tips.skipBasic')}</button>` : ''}
        <button class="small tip-off" title="${escTip(t('tips.offTip'))}">${t('tips.off')}</button>
        <button class="small primary tip-ok">${t(more ? 'tips.next' : 'tips.gotIt')}</button>
      </div>
    </div>`;
  document.body.appendChild(layer);
  tipOpen = { tip, layer };
  // Tips about the running action stay on that card even once it stops running.
  if (tip.at === 'repeatable-action' || tip.at === 'memory-action') {
    const id = state.run && state.run.active;
    tipOpen.stick = () => { const ref = state.mode === 'run' && actionRefs[id]; return ref && ref.el.isConnected && !ref.el.closest('.hidden') ? ref.el : null; };
  }
  layer.querySelector('.tip-ok').addEventListener('click', () => closeTip(true));
  layer.querySelector('.tip-off').addEventListener('click', () => {
    state.settings.tips = 'off';
    closeTip(true);
    addLog(t('tips.offLog'), 'scene', 'system');
  });
  const skip = layer.querySelector('.tip-skip-basic');
  if (skip) skip.addEventListener('click', () => { state.settings.tips = 'advanced'; closeTip(true); });
  // Bring it into view if it's in a scrolled list.
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' });
  placeTip(el);
}

function closeTip(seen) {
  if (!tipOpen) return;
  if (seen) (state.tipsSeen = state.tipsSeen || {})[tipOpen.tip.id] = true;
  tipOpen.layer.remove();
  tipOpen = null;
  uiDirty = true;
}

// Frame around the target, bubble beside it: right if there's room, else left, below, above.
// The page may be zoomed (UI scale): positions are set in zoomed units (js/ui/menu.js uiZoom).
function placeTip(el) {
  const z = uiZoom();
  const r = el.getBoundingClientRect();
  const box = { x: r.left / z, y: r.top / z, w: r.width / z, h: r.height / z };
  const vw = window.innerWidth / z, vh = window.innerHeight / z, pad = 6, gap = 14;
  const frame = tipOpen.layer.querySelector('.tip-frame');
  Object.assign(frame.style, { left: box.x - pad + 'px', top: box.y - pad + 'px', width: box.w + pad * 2 + 'px', height: box.h + pad * 2 + 'px' });
  const b = tipOpen.layer.querySelector('.tip-bubble');
  const bw = b.offsetWidth, bh = b.offsetHeight;
  const clampY = y => Math.max(8, Math.min(y, vh - bh - 8));
  const clampX = x => Math.max(8, Math.min(x, vw - bw - 8));
  let x, y;
  const below = box.y + box.h + gap + bh < vh - 8;
  if (box.h < 60 && below) { x = clampX(box.x + box.w / 2 - bw / 2); y = box.y + box.h + gap; }   // bars, buttons: underneath
  else if (box.x + box.w + gap + bw < vw - 8) { x = box.x + box.w + gap; y = clampY(box.y); }
  else if (box.x - gap - bw > 8) { x = box.x - gap - bw; y = clampY(box.y); }
  else if (box.y + box.h + gap + bh < vh - 8) { x = clampX(box.x); y = box.y + box.h + gap; }
  else { x = clampX(box.x); y = Math.max(8, box.y - gap - bh); }
  b.style.left = x + 'px';
  b.style.top = y + 'px';
}

// "Energy: basic" (Codex → Tips; during play the bubble shows just the title)
const tipTitle = tip => t('tips.title', { title: `<b>${escTip(tip.title)}</b>`, level: t(tip.level === 'basic' ? 'tips.levelBasic' : 'tips.levelAdvanced') });

const escTip = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Settings: "Show all tips again".
function resetTips() {
  state.tipsSeen = {};
  if (state.settings.tips === 'off') state.settings.tips = 'all';
  closeTip(false);
}
