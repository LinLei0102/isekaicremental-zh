'use strict';

/* Game state, saving/loading, log and pop-up notifications. */

// SAVE_KEY and where saves are kept (IndexedDB, else localStorage): js/storage.js

function newGame() {
  const s = {
    mode: 'run',          // 'run' = playing a loop, 'prep' = end-of-run screen
    gameVersion: GAME_VERSION,   // version that last saved this game (CHANGELOG.md)
    runNumber: 1,         // all runs ever (run history ids)
    playRun: 1,           // runs of the current playthrough: same quest + challenges in a row (shown in the header and log)
    skills: [],           // owned skill instances: { uid, id, from? }  (from = merge ingredients)
    equipped: [],         // uids of equipped skills
    slots: START_SLOTS,
    nextUid: 1,
    discovered: {},       // skill ids the player has ever owned (reveals merge results)
    dropCounts: {},       // skill id -> all-time number of drops (lowers future drop chance)
    mergesKnown: {},      // result id -> true once revealed (every ingredient found: js/workshop.js revealMerges)
    mergesNew: {},        // revealed merges not hovered in "Craft or merge" yet (they glow, the Workshop tab says NEW)
    fixes: { gearFirst: true, restsKnown: true, tipsIntro: true, doneSplits: true },
    tipsSeen: {},         // tutorial tips already shown (js/tips.js)   // one-time changes to older saves that already ran (see load)
    bestMilestones: {},   // quest id -> { milestone id -> fastest run time (s) } (js/travel.js)
    routesKnown: {},      // explored routes (travel action id -> true)
    questRuns: {},        // quest id -> runs started (Completion page)
    itemsFound: {},       // item id -> true once ever found
    splitsAreCumulative: true,
    seenScenes: { [ALL_SCENES[0].id]: true },   // scenes the player has reached at least once
    plans: {},            // scene id -> automation plan [{ id, repeat }] (see automation.js)
    tactics: { default: [], fights: {} },   // ability tactics (see abilities.js)
    foes: {},             // fight id -> all-time record: wins, losses, damage taken... (see report.js)
    history: [],          // past runs, newest first (see report.js)
    loadouts: [],         // saved skill setups: [{ name, ids: [skill ids] }]
    quest: QUEST_ORDER[0],   // quest being played / picked for the next run (see quests.js)
    questClears: {},      // quest id -> times cleared
    questBest: {},        // quest id -> fastest clear (s)
    currency: 0,          // meta currency (CURRENCY in content/quests.txt)
    currencyEarned: 0,
    perks: {},            // blessing id -> level
    toastsSeen: {},       // pop-ups already shown once (see toastOnce)
    challengeSel: {},     // quest id -> { modifier id: level } picked for its next run
    challengeClears: {},  // quest id -> { modifier id: highest level cleared }
    setClears: {},        // quest id -> { challenge preset id: true }
    features: {},         // unlocked features (data/progression.js): id -> true
    objectivesDone: {},   // completed side objectives: id -> true
    actionsDone: {},      // actions completed in any run (shown greyed out before they unlock)
    actionsStarted: {},   // actions started in any run ('appears after: start X')
    actionsFailed: {},    // actions failed / fights lost in any run ('appears after: fail X')
    knowledge: {},        // loop knowledge learned: id -> true (the Memories sheet)
    persistentProgress: {}, // persistent action id -> seconds of progress kept between loops
    permanentDone: {},    // persistent actions finished for good: id -> true
    itemPrefs: {},        // slot -> item id picked among same-tier items (sidegrades)
    training: {},         // training action id -> { total completions, steps earned } (js/training.js)
    lastSetup: { quest: QUEST_ORDER[0], mods: {} },   // { quest, mods } of the last run started (start confirmation, 'visit' training); the first run is the first quest
    dialoguesSeen: {},    // dialogues already played: id -> true
    flags: {},            // remembered dialogue choices: flag -> true
    settings: { confirmStart: true, auto: true, autoRestart: false, toasts: true, glow: true, logCats: { system: true, drops: true, lore: true, warning: true } },
    lastRun: null,        // summary shown on the end-of-run screen
    log: [],
    run: null,
  };
  s.run = newRun(s);
  s.log.unshift({ text: t('log.runBegins', { n: 1 }), cls: 'scene' });
  return s;
}

