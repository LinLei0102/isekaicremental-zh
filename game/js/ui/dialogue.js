'use strict';

/* Dialogue window (visual-novel style). Content: content/dialogues.txt.
   Dialogues wait in a queue and play one at a time over everything else; the game is paused while
   one is open. A dialogue counts as seen once it's finished or skipped. */

const dialogueQueue = [];
let dlg = null;           // the dialogue playing: { id, stack: [{ lines, i }], replay }
let typing = null;        // typewriter state for the current line
const TYPE_SPEED = 60;    // characters per second

const dialogueOpen = () => !!dlg;
const dialogueSeen = id => !!(state.dialoguesSeen || {})[id];

function queueDialogue(id, replay = false) {
  if (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) return;   // simulator runs don't play dialogues
  if (!DIALOGUES[id]) { console.warn(`Unknown dialogue: ${id}`); return; }
  if (!replay && (dialogueSeen(id) || dialogueQueue.some(q => q.id === id) || (dlg && dlg.id === id))) return;
  dialogueQueue.push({ id, replay });
  if (!dlg) nextDialogue();
}

// Something just happened (first death, a tab opened...): queues unseen dialogues waiting for it.
// Events: 'death' (a run ended by dying: health or energy gone), 'open:<tab>' (end-screen tab opened).
function dialogueEvent(name) {
  for (const [id, d] of Object.entries(DIALOGUES)) if (d.trigger && d.trigger.event === name) queueDialogue(id);
}

// Queues every unseen dialogue whose trigger is now true.
function checkDialogueTriggers() {
  for (const [id, d] of Object.entries(DIALOGUES)) {
    const tr = d.trigger;
    if (!tr || dialogueSeen(id)) continue;
    if ((tr.start)
      || (tr.questCleared && questClears(tr.questCleared) > 0)
      || (tr.questsCleared && tr.questsCleared.every(q => questClears(q) > 0))
      || (tr.feature && featureUnlocked(tr.feature))
      || (tr.objective && objectiveDone(tr.objective))) queueDialogue(id);
  }
}

function nextDialogue() {
  const q = dialogueQueue.shift();
  if (!q) { dlg = null; $('#dialogue').classList.add('hidden'); return; }
  dlg = { id: q.id, replay: q.replay, stack: [{ lines: DIALOGUES[q.id].lines, i: 0 }] };
  $('#dialogue').classList.remove('hidden');
  showTipFor(null);
  advanceDialogue();
}

function finishDialogue() {
  if (!dlg) return;
  state.dialoguesSeen = state.dialoguesSeen || {};
  state.dialoguesSeen[dlg.id] = true;
  uiDirty = true;   // features waiting for their dialogue show up now
  nextDialogue();
}

const lineShown = l => (!l.if || (state.flags || {})[l.if]) && (!l.ifNot || !(state.flags || {})[l.ifNot]);

// Moves to the next line that should be shown and displays it.
function advanceDialogue() {
  while (dlg.stack.length) {
    const top = dlg.stack[dlg.stack.length - 1];
    if (top.i >= top.lines.length) { dlg.stack.pop(); continue; }
    const line = top.lines[top.i++];
    if (!lineShown(line)) continue;
    showLine(line);
    return;
  }
  finishDialogue();
}

function showLine(line) {
  const box = $('#dialogue');
  const choices = $('#dlg-choices');
  choices.innerHTML = '';
  if (line.choice) {
    box.classList.add('choosing');
    const shownAt = performance.now();   // ignore clicks that were meant to skip the previous line
    line.choice.filter(lineShown).forEach((c, i) => {
      const b = document.createElement('button');
      b.className = 'dlg-choice';
      b.innerHTML = `<span class="dlg-num">${i + 1}</span>${c.text}`;
      b.addEventListener('click', e => { e.stopPropagation(); if (e.detail && performance.now() - shownAt < 350) return; pickChoice(c); });
      choices.appendChild(b);
    });
    return;
  }
  box.classList.remove('choosing');
  const sp = SPEAKERS[line.who] || { name: line.who || '', color: '' };
  box.classList.toggle('system', sp.style === 'system');
  $('#dlg-name').textContent = sp.name;
  $('#dlg-name').style.color = sp.color || '';
  const portrait = $('#dlg-portrait');
  portrait.style.setProperty('--pc', sp.color || '#888');
  portrait.innerHTML = sp.portrait ? `<img src="${sp.portrait}" alt="">` : `<span>${sp.initial || (sp.name || '?').split(' ').pop().charAt(0)}</span>`;
  portrait.classList.toggle('hidden', !line.who);
  typing = { text: line.text || '', shown: 0, last: performance.now() };
  $('#dlg-text').textContent = '';
  $('#dlg-next').classList.add('hidden');
}

function pickChoice(c) {
  if (c.set) { state.flags = state.flags || {}; state.flags[c.set] = true; }
  if (c.then && c.then.length) dlg.stack.push({ lines: c.then, i: 0 });
  $('#dialogue').classList.remove('choosing');
  advanceDialogue();
}

// Called every frame: the typewriter effect.
function updateDialogue() {
  if (!dlg || !typing) return;
  const now = performance.now();
  const add = Math.floor((now - typing.last) / 1000 * TYPE_SPEED);
  if (add <= 0) return;
  typing.last = now;
  typing.shown = Math.min(typing.text.length, typing.shown + add);
  $('#dlg-text').textContent = typing.text.slice(0, typing.shown);
  if (typing.shown >= typing.text.length) { typing = null; $('#dlg-next').classList.remove('hidden'); }
}

// Click / Space / Enter: finish the line being typed, or go on.
function dialogueClick() {
  if (!dlg || $('#dialogue').classList.contains('choosing')) return;
  if (typing) {
    $('#dlg-text').textContent = typing.text;
    typing = null;
    $('#dlg-next').classList.remove('hidden');
    return;
  }
  advanceDialogue();
}

function initDialogue() {
  $('#dlg-box').addEventListener('click', dialogueClick);
  $('#dlg-skip').addEventListener('click', e => { e.stopPropagation(); finishDialogue(); });
  document.addEventListener('keydown', e => {
    if (!dlg) return;
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); dialogueClick(); }
    const n = parseInt(e.key, 10);
    if (n >= 1 && $('#dialogue').classList.contains('choosing')) {
      const b = $('#dlg-choices').children[n - 1];
      if (b) b.click();
    }
    if (e.code === 'Escape') e.stopImmediatePropagation();
  }, true);
}
