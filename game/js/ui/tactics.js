'use strict';

/* Tactics UI: the ability list editor (used for the default tactic on the Equip tab and for
   custom tactics on fight cards), and the ability icons on fight cards. */

function abilityTip(id, build, extra = '') {
  const src = SKILLS[id] || ITEMS[id];
  const color = SKILLS[id] ? rarityOf(id).color : ITEM_COLOR;
  return `<div class="item-head"><span class="name" style="color:${color}">${abilityName(id)}</span><span class="meta">${t('ability.label')}</span></div>
    <div class="effects">${describeAbility(id, build)}</div>
    <div class="desc">${t(SKILLS[id] ? 'ability.from' : 'ability.fromItem', { name: src.name })}</div>${extra}`;
}

function abilityIcon(id, opts = {}) {
  const el = SKILLS[id] ? iconSlot(id, opts) : document.createElement('div');
  if (!SKILLS[id]) {
    el.className = 'icon-slot';
    el.style.setProperty('--rc', ITEM_COLOR);
    el.dataset.tip = '';
    el._tip = opts.tip;
    if (opts.onClick) el.addEventListener('click', opts.onClick);
  }
  el.classList.add('ability-icon');
  return el;
}

const ruleText = e => {
  const r = TACTIC_RULES[e.rule];
  return r.unit === undefined ? r.label : `${r.label} ${e.value ?? r.value}${r.unit}`;
};

// Editable list: order, ability, rule (+ value). Only abilities you have right now are shown.
function renderTacticEditor(box, list, abilities, build) {
  box.innerHTML = '';
  const have = new Set(abilities.map(a => a.id));
  const shown = list.filter(e => have.has(e.id));
  if (!shown.length) {
    box.innerHTML = `<p class="muted">${t('tactics.noAbilities')}</p>`;
    return;
  }
  shown.forEach((e, i) => {
    const row = document.createElement('div');
    row.className = 'tactic-row';
    row.innerHTML = `<span class="plan-order">#${i + 1}</span>`;

    const icon = abilityIcon(e.id, { tip: () => abilityTip(e.id, build) });
    icon.classList.add('tiny');
    row.appendChild(icon);
    row.insertAdjacentHTML('beforeend', `<span class="tactic-name">${abilityName(e.id)}</span>`);

    const sel = document.createElement('select');
    sel.innerHTML = Object.entries(TACTIC_RULES).map(([k, r]) => `<option value="${k}"${k === e.rule ? ' selected' : ''}>${r.label}</option>`).join('');
    sel.addEventListener('change', () => {
      e.rule = sel.value;
      e.value = TACTIC_RULES[e.rule].value ?? null;
      uiDirty = true;
    });
    row.appendChild(sel);

    const rule = TACTIC_RULES[e.rule];
    if (rule.unit !== undefined) {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = 0;
      inp.max = rule.unit === '%' ? 100 : 9999;
      inp.value = e.value ?? rule.value;
      inp.addEventListener('change', () => { e.value = clamp(Number(inp.value) || 0, 0, Number(inp.max)); uiDirty = true; });
      row.appendChild(inp);
      row.insertAdjacentHTML('beforeend', `<span class="muted">${rule.unit}</span>`);
    }

    const move = dir => {
      const j = shown.indexOf(e) + dir;
      if (j < 0 || j >= shown.length) return;
      const a = list.indexOf(e), b = list.indexOf(shown[j]);
      [list[a], list[b]] = [list[b], list[a]];
      uiDirty = true;
    };
    const btns = document.createElement('span');
    btns.className = 'tactic-move';
    for (const [label, dir] of [['▲', -1], ['▼', 1]]) {
      const b = document.createElement('button');
      b.className = 'small';
      b.textContent = label;
      b.addEventListener('click', () => move(dir));
      btns.appendChild(b);
    }
    row.appendChild(btns);
    box.appendChild(row);
  });
}

// Default tactic, on the Equip tab (uses the abilities you'll have next run).
function renderDefaultTactics() {
  const build = computeBuild(state);
  const abilities = currentAbilities(build);
  const list = syncTactic(tacticsState().default, abilities);
  renderTacticEditor($('#default-tactics'), list, abilities, build);
}

// Ability icons + tactics section for a fight card. Returns refs for live cooldown updates.
function addFightAbilities(el, a) {
  const run = state.run;
  const build = run.build;
  const abilities = currentAbilities(build);
  if (!abilities.length) {
    const refs = [];
    refs.passives = addPassiveRow(el, build);
    return refs;
  }

  const refs = [];
  const row = document.createElement('div');
  row.className = 'ability-row';
  row.innerHTML = `<span class="lbl">${t('fight.abilities')}</span>`;
  for (const ab of abilities) {
    const icon = abilityIcon(ab.id, {
      tip: () => abilityTip(ab.id, build, tipLine(run.active === a.id
        ? t('fight.castTip')
        : t('fight.castStart'))),
      onClick: ev => { ev.stopPropagation(); manualCast(a.id, ab.id); },
    });
    const cd = document.createElement('div');
    cd.className = 'cd';
    const n = document.createElement('span');
    n.className = 'cd-num';
    icon.append(cd, n);
    row.appendChild(icon);
    refs.push({ id: ab.id, el: icon, cd, n, def: abilityDef(ab.id) });
  }
  el.appendChild(row);
  refs.passives = addPassiveRow(el, build);

  // Tactics: Default (summary) or Custom (editor)
  const custom = isCustomTactic(a.id);
  const sec = document.createElement('div');
  sec.className = 'tactics';
  sec.addEventListener('click', ev => ev.stopPropagation());
  sec.innerHTML = `<div class="tactics-head"><span>${t('fight.tactics')}</span><div class="seg"></div></div><div class="tactics-body"></div>`;
  const seg = sec.querySelector('.seg');
  for (const [label, val] of [[t('fight.tacticDefault'), false], [t('fight.tacticCustom'), true]]) {
    const b = document.createElement('button');
    b.className = 'small' + (custom === val ? ' seg-on' : '');
    b.textContent = label;
    b.addEventListener('click', () => setCustomTactic(a.id, val));
    seg.appendChild(b);
  }
  const body = sec.querySelector('.tactics-body');
  const list = tacticFor(a.id, abilities);
  if (custom) {
    renderTacticEditor(body, list, abilities, build);
  } else {
    const have = new Set(abilities.map(x => x.id));
    const items = list.filter(e => have.has(e.id)).map((e, i) => `<span>#${i + 1} ${abilityName(e.id)} <span class="muted">(${ruleText(e)})</span></span>`);
    body.innerHTML = `<div class="tactic-summary">${items.join('')}</div><div class="muted small-note">${t('fight.usingDefault')}</div>`;
  }
  el.appendChild(sec);
  return refs;
}