function newRun(s) {
  const modifiers = selectedModifiers(s.quest, s);   // challenges picked for this quest
  const items = startingItems(s);                  // from blessings
  const build = computeBuild(s, items, modifiers);   // skills are locked in for the whole run
  return {
    quest: s.quest,
    modifiers,
    presets: s === state && typeof questSets === 'function' ? questSets(s.quest).filter(sid => setShown(s.quest, sid, modifiers)) : [],   // picked presets (lit up)
    sceneIndex: 0,        // index in SCENES of the scene you're in
    autoKnown: { ...(s.actionsDone || {}) },   // completed before this loop: only these can be automated (js/automation.js autoAllowed)
    scenesCleared: 0,
    visited: { [SCENES[0].id]: true },   // scenes entered this loop
    scenesDone: {},       // scenes whose completeAny already succeeded this loop
    actsDone: {},         // acts finished this loop (for milestones)
    routesKnown: {},      // explored routes with scope 'loop'
    done: { ...(s.permanentDone || {}) },          // action id -> true (finished-for-good actions start done)
    progress: { ...(s.persistentProgress || {}) }, // action id -> seconds of progress (some kept from earlier loops)
    active: null,         // action id currently being worked on
    energy: build.maxEnergy,
    health: build.combat.maxHealth,
    mana: build.combat.maxMana,
    combat: {},           // action id -> { enemyHp, playerCharge, enemyCharge }
    items,                // item ids carried this run (lost when it ends)
    build,
    time: 0,              // seconds spent working on actions
    statTime: {},         // stat -> seconds, split by each action's stat weights
    gained: [],           // skill ids dropped this run
    splits: [],           // milestones reached: { id, time (run time), diff, record } (js/travel.js)
    repeats: {},          // repeatable action id -> successes this run
    fails: {},            // action id -> failures this run (for actions with failBonus)
    rested: false,        // rested at least once (objectives like "never rest")
    loopGains: {},        // training actions whose loop bonus you got this run
    trainingCount: {},    // training action id -> completions this run
    objectivesDone: [],   // side objectives completed this run
    autoPicked: false,    // was the current action chosen by the plan (vs. clicked by hand)
  };
}

let state;                // loaded in main.js once every file is ready
let uiDirty = true;       // rebuild the screen layout on next render
let logDirty = true;
let resetting = false;
let loadProblem = null;    // 'run' or 'save' if loading went wrong (see load); shown once
let endTab = 'equip';     // which tab of the end-of-run screen is open
let questModal = false;   // quest completion window open

/* Saves go to IndexedDB (js/storage.js), which practically never fills up. Where it isn't
   available they go to localStorage, which holds about 5 MB per site, shared by every browser
   game on itch.io: if that's full we try a slimmer save (no log, fewer past runs), and if even
   that doesn't fit, keep playing and warn once (saveFull). */
let saveFull = false;

function save() {
  if (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) return;   // simulator runs never touch the save
  state.gameVersion = GAME_VERSION;
  state.savedAt = Date.now();   // the newer copy wins if there are two (js/storage.js)
  const el = $('#save-status');
  const slim = () => JSON.stringify({ ...state, log: [], history: (state.history || []).slice(0, 5) });
  SaveStore.set(SAVE_KEY, JSON.stringify(state), slim).then(ok => {
    if (!ok) { saveFailed(el); return; }
    if (saveFull) { saveFull = false; el.classList.remove('save-bad'); el.removeAttribute('title'); }
    el.textContent = t('hdr.saved');
    setTimeout(() => { if (!saveFull) el.textContent = ''; }, 1500);
  });
}

