'use strict';

/* Starts the game: main loop, buttons, autosave. Loaded last. */

// Testing tip: type  GAME_SPEED = 10  in the console (F12) to speed everything up.
let GAME_SPEED = 1;

let lastTick = Date.now();

function tick() {
  if (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) { lastTick = Date.now(); return; }   // the simulator (js/sim-lab.js) is using the game state
  const now = Date.now();
  // Cap the step so a sleeping tab doesn't burn a whole run in one jump.
  const dt = Math.min((now - lastTick) / 1000, 1) * GAME_SPEED;
  lastTick = now;
  if (state.mode === 'run' && !dialogueOpen() && !tipPausing()) updateRun(dt);   // dialogues and spotlight tips pause the game
  if (typeof devTick === 'function') devTick();                // js/dev.js (god mode); not in release copies
  updateDialogue();
  render();
  updateTips();   // js/tips.js
}

// Runs fn; if it throws, the game carries on. The first error is also shown in the log, so players
// can report it (the details are in the browser console, F12).
let errorShown = false;
function safely(fn) {
  try { fn(); } catch (err) {
    console.error(err);
    if (errorShown) return;
    errorShown = true;
    try { addLog(t('log.gameError', { msg: String(err && err.message || err).slice(0, 160) }), 'fail', 'warning'); } catch (e) { /* the log itself failed */ }
  }
}

// The game starts once the saves have been read (IndexedDB is read in the background: js/storage.js).
// gameReady: resolves once the game is running (handy for tests).
const gameReady = SaveStore.ready.then(boot);

function boot() {
// Language first, so every bit of text below is built in it (see js/i18n.js).
setLanguage(savedLanguage());

$('#give-up').addEventListener('click', () => endRun(t('end.giveUp')));
$('#start-run').addEventListener('click', requestStart);
$('#auto-toggle').addEventListener('click', toggleAuto);
$('#auto-restart').addEventListener('change', e => setAutoRestart(e.target.checked));
// Any other click on the end-of-run screen cancels a pending auto-start.
$('#end-screen').addEventListener('click', e => {
  if (!e.target.closest('#auto-restart-label') && e.target.id !== 'start-run') cancelAutoRestart();
}, true);
// Space: pause (stop the current action and automation) / resume (js/automation.js).
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && state.mode === 'run' && !e.repeat && !e.target.closest('input, textarea')) {
    e.preventDefault();
    togglePause();
  }
});
for (const tv of document.querySelectorAll('.side-tab')) {
  tv.addEventListener('click', () => { sideTab = tv.dataset.side; uiDirty = true; });
}
for (const tv of document.querySelectorAll('#end-screen .tab')) {
  tv.addEventListener('click', () => { endTab = tv.dataset.tab; uiDirty = true; dialogueEvent('open:' + endTab); });
}
$('#save').addEventListener('click', save);
// Testing helper: toggles the game speed between ×1 and ×10 (not saved).
$('#speed-btn').addEventListener('click', () => {
  GAME_SPEED = GAME_SPEED === 1 ? 10 : 1;
  $('#speed-btn').textContent = '×' + GAME_SPEED;
  $('#speed-btn').classList.toggle('on', GAME_SPEED !== 1);
});
planDropZone($('#actions').closest('.col'), $('#actions'), () => (state.mode === 'run' ? currentScene() : null));   // drops below the last card too
initMenu();
initFilterBars();
initLoadouts();
initLogFilters();
$('#recycle-dupes').addEventListener('click', recycleDuplicates);
initQuestUi();
initDialogue();
if (typeof initDev === 'function') initDev();   // only does anything in dev mode (js/dev.js); not in release copies

state = load();
state.quest = setQuest(state.run && state.mode === 'run' && state.run.quest ? state.run.quest : state.quest);
if (state.run && state.run.quest && state.run.quest !== state.quest) state.run = newRun(state);
applyDisplaySettings();
checkProgress();   // unlocks features and queues dialogues (e.g. the intro on a new game)
// Tell the player if loading went wrong (the save itself is never thrown away; see load()).
if (loadProblem === 'save') { addLog(t('log.loadFailed'), 'fail', 'warning'); toast(t('toast.loadFailed'), t('toast.loadFailedText'), true); }
if (loadProblem === 'run') addLog(t('log.runReset'), 'fail', 'warning');
// Merges your skills already qualify for (older saves, or recipes added in an update).
revealMerges();
// First start after an update: point to the changelog.
if (loadedVersion && versionNewer(GAME_VERSION, loadedVersion)) {
  toast(t('toast.updated', { v: GAME_VERSION }), t('toast.updatedText'));
  save();
}
render();
// Smooth updates: run once per screen frame. Browsers pause animation frames in hidden
// tabs, so a slower timer keeps the game going in the background.
// The next frame is booked first, and errors are caught: one bug must never stop the whole game
// (in 0.1.2 a failed save while a run ended froze everything after it).
function frame() {
  requestAnimationFrame(frame);
  safely(() => {
    tick();
    stepSimJobs();   // fight predictions, a little per frame (js/simulate.js)
  });
}
requestAnimationFrame(frame);
setInterval(() => { if (document.hidden) safely(tick); }, 250);
setInterval(save, 15000);
// Leaving: save in the background when the tab is hidden, and a quick copy when the page closes.
document.addEventListener('visibilitychange', () => { if (document.hidden && !resetting) save(); });
window.addEventListener('beforeunload', () => { if (!resetting) saveNow(); });
}
