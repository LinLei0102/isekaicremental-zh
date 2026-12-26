'use strict';

/* Speedrun timer and [Records] window. */

/* ---------- Speedrun window ---------- */

let splitRefs = null;

function buildSplits() {
  const run = state.run;
  const table = $('#splits');
  const best = (state.questBest || {})[state.quest];
  $('#pb-meta').textContent = best != null ? t('rec.pb', { time: fmtClock(best) }) : '';

  let html = `<tr><th>${t('rec.milestone')}</th><th>${t('rec.time')}</th><th>${t('rec.best')}</th><th>${t('rec.diff')}</th></tr>`;
  // Milestones (js/travel.js): every scene (the time you completed it), plus optional splits on
  // actions. Acts you haven't reached are hidden; scenes you've never seen show as "???". An
  // optional split shows once you've reached it in this run, or while its act is still going and
  // you have a best for it (splits on a route you didn't take disappear when the act ends).
  const bests = milestoneBests();
  const actSeen = n => actScenes(n).some(sc => state.seenScenes[sc.id]);
  const inRun = state.mode === 'run';
  const here = currentScene();
  for (const { act, list } of questMilestones()) {
    if (!actSeen(act)) continue;
    html += `<tr class="act"><td colspan="4">${t('rec.act', { act: actLabel(act), name: ACTS[act].name })}</td></tr>`;
    for (const m of list) {
      const split = run.splits.find(x => x.id === m.id);
      const best = bests[m.id];
      if (!split && !m.isScene && (best == null || run.actsDone[act])) continue;
      const isCurrent = !split && m.isScene && inRun && m.scene.id === here.id;   // the scene you're in
      let time = '—', diff = '', cls = 'future';
      if (split) {
        cls = 'done';
        time = fmtClock(split.time);
        diff = split.diff == null ? `<span class="new">${t('rec.new')}</span>` : `<span class="${split.diff < 0 ? 'ahead' : 'behind'}">${fmtDiff(split.diff)}</span>`;
        if (split.record && split.diff != null) diff += ' <span class="new">★</span>';
      } else if (isCurrent) {
        cls = 'current';
      }
      // Best shown is the best before this run reached it, so the diff makes sense.
      const shownBest = split && split.diff != null ? split.time - split.diff : (split ? null : best);
      const label = m.scene && state.seenScenes[m.scene.id] ? milestoneName(m.id) : '???';
      html += `<tr class="${cls}${m.isScene ? '' : ' split'}" data-ms="${m.id}"><td>${label}</td><td class="t">${time}</td>
        <td>${shownBest != null ? fmtClock(shownBest) : '—'}</td><td class="d">${diff}</td></tr>`;
    }
  }
  const cleared = !!run.cleared;
  const totalDiff = cleared && run.totalDiff != null ? `<span class="${run.totalDiff < 0 ? 'ahead' : 'behind'}">${fmtDiff(run.totalDiff)}</span>` : '';
  html += `<tr class="total"><td>${t('rec.total')}</td><td class="t" id="split-total">${fmtClock(run.time)}</td>
    <td>${best != null ? fmtClock(cleared && run.totalDiff != null ? run.time - run.totalDiff : best) : '—'}</td><td>${totalDiff}</td></tr>`;
  table.innerHTML = html;

  const cur = table.querySelector('tr.current');
  // The window has a fixed height and scrolls: keep the scene you're in in view (without moving the page).
  if (cur) {
    const body = table.parentElement;
    const top = cur.offsetTop - body.clientHeight / 2 + cur.offsetHeight;
    body.scrollTop = Math.max(0, top);
  }
  splitRefs = {
    total: table.querySelector('#split-total'),
    cur: cur && { t: cur.querySelector('.t'), d: cur.querySelector('.d'), best: bests[cur.dataset.ms] },
  };
}

function updateSplits() {
  const run = state.run;
  $('#timer').textContent = fmtClock(run.time);
  if (!splitRefs) return;
  splitRefs.total.textContent = fmtClock(run.time);
  const c = splitRefs.cur;
  if (c && state.mode === 'run') {
    c.t.textContent = fmtClock(run.time);
    // Live diff appears only once you're slower than your best (like most split timers).
    if (c.best != null) {
      const d = run.time - c.best;
      c.d.innerHTML = d > 0 ? `<span class="behind">${fmtDiff(d)}</span>` : '';
    }
  }
}