// Closing the page: also a quick copy that's written right away (js/storage.js).
function saveNow() {
  if (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) return;
  state.gameVersion = GAME_VERSION;
  state.savedAt = Date.now();
  const json = JSON.stringify(state);
  SaveStore.set(SAVE_KEY, json);
  SaveStore.setNow(SAVE_KEY, json);
}

function saveFailed(el) {
  el.textContent = t('hdr.notSaved');
  el.classList.add('save-bad');
  el.title = t('save.fullHelp');
  if (saveFull) return;
  saveFull = true;   // warn once (until a save works again)
  console.error('Saving failed: browser storage is full.');
  addLog(t('save.fullLog'), 'fail');
  // A warning that stays until closed, even with pop-ups turned off.
  const box = document.getElementById('toasts');
  if (!box) return;
  const w = document.createElement('div');
  w.className = 'toast save-full';
  w.innerHTML = `<div class="toast-title" style="color:var(--danger)">[${t('save.fullTitle')}]</div><div>${t('save.fullHelp')}</div><span class="toast-close" title="${t('toast.close')}">×</span>`;
  w.querySelector('.toast-close').addEventListener('click', () => w.remove());
  box.appendChild(w);
}

// Older saves may use ids that were renamed since (data/renames.js): every string that's exactly an
// old id, and every object key that is one, becomes the new id. Safe because those old ids were
// never used for anything else (actions, scenes, quests... all have their own ids).
function renameIds(v) {
  if (typeof ID_RENAMES === 'undefined') return v;
  // Follows chains (a -> b, later b -> c) so a very old save still ends up on today's id.
  const map = id => { for (let i = 0; i < 20 && Object.prototype.hasOwnProperty.call(ID_RENAMES, id); i++) id = ID_RENAMES[id]; return id; };
  if (typeof v === 'string') return v.includes(':') ? v.split(':').map(map).join(':') : map(v);   // also "item:pitchfork" style keys
  if (Array.isArray(v)) return v.map(renameIds);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[renameIds(k)] = renameIds(x);
    return out;
  }
  return v;
}

// Version that made the loaded save (null for a new game or a save from before versions existed).
let loadedVersion = null;

// True if version a ("1.2.0") is newer than b.
function versionNewer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let k = 0; k < 3; k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) > (y[k] || 0);
  return false;
}

