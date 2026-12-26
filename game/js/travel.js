'use strict';

/* Moving between scenes: branching routes, backtracking and milestones.

   ---------- How scenes connect ----------
   1. In order (as before): when a scene's completeAny succeeds you go to the scene's `next`
      (a scene id), or else the next scene in the quest's list. Past the last scene: quest cleared.
   2. goto: any action with goto: 'scene_id' takes you there when it succeeds (a branch choice).
   3. exits: a scene's exits list becomes travel actions (see linkScenes below). They cost time
      and energy like any action, never fail and can be used again and again.
   4. clearsQuest: true on an action clears the quest when it succeeds, wherever it is.
   Everything done in a scene stays done for the rest of the loop, so you can come back.

   ---------- Exit fields (scene.exits: [ ... ]) ----------
     to             scene id it leads to
     time           seconds (default: scene.travelTime, then the act's travelTime, then TRAVEL_TIME)
     back           seconds for the automatic way back (default: the destination's travel time)
     oneWay         true = no way back is added
     name, backName card names (default "Go to <scene>" / "Back to <scene>")
     desc, backDesc card descriptions
     explore        { time, name, scope }  the first trip is slower ("Explore …"); afterwards the
                    route is known. scope: 'forever' (default) or 'loop' (relearned every loop)
     split          true = a Records milestone the first time you take it in a run
     stats, tags, drain, hpDrain, requires, requiresItem, requiresKnowledge, requiresCount, requiresItemCount,
     objective, learns, rewards, items   work as on any action (stats default TRAVEL_STATS;
                    the 'travel' tag is always added so skills can speed up travel)
   If the destination already has its own exit back, no automatic one is added.
   Travel can't be started in the middle of a fight. */

const sceneById = id => ALL_SCENES.find(sc => sc.id === id);
const travelId = (from, to) => `go_${from}__${to}`;

// Travel time for moves out of a scene: scene → act → global default.
function sceneTravelTime(sc) {
  if (sc.travelTime != null) return sc.travelTime;
  const act = ACTS[sc.act];
  return act && act.travelTime != null ? act.travelTime : TRAVEL_TIME;
}

const routeKnown = a => !!((state.routesKnown || {})[a.id] || (state.run && (state.run.routesKnown || {})[a.id]));
const exploring = a => !!(a.explore && !routeKnown(a));

// One travel action from an exit. Names and duration are worked out when read (language, known routes).
function makeTravel(from, exit, isBack) {
  const dest = sceneById(exit.to);
  const passthrough = ['requires', 'requiresItem', 'requiresKnowledge', 'requiresCount', 'requiresItemCount', 'objective', 'learns',
    'rewards', 'items', 'drain', 'hpDrain', 'manaDrain', 'split', 'success', 'failBonus'];
  const a = {
    id: travelId(from.id, exit.to), travel: true, generated: true, goto: exit.to, back: isBack, oneWay: !!exit.oneWay,
    stats: exit.stats || TRAVEL_STATS,
    tags: ['travel', ...(exit.tags || []).filter(x => x !== 'travel')],
    explore: exit.explore || null,
    exit,
    get name() {
      if (exploring(this)) return this.explore.name || t('travel.explore', { scene: sceneLabel(dest) });
      return exit.name || t(isBack ? 'travel.back' : 'travel.go', { scene: sceneLabel(dest) });
    },
    get desc() { return exit.desc || ''; },
    get duration() {
      if (exploring(this)) return this.explore.time;
      return exit.time != null ? exit.time : sceneTravelTime(from);
    },
  };
  for (const k of passthrough) if (exit[k] != null) a[k] = exit[k];
  return a;
}

// Unvisited scenes show as ??? until you've been there once.
const sceneLabel = sc => (sc && state && state.seenScenes && state.seenScenes[sc.id] ? sc.name : '???');

// Turns every scene's exits into travel actions (and the automatic ways back). Run once at load.
function linkScenes() {
  const adds = [];   // [scene, exit, isBack]
  for (const sc of ALL_SCENES) {
    for (const ex of sc.exits || []) {
      const dest = sceneById(ex.to);
      if (!dest) { console.warn(`Scene "${sc.id}" has an exit to unknown scene "${ex.to}".`); continue; }
      adds.push([sc, ex, false]);
      const hasOwnBack = (dest.exits || []).some(e => e.to === sc.id);
      if (!ex.oneWay && !hasOwnBack) {
        adds.push([dest, { to: sc.id, time: ex.back, name: ex.backName, desc: ex.backDesc, stats: ex.stats, tags: ex.tags }, true]);
      }
    }
  }
  for (const [sc, ex, isBack] of adds) {
    if (sc.actions.some(a => a.id === travelId(sc.id, ex.to))) continue;
    sc.actions.push(makeTravel(sc, ex, isBack));
  }
  for (const sc of ALL_SCENES) for (const a of sc.actions) {
    if (a.goto && !a.travel && !sceneById(a.goto)) console.warn(`Action "${a.id}" goes to unknown scene "${a.goto}".`);
  }
}
linkScenes();