function addPassiveRow(el, build) {
  const passives = currentPassives(build);
  if (!passives.length) return [];
  const row = document.createElement('div');
  row.className = 'ability-row passive-row';
  row.innerHTML = `<span class="lbl">${t('fight.passives')}</span>`;
  const refs = [];
  for (const p of passives) {
    const icon = abilityIcon(p.id, {
      tip: () => `<div class="item-head"><span class="name" style="color:${SKILLS[p.id] ? rarityOf(p.id).color : ITEM_COLOR}">${passiveName(p.id)}</span><span class="meta">${t('passive.label')}</span></div>
        <div class="effects">${describePassive(p.id, build)}</div>${tipLine(t('passive.tip'))}`,
    });
    icon.classList.add('passive-icon');
    const cd = document.createElement('div');
    cd.className = 'cd';
    const n = document.createElement('span');
    n.className = 'cd-num';
    icon.append(cd, n);
    row.appendChild(icon);
    refs.push({ id: p.id, el: icon, cd, n, def: passiveDef(p.id) });
  }
  el.appendChild(row);
  return refs;
}

// Live: cooldown overlays and "not enough mana" state.
function updateAbilityIcons(ref, fightId) {
  if (!ref.abilities) return;
  const c = state.run.combat[fightId];
  for (const ab of ref.abilities) {
    // Before the fight starts, show the starting cooldown.
    const left = c && c.cooldowns && c.cooldowns[ab.id] !== undefined ? c.cooldowns[ab.id] : startCd(ab.def);
    ab.cd.style.height = barWidth(left / Math.max(ab.def.cooldown, startCd(ab.def), 1));
    ab.n.textContent = left > 0 ? left : '';
    ab.el.classList.toggle('nomana', state.run.mana < (ab.def.mana || 0));
    ab.el.classList.toggle('queued', !!(c && c.queued === ab.id));
  }
  for (const p of ref.abilities.passives || []) {
    const ps = c && c.passives ? c.passives[p.id] : null;
    const used = ps && oncePerFight(p.def) && ps.used;
    const left = ps ? ps.cd : 0;
    p.cd.style.height = used ? '100%' : barWidth(left / Math.max(p.def.cooldown || 1, 1));
    p.n.textContent = used ? '✓' : left > 0 ? left : '';
    p.el.classList.toggle('spent', !!used);
  }
}

// Status effects and shields on both sides of a fight, as small pills (rebuilt only when they change).
function updateStatusLines(ref, fightId) {
  if (!ref.statusEls) return;
  const c = state.run.combat[fightId];
  for (const side of ['enemy', 'player']) {
    const el = ref.statusEls[side];
    const groups = c && c.status ? statusGroups(c, side) : {};
    const list = Object.entries(groups);
    const shield = c && c.shield ? Math.round(c.shield[side]) : 0;
    const key = list.map(([id, g]) => `${id}:${lastsForever(g) ? 'f' : Math.ceil(g.left)}:${g.power}:${g.stacks}`).join('|') + `|sh${shield}`;
    if (ref.statusKey[side] === key) continue;
    ref.statusKey[side] = key;
    el.innerHTML = '';
    if (!list.length && !shield) continue;
    el.insertAdjacentHTML('beforeend', `<span class="lbl">${t(side === 'enemy' ? 'fight.theirStatus' : 'fight.yourStatus')}</span>`);
    if (shield) el.insertAdjacentHTML('beforeend', `<span class="status-pill shield-pill">${t('status.shield', { n: shield })}</span>`);
    for (const [, g] of list) {
      const def = g.def;
      const pill = document.createElement('span');
      pill.className = 'status-pill ' + def.kind;
      pill.style.setProperty('--sc', def.color || '#ccc');
      pill.textContent = `${def.name}${g.stacks > 1 ? ' ×' + g.stacks : ''} ${lastsForever(g) ? '∞' : Math.ceil(g.left) + 's'}`;
      pill.dataset.tip = '';
      pill._tip = () => `<div class="item-head"><span class="name" style="color:${def.color}">${def.name}${g.stacks > 1 ? ' ×' + g.stacks : ''}</span><span class="meta">${lastsForever(g) ? t('status.untilFightEnds') : t(g.stacks > 1 && (def.stack === 'decay' || def.stack === 'separate') ? 'status.nextFades' : 'status.timeLeft', { time: fmtSecs(g.left) })}</span></div>
        <div class="desc">${def.desc}</div>${describeStatus(def, g).map(tipLine).join('')}`;
      el.appendChild(pill);
    }
  }
}