function load(raw = SaveStore.get(SAVE_KEY)) {
  if (!raw) return newGame();
  try {
    const data = renameIds(JSON.parse(raw));   // ids renamed since this save was made (data/renames.js)
    loadedVersion = data.gameVersion || null;
    if (data.playRun == null) data.playRun = 1;
    // Older saves have no drop counts: count the skills they already own.
    if (!data.dropCounts) {
      data.dropCounts = {};
      for (const k of data.skills || []) data.dropCounts[k.id] = (data.dropCounts[k.id] || 0) + 1;
    }
    // Older saves: merges already made by hand count as known.
    if (!data.mergesKnown) {
      data.mergesKnown = {};
      for (const k of data.skills || []) if (k.from) data.mergesKnown[k.id] = true;
    }
    // One-time content moves for older saves (data.fixes remembers which ones ran).
    data.fixes = data.fixes || {};
    if (!data.fixes.gearFirst) {
      // 0.1.1: the sewer gear actions moved to the top of the maintenance gate. A saved plan keeps
      // its own order, so move them up there too, unless the player put either of them in their plan.
      const plan = (data.plans || {}).maintenance_gate;
      if (plan) {
        const top = ['look_for_weapon', 'collect_gear'].map(id => plan.find(e => e.id === id)).filter(Boolean);
        if (top.every(e => !e.repeat)) data.plans.maintenance_gate = [...top, ...plan.filter(e => !top.includes(e))];
      }
      data.fixes.gearFirst = true;
    }
    if (!data.fixes.tipsIntro) {
      // 0.1.2: tutorial tips arrived. Saves that already played skip the basic ones.
      data.settings = data.settings || {};
      if ((data.runNumber || 1) > 1 && !data.settings.tips) data.settings.tips = 'advanced';
      data.fixes.tipsIntro = true;
    }
    // Records: scenes used to be timed when you entered them (only scenes marked split), and acts
    // when they ended. Now every scene is timed when you complete it: entering a scene is
    // completing the one before it, and an act's end is completing its last scene.
    if (!data.fixes.doneSplits) {
      const moveIds = quest => {
        const scenes = ((QUESTS[quest] || {}).acts || []).flatMap(a => (ACTS[a] ? ACTS[a].scenes : []));
        const next = (sc, i) => (sc.next ? scenes.find(x => x.id === sc.next) : scenes[i + 1]);
        // The scene you leave to enter ref: one whose ending leads there, or one with a branch choice to it.
        const from = ref => scenes.find((sc, k) => ((sc.completeAny || []).length && (next(sc, k) || {}).id === ref)
          || sc.actions.some(a => a.goto === ref && !a.travel));
        return id => {
          const [kind, ref] = String(id).split(':');
          if (kind === 'scene') { const sc = from(ref); return sc ? 'done:' + sc.id : null; }
          if (kind === 'act') { const last = scenes.filter(sc => sc.act === ref).pop(); return last ? 'done:' + last.id : null; }
          return id;
        };
      };
      for (const [quest, bests] of Object.entries(data.bestMilestones || {})) {
        const move = moveIds(quest), out = {};
        for (const [id, time] of Object.entries(bests)) { const to = move(id); if (to && (out[to] == null || time < out[to])) out[to] = time; }
        data.bestMilestones[quest] = out;
      }
      if (data.run && data.run.splits) {
        const move = moveIds(data.quest), seen = new Set();
        data.run.splits = data.run.splits.map(s => ({ ...s, id: move(s.id) })).filter(s => s.id && !seen.has(s.id) && seen.add(s.id));
      }
      data.fixes.doneSplits = true;
    }
    if (!data.fixes.restsKnown) {
      // 0.1.1: automation only uses rest spots you've rested at (per scene). Older saves never
      // recorded that, so count the rest spots of every scene they've been to.
      data.actionsDone = data.actionsDone || {};
      for (const sc of ALL_SCENES) if (data.seenScenes && data.seenScenes[sc.id] && sc.rest) data.actionsDone[sc.id + ':rest'] = true;
      if (data.run && data.run.autoKnown) Object.assign(data.run.autoKnown, data.actionsDone);
      data.fixes.restsKnown = true;
    }
    // Older saves' runs have no combat stats or health.
    if (data.run && !(data.run.build && data.run.build.combat)) {
      data.run.health = null;
      data.run.combat = {};
    }
    // Content that no longer exists (renamed or removed skills/items) is dropped instead of crashing.
    data.skills = (data.skills || []).filter(k => SKILLS[k.id]);
    data.equipped = (data.equipped || []).filter(uid => data.skills.some(k => k.uid === uid && !(SKILLS[k.id] || {}).resource));   // motes can't be equipped any more
    if (data.run) data.run.items = (data.run.items || []).filter(id => ITEMS[id]);
    if (data.lastRun) data.lastRun.gained = (data.lastRun.gained || []).filter(id => SKILLS[id]);
    if (!QUESTS[data.quest]) data.quest = QUEST_ORDER[0];
    for (const id of Object.keys(data.perks || {})) if (!PERKS[id]) delete data.perks[id];   // blessings that no longer exist
    // Skill slots follow START_SLOTS and the blessings owned, so changing START_SLOTS reaches old saves.
    data.slots = START_SLOTS + Object.entries(data.perks || {}).reduce((n, [id, lv]) => n + (PERKS[id].slots || 0) * lv, 0);
    if (Array.isArray(data.equipped)) data.equipped = data.equipped.slice(0, data.slots);
    // Rebuild the run's stats from its skills and items, so formula changes apply to old saves.
    // If that fails (e.g. a bug), only the run in progress is dropped, never the whole save.
    if (data.run) {
      try {
        data.run.build = computeBuild(data, data.run.items || [], data.run.modifiers || {});
        if (data.run.health == null || data.run.health > data.run.build.combat.maxHealth) data.run.health = data.run.build.combat.maxHealth;
        if (data.run.energy > data.run.build.maxEnergy) data.run.energy = data.run.build.maxEnergy;
        if (data.run.mana == null || data.run.mana > data.run.build.combat.maxMana) data.run.mana = data.run.build.combat.maxMana;
      } catch (err) {
        console.error('Could not restore the run in progress; starting a new run instead.', err);
        delete data.run;
        data.mode = 'prep';
        loadProblem = 'run';
      }
    }
    // Repeatables used to start skipped in plans; they now start at ×1.
    if (data.plans && !data.plansV2) {
      for (const sc of SCENES) for (const e of data.plans[sc.id] || []) {
        const a = sc.actions.find(x => x.id === e.id);
        if (a && a.repeatable && e.repeat === 0) e.repeat = 1;
      }
    }
    data.plansV2 = true;
    // Plans now start fully skipped so the player sets them up; reset plans from earlier versions.
    if (!data.plansV3) data.plans = {};
    data.plansV3 = true;
    // Older saves: every scene up to the furthest one reached counts as seen.
    if (!data.seenScenes) {
      data.seenScenes = {};
      const furthest = Math.max(data.bestScene || 0, data.run ? data.run.sceneIndex || 0 : 0);
      SCENES.forEach((sc, i) => { if (i <= furthest || (data.bestSplits || {})[sc.id] != null) data.seenScenes[sc.id] = true; });
    }
    // Splits used to be per-scene durations; they're now whole-run times, so old bests are dropped.
    if (!data.splitsAreCumulative) {
      data.bestSplits = {};
      data.splitsAreCumulative = true;
      if (data.run) data.run.splits = [];
    }
    // Older saves: the old single best time belongs to the first quest. Its clear count starts
    // at 0, so the next clear still pays the first-clear reward.
    if (data.bestTotal != null && !data.questBest) data.questBest = { [QUEST_ORDER[0]]: data.bestTotal };
    delete data.bestTotal;
    // Older saves: enemy records start from the old kill counts.
    if (!data.foes) {
      data.foes = {};
      for (const [id, n] of Object.entries(data.kills || {})) data.foes[id] = { wins: n, losses: 0, fastest: null, taken: {}, killedBy: {} };
    }
    delete data.kills;
    delete data.bestScene;
    // 'escaped' was renamed 'cleared' in run summaries.
    for (const r of [data.lastRun, ...(data.history || [])]) if (r && r.escaped != null) { r.cleared = r.escaped; delete r.escaped; }
    // Records became milestones (acts, quest clear, optional splits); old per-scene bests are dropped.
    delete data.bestSplits;
    delete data.splitsAreCumulative;
    if (data.run) {
      data.run.splits = (data.run.splits || []).filter(s => String(s.id).includes(':'));
      if (!data.run.visited) {
        setQuest(data.run.quest || data.quest);
        const here = SCENES[data.run.sceneIndex || 0] || SCENES[0];
        data.run.visited = { [here.id]: true };
        data.run.scenesDone = {};
        SCENES.slice(0, data.run.sceneIndex || 0).forEach(sc => { data.run.visited[sc.id] = true; data.run.scenesDone[sc.id] = true; });
        data.run.actsDone = {};
        data.run.routesKnown = {};
        setQuest(data.quest);
      }
    }
    // Completion tracking came later: rebuild what we can from older saves.
    if (!data.questRuns) {
      data.questRuns = {};
      for (const r of data.history || []) if (r.quest) data.questRuns[r.quest] = (data.questRuns[r.quest] || 0) + 1;
      for (const q of Object.keys(data.questClears || {})) data.questRuns[q] = data.questRuns[q] || 1;
      const q0 = (data.run && data.run.quest) || data.quest || QUEST_ORDER[0];
      data.questRuns[q0] = data.questRuns[q0] || 1;
    }
    if (!data.itemsFound) {
      data.itemsFound = {};
      for (const k of Object.keys(data.toastsSeen || {})) if (k.startsWith('item:') && ITEMS[k.slice(5)]) data.itemsFound[k.slice(5)] = true;
    }
    delete data.dropsFrom;   // briefly tracked per source; skills now count as collected everywhere
    // Older saves' runs don't track time.
    if (data.run) data.run = Object.assign({ time: 0, statTime: {}, gained: [], items: [], splits: [], repeats: {}, scenesCleared: data.run.sceneIndex || 0 }, data.run);
    const s = Object.assign(newGame(), data);
    if (!s.run) s.run = newRun(s);
    return s;
  } catch (err) {
    // Never silently throw progress away: keep the unreadable save under another key.
    SaveStore.set(SAVE_KEY + '-backup-' + Date.now(), raw);
    loadProblem = 'save';
    console.error('Save was corrupted, starting fresh.', err);
    return newGame();
  }
}