/* ---------- Where scenes lead ---------- */

// The scene you go to when this one's completeAny succeeds (null = the quest is cleared).
function nextSceneOf(sc) {
  if (sc.next) return SCENES.find(x => x.id === sc.next) || null;
  return SCENES[SCENES.indexOf(sc) + 1] || null;
}

// Would finishing this action clear the quest?
function completesQuest(a) {
  if (a.clearsQuest) return true;
  if (a.goto) return false;
  const sc = currentScene();
  return (sc.completeAny || []).includes(a.id) && !state.run.scenesDone[sc.id] && !nextSceneOf(sc);
}

// Go to a scene (keeps everything done so far this loop).
function moveTo(id) {
  const run = state.run;
  const idx = SCENES.findIndex(sc => sc.id === id);
  if (idx < 0) { console.warn(`Can't go to scene "${id}": it isn't part of this quest.`); return; }
  const from = currentScene();
  const to = SCENES[idx];
  const firstVisit = !run.visited[id];
  run.sceneIndex = idx;
  run.visited[id] = true;
  if ((from.aura && from.aura.bonus) || (to.aura && to.aura.bonus)) refreshRunBuild();   // the scene's aura (js/deadline.js)
  state.seenScenes[id] = true;
  run.active = null;
  uiDirty = true;

  const acts = currentQuest().acts;
  if (to.act !== from.act && acts.indexOf(to.act) > acts.indexOf(from.act) && !run.actsDone[from.act]) {
    run.actsDone[from.act] = true;
    addLog(t('log.actComplete', { done: actLabel(from.act), next: actLabel(to.act), name: ACTS[to.act].name }), 'skill-log', 'system');
    toastOnce('act:' + from.act, t('toast.actComplete', { act: actLabel(from.act) }), `<span class="name">${t('act.titled', { act: actLabel(to.act), name: ACTS[to.act].name })}</span>`);
  }
  addLog(t(firstVisit ? 'log.newScene' : 'log.backTo', { scene: to.name }), 'scene');
}

// A travel action finished: learn the route, then move.
function finishTravel(a) {
  const run = state.run;
  if (a.explore && !routeKnown(a)) {
    if (a.explore.scope === 'loop') run.routesKnown[a.id] = true;
    else (state.routesKnown = state.routesKnown || {})[a.id] = true;
  }
  if (a.split) reachMilestone('action:' + a.id);
  moveTo(a.goto);
}

/* ---------- Milestones (Records) ----------
   Ids: 'done:<scene id>' (every scene: the time you completed it, by its ending or by a branch
   choice with goes to:), 'action:<id>' (an action or
   exit with split: true, done). The quest clear is the Total row.
   Bests are per quest, since the same act can sit in several quests.
   (Before 0.1.3: 'scene:<id>' = entered a scene marked split, 'act:<id>' = act finished. Old
   bests were moved over in load(), js/state.js.) */

function milestoneBests(quest = state.quest) {
  state.bestMilestones = state.bestMilestones || {};
  return state.bestMilestones[quest] || (state.bestMilestones[quest] = {});
}

function reachMilestone(id) {
  const run = state.run;
  if (run.splits.some(s => s.id === id)) return;
  const bests = milestoneBests();
  const time = run.time;
  const prev = bests[id];
  const record = !run.dev && (prev == null || time < prev);   // dev-panel runs don't set records
  run.splits.push({ id, time, diff: prev == null ? null : time - prev, record });
  if (record) bests[id] = time;
  if (record && prev != null) addLog(t('log.sceneRecord', { scene: milestoneName(id), time: fmtClock(time), diff: fmtDiff(time - prev) }), 'skill-log', 'system');
}

function milestoneName(id) {
  const [kind, ref] = id.includes(':') ? id.split(':') : ['scene', id];
  if (kind === 'act') return ACTS[ref] ? t('rec.actEnd', { act: actLabel(ref), name: ACTS[ref].name }) : ref;   // old history
  if (kind === 'action') { const a = actionById(ref); return a ? a.name : ref; }
  const sc = sceneById(ref);
  return sc ? sc.name : ref;
}

// Milestones of the current quest in scene order, per act: each scene's split actions, then the
// scene itself (completed).
function questMilestones() {
  const acts = currentQuest().acts.filter(id => ACTS[id]);
  return acts.map(act => {
    const list = [];
    for (const sc of ACTS[act].scenes) {
      if (sc.returns) continue;   // a deadline's penalty scene: not part of the route (js/deadline.js)
      for (const a of sc.actions) if (a.split) list.push({ id: 'action:' + a.id, scene: sc });
      list.push({ id: 'done:' + sc.id, scene: sc, isScene: true });
    }
    return { act, list };
  });
}

/* ---------- Automation ----------
   Travel is taken only when it lies on the quickest route (by travel time) to the nearest
   scene with planned, unfinished work. Every move gets strictly closer, so automation can't
   walk back and forth between two scenes, and it never leaves a scene while planned work is
   left there. Among exits on an equally quick route, the one higher in the plan wins.
   So "Back to the hall" at the bottom of a room's plan runs once the room is done. */

// Planned, unlocked, unfinished actions that aren't travel or Rest.
function sceneHasDirectWork(sc) {
  const run = state.run;
  return getPlan(sc).some(e => {
    const a = actionsOf(sc).find(x => x.id === e.id);
    return a && !a.travel && a.type !== 'rest' && planWants(a, e, run);
  });
}

// Planned exits that can be taken right now: [{ a, to, w }]
function sceneTravel(sc) {
  const run = state.run;
  const out = [];
  for (const e of getPlan(sc)) {
    const a = actionsOf(sc).find(x => x.id === e.id);
    if (!a || !a.travel || !planWants(a, e, run)) continue;
    if (SCENES.some(x => x.id === a.goto)) out.push({ a, to: a.goto, w: a.duration + 0.001 });   // + a hair per hop: no zero-cost cycles
  }
  return out;
}

// Travel time from every scene to the nearest one with direct work (Infinity = none reachable).
function workDistances() {
  const dist = {}, rev = {};
  for (const sc of SCENES) { dist[sc.id] = sceneHasDirectWork(sc) ? 0 : Infinity; rev[sc.id] = []; }
  for (const sc of SCENES) for (const ed of sceneTravel(sc)) rev[ed.to].push({ from: sc.id, w: ed.w });
  const done = new Set();
  for (;;) {
    let best = null;
    for (const id of Object.keys(dist)) if (!done.has(id) && dist[id] < Infinity && (best === null || dist[id] < dist[best])) best = id;
    if (best === null) break;
    done.add(best);
    for (const { from, w } of rev[best]) if (dist[best] + w < dist[from]) dist[from] = dist[best] + w;
  }
  return dist;
}

// cache: an object kept for one automation decision, so distances are worked out once.
function travelWorthIt(a, cache = {}) {
  const dist = cache.dist || (cache.dist = workDistances());
  const here = dist[currentScene().id];
  if (!(here > 0) || here === Infinity || dist[a.goto] === undefined) return false;
  return dist[a.goto] + a.duration + 0.001 <= here + 1e-9;
}

/* ---------- Display ---------- */

// "→ Room A" / "← Hall" marker on travel cards (and actions with goto).
function travelTagHtml(a) {
  const dest = sceneById(a.goto);
  if (!dest) return '';
  const arrow = a.back ? '←' : '→';
  return `<span class="travel-tag">${arrow} ${sceneLabel(dest)}</span>`;
}

// Hover for the act/scene counter in the quest window title.
function actMapTip() {
  const run = state.run;
  const sc = currentScene();
  const rows = actScenes(sc.act).map(x => {
    const cls = x === sc ? 'map-here' : run.visited[x.id] ? 'map-visited' : state.seenScenes[x.id] ? 'map-seen' : 'map-unseen';
    const mark = x === sc ? '▸' : run.visited[x.id] ? '✓' : '·';
    return `<div class="${cls}">${mark} ${sceneLabel(x)}</div>`;
  }).join('');
  return `<div class="item-head"><span class="name">${t('act.titled', { act: actLabel(sc.act), name: ACTS[sc.act].name })}</span></div>`
    + rows + `<div class="muted tip-line">${t('map.legend')}</div>`;
}