// Pop-up system notification in the top-right corner.
// Pop-ups are only for firsts: a skill or item you've never had, an act you've never finished...
// toastOnce shows one only the first time its key is seen (remembered in the save).
const TOAST_TIME = 6;   // seconds on screen

function toastOnce(key, title, html, danger = false) {
  state.toastsSeen = state.toastsSeen || {};
  if (state.toastsSeen[key]) return;
  state.toastsSeen[key] = true;
  toast(title, html, danger);
}

function toast(title, html, danger = false) {
  if (typeof SIM_ACTIVE !== 'undefined' && SIM_ACTIVE) return;
  if (typeof SIM_BUSY !== 'undefined' && SIM_BUSY) return;
  const box = document.getElementById('toasts');
  if (!box || (state && state.settings && state.settings.toasts === false)) return;
  const el = document.createElement('div');
  el.className = 'toast';
  if (danger) el.style.borderColor = 'var(--danger-line)';
  el.innerHTML = `<div class="toast-title"${danger ? ' style="color:var(--danger)"' : ''}>[${title}]</div><div>${html}</div><span class="toast-close" title="${t('toast.close')}">×</span>`;
  el.querySelector('.toast-close').addEventListener('click', () => el.remove());
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => el.classList.add('out'), TOAST_TIME * 1000);
  setTimeout(() => el.remove(), TOAST_TIME * 1000 + 500);
}

// Log categories, used by the log filters. If not given, it's worked out from the style class.
// Log categories (names come from the language file: logCat.<id>).
const LOG_CATS = Object.fromEntries(['system', 'combat', 'drops', 'lore', 'warning'].map(k => [k, k]));
const logCatName = k => t('logCat.' + k);
const catFromCls = cls => (cls === 'fail' ? 'warning' : cls === 'skill-log' ? 'drops' : cls === 'scene' ? 'system' : 'lore');

function addLog(text, cls = '', cat = catFromCls(cls)) {
  if (typeof SIM_ACTIVE !== 'undefined' && SIM_ACTIVE) return;   // fight predictions don't log
  // The exact same message twice in a row becomes one line with a counter ("×3").
  const last = state.log[0];
  if (last && last.text === text && last.cls === cls) {
    last.count = (last.count || 1) + 1;
  } else {
    state.log.unshift({ text, cls, cat });
    state.log.length = Math.min(state.log.length, 200);   // basic attacks are logged too
  }
  logDirty = true;
}
