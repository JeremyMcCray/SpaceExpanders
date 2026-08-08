/* SpaceExpander — ui.js
   DOM panels, modals, input handling, toasts. */
'use strict';
(function (SE) {

  const UI = SE.ui = {};
  let state = null;
  let hover = null;
  let activeTab = 'fleet';
  let designerOpen = false;
  let panelTimer = 0;

  const $ = (sel) => document.querySelector(sel);
  const el = (id) => document.getElementById(id);

  UI.setState = function (s) { state = s; hover = null; designerOpen = false; UI.closeTechScreen(); };
  UI.getHover = () => hover;

  // =====================================================
  // CLICK-SAFE DOM WRITES
  // =====================================================
  // The panels are rebuilt wholesale on the 0.35s refresh. A rebuild that
  // lands between mousedown and mouseup destroys the element the press
  // started on, so the browser never fires a click — the button simply
  // "doesn't take" and has to be pressed again. Two rules prevent it:
  // hold off rebuilding the container a press landed in, and never touch
  // the DOM when the markup hasn't actually changed.
  //
  // The guard is per-container on purpose: dragging the star map or the
  // time dial must never stall the clocks and readouts elsewhere.
  let pointerDownAt = 0, pointerDownEl = null;
  const POINTER_HOLD_MAX = 4000; // ms — a missed pointerup must not freeze the UI
  const pointerBusy = () => pointerDownAt !== 0 && performance.now() - pointerDownAt < POINTER_HOLD_MAX;
  function pressHeldIn(box) {
    return !!box && !!pointerDownEl && pointerBusy() && box.contains(pointerDownEl);
  }
  const releasePointer = () => { pointerDownAt = 0; pointerDownEl = null; };
  window.addEventListener('pointerdown', (e) => { pointerDownAt = performance.now(); pointerDownEl = e.target; }, true);
  window.addEventListener('pointerup', releasePointer, true);
  window.addEventListener('pointercancel', releasePointer, true);
  window.addEventListener('blur', releasePointer);

  // Writes only when the markup differs, so an idle panel keeps its live
  // DOM nodes (and their bound handlers, text selection and hover states).
  const htmlCache = new WeakMap();
  function setHtml(box, html) {
    if (htmlCache.get(box) === html) return false;
    htmlCache.set(box, html);
    box.innerHTML = html;
    return true;
  }
  // A forced render may be a tab switch: the cached string no longer
  // describes what is in the box, so drop it.
  function invalidateHtml(box) { htmlCache.delete(box); }

  // =====================================================
  // INPUT — canvas pan/zoom/click
  // =====================================================
  UI.initInput = function (canvas) {
    let dragging = false, dragMoved = false, lastX = 0, lastY = 0;

    canvas.addEventListener('mousedown', (e) => {
      dragging = true; dragMoved = false; lastX = e.clientX; lastY = e.clientY;
    });
    window.addEventListener('mousemove', (e) => {
      if (dragging) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) dragMoved = true;
        state.camera.x -= dx / state.camera.zoom;
        state.camera.y -= dy / state.camera.zoom;
        lastX = e.clientX; lastY = e.clientY;
      } else {
        const rect = canvas.getBoundingClientRect();
        hover = SE.render.pick(state, e.clientX - rect.left, e.clientY - rect.top);
        canvas.style.cursor = hover ? 'pointer' : 'grab';
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      dragging = false;
      if (!dragMoved && e.target === canvas) {
        const rect = canvas.getBoundingClientRect();
        const picked = SE.render.pick(state, e.clientX - rect.left, e.clientY - rect.top);
        if (picked && picked.type === 'inset-toggle') {
          // opens/closes the Sol chart — the selection itself doesn't change
          SE.render.toggleSolInset();
          UI.renderSelection(true);
        } else if (picked) {
          state.selected = picked;
          UI.renderSelection(true);
        }
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const before = SE.render.toWorld(state.camera, mx, my);
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      state.camera.zoom = SE.clamp(state.camera.zoom * factor, 0.12, 14);
      const after = SE.render.toWorld(state.camera, mx, my);
      state.camera.x += before.x - after.x;
      state.camera.y += before.y - after.y;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        UI.setPaused(!state.paused);
      }
      // 1–5 jump the dial to its detents; − / = nudge it a notch either way.
      const n = parseInt(e.key, 10);
      const notches = SE.CONST.SPEED_NOTCHES;
      if (n >= 1 && n <= notches.length) UI.setSpeedPos(SE.posFromSpeed(notches[n - 1]));
      if (e.key === '-' || e.key === '_') UI.nudgeSpeed(-1);
      if (e.key === '=' || e.key === '+') UI.nudgeSpeed(1);
      if (e.code === 'KeyT') UI.toggleTechScreen();
      if (e.key === 'Escape') {
        if (el('modal-root').innerHTML) UI.closeModal();
        else UI.closeTechScreen();
      }
    });
    window.addEventListener('resize', () => { if (techScreenOpen) drawTechEdges(); });
  };

  // ---- the time dial ----
  // Setting a pace always resumes time: the dial and the pause gate are
  // separate, so unpausing restores whatever pace was last dialled in.
  UI.setSpeedPos = function (pos, noSnap) {
    const T = SE.BALANCE.time;
    if (!noSnap) {
      for (const v of T.speedNotches) {
        const np = SE.posFromSpeed(v);
        if (Math.abs(np - pos) <= T.speedSnap) { pos = np; break; }
      }
    }
    state.speedPos = SE.clamp(pos, 0, 1);
    const wasPaused = state.paused;
    state.paused = false;
    // A drag fires this every pointermove — only the pause transition needs
    // the whole top bar redrawn; the rest is a handle and a label.
    if (wasPaused) UI.renderTopBar(); else syncSpeedControls();
  };

  UI.setPaused = function (paused) {
    state.paused = !!paused;
    UI.renderTopBar();
  };

  UI.nudgeSpeed = function (dir) {
    UI.setSpeedPos(state.speedPos + dir * SE.BALANCE.time.speedStep, true);
  };

  UI.centerOn = function (x, y, zoom) {
    state.camera.x = x; state.camera.y = y;
    if (zoom) state.camera.zoom = zoom;
  };

  // =====================================================
  // TOP BAR
  // =====================================================
  // Names for the detents on the time dial — landmarks on a continuous rail,
  // not the only places it can stop.
  const NOTCH_TIPS = [
    'Watch pace — a week a second, for a landfall or a launch',
    'Season pace — 3 months a second',
    'Generation pace — 2 years a second',
    'Crossing pace — 20 years a second',
    'Millennial pace — 2 centuries a second',
  ];

  // The dial is built once and then only updated: rebuilding its markup on
  // the 0.35s refresh would tear the handle out from under a drag.
  let speedUI = null;

  function buildSpeedControls() {
    const box = el('speed-controls');
    const notches = SE.CONST.SPEED_NOTCHES;
    const ticks = notches.map((v, i) =>
      `<span class="ss-tick" style="left:${SE.posFromSpeed(v) * 100}%"
        title="${SE.escapeHtml(NOTCH_TIPS[i] || SE.fmtSpeed(v))} — key ${i + 1}"></span>`).join('');
    box.innerHTML =
      `<button class="speed-pause" title="Pause the simulation — Space">⏸</button>
       <div class="speed-slider" title="Drag to set the pace of time · − / = to nudge · 1–5 for the detents · hold Shift to ignore them">
         <div class="ss-track">
           <div class="ss-fill"></div>${ticks}<div class="ss-handle"></div>
         </div>
       </div>
       <span class="speed-readout"></span>`;
    speedUI = {
      box,
      pause: box.querySelector('.speed-pause'),
      slider: box.querySelector('.speed-slider'),
      track: box.querySelector('.ss-track'),
      fill: box.querySelector('.ss-fill'),
      handle: box.querySelector('.ss-handle'),
      readout: box.querySelector('.speed-readout'),
    };

    speedUI.pause.onclick = () => UI.setPaused(!state.paused);

    const posFromEvent = (e) => {
      const r = speedUI.track.getBoundingClientRect();
      return r.width > 0 ? (e.clientX - r.left) / r.width : 0;
    };
    let dragging = false;
    speedUI.slider.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      speedUI.slider.setPointerCapture(e.pointerId);
      speedUI.slider.classList.add('dragging');
      UI.setSpeedPos(posFromEvent(e), e.shiftKey);
    });
    speedUI.slider.addEventListener('pointermove', (e) => {
      if (dragging) UI.setSpeedPos(posFromEvent(e), e.shiftKey);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      speedUI.slider.classList.remove('dragging');
      if (speedUI.slider.hasPointerCapture(e.pointerId)) speedUI.slider.releasePointerCapture(e.pointerId);
    };
    speedUI.slider.addEventListener('pointerup', endDrag);
    speedUI.slider.addEventListener('pointercancel', endDrag);
    speedUI.slider.addEventListener('wheel', (e) => {
      e.preventDefault();
      UI.nudgeSpeed(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  function syncSpeedControls() {
    if (!speedUI) buildSpeedControls();
    const pos = SE.clamp(state.speedPos, 0, 1);
    const speed = SE.speedFromPos(pos);
    speedUI.handle.style.left = (pos * 100) + '%';
    speedUI.fill.style.width = (pos * 100) + '%';
    speedUI.readout.textContent = state.paused ? '⏸ paused' : SE.fmtSpeed(speed);
    speedUI.box.classList.toggle('paused', state.paused);
    speedUI.pause.classList.toggle('active', state.paused);
    speedUI.slider.title =
      `Pace of time: ${SE.fmtSpeed(speed)} (~${SE.fmtDur(speed * 60)} per real minute)`
      + ' · drag to change · − / = to nudge · 1–5 for the detents · hold Shift to ignore them';
  }

  // Which of the fronts under way is nearest to landing. The top bar has room
  // for exactly one name, so it shows the next thing that will actually
  // finish rather than whichever front was started first.
  function leadFront(fronts) {
    let best = null, bestFrac = -1;
    for (const id of fronts) {
      const t = SE.techById[id];
      if (!t) continue;
      const frac = SE.researchProgress(state, id) / t.cost;
      if (frac > bestFrac) { bestFrac = frac; best = id; }
    }
    return best;
  }

  UI.renderTopBar = function () {
    const rates = SE.earthRates(state);
    const paused = state.paused;
    const date = el('date-display');
    date.textContent = (paused ? '⏸ ' : '') + SE.fmtDate(state.year);
    date.classList.toggle('paused', paused);

    // the per-tile class is what lets the narrowest windows drop the least
    // load-bearing tile (see the top-bar media queries in style.css)
    const tile = (icon, label, value, rate, tip) =>
      `<div class="res-tile res-${label.toLowerCase()}" title="${SE.escapeHtml(tip)}">
        <span class="res-label">${icon} ${label}</span>
        <span class="res-value">${value}${rate ? `<span class="res-rate">${rate}</span>` : ''}</span>
      </div>`;

    el('res-display').innerHTML =
      tile('🌍', 'Earth', SE.fmtNum(state.earthPop), '', 'Earth population') +
      tile('🪐', 'Offworld', SE.fmtNum(SE.totalOffworldPop(state)), '', 'Population living beyond Earth — colonies and ships underway') +
      tile('⛏️', 'Materials', SE.fmtNum(state.materials), `+${SE.fmtNum(rates.materials)}/yr`, 'Industrial materials — hulls, infrastructure, shipyard expansion') +
      tile('📦', 'Supplies', SE.fmtNum(state.supplies), `+${SE.fmtNum(rates.supplies)}/yr`, 'Food and consumables for voyages and dependent colonies') +
      tile('🔬', 'Science', `${SE.fmtNum(rates.research)}/yr`, '', `Research output (${SE.fmtNum(rates.colonyResearch)}/yr contributed by colonies)`);

    syncSpeedControls();

    const rb = el('btn-research');
    // The button shows the front CLOSEST TO LANDING, which with one slot is
    // simply the one active programme. Everything else the Archive holds.
    const fronts = SE.activeResearch(state);
    const lead = leadFront(fronts);
    if (lead) {
      const t = SE.techById[lead];
      const banked = SE.researchProgress(state, lead);
      const share = rates.research * SE.researchParallelEff(fronts.length) / fronts.length;
      const pct = SE.clamp(banked / t.cost, 0, 1);
      const eta = share > 0 ? (t.cost - banked) / share : Infinity;
      const q = (state.research.queue || []).length;
      rb.classList.remove('idle');
      rb.title = `${t.name} — ${SE.fmtNum(banked)} / ${SE.fmtNum(t.cost)}, ~${isFinite(eta) ? SE.fmtDur(eta) : '—'} remaining.`
        + (fronts.length > 1 ? `\n${fronts.length} programmes under way, each taking ${SE.fmtNum(share)}/yr of the ${SE.fmtNum(rates.research)}/yr output.` : '')
        + (q ? `\n${q} more queued on the road.` : '')
        + `\nOpen the Research Archive — T`;
      rb.innerHTML = `<span class="rb-label">🔬 Researching${fronts.length > 1 ? ` <span class="rb-n">×${fronts.length}</span>` : ''}</span>
        <span class="rb-name">${t.name}${fronts.length > 1 ? ` +${fronts.length - 1}` : ''}</span>
        <div class="rb-bar"><div style="width:${pct * 100}%"></div></div>`;
    } else {
      rb.classList.add('idle');
      rb.title = 'No active research — science accumulates into a capped stockpile. Open the Research Archive — T';
      rb.innerHTML = `<span class="rb-label">🔬 Research</span><span class="rb-name">— select —</span>`;
    }
    rb.onclick = UI.toggleTechScreen;
  };

  // =====================================================
  // LEFT PANEL — selection
  // =====================================================
  UI.renderSelection = function (force) {
    const box = el('selection-panel');
    // a press is in flight in here — rebuilding would swallow its click
    if (!force && pressHeldIn(box)) return;
    if (force) invalidateHtml(box);
    // the panel is rebuilt every 0.35s while the sim runs — keep the reader
    // where they were, or a long colony panel could never be scrolled
    const scroll = box.scrollTop;
    const sel = state.selected;
    let html = '';

    if (sel.type === 'star') {
      const star = state.stars[sel.id];
      if (star.isSol) html = solPanel();
      else html = starPanel(star);
    } else if (sel.type === 'site') {
      html = sitePanel(sel.id);
    } else if (sel.type === 'ship') {
      const ship = state.ships.find(s => s.id === sel.id);
      if (!ship) { state.selected = { type: 'star', id: 0 }; return UI.renderSelection(true); }
      html = shipPanel(ship);
    }
    if (!setHtml(box, html)) return;   // unchanged — handlers are still live
    if (scroll && box.scrollTop !== scroll) box.scrollTop = scroll;
    bindSelectionActions(box);
  };

  function bar(pct, cls) {
    return `<div class="bar"><div class="bar-fill ${cls || ''}" style="width:${SE.clamp(pct, 0, 1) * 100}%"></div></div>`;
  }

  // Where an income line actually comes from: Earth's flat base, the Sol
  // sites built on top of it, and the interstellar stations beyond it.
  function srcLine(fromSol, fromWorks) {
    const parts = [];
    if (fromSol > 0.05) parts.push('+' + SE.fmtNum(fromSol) + ' Sol');
    if (fromWorks > 0.05) parts.push('+' + SE.fmtNum(fromWorks) + ' stations');
    return parts.length ? parts.join(' · ') : 'Earth only';
  }

  function solPanel() {
    const rates = SE.earthRates(state);
    const r = state.research;
    const fronts = SE.activeResearch(state);
    const slots = SE.researchSlots(state);
    const mod = state.year < state.prodModifierUntil ? state.prodModifier : 1;
    // The chart, as Earth knows it: how far the instruments reach, how much
    // of the sky that has actually put on the map, and how little of THAT
    // has been visited. Probes and Communications tech move all three.
    const charted = state.stars.filter(s => !s.isSol && SE.starKnown(s));
    const surveyed = charted.filter(s => s.surveyed).length;
    let html = `
      <h2>🌍 Earth — Sol</h2>
      <div class="muted">Cradle of humanity · pop ${SE.fmtNum(state.earthPop)}</div>
      <div class="small muted" title="Telescopes chart a system's position and class. Only a probe learns what its worlds are like. Every surveyed system and every colony becomes a new vantage point, and Communications tech multiplies them all.">📡 Survey horizon ${SE.fmtLy(SE.telescopeRange(state))} ·
        ${charted.length} system${charted.length === 1 ? '' : 's'} charted · <b>${surveyed}</b> surveyed</div>
      ${mod !== 1 ? `<div class="${mod > 1 ? 'good' : 'bad'} small">Production ×${mod} until ${SE.fmtYear(state.prodModifierUntil)}</div>` : ''}
      <div class="stat-grid">
        <div>⛏️ ${SE.fmtNum(rates.materials)} mat/yr<br><span class="muted small">${srcLine(rates.solMaterials, rates.worksMaterials)}</span></div>
        <div>🌾 ${SE.fmtNum(rates.supplies)} sup/yr<br><span class="muted small">${srcLine(rates.solSupplies, rates.worksSupplies)}</span></div>
        <div>🔬 ${SE.fmtNum(rates.research)} res/yr<br><span class="muted small">${srcLine(rates.solResearch, rates.worksResearch)}</span></div>
      </div>
      ${solBlock()}
      ${worksBlock()}
      <hr>
      <div><b>Research:</b> <span class="muted small">${fronts.length}/${slots} front${slots === 1 ? '' : 's'}${
        fronts.length > 1 ? ` · ×${SE.researchParallelEff(fronts.length).toFixed(2)} total output` : ''}</span></div>
      ${fronts.length
        ? fronts.map(id => {
            const t = SE.techById[id];
            return `<div class="small">${SE.escapeHtml(t.name)} ${bar(SE.researchProgress(state, id) / t.cost)}</div>`;
          }).join('')
        : `<div class="small"><span class="muted">None</span> <button class="mini" data-act="open-research">🔬 choose</button></div>`}
      ${(r.queue || []).length ? `<div class="small muted">⏩ ${r.queue.length} more queued on the road${
        r.queueStalled ? ` — waiting on ${SE.escapeHtml((SE.techById[r.queueStalled] || {}).name || r.queueStalled)}` : ''}</div>` : ''}
      <hr>
      <div><b>🏗️ Orbital Shipyard — level ${state.shipyard}</b>
        <span class="muted small">(max ${state.effects.yardMax}${state.shipyard >= state.effects.yardMax ? ', Structures tech to raise' : ''})</span></div>
      <div class="small muted">Largest hull: ${[...SE.HULLS].reverse().find(h => h.yardReq <= state.shipyard && SE.partResearched(state, h))?.name || 'none'} ·
        ${Math.min(SE.maxSlipways(state), state.buildQueue.length)}/${SE.maxSlipways(state)} slipways busy</div>
      ${state.shipyard < state.effects.yardMax
        ? `<div class="btn-row"><button data-act="upgrade-yard">Expand Shipyard → lv ${state.shipyard + 1}<br><span class="small">⛏️ ${SE.fmtNum(SE.shipyardUpgradeCost(state))}</span></button></div>`
        : ''}`;
    if (state.buildQueue.length === 0) html += `<div class="muted small">Queue empty.</div>`;
    state.buildQueue.forEach((o, i) => {
      const building = i < SE.maxSlipways(state);
      html += `<div class="queue-item">${o.design.name} <span class="muted small">(${o.design.label})</span>
        ${building ? bar(o.progress / o.totalYears) : '<span class="muted small">waiting…</span>'}</div>`;
    });
    html += `<div class="btn-row"><button class="primary" data-act="open-designer">🛠️ Design & Build Ship</button></div>`;
    return html;
  }

  // =====================================================
  // SOL SYSTEM DEVELOPMENT (Phase 4)
  // =====================================================
  // Earth's output is flat; everything above it is a PLACE that was built.
  // The block shows what Sol contributes, what is under construction right
  // now, and — when opened — the whole roster with its next stage.
  let solOpen = false;

  // The zoomed-in system chart covers a strip of the star map, so it closes.
  // The canvas draws its own toggle in the chart's corner; this is the same
  // switch in the panel, offered only when the window has room for a chart
  // at all (below ~500px of free width there is nothing to show).
  function insetToggleBtn() {
    if (!SE.render || !SE.render.solInsetAvailable(state)) return '';
    const hidden = SE.render.solInsetHidden;
    return `<button class="mini" data-act="toggle-inset"
      title="${hidden ? 'Show the zoomed-in map of the solar system' : 'Close the system chart and see the star map behind it'}"
      >${hidden ? '🪐 chart' : '🪐 close'}</button>`;
  }

  function solBlock() {
    const sol = SE.solState(state);
    const B = SE.BALANCE.sol;
    const rate = SE.solBuildOutput(state);
    const striking = state.year < (sol.strikeUntil || 0);
    let built = 0, total = 0;
    for (const s of SE.SOL_SITES) { built += SE.siteLevel(state, s.id); total += SE.siteMaxLevel(s.id); }
    const pop = SE.solPopulation(state);

    let html = `<div class="small proj-head" style="margin-top:6px"><b>🪐 Sol System</b>
      <span class="muted">${built}/${total} stages · 👥 ${SE.fmtNum(pop)} offworld</span>
      ${insetToggleBtn()}
      <button class="mini" data-act="toggle-sol">${solOpen ? '▾ hide' : '▸ develop'}</button></div>
      <div class="small muted" title="Sol's construction crews. Luna's foundries and Structures tech both multiply this; every commissioned stage is paid out of it.">
        🏗️ ${SE.fmtNum(rate)} work/yr${striking ? ` <span class="bad">· labour dispute until ${SE.fmtYear(sol.strikeUntil)}</span>` : ''}</div>`;

    for (let i = 0; i < sol.queue.length; i++) {
      const job = sol.queue[i];
      const site = SE.siteById[job.siteId] || { name: job.siteId, icon: '🏗️' };
      const eta = SE.siteEta(state, job);
      html += `<div class="proj-active small" title="${SE.escapeHtml(site.name)} — only the head of the queue is worked on">
        ${site.icon} <b>${SE.escapeHtml(SE.siteStageName(job.siteId, job.stage))}</b>${bar(job.progress / job.work)}
        <span class="muted">${Math.round(job.progress / job.work * 100)}% · ${i === 0 ? (isFinite(eta) ? '~' + SE.fmtDur(eta) + ' left' : 'stalled') : 'waiting for crews'}</span>
        <button class="mini" data-act="abandon-site" data-site="${job.siteId}"
          title="Abandon it. The materials are gone and the work so far is lost.">✕</button></div>`;
    }
    if (!solOpen) return html;

    for (const s of SE.SOL_SITES) {
      const lvl = SE.siteLevel(state, s.id);
      const st = SE.siteStatus(state, s.id);
      const pips = '▰'.repeat(lvl) + '▱'.repeat(SE.siteMaxLevel(s.id) - lvl);
      const tip = `${s.name} — ${s.desc}`;
      let right;
      if (st.status === 'maxed') right = `<span class="good">fully developed</span>`;
      else if (st.status === 'building') right = `<span class="muted">under construction</span>`;
      else if (st.status === 'queued') right = `<span class="muted">waiting for crews</span>`;
      else if (st.status === 'locked') right = `<span class="muted" title="${SE.escapeHtml('Needs: ' + st.missing.join(' · '))}">🔒 ${SE.escapeHtml(st.missing[0])}</span>`;
      else {
        const est = rate > 0 ? st.stage.work / rate : Infinity;
        const afford = state.materials >= st.stage.mat;
        const full = sol.queue.length >= B.queueMax;
        right = `<span class="${afford ? 'muted' : 'bad'}">⛏️ ${SE.fmtNum(st.stage.mat)}</span>
          <span class="muted">· ~${isFinite(est) ? SE.fmtDur(est) : '—'}</span>
          <button class="mini" data-act="commission-site" data-site="${s.id}" ${afford && !full ? '' : 'disabled'}
            title="${full ? 'The Sol programme already has all the work it can carry.' : afford ? SE.escapeHtml(SE.siteStageDelta(s.id, lvl + 1).join(' · ')) : 'Not enough materials on Earth'}">Commission</button>`;
      }
      html += `<div class="proj-row small${st.status === 'maxed' ? ' done' : ''}" title="${SE.escapeHtml(tip)}">
        <span class="proj-name clickable" data-act="show-site" data-site="${s.id}">${s.icon} ${s.name}
          <span class="muted">${pips}</span></span>
        ${st.stage ? `<span class="muted">${SE.escapeHtml(SE.siteStageName(s.id, lvl + 1))}</span>` : ''}
        ${right}</div>`;
    }
    return html;
  }

  // =====================================================
  // THE DEEP SPACE WORKS (Phase 5)
  // =====================================================
  // Sol's block answers "what is the solar system doing". This one answers
  // "what is the programme doing out there" — one queue for the whole
  // galaxy, what it is worth per year, and where the stations stand. The
  // roster for any individual system lives on that system's own panel
  // (stationBlock), because WHERE is the decision.
  let worksOpen = false;

  function worksBlock() {
    const w = SE.worksState(state);
    const B = SE.BALANCE.works;
    const fx = SE.worksFx(state);
    const rate = SE.worksOutput(state);
    const systems = SE.stationSystems(state);
    let built = 0;
    for (const s of systems) {
      const at = SE.starStations(state, s.id);
      for (const k in at) built += at[k];
    }
    // Nothing built and nothing commissioned: one quiet line, so the panel
    // does not grow a whole section for a programme that does not exist yet.
    const idle = !built && !w.queue.length;

    let html = `<div class="small proj-head" style="margin-top:6px"><b>🛰️ Deep Space Works</b>
      <span class="muted">${idle ? 'nothing built' : `${built} stage${built === 1 ? '' : 's'} at ${systems.length} system${systems.length === 1 ? '' : 's'} · 👥 ${SE.fmtNum(fx.pop)}`}</span>
      <button class="mini" data-act="toggle-works">${worksOpen ? '▾ hide' : '▸ survey'}</button></div>`;

    for (let i = 0; i < w.queue.length; i++) {
      const job = w.queue[i];
      const def = SE.stationById[job.type] || { name: job.type, icon: '🏗️' };
      const star = state.stars[job.starId] || { name: '?' };
      const eta = SE.stationEta(state, job);
      html += `<div class="proj-active small" title="${SE.escapeHtml(star.name)} — only the head of the queue is worked on, anywhere in the galaxy">
        ${def.icon} <b>${SE.escapeHtml(SE.stationStageName(job.type, job.stage))}</b>
        <span class="muted">at ${SE.escapeHtml(star.name)}</span>${bar(job.progress / job.work)}
        <span class="muted">${Math.round(job.progress / job.work * 100)}% · ${i === 0 ? (isFinite(eta) ? '~' + SE.fmtDur(eta) + ' left' : 'stalled') : 'waiting for crews'}</span>
        <button class="mini" data-act="abandon-station" data-star="${job.starId}" data-station="${job.type}"
          title="Abandon it. The materials are gone and the work so far is lost.">✕</button></div>`;
    }
    if (!worksOpen) return html;

    html += `<div class="small muted" title="Deep-space construction crews. Structures tech, Luna's foundries and every Orbital Ring multiply this; remoteness divides it, job by job.">
      🏗️ ${SE.fmtNum(rate)} work/yr at an established system</div>`;
    const contrib = [];
    if (fx.materials) contrib.push(`⛏️ +${SE.fmtNum(fx.materials)}/yr`);
    if (fx.supplies) contrib.push(`📦 +${SE.fmtNum(fx.supplies)}/yr`);
    if (fx.research) contrib.push(`🔬 +${SE.fmtNum(fx.research)}/yr`);
    if (fx.yard > 1) contrib.push(`🔨 ships ×${SE.worksYardMult(state).toFixed(2)}${fx.yard > B.yardMultMax ? ' (capped)' : ''}`);
    if (fx.slipway) contrib.push(`🔨 +${fx.slipway} slipway${fx.slipway === 1 ? '' : 's'}`);
    if (fx.works > 1) contrib.push(`🏗️ works ×${SE.worksRingMult(state).toFixed(2)}${fx.works > B.worksMultMax ? ' (capped)' : ''}`);
    if (contrib.length) html += `<div class="small good">${contrib.join(' · ')}</div>`;

    if (!systems.length) {
      html += `<div class="small muted">No station stands beyond Sol. Open any charted system to commission one —
        the further it is from anything you have already built, the more it costs to haul out and the slower the crews work.</div>`;
      return html;
    }
    for (const s of systems.slice().sort((a, b) => a.distLy - b.distLy)) {
      const at = SE.starStations(state, s.id);
      const marks = SE.STATIONS.filter(d => at[d.id] > 0)
        .map(d => `<span title="${SE.escapeHtml(d.name)} — ${SE.escapeHtml(SE.stationStageName(d.id, at[d.id]))}">${d.icon}${at[d.id]}</span>`).join(' ');
      html += `<div class="proj-row small">
        <span class="proj-name clickable" data-act="show-star" data-star="${s.id}">${SE.escapeHtml(s.name)}
          <span class="muted">${SE.fmtLy(s.distLy)}</span></span>
        <span class="muted">${marks}</span></div>`;
    }
    return html;
  }

  // The roster for ONE system. Everything the player needs to decide "here or
  // somewhere else" is at the top: remoteness, what it does to the price, and
  // what it does to the crews.
  let stationsOpen = false;

  function stationBlock(star) {
    if (!SE.stationSiteOk(state, star)) return '';
    const w = SE.worksState(state);
    const B = SE.BALANCE.works;
    const rem = SE.worksRemoteness(state, star);
    const reach = SE.worksReach(state, star);
    const haul = SE.worksHaul(state, star);
    const rate = SE.worksOutput(state) * reach;
    const at = SE.starStations(state, star.id);
    let built = 0;
    for (const k in at) built += at[k];

    let html = `<hr><div class="small proj-head"><b>🛰️ Deep Space Works</b>
      <span class="muted">${built ? `${built} stage${built === 1 ? '' : 's'} standing` : 'nothing here'}</span>
      <button class="mini" data-act="toggle-stations">${stationsOpen ? '▾ hide' : '▸ build'}</button></div>
      <div class="small muted" title="Remoteness is measured to the nearest anchor — Sol, a colony, or any system that already carries a station — after that anchor's own reach is subtracted. Communication Arrays extend an anchor's pull directly.">
        ${rem.ly < 0.05
          ? `⚓ Established ground${rem.from ? ` (${SE.escapeHtml(rem.from.what)})` : ''} — full price, full pace.`
          : `⚓ ${SE.fmtLy(rem.ly)} beyond ${SE.escapeHtml(rem.from ? rem.from.what : 'anything built')} ·
             <span class="${haul > 1.6 ? 'bad' : ''}">⛏️ ×${haul.toFixed(2)}</span> ·
             <span class="${reach < 0.5 ? 'bad' : ''}">🏗️ crews at ${Math.round(reach * 100)}%</span>`}</div>`;

    const jobs = w.queue.filter(q => q.starId === star.id);
    for (const job of jobs) {
      const def = SE.stationById[job.type] || { name: job.type, icon: '🏗️' };
      const eta = SE.stationEta(state, job);
      html += `<div class="proj-active small">
        ${def.icon} <b>${SE.escapeHtml(SE.stationStageName(job.type, job.stage))}</b>${bar(job.progress / job.work)}
        <span class="muted">${Math.round(job.progress / job.work * 100)}% · ${isFinite(eta) ? '~' + SE.fmtDur(eta) + ' left' : 'waiting for crews'}</span></div>`;
    }
    if (!stationsOpen) {
      if (built) {
        html += `<div class="small">${SE.STATIONS.filter(d => at[d.id] > 0).map(d =>
          `${d.icon} ${SE.escapeHtml(d.name)} <span class="muted">${'▰'.repeat(at[d.id])}${'▱'.repeat(SE.stationMaxLevel(d.id) - at[d.id])}</span>`).join(' · ')}</div>`;
      }
      return html;
    }

    for (const d of SE.STATIONS) {
      const lvl = at[d.id] || 0;
      const st = SE.stationStatus(state, star.id, d.id);
      const pips = '▰'.repeat(lvl) + '▱'.repeat(SE.stationMaxLevel(d.id) - lvl);
      const tip = `${d.name} — ${d.lean}\n\n${d.desc}`;
      let right;
      if (st.status === 'maxed') right = `<span class="good">complete</span>`;
      else if (st.status === 'building') right = `<span class="muted">under construction</span>`;
      else if (st.status === 'queued') right = `<span class="muted">waiting for crews</span>`;
      else if (st.status === 'locked') right = `<span class="muted" title="${SE.escapeHtml('Needs: ' + st.missing.join(' · '))}">🔒 ${SE.escapeHtml(st.missing[0])}</span>`;
      else {
        const cost = SE.stationCost(state, star, d.id);
        const est = rate > 0 ? cost.work / rate : Infinity;
        const afford = state.materials >= cost.mat;
        const full = w.queue.length >= B.queueMax;
        right = `<span class="${afford ? 'muted' : 'bad'}">⛏️ ${SE.fmtNum(cost.mat)}</span>
          <span class="muted">· ~${isFinite(est) ? SE.fmtDur(est) : '—'}</span>
          <button class="mini" data-act="commission-station" data-star="${star.id}" data-station="${d.id}"
            ${afford && !full ? '' : 'disabled'}
            title="${full ? 'The Deep Space Works already has all the work it can carry.' : afford ? SE.escapeHtml(SE.stationStageDelta(d.id, lvl + 1).join(' · ')) : 'Not enough materials on Earth'}">Commission</button>`;
      }
      html += `<div class="proj-row small${st.status === 'maxed' ? ' done' : ''}" title="${SE.escapeHtml(tip)}">
        <span class="proj-name">${d.icon} ${d.name} <span class="muted">${pips}</span></span>
        ${st.stage ? `<span class="muted">${SE.escapeHtml(SE.stationStageName(d.id, lvl + 1))}</span>` : ''}
        ${right}</div>`;
    }
    return html;
  }

  // The detail panel for one site — reached from the roster or by clicking
  // the body on the zoomed Sol inset.
  function sitePanel(siteId) {
    const s = SE.siteById[siteId];
    if (!s) { state.selected = { type: 'star', id: 0 }; return solPanel(); }
    const lvl = SE.siteLevel(state, siteId);
    const st = SE.siteStatus(state, siteId);
    const rate = SE.solBuildOutput(state);
    const sol = SE.solState(state);

    let html = `<h2>${s.icon} ${s.name}</h2>
      <div class="muted">${SE.escapeHtml(s.blurb)} · ${SE.escapeHtml(s.lean)}</div>
      <div class="small">${SE.escapeHtml(s.desc)}</div>
      <div class="small" style="margin-top:6px"><b>Development</b>
        <span class="muted">${lvl}/${SE.siteMaxLevel(siteId)} stages</span></div>`;

    for (let n = 1; n <= SE.siteMaxLevel(siteId); n++) {
      const stage = SE.siteStages(siteId)[n - 1];
      const delta = SE.siteStageDelta(siteId, n).join(' · ');
      const isNext = n === lvl + 1;
      const done = n <= lvl;
      const job = sol.queue.find(q => q.siteId === siteId);
      let line;
      if (done) line = `<span class="good">✓ built</span>`;
      else if (job && job.stage === n) {
        const eta = SE.siteEta(state, job);
        line = `${bar(job.progress / job.work)}<span class="muted">${Math.round(job.progress / job.work * 100)}% · ${isFinite(eta) ? '~' + SE.fmtDur(eta) : 'waiting'}</span>`;
      } else if (isNext && st.status === 'locked') {
        line = `<span class="muted">🔒 needs ${SE.escapeHtml(st.missing.join(' · '))}</span>`;
      } else if (isNext) {
        const est = rate > 0 ? stage.work / rate : Infinity;
        const afford = state.materials >= stage.mat;
        line = `<span class="${afford ? 'muted' : 'bad'}">⛏️ ${SE.fmtNum(stage.mat)}</span>
          <span class="muted">· ${SE.fmtNum(stage.work)} work ≈ ${isFinite(est) ? SE.fmtDur(est) : '—'}</span>
          <button class="mini" data-act="commission-site" data-site="${siteId}"
            ${afford && sol.queue.length < SE.BALANCE.sol.queueMax ? '' : 'disabled'}>Commission</button>`;
      } else {
        line = `<span class="muted">⛏️ ${SE.fmtNum(stage.mat)} · ${SE.fmtNum(stage.work)} work</span>`;
      }
      html += `<div class="proj-row small${done ? ' done' : ''}">
        <span class="proj-name">${done ? '✓ ' : ''}${n}. ${SE.escapeHtml(SE.siteStageName(siteId, n))}
          <span class="muted">— ${SE.escapeHtml(delta)}</span></span>
        ${line}</div>`;
    }
    html += `<div class="btn-row"><button data-act="show-sol">🌍 Back to Earth &amp; Sol</button>
      ${SE.render && SE.render.solInsetAvailable(state)
        ? `<button data-act="toggle-inset">${SE.render.solInsetHidden ? '🪐 Show system chart' : '🪐 Close system chart'}</button>`
        : ''}</div>`;
    return html;
  }

  function starPanel(star) {
    const colony = SE.starColony(state, star);
    const wt = SE.WORLD_TYPES[star.world];
    const distLy = star.distLy;
    const probeEnRoute = state.ships.some(s => s.cls === 'probe' && s.destId === star.id);
    const shipsInbound = state.ships.filter(s => s.cls === 'colony' && s.destId === star.id && !s.returning);
    const speedC = SE.bestDriveSpeed(state) * SE.hullById.skiff.speedMult;

    const link = SE.commsLink(state, star.x, star.y, 1);
    let html = `<h2>${star.name} <span class="muted small">class ${star.cls}</span></h2>
      <div class="muted">${SE.fmtLy(distLy)} from Sol · ~${SE.fmtDur(distLy / speedC)} for a probe at current drive tech</div>
      ${star.isSol ? '' : linkLine(link)}`;

    if (star.surveyed) {
      html += `<div class="stat-grid">
        <div>${wt.emoji} ${wt.label}</div>
        <div>Habitability<br><b class="${star.hab > 0.45 ? 'good' : star.hab > 0.25 ? '' : 'bad'}">${SE.fmtPct(SE.clamp(star.hab + state.effects.habTolerance, 0, 1))}</b>${state.effects.habTolerance > 0 ? `<span class="muted small"> (${SE.fmtPct(star.hab)} base)</span>` : ''}</div>
        <div>Resources ×${star.res.toFixed(1)}</div>
      </div>`;
    } else {
      // Telescopes resolve a star, never its worlds — everything below is a
      // spectral-class hunch. Only a probe turns this into numbers.
      html += `<div class="stat-grid">
        <div>❓ Worlds unknown</div>
        <div>Habitability<br><b class="muted">— — —</b></div>
        <div>Resources <span class="muted">?</span></div>
      </div>
      <div class="muted small">Unsurveyed. Class ${star.cls}: ${SE.starPrior(star)}.
        Nothing about its planets can be known from ${SE.fmtLy(distLy)} away.</div>`;
      const probeStats = SE.designStats(state, SE.presetDesign(state, 'probe'));
      html += probeEnRoute
        ? `<div class="small good">🛰️ Probe en route — it will chart this system and the sky around it.</div>`
        : `<div class="btn-row"><button class="primary" data-act="quick-probe" data-star="${star.id}">🛰️ Send Probe (⛏️ ${SE.fmtNum(probeStats.costMat)})</button></div>`;
    }

    if (shipsInbound.length) {
      html += `<div class="small">🚀 Inbound: ${shipsInbound.map(s => `${SE.escapeHtml(s.name)} (${SE.fmtNum(s.colonists)} souls, ETA ${SE.fmtYear(s.arriveYear)})`).join(', ')}</div>`;
    }

    if (colony) {
      html += colonyBlock(colony, star);
    } else {
      html += `<div class="btn-row"><button class="primary" data-act="open-designer" data-star="${star.id}">🚀 Plan Colony Mission</button></div>`;
    }
    // Megaprojects can go up at ANY charted system — settled, surveyed or
    // merely detected. A watchtower at a star nobody has visited is one of
    // the better ways to see further, so this block is not gated on a colony.
    html += stationBlock(star);
    return html;
  }

  // =====================================================
  // LIGHT LAG (Phase 6) — you manage a memory, not a colony
  // =====================================================
  // Everything under one of these banners is a SNAPSHOT: what the place was
  // when the signal left it. NOTHING below may read the live colony or ship
  // object — SE.colonyReport / SE.shipReport is the only door, and going
  // round it silently gives the Director back the omniscience this whole
  // phase exists to take away. Trajectories are the one exception: Earth can
  // integrate a ballistic path, it just cannot see how the crew is.

  function linkLine(link) {
    const relay = link.relayPosts
      ? ` — ${link.relayPosts} Communication Array${link.relayPosts === 1 ? '' : 's'} on the path, ×${link.relayMult.toFixed(2)}`
      : '';
    return `<div class="small muted" title="Signal speed ${link.speedC.toFixed(2)}c${relay}. Distance is the floor: no technology removes it, only shortens it.">
      📶 ${SE.fmtLy(link.distLy)} · signal ${link.speedC.toFixed(2)}c · <b>${SE.fmtDur(link.lag)}</b> each way, ${SE.fmtDur(link.roundTrip)} round trip${link.relayPosts ? ` · 📡×${link.relayPosts}` : ''}</div>`;
  }

  function reportBanner(rep, link) {
    const age = SE.reportAge(state, rep);
    const stale = age > Math.max(2, link.lag * 1.6);
    return `<div class="small ${stale ? 'warn' : 'muted'}" title="The light that carries this left ${SE.fmtYear(rep.atYear)}. Everything below is what ${SE.escapeHtml(rep.name)} WAS — by now it has had ${SE.fmtDur(age)} to become something else.">
      📡 <b>Dispatch of ${SE.fmtYear(rep.atYear)}</b> — ${SE.fmtDur(age)} old${stale ? ' · overdue' : ''}</div>`;
  }

  // Orders the Director has written that have not landed yet. `skip` drops
  // the kinds a panel already shows in their own context, so the manifest
  // never repeats the focus row or the project row directly above it.
  function ordersBlock(key, skip) {
    const orders = SE.pendingOrdersFor(state, key).filter(o => !skip || !skip.includes(o.kind));
    if (!orders.length) return '';
    let html = `<div class="small" style="margin-top:6px"><b>📨 In transit</b></div>`;
    for (const o of orders) {
      html += `<div class="queue-item small" title="Written ${SE.fmtYear(o.sentYear)}. It cannot be overtaken — only recalled, and the materials that went with it are already gone.">
        ${SE.orderLabel(state, o)} <span class="muted">— arrives ${SE.fmtYear(o.arriveYear)}, ${SE.fmtDur(Math.max(0, o.arriveYear - state.year))}</span>
        <button class="mini" data-act="recall-order" data-order="${o.id}" title="Recall it. Anything already shipped is lost.">✕</button></div>`;
    }
    return html;
  }

  // A place that has been settled but never heard from. All Earth has is a
  // trajectory and a date — which is exactly the point.
  function silentColonyBlock(colony, star, link) {
    const due = SE.nextReportYear(state, SE.colonyKey(colony));
    return `<hr><h3>📡 ${SE.escapeHtml(colony.name)} <span class="muted small">${star.name} · no word yet</span></h3>
      ${linkLine(link)}
      <div class="small muted">A landing was made at ${SE.escapeHtml(star.name)} in ${SE.fmtYear(colony.foundedYear)}. Nothing they have said has reached us.
      ${due !== null ? `The first dispatch is due <b>${SE.fmtYear(due)}</b> — ${SE.fmtDur(Math.max(0, due - state.year))} from now.` : ''}</div>
      ${ordersBlock(SE.colonyKey(colony))}
      <div class="btn-row">
        <button data-act="open-designer" data-star="${star.id}" data-cls="freighter">📦 Send Supplies</button>
        <button data-act="open-designer" data-star="${star.id}">🚀 Send Settlers</button>
      </div>`;
  }

  function colonyBlock(colony, star) {
    const link = SE.commsLinkToColony(state, colony);
    const rep = SE.colonyReport(state, colony);
    if (!rep) return silentColonyBlock(colony, star, link);

    const stage = SE.colonyStage(rep);        // rep carries .population
    const selfSuff = rep.selfSuff;
    const need = Math.max(0, rep.foodNeed - rep.foodProd);
    const yearsLeft = need > 0.001 ? rep.supplies / need : Infinity;
    const routes = state.routes.filter(r => r.colonyId === colony.id);

    let html = `<hr><h3>${stage.icon} ${SE.escapeHtml(rep.name)} <span class="muted small">${stage.name} · est. ${SE.fmtYear(colony.foundedYear)}</span></h3>
      ${linkLine(link)}
      ${reportBanner(rep, link)}
      <div class="stat-grid">
        <div>👥 ${SE.fmtNum(rep.population)}</div>
        <div>😊 ${SE.fmtPct(rep.morale)}</div>
        <div>🏗️ ${SE.fmtNum(rep.infra)}</div>
      </div>
      <div class="small">Self-sufficiency ${bar(selfSuff, selfSuff >= 1 ? 'ok' : '')}<span class="muted">${SE.fmtPct(selfSuff)}</span></div>`;

    // demographics: births vs deaths, family size — the heart of the sim
    if (rep.lastRates) {
      const r = rep.lastRates;
      const net = r.birthsPerYr - r.deathsPerYr;
      const netPct = rep.population > 0 ? net / rep.population : 0;
      html += `<div class="small" title="Births and deaths emerge from age structure, wellbeing and food — as of ${SE.fmtYear(rep.atYear)}">` +
        `👶 ${SE.fmtNum(r.birthsPerYr)}/yr · ⚰️ ${SE.fmtNum(r.deathsPerYr)}/yr · ` +
        `<span class="${net >= 0 ? 'good' : 'bad'}">${net >= 0 ? '+' : ''}${(netPct * 100).toFixed(2)}%/yr</span> · ` +
        `${r.tfr.toFixed(1)} kids/family</div>`;
    }

    if (rep.selfSufficient) {
      html += `<div class="good small">🌱 Fully self-sufficient as of ${SE.fmtYear(rep.atYear)} — no imports needed.</div>`;
    } else {
      // The stock reading is as old as the report, so the burn rate has had
      // that long to eat it. Say so — a "12 years left" from 30 years ago is
      // the single most dangerous number on this panel.
      const spent = Math.max(0, state.year - rep.atYear);
      const cls = rep.starving ? 'bad' : (yearsLeft - spent) < 15 ? 'warn' : '';
      html += `<div class="small ${cls}">📦 Stock ${SE.fmtNum(rep.supplies)} · burn ${SE.fmtNum(need)}/yr · ${rep.starving ? '<b>STARVING — as of ' + SE.fmtYear(rep.atYear) + '</b>' : isFinite(yearsLeft) ? SE.fmtDur(yearsLeft) + ' left <span class="muted">at the time of writing</span>' : ''}</div>`;
      if (!rep.starving && isFinite(yearsLeft) && spent > yearsLeft) {
        html += `<div class="small bad" title="Earth's last picture showed ${SE.fmtDur(yearsLeft)} of stores, and ${SE.fmtDur(spent)} have passed since. Nobody here knows how that ended.">
          ⚠️ Those stores ran out ${SE.fmtDur(spent - yearsLeft)} ago, if nothing reached them.</div>`;
      }
    }
    if (rep.researchOut > 0) html += `<div class="small">🔬 Contributing ${SE.fmtNum(rep.researchOut)}/yr research to Earth.</div>`;

    html += pyramidHtml(rep.demo, rep.population);
    html += focusBlock(colony, rep, link);
    html += projectBlock(colony, rep, link);
    html += ordersBlock(SE.colonyKey(colony), ['focus', 'project', 'project-abandon']);

    if (routes.length) {
      html += `<div class="small"><b>Supply routes:</b></div>`;
      for (const r of routes) {
        const n = state.ships.filter(s => s.routeId === r.id).length;
        html += `<div class="queue-item small">${n} freighter(s) · ${SE.fmtNum(r.load)}/run
          <button class="mini" data-act="toggle-route" data-route="${r.id}">${r.paused ? '▶ resume' : '⏸ pause'}</button>
          <button class="mini" data-act="del-route" data-route="${r.id}">✕</button></div>`;
      }
    }
    html += `<div class="btn-row">
      <button data-act="open-designer" data-star="${star.id}" data-cls="freighter">📦 Send Supplies</button>
      <button data-act="open-designer" data-star="${star.id}">🚀 Send Settlers</button>
    </div>`;
    return html;
  }

  // Focus policy picker (Phase 3a). The weights shown are the EFFECTIVE
  // ones — colonies retrain over a few years, so the numbers slide toward
  // the ordered policy instead of snapping to it.
  const FOCUS_KEYS = [
    { key: 'food', icon: '🌾', label: 'harvest' },
    { key: 'build', icon: '🏗️', label: 'construction' },
    { key: 'research', icon: '🔬', label: 'research' },
    { key: 'wellbeing', icon: '😊', label: 'wellbeing' },
    { key: 'expand', icon: '🌱', label: 'outbound arks' },
  ];

  // The policy shown is the one they were following WHEN THEY WROTE, and the
  // one you pick is a letter — it will not be in force for lag years, and
  // then the crews still take ~14 years to retrain on top of that.
  function focusBlock(colony, rep, link) {
    const cur = SE.focusById[rep.focus] || SE.focusById[SE.DEFAULT_FOCUS];
    const w = rep.focusW || {};
    const progress = rep.focusProgress === undefined ? 1 : rep.focusProgress;
    const ordered = SE.pendingOrdersFor(state, SE.colonyKey(colony)).find(o => o.kind === 'focus');

    let html = `<div class="small" style="margin-top:6px"><b>Focus policy</b>
      <span class="muted">— ${SE.escapeHtml(cur.blurb)}</span></div>
      <div class="btn-row focus-row">`;
    for (const f of SE.COLONY_FOCUSES) {
      const active = f.id === cur.id ? ' active' : '';
      const sent = ordered && ordered.focusId === f.id ? ' sent' : '';
      html += `<button class="focus-btn${active}${sent}" data-act="set-focus" data-colony="${colony.id}"
        data-focus="${f.id}" title="${SE.escapeHtml(f.name)} — ${SE.escapeHtml(f.desc)}&#10;&#10;An order takes ${SE.fmtDur(link.lag)} to reach them, and the crews retrain for years after that.">${f.icon} ${f.name}</button>`;
    }
    html += `</div>`;
    if (ordered) {
      const f = SE.focusById[ordered.focusId];
      html += `<div class="small">📨 <b>${f ? f.icon + ' ' + f.name : 'A new policy'}</b> ordered ${SE.fmtYear(ordered.sentYear)} — reaches them ${SE.fmtYear(ordered.arriveYear)}.</div>`;
    }

    const parts = FOCUS_KEYS
      // outbound arks only mean something once Colonial Shipyards land
      .filter(k => k.key !== 'expand' || state.effects.autoExpand > 0)
      .filter(k => Math.abs((w[k.key] === undefined ? 1 : w[k.key]) - 1) > 0.005)
      .map(k => `<span class="${w[k.key] > 1 ? 'good' : 'bad'}">${k.icon} ${k.label} ×${w[k.key].toFixed(2)}</span>`);
    html += parts.length
      ? `<div class="small">${parts.join(' · ')}</div>`
      : `<div class="small muted">Hands go wherever they are needed.</div>`;
    if (progress < 0.995) {
      html += `<div class="small muted" title="Crews retrain gradually — switching policies costs years, not materials. This reading is itself ${SE.fmtDur(SE.reportAge(state, rep))} old.">
        ${bar(progress)}Retraining ${Math.round(progress * 100)}% <span class="muted">as of ${SE.fmtYear(rep.atYear)}</span></div>`;
    }
    return html;
  }

  // =====================================================
  // AGE PYRAMID (Phase 3c) — the cohort model made visible
  // =====================================================
  // js/demography.js IS the population: 20 five-year bands, half of every
  // band women (BALANCE.demography.femaleFrac), births from the fertile
  // bands, infrastructure from the working-age ones. So draw exactly that —
  // women left, men right, each band coloured by the role it plays in the
  // sim. A century-long voyage or a famine leaves a visible dent here.
  let pyrOpen = true;

  function pyramidHtml(demo, total) {
    if (!Array.isArray(demo)) return '';
    const D = SE.BALANCE.demography, C = SE.BALANCE.colony;
    let max = 0;
    for (const v of demo) if (v > max) max = v;
    if (!(max > 0)) return '';
    let html = `<div class="small pyr-head"><b>Age structure</b>
      <button class="mini" data-act="toggle-pyramid">${pyrOpen ? '▾ hide' : '▸ show'}</button></div>`;
    if (!pyrOpen) return html;

    let rows = '';
    for (let c = demo.length - 1; c >= 0; c--) {
      const w = (demo[c] / max) * 100;
      const age = c * D.cohortYears;
      const worker = c >= C.workFromCohort && c <= C.workToCohort;
      const fertile = c >= D.fertileFromCohort && c <= D.fertileToCohort;
      const cls = worker ? 'work' : c < C.workFromCohort ? 'kid' : 'old';
      const role = fertile ? ' · the women here bear the children' : worker
        ? ' · working age — these hands build' : c < C.workFromCohort ? ' · children' : ' · elders';
      const pct = total > 0 ? (demo[c] / total * 100).toFixed(1) : '0.0';
      rows += `<div class="pyr-row" title="Ages ${age}–${age + D.cohortYears - 1}: ${SE.fmtNum(demo[c])} people (${pct}%)${role}">
        <span class="pyr-half l"><i class="${fertile ? 'fert' : cls}" style="width:${w.toFixed(1)}%"></i></span>
        <span class="pyr-age">${c % 4 === 0 ? age : ''}</span>
        <span class="pyr-half r"><i class="${cls}" style="width:${w.toFixed(1)}%"></i></span>
      </div>`;
    }
    return html + `<div class="pyramid">${rows}</div>
      <div class="small muted pyr-legend">👩 women · 👨 men &nbsp;
        <span class="sw fert"></span>fertile <span class="sw work"></span>working age
        <span class="sw kid"></span>children <span class="sw old"></span>elders</div>`;
  }

  // =====================================================
  // COLONY PROJECTS (Phase 3b)
  // =====================================================
  // Commissioning costs Earth materials NOW and the colony's own building
  // crews for years afterwards — while a project is under way the farms and
  // habitats grow measurably slower, which is the whole point.
  let projOpen = false;

  // Built entirely from the report and from the orders in flight — Earth
  // budgets against the colony it last heard about, which is why the cost
  // quoted here is an estimate and not a bill.
  function projectBlock(colony, rep, link) {
    const P = SE.BALANCE.colony.projects;
    const done = rep.projectsDone || [];
    const queue = rep.projectQueue || [];
    const key = SE.colonyKey(colony);
    const orders = SE.pendingOrdersFor(state, key);
    const ordered = id => orders.find(o => (o.kind === 'project' || o.kind === 'project-abandon') && o.projectId === id);
    // The colony's own labour, as of the report — the ETA is theirs, not ours.
    const rate = rep.buildRate !== undefined ? rep.buildRate * P.laborShare : null;

    let html = `<div class="small proj-head" style="margin-top:6px"><b>🏗️ Projects</b>
      <span class="muted">${done.length}/${SE.PROJECTS.length} built${queue.length ? ` · ${queue.length} under way` : ''} <span title="Everything in this list is as of ${SE.fmtYear(rep.atYear)}">as of ${SE.fmtYear(rep.atYear)}</span></span>
      <button class="mini" data-act="toggle-projects">${projOpen ? '▾ hide' : '▸ manage'}</button></div>`;

    const job = rep.projectJob;
    if (job) {
      const def = SE.projectById[job.id];
      html += `<div class="proj-active small" title="${SE.escapeHtml(def.name)} — ${Math.round(P.laborShare * 100)}% of construction labour was going here instead of into infrastructure when this was written">
        ${def.icon} <b>${def.name}</b>${bar(job.progress / job.work)}
        <span class="muted">${Math.round(job.progress / job.work * 100)}% in ${SE.fmtYear(rep.atYear)}${rep.starving ? ' · <span class="bad">work halted, they were starving</span>' : ''}</span></div>`;
    }
    if (!projOpen) return html;

    const full = queue.length >= P.queueMax;
    for (const p of SE.PROJECTS) {
      const fxText = SE.projectEffectText(p.id);
      const tip = `${p.name} — ${p.desc}\n\n${fxText}`;
      const inTransit = ordered(p.id);
      if (done.includes(p.id)) {
        html += `<div class="proj-row small done" title="${SE.escapeHtml(tip)}">
          <span class="proj-name">✓ ${p.icon} ${p.name}</span>
          <span class="good">${fxText}</span></div>`;
        continue;
      }
      if (inTransit) {
        html += `<div class="proj-row small" title="${SE.escapeHtml(tip)}">
          <span class="proj-name">${p.icon} ${p.name}</span>
          <span class="muted">📨 ${inTransit.kind === 'project' ? 'ordered' : 'recall ordered'} — lands ${SE.fmtYear(inTransit.arriveYear)}</span>
          <button class="mini" data-act="recall-order" data-order="${inTransit.id}"
            title="Recall the order. Anything already shipped is lost.">✕</button></div>`;
        continue;
      }
      if (queue.includes(p.id)) {
        html += `<div class="proj-row small" title="${SE.escapeHtml(tip)}">
          <span class="proj-name">${p.icon} ${p.name}</span>
          <span class="muted">${job && job.id === p.id ? 'under construction' : 'waiting for crews'} <span class="muted">in ${SE.fmtYear(rep.atYear)}</span></span>
          <button class="mini" data-act="abandon-proj" data-colony="${colony.id}" data-proj="${p.id}"
            title="Send word to stop. It takes ${SE.escapeHtml(SE.fmtDur(link.lag))} to reach them; the materials are gone and the work so far is lost.">✕</button></div>`;
        continue;
      }
      // Earth prices the shipment against the colony it last heard about.
      const cost = SE.projectCost(rep, p.id);
      const est = rate > 0 ? cost.work / rate : null;
      const afford = state.materials >= cost.mat;
      html += `<div class="proj-row small" title="${SE.escapeHtml(tip)}">
        <span class="proj-name">${p.icon} ${p.name} <span class="muted">— ${SE.escapeHtml(p.blurb)}</span></span>
        <span class="${afford ? 'muted' : 'bad'}">⛏️ ~${SE.fmtNum(cost.mat)}</span>
        <span class="muted">· ${SE.fmtDur(link.lag)} to reach them${est ? ` · then ~${SE.fmtDur(est)} of local labour` : ''}</span>
        <button class="mini" data-act="commission" data-colony="${colony.id}" data-proj="${p.id}"
          ${afford && !full ? '' : 'disabled'}
          title="${full ? 'They already had all the work they could handle when they last wrote.' : afford ? `Ship the equipment now, sized to the report of ${SE.fmtYear(rep.atYear)}. The crews start when the order lands in ${SE.escapeHtml(SE.fmtYear(state.year + link.lag))}, and the work is sized to the colony that actually exists by then.` : 'Not enough materials on Earth'}">Commission</button></div>`;
    }
    return html;
  }

  // TRAJECTORY IS COMPUTED, LIFE IS REPORTED. Where a ship is and when she
  // arrives are Earth's own arithmetic and are always current. Everything
  // about the people aboard comes from the last telemetry that reached us,
  // and gets older as she recedes.
  function shipPanel(ship) {
    const dest = state.stars[ship.destId];
    const eta = ship.arriveYear - state.year;
    const total = ship.arriveYear - ship.departYear;
    const link = SE.commsLinkToShip(state, ship);
    const rep = SE.shipReport(state, ship);

    let html = `<h2>🚀 ${SE.escapeHtml(ship.name)}</h2>
      <div class="muted">${ship.label}${ship.colonial ? ' (colonial)' : ''} · ${ship.returning ? 'returning to Earth from' : 'bound for'} ${dest.name}</div>
      <div class="small">${bar(1 - eta / Math.max(0.01, total))}ETA ${SE.fmtYear(ship.arriveYear)} — ${SE.fmtDur(Math.max(0, eta))}</div>
      ${ship.laneBoost > 1 ? `<div class="small good" title="Mass drivers along this route threw her on her way when she launched. Resolved at departure — a driver finished mid-crossing cannot reach back.">⌁ Driver lane ×${ship.laneBoost.toFixed(2)} on this crossing</div>` : ''}
      ${link.lag > 0.05 ? linkLine(link) : ''}`;

    if (!rep) {
      html += `<div class="small muted">📡 Nothing she has sent has reached us yet. Her course is ours to compute; her people are not.</div>
        <div class="btn-row"><button data-act="focus-ship">🔭 Follow</button></div>`;
      return html;
    }
    if (link.lag > 0.05) html += reportBanner(rep, link);

    html += `<div class="stat-grid">
        <div>⚡ ${(ship.speedC * 100).toFixed(1)}% c</div>
        <div>🛡️ ${Math.round(rep.hull)}/${Math.round(rep.hullMax)}</div>
        ${ship.cls === 'colony' ? `<div>👥 ${SE.fmtNum(rep.colonists)}</div><div>🛋️ comfort ${Math.round(rep.comfort)}</div>` : ''}
        <div>📦 ${SE.fmtNum(rep.supplies)}</div>
      </div>`;
    if (ship.cls === 'colony') {
      const use = rep.colonists * SE.CONST.SHIP_USE_PER_COLONIST_YR * state.effects.consumption * (ship.consumptionMult || 1);
      const yrs = use > 0 ? rep.supplies / use : Infinity;
      // What was left when she wrote, minus what she has burned since.
      const spent = Math.max(0, state.year - rep.atYear);
      const enough = yrs - spent >= eta;
      html += `<div class="small ${enough ? 'good' : 'bad'}">Supplies for ${isFinite(yrs) ? SE.fmtDur(yrs) : '∞'} as of ${SE.fmtYear(rep.atYear)}${spent > 0.5 ? ` — ${SE.fmtDur(spent)} of that is already burned` : ''}, against ${SE.fmtDur(Math.max(0, eta))} still to fly.</div>`;
      if (rep.lastRates) {
        const r = rep.lastRates;
        html += `<div class="small muted" title="Life aboard: births and deaths from the ship's age structure and comfort, as of ${SE.fmtYear(rep.atYear)}">` +
          `👶 ${SE.fmtNum(r.birthsPerYr)}/yr · ⚰️ ${SE.fmtNum(r.deathsPerYr)}/yr · ${r.tfr.toFixed(1)} kids/family aboard</div>`;
      }
      // the founding generation ages and dies en route — watch it happen
      html += pyramidHtml(rep.demo, rep.colonists);
    }
    html += ordersBlock(SE.shipKey(ship));
    html += `<div class="btn-row"><button data-act="focus-ship">🔭 Follow</button></div>`;
    return html;
  }

  function bindSelectionActions(box) {
    box.querySelectorAll('[data-act]').forEach(btn => {
      const act = btn.dataset.act;
      btn.onclick = () => {
        if (act === 'toggle-sol') {
          solOpen = !solOpen;
          UI.renderSelection(true);
        } else if (act === 'toggle-inset') {
          SE.render.toggleSolInset();
          UI.renderSelection(true);
        } else if (act === 'show-site') {
          state.selected = { type: 'site', id: btn.dataset.site };
          UI.renderSelection(true);
        } else if (act === 'show-sol') {
          state.selected = { type: 'star', id: 0 };
          UI.renderSelection(true);
        } else if (act === 'show-star') {
          const star = state.stars[parseInt(btn.dataset.star, 10)];
          state.selected = { type: 'star', id: star.id };
          UI.centerOn(star.x, star.y, Math.max(state.camera.zoom, 1.6));
          UI.renderSelection(true);
        } else if (act === 'toggle-works') {
          worksOpen = !worksOpen;
          UI.renderSelection(true);
        } else if (act === 'toggle-stations') {
          stationsOpen = !stationsOpen;
          UI.renderSelection(true);
        } else if (act === 'commission-station') {
          const starId = parseInt(btn.dataset.star, 10);
          const res = SE.commissionStation(state, starId, btn.dataset.station);
          if (!res.ok) SE.notify(state, res.msg, 'bad');
          else {
            const d = SE.stationById[btn.dataset.station];
            SE.notify(state, `${state.stars[starId].name}: ${d.name} commissioned`, 'info');
          }
          UI.renderSelection(true); UI.renderTopBar();
        } else if (act === 'abandon-station') {
          const starId = parseInt(btn.dataset.star, 10);
          const d = SE.stationById[btn.dataset.station];
          if (d && confirm(`Abandon the ${d.name} works at ${state.stars[starId].name}? The materials are spent and the work so far is lost.`)) {
            SE.abandonStation(state, starId, btn.dataset.station);
          }
          UI.renderSelection(true);
        } else if (act === 'commission-site') {
          const res = SE.commissionSite(state, btn.dataset.site);
          if (!res.ok) SE.notify(state, res.msg, 'bad');
          else {
            const s = SE.siteById[btn.dataset.site];
            SE.notify(state, `${s.name}: ${SE.siteStageName(s.id, SE.siteLevel(state, s.id) + 1)} commissioned`, 'info');
          }
          UI.renderSelection(true); UI.renderTopBar();
        } else if (act === 'abandon-site') {
          const s = SE.siteById[btn.dataset.site];
          if (s && confirm(`Abandon the works at ${s.name}? The materials are spent and the work so far is lost.`)) {
            SE.abandonSite(state, btn.dataset.site);
          }
          UI.renderSelection(true);
        } else if (act === 'open-designer') {
          UI.openDesigner(btn.dataset.star ? parseInt(btn.dataset.star, 10) : null, btn.dataset.cls || null);
        } else if (act === 'open-research') {
          UI.openTechScreen();
        } else if (act === 'quick-probe') {
          const starId = parseInt(btn.dataset.star, 10);
          const stats = SE.designStats(state, SE.presetDesign(state, 'probe'));
          stats.name = 'Probe ' + state.stars[starId].name;
          stats.destId = starId;
          const res = SE.orderShip(state, stats);
          if (!res.ok) SE.notify(state, res.msg, 'bad');
          UI.renderSelection(true);
        } else if (act === 'upgrade-yard') {
          const res = SE.upgradeShipyard(state);
          if (!res.ok) SE.notify(state, res.msg, 'bad');
          UI.renderSelection(true); UI.renderTopBar();
        } else if (act === 'toggle-route') {
          const r = state.routes.find(x => x.id === btn.dataset.route);
          if (r) r.paused = !r.paused;
          UI.renderSelection(true);
        } else if (act === 'del-route') {
          state.routes = state.routes.filter(x => x.id !== btn.dataset.route);
          SE.notify(state, 'Route removed. Freighters will decommission on return.', 'info');
          UI.renderSelection(true);
        } else if (act === 'set-focus') {
          // A policy is not a switch you flip — it is a letter you write.
          const c = state.colonies.find(x => x.id === btn.dataset.colony);
          const f = SE.focusById[btn.dataset.focus];
          if (c && f) {
            const res = SE.issueOrder(state, 'focus', { colonyId: c.id, focusId: f.id, name: c.name });
            if (!res.ok) SE.notify(state, res.msg, 'bad');
            else SE.notify(state, res.instant
              ? `${c.name}: ${f.name} focus adopted`
              : `${c.name}: ${f.name} focus ordered — ${SE.fmtDur(res.order.lag)} to reach them`, 'info');
          }
          UI.renderSelection(true); UI.renderTab(true);
        } else if (act === 'toggle-projects') {
          projOpen = !projOpen;
          UI.renderSelection(true);
        } else if (act === 'toggle-pyramid') {
          pyrOpen = !pyrOpen;
          UI.renderSelection(true);
        } else if (act === 'commission') {
          // Earth pays and loads the freighter now; the crews out there start
          // when the order lands, which is the whole point of the phase.
          const c = state.colonies.find(x => x.id === btn.dataset.colony);
          const p = SE.projectById[btn.dataset.proj];
          const res = c ? SE.issueOrder(state, 'project', { colonyId: c.id, projectId: p.id, name: c.name })
            : { ok: false, msg: 'No colony.' };
          if (!res.ok) SE.notify(state, res.msg, 'bad');
          else SE.notify(state, res.instant
            ? `${c.name}: ${p.name} commissioned`
            : `${c.name}: ${p.name} ordered — the order lands ${SE.fmtYear(res.order.arriveYear)}`, 'info');
          UI.renderSelection(true); UI.renderTopBar();
        } else if (act === 'abandon-proj') {
          const c = state.colonies.find(x => x.id === btn.dataset.colony);
          const p = SE.projectById[btn.dataset.proj];
          const lag = c ? SE.commsLagToColony(state, c) : 0;
          if (c && confirm(`Send word to abandon ${p.name} at ${c.name}?\n\nThe order takes ${SE.fmtDur(lag)} to reach them, and by then it may already be finished. The materials are spent either way and the work so far is lost.`)) {
            const res = SE.issueOrder(state, 'project-abandon', { colonyId: c.id, projectId: p.id, name: c.name });
            if (!res.ok) SE.notify(state, res.msg, 'bad');
          }
          UI.renderSelection(true);
        } else if (act === 'recall-order') {
          SE.cancelOrder(state, btn.dataset.order);
          UI.renderSelection(true);
        } else if (act === 'focus-ship') {
          const ship = state.ships.find(s => s.id === state.selected.id);
          if (ship) { const p = SE.shipPos(state, ship); UI.centerOn(p.x, p.y, Math.max(state.camera.zoom, 2)); }
        }
      };
    });
  }

  // =====================================================
  // RIGHT PANEL — tabs
  // =====================================================
  UI.initTabs = function () {
    document.querySelectorAll('#tab-bar button').forEach(b => {
      b.onclick = () => {
        activeTab = b.dataset.tab;
        document.querySelectorAll('#tab-bar button').forEach(x => x.classList.toggle('active', x === b));
        UI.renderTab(true);
      };
    });
  };

  UI.renderTab = function (force) {
    const box = el('tab-content');
    if (!force && pressHeldIn(box)) return;
    if (force) invalidateHtml(box);
    if (activeTab === 'chronicle') { renderChronicle(box, force); return; }
    if (activeTab === 'log') { renderLog(box, force); return; }
    const html = activeTab === 'fleet' ? fleetHtml() : coloniesHtml();
    if (setHtml(box, html)) bindTabActions(box);
  };

  function fleetHtml() {
    if (!state.ships.length && !state.buildQueue.length) {
      return `<div class="muted">No ships. Select Earth and open the ship designer to begin.</div>`;
    }
    let html = '';
    if (state.buildQueue.length) {
      html += `<b>Under construction</b>`;
      state.buildQueue.forEach(o => {
        html += `<div class="list-item">${SE.escapeHtml(o.design.name)} <span class="muted small">${o.design.label}</span>${bar(o.progress / o.totalYears)}</div>`;
      });
    }
    const groups = [['colony', '🟠 Generation ships'], ['freighter', '🟢 Freighters'], ['probe', '🔵 Probes']];
    for (const [cls, label] of groups) {
      const ships = state.ships.filter(s => s.cls === cls);
      if (!ships.length) continue;
      html += `<b>${label}</b>`;
      for (const s of ships) {
        const dest = state.stars[s.destId];
        const eta = Math.max(0, s.arriveYear - state.year);
        html += `<div class="list-item clickable" data-ship="${s.id}">
          ${SE.escapeHtml(s.name)} <span class="muted small">${s.returning ? '↩ Earth' : '→ ' + dest.name} · ${SE.fmtDur(eta)}</span>
          ${s.cls === 'colony' ? `<span class="small">👥 ${SE.fmtNum(s.colonists)}</span>` : ''}
        </div>`;
      }
    }
    return html;
  }

  function coloniesHtml() {
    if (!state.colonies.length) return `<div class="muted">No colonies yet. Send a generation ship to a promising star.<br><br>💡 Tip: probe first. A telescope gives you a name and a spectral class; only a probe tells you whether anyone could live there — and it pushes the chart further out while it's at it.</div>`;
    // Sorted by the population Earth BELIEVES each colony has — a list built
    // from live numbers would leak exactly what the panels refuse to show.
    let html = '';
    const rows = state.colonies.map(c => ({ c, rep: SE.colonyReport(state, c) }));
    rows.sort((a, b) => (b.rep ? b.rep.population : -1) - (a.rep ? a.rep.population : -1));
    for (const { c, rep } of rows) {
      const star = state.stars[c.starId];
      if (!rep) {
        const due = SE.nextReportYear(state, SE.colonyKey(c));
        html += `<div class="list-item clickable" data-colony-star="${c.starId}">
          <b>📡 ${SE.escapeHtml(c.name)}</b> <span class="muted small">${star.name}</span><br>
          <span class="small muted">Landed ${SE.fmtYear(c.foundedYear)} · no word yet${due !== null ? ` · first dispatch due ${SE.fmtYear(due)}` : ''}</span>
        </div>`;
        continue;
      }
      const stage = SE.colonyStage(rep);
      const foc = SE.focusById[rep.focus] || SE.focusById[SE.DEFAULT_FOCUS];
      const built = (rep.projectsDone || []).map(id => (SE.projectById[id] || {}).icon || '').join('');
      const age = SE.reportAge(state, rep);
      html += `<div class="list-item clickable" data-colony-star="${c.starId}">
        <b>${stage.icon} ${SE.escapeHtml(rep.name)}</b> <span class="muted small">${star.name}</span>
        <span class="small" title="Focus: ${SE.escapeHtml(foc.name)} — ${SE.escapeHtml(foc.blurb)}">${foc.id === SE.DEFAULT_FOCUS ? '' : foc.icon}</span>
        <span class="small" title="${built ? 'Projects built here' : ''}">${built}</span>
        ${(rep.projectQueue || []).length ? `<span class="small" title="${SE.escapeHtml((SE.projectById[rep.projectQueue[0]] || {}).name || '')} under construction">🏗️</span>` : ''}<br>
        <span class="small">👥 ${SE.fmtNum(rep.population)} · ${stage.name} ·
        ${rep.starving ? '<span class="bad">STARVING</span>' : rep.selfSufficient ? '<span class="good">self-sufficient</span>' : SE.fmtPct(rep.selfSuff) + ' self-suff.'}</span>
        <span class="small muted" title="Everything on this line is what ${SE.escapeHtml(rep.name)} was in ${SE.fmtYear(rep.atYear)}">📡 ${SE.fmtDur(age)} old</span>
      </div>`;
    }
    return html;
  }

  // A line filed under the year Earth HEARD it. `L.sent` is set by
  // js/comms.js when the entry crossed light-years to get here: the stamp is
  // the difference between "this happened" and "we found out".
  function logLine(L) {
    const dispatch = L.sent !== undefined
      ? `<span class="log-sent" title="Sent ${SE.fmtYear(L.sent)} \u2014 this news took ${SE.escapeHtml(SE.fmtDur(L.year - L.sent))} to reach Earth">\ud83d\udce1${SE.fmtYear(L.sent)}</span>`
      : '';
    return `<div class="log-line ${L.kind}"><span class="log-year">${SE.fmtYear(L.year)}</span>${dispatch} ${L.msg}</div>`;
  }

  let lastLogLen = 0;
  function renderLog(box, force) {
    if (!force && !state.logDirty && lastLogLen === state.logs.length) return;
    state.logDirty = false; lastLogLen = state.logs.length;
    let html = '';
    for (let i = state.logs.length - 1; i >= 0 && i > state.logs.length - 120; i--) {
      const L = state.logs[i];
      html += logLine(L);
    }
    setHtml(box, `<div class="log-scroll">${html}</div>`);
  }

  // =====================================================
  // CHRONICLE TAB — directives, history graphs, timeline
  // =====================================================
  // Full DOM rebuild only when the signature changes (new chronicle entry,
  // history sample, directive change, or filter click); between rebuilds
  // only the directive progress bars are touched, so chart hover and
  // timeline scroll survive the sim ticking underneath.
  let chronFilter = 'all';
  let chronSig = '';

  function renderChronicle(box, force) {
    const D = state.directives || { active: [], done: 0, failed: 0 };
    const H = state.history;
    const sig = [
      state.chronicle ? state.chronicle.length : 0,
      D.active.map(d => d.id).join(','), D.done, D.failed,
      H ? H.years.length : 0, chronFilter, !!state.autoDirectives,
    ].join('|');
    if (!force && sig === chronSig && box.querySelector('.chron-scroll')) {
      updateDirectiveBars(box);
      return;
    }
    chronSig = sig;

    // Standing orders: directives cost nothing to fail, so a Director who
    // has stopped reading them can delegate — offers are then accepted where
    // they are generated and the clock never stops (js/decisions.js).
    const auto = !!state.autoDirectives;
    let html = `<div class="dir-head"><b>📋 Assembly Directives</b>
      <button class="mini ${auto ? 'active' : ''}" data-act="toggle-autodir"
        title="${auto
          ? 'Standing orders are in force: every offer is accepted automatically and the simulation never pauses for one. Click to go back to being asked.'
          : 'Delegate the Assembly: accept every future directive automatically, without pausing the simulation. Directives are penalty-free, so the only thing you give up is the choice.'}">${auto ? '⚡ Auto-accept: ON' : '⚡ Auto-accept: off'}</button></div>`;
    if (auto) html += `<div class="muted small">Standing orders — offers are accepted as they arrive and never stop the clock.</div>`;
    if (!D.active.length) {
      html += `<div class="muted small">None active. The Assembly makes offers every decade or two — accept when the reward is worth the stretch.</div>`;
    }
    for (const d of D.active) {
      const p = SE.directiveProgress(state, d);
      const yrsLeft = Math.max(0, Math.ceil(d.deadlineYear - state.year));
      html += `<div class="dir-item" data-dir="${d.id}">
        <div>${d.icon} <b>${SE.escapeHtml(d.name)}</b> <span class="muted small">by ${d.deadlineYear} · ${yrsLeft} yrs left</span></div>
        <div class="small">${SE.escapeHtml(d.text)}</div>
        <div class="bar"><div class="bar-fill ${p.pct >= 1 ? 'ok' : ''}" style="width:${p.pct * 100}%"></div></div>
        <div class="small muted"><span class="dir-cur">${SE.fmtNum(p.cur)}</span> / ${SE.fmtNum(d.target)} · reward: ${SE.rewardText(d.reward)}</div>
      </div>`;
    }
    if (D.done || D.failed) html += `<div class="small muted">Record: ✓ ${D.done} fulfilled · ✕ ${D.failed} lapsed</div>`;

    html += `<hr><b>📈 A Thousand Years</b>
      <div class="chron-legend small muted"><span class="chip" style="background:#6fb7ff"></span>Earth&nbsp;&nbsp;<span class="chip" style="background:#ffb56c"></span>Offworld</div>
      <canvas id="ch-pop" class="chron-chart" height="92"></canvas>
      <div class="chron-cap small muted">Population — log scale</div>
      <canvas id="ch-col" class="chron-chart" height="64"></canvas>
      <div class="chron-cap small muted">Colonies</div>
      <canvas id="ch-res" class="chron-chart" height="64"></canvas>
      <div class="chron-cap small muted">Research per year</div>`;

    html += `<hr><b>🏛️ Chronicle</b>
      <div class="chron-filters">${[['all', 'All'], ['milestone', '🏁 Milestones'], ['danger', '⚠️ Perils'], ['launch', '🚀 Launches']]
        .map(([k, l]) => `<button class="mini ${chronFilter === k ? 'active' : ''}" data-cfilter="${k}">${l}</button>`).join('')}</div>`;
    const entries = (state.chronicle || []).filter(e => chronFilter === 'all' || e.kind === chronFilter);
    html += `<div class="log-scroll chron-scroll">`;
    if (!entries.length) html += `<div class="muted small">Nothing recorded yet.</div>`;
    for (let i = entries.length - 1; i >= 0 && i > entries.length - 150; i--) {
      const L = entries[i];
      html += logLine(L);
    }
    html += `</div>`;

    setHtml(box, html);
    box.querySelectorAll('[data-cfilter]').forEach(b => {
      b.onclick = () => { chronFilter = b.dataset.cfilter; renderChronicle(box, true); };
    });
    const autoBtn = box.querySelector('[data-act="toggle-autodir"]');
    if (autoBtn) autoBtn.onclick = () => { UI.setAutoDirectives(!state.autoDirectives); };
    drawChronCharts(box);
  }

  function updateDirectiveBars(box) {
    if (!state.directives) return;
    for (const d of state.directives.active) {
      const item = box.querySelector(`[data-dir="${d.id}"]`);
      if (!item) continue;
      const p = SE.directiveProgress(state, d);
      const fill = item.querySelector('.bar-fill');
      if (fill) fill.style.width = (p.pct * 100) + '%';
      const cur = item.querySelector('.dir-cur');
      if (cur) cur.textContent = SE.fmtNum(p.cur);
    }
  }

  // Minimal line charts on canvas: 2px series lines, hairline grid, muted
  // ink for all text (identity comes from the legend chips above), and a
  // crosshair+readout on hover. One y-axis per chart, always.
  function drawChronCharts(box) {
    const H = state.history;
    const mkChart = (id, series, opts) => {
      const canvas = box.querySelector('#' + id);
      if (!canvas) return;
      chronChart(canvas, H, series, opts || {});
    };
    if (!H || H.years.length < 2) return;
    mkChart('ch-pop', [
      { vals: H.earth, color: '#6fb7ff', label: 'Earth' },
      { vals: H.off, color: '#ffb56c', label: 'Offworld' },
    ], { log: true });
    mkChart('ch-col', [{ vals: H.cols, color: '#6fb7ff', label: 'Colonies' }], { integer: true });
    mkChart('ch-res', [{ vals: H.res, color: '#6fb7ff', label: 'Research' }], {});
  }

  function chronChart(canvas, H, series, opts) {
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.offsetWidth || 300;
    const cssH = parseInt(canvas.getAttribute('height'), 10) || 70;
    canvas.width = cssW * dpr; canvas.height = cssH * dpr;
    canvas.style.height = cssH + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const n = H.years.length;
    const tf = opts.log ? (v) => Math.log10(1 + Math.max(0, v)) : (v) => v;
    let yMax = -Infinity;
    for (const s of series) for (const v of s.vals) yMax = Math.max(yMax, tf(v));
    if (!isFinite(yMax) || yMax <= 0) yMax = 1;
    const padL = 2, padR = 2, padT = 12, padB = 12;
    const X = (i) => padL + (n <= 1 ? 0 : (i / (n - 1)) * (cssW - padL - padR));
    const Y = (v) => padT + (1 - tf(v) / yMax) * (cssH - padT - padB);

    const draw = (hoverI) => {
      ctx.clearRect(0, 0, cssW, cssH);
      // recessive grid: three hairlines
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 1;
      for (let g = 1; g <= 3; g++) {
        const gy = padT + (g / 4) * (cssH - padT - padB);
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(cssW - padR, gy); ctx.stroke();
      }
      // series
      for (const s of series) {
        ctx.strokeStyle = s.color; ctx.lineWidth = 2;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const y = Y(s.vals[i]);
          if (i === 0) ctx.moveTo(X(i), y); else ctx.lineTo(X(i), y);
        }
        ctx.stroke();
      }
      // axis text: start / end year, muted ink
      ctx.fillStyle = '#8291b3'; ctx.font = '9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(SE.fmtYear(H.years[0]), padL, cssH - 2);
      ctx.textAlign = 'right';
      ctx.fillText(SE.fmtYear(H.years[n - 1]), cssW - padR, cssH - 2);
      // hover crosshair + readout
      if (hoverI !== null && hoverI !== undefined) {
        const hx = X(hoverI);
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(hx, padT - 4); ctx.lineTo(hx, cssH - padB); ctx.stroke();
        for (const s of series) {
          ctx.fillStyle = s.color;
          ctx.beginPath(); ctx.arc(hx, Y(s.vals[hoverI]), 3, 0, Math.PI * 2); ctx.fill();
        }
        const fmt = (v) => opts.integer ? String(Math.round(v)) : SE.fmtNum(v);
        const text = SE.fmtYear(H.years[hoverI]) + ' · '
          + series.map(s => fmt(s.vals[hoverI])).join(' / ');
        ctx.fillStyle = '#c6d4ee'; ctx.font = '10px monospace';
        ctx.textAlign = hoverI > n / 2 ? 'right' : 'left';
        ctx.fillText(text, hoverI > n / 2 ? cssW - padR - 2 : padL + 2, 9);
      } else {
        // resting readout: latest value(s), muted
        const fmt = (v) => opts.integer ? String(Math.round(v)) : SE.fmtNum(v);
        ctx.fillStyle = '#8291b3'; ctx.font = '10px monospace'; ctx.textAlign = 'right';
        ctx.fillText(series.map(s => fmt(s.vals[n - 1])).join(' / '), cssW - padR - 2, 9);
      }
    };
    draw(null);
    canvas.onmousemove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const i = Math.round(((e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)) * (n - 1));
      draw(SE.clamp(i, 0, n - 1));
    };
    canvas.onmouseleave = () => draw(null);
  }

  function bindTabActions(box) {
    box.querySelectorAll('[data-ship]').forEach(div => {
      div.onclick = () => {
        state.selected = { type: 'ship', id: div.dataset.ship };
        const ship = state.ships.find(s => s.id === div.dataset.ship);
        if (ship) { const p = SE.shipPos(state, ship); UI.centerOn(p.x, p.y); }
        UI.renderSelection(true);
      };
    });
    box.querySelectorAll('[data-colony-star]').forEach(div => {
      div.onclick = () => {
        const starId = parseInt(div.dataset.colonyStar, 10);
        state.selected = { type: 'star', id: starId };
        const star = state.stars[starId];
        UI.centerOn(star.x, star.y);
        UI.renderSelection(true);
      };
    });
  }

  // =====================================================
  // RESEARCH ARCHIVE — full-screen tech tree
  // =====================================================
  // Two surfaces, and the split is the whole design:
  //
  //   THE GRID is navigation. Columns are branches, rows are tiers, and a
  //   TILE carries only what you need to choose one: its name, at most two
  //   effect chips, and its state. It never carries prose.
  //
  //   THE RAIL is the answer. Selecting a tile fills it with everything the
  //   tile dropped — the flavour, every effect rendered from `fx` WITH ITS
  //   AGGREGATION ("adds" vs "a later tier replaces this"), every part and
  //   every Sol/Works stage it opens with that thing's own stats, the
  //   prerequisites, the evidence bill, and the commit button.
  //
  // NOTHING in either surface is a hand-typed number. Effects come from
  // SE.techFxLabel and unlocks from SE.techUnlockDetails (js/tech.js), which
  // is what stops a card from drifting away from the data it describes. The
  // harness `archive` report prints exactly these lines and fails on a tech
  // whose payload the player cannot see.
  //
  // Rendered fully on open and whenever research state changes; between
  // changes only the active tile's gauge and the header readouts are
  // touched, so selection and scroll survive the sim ticking underneath.
  let techScreenOpen = false;
  let techScreenSig = '';
  let techSel = null;        // tech id shown in the rail
  let techView = 'avail';    // 'avail' | 'all' | a branch name
  let techSearch = '';       // lower-cased query; overrides the view filter

  const BRANCH_BLURBS = {
    Propulsion: 'Drives, and every doctrine that shaves a decade off a crossing',
    Structures: 'Hulls, shipyard levels, slipways, colony construction',
    Habitation: 'How many souls per hull — and how whole they arrive',
    Biotech: 'Colony food & habitability — the road to independence',
    Industry: 'What the programme can afford to build',
    Communications: 'Science, the chart, and how old the news is',
  };
  const TIER_NUMERALS = ['I', 'II', 'III', 'IV', 'V'];

  UI.openTechScreen = function () {
    techScreenOpen = true;
    el('tech-screen').classList.add('open');
    renderTechScreen();
  };
  UI.closeTechScreen = function () {
    techScreenOpen = false;
    const box = el('tech-screen');
    box.classList.remove('open');
    box.innerHTML = '';
  };
  UI.toggleTechScreen = function () {
    if (techScreenOpen) UI.closeTechScreen(); else UI.openTechScreen();
  };

  // The signature is what decides whether the whole screen re-renders. It
  // has to include everything that can change a TILE'S STATE, which since
  // Phase 7 includes field data crossing a commissioning threshold and a
  // discovery putting a new node on the tree.
  function techSignature() {
    let avail = 0, blocked = 0;
    for (const t of SE.TECHS) {
      if (!SE.techVisible(state, t)) continue;
      if (SE.canResearch(state, t)) avail++;
      else if (SE.techBlockedByData(state, t)) blocked++;
    }
    const r = state.research;
    return [state.researched.length, r.active.join(','), r.queue.join(','),
      r.queueStalled || '', SE.researchSlots(state),
      (state.techFound || []).length, avail, blocked,
      Object.keys(r.commissioned || {}).length].join(':');
  }

  // One tech's state, computed once and used by both surfaces.
  function techState(t) {
    if (state.researched.includes(t.id)) return 'done';
    if (state.research.active.includes(t.id)) return 'active';
    if (SE.techForeclosed(state, t)) return 'lost';
    // On the road but not yet started — it outranks 'avail' because what the
    // player needs to see is that it is already spoken for.
    if ((state.research.queue || []).includes(t.id)) return 'queued';
    if (SE.canResearch(state, t)) return 'avail';
    if (SE.techBlockedByData(state, t)) return 'needdata';
    return 'locked';
  }

  // The three evidence gauges. These are the half of the Archive that the
  // labs cannot produce, so they read as what they are: a summary of what
  // the programme has actually been doing.
  function fieldGaugesHtml() {
    const pools = SE.fieldPools(state);
    const rates = SE.fieldRates(state);
    return SE.FIELDS.map(f => `<span class="ts-field" title="${SE.escapeHtml(f.name)} — ${SE.escapeHtml(f.blurb)}.&#10;&#10;${SE.escapeHtml(f.desc)}">
        <span class="ts-field-icon">${f.icon}</span>
        <span class="mono ts-field-n">${SE.fmtNum(pools[f.id] || 0)}</span>
        <span class="muted ts-field-r">+${(rates[f.id] || 0).toFixed(2)}/yr</span>
      </span>`).join('');
  }

  // The share one front gets, and what the split is costing. With a single
  // front (the default, and the whole early game) the tax term is ×1.00 and
  // the line reads exactly as it always did.
  function frontShare(rates) {
    const n = SE.activeResearch(state).length;
    if (!n) return rates.research;
    return rates.research * SE.researchParallelEff(n) / n;
  }

  function techHeaderStatsHtml(rates) {
    const r = state.research;
    const cap = SE.researchStockpileCap(state);
    const slots = SE.researchSlots(state);
    const share = frontShare(rates);
    let status;
    if (r.active.length) {
      status = r.active.map(id => {
        const t = SE.techById[id];
        const banked = SE.researchProgress(state, id);
        const eta = share > 0 ? (t.cost - banked) / share : Infinity;
        return `<span class="ts-front"><b>${SE.escapeHtml(t.name)}</b>
          <span class="mono">${SE.fmtNum(banked)}/${SE.fmtNum(t.cost)}</span>
          <span class="muted">~${isFinite(eta) ? SE.fmtDur(eta) : '—'}</span></span>`;
      }).join('');
    } else {
      status = `<span class="warn">No active programme — output banks into a stockpile (${SE.fmtNum(r.stockpile || 0)} / ${SE.fmtNum(cap)}), then is wasted.</span>`;
    }
    // Breadth is a thing you BUILT, and it is taxed — say both, always, or a
    // player who unlocks a second front never learns what it cost them.
    const slotTitle = `The Archive can run ${slots} programme${slots === 1 ? '' : 's'} at once`
      + (slots < SE.BALANCE.research.slotsMax ? ` (up to ${SE.BALANCE.research.slotsMax}, bought with the Communications spine and Research Stations)` : '')
      + `.&#10;Each extra front costs ${Math.round(SE.BALANCE.research.parallelTax * 100)}% of the TOTAL output, and what is left is split evenly — two roads at once always land later than two roads in a row.`;
    const slotChip = `<span class="ts-slots" title="${slotTitle}">🧵 ${r.active.length}/${slots}${
      r.active.length > 1 ? ` <span class="warn">×${SE.researchParallelEff(r.active.length).toFixed(2)}</span>` : ''}</span>`;

    return `<span class="mono">${SE.fmtNum(rates.research)}/yr</span>
      <span class="muted small">(${SE.fmtNum(rates.colonyResearch)}/yr from colonies)</span>
      ${slotChip}
      <span class="ts-sep"></span><span id="ts-status">${status}</span>`;
  }

  // ---------- the road ----------
  // The queue is shown as a strip under the header because it is a standing
  // commitment, not a property of whatever tile happens to be selected.
  function techQueueHtml() {
    const q = state.research.queue || [];
    if (!q.length) return '';
    const stalled = state.research.queueStalled;
    const items = q.map((id, i) => {
      const t = SE.techById[id] || { name: id };
      const isStall = stalled === id;
      return `<span class="ts-q${isStall ? ' stalled' : ''}" title="${isStall
        ? 'The road stops here — this is a doctrine, and a fork is never committed for you'
        : 'Queued: it starts as soon as a front frees up'}">
        <span class="ts-q-n">${i + 1}</span>${SE.escapeHtml(t.name)}
        <button class="ts-q-x" data-unqueue="${id}" title="Take it off the road">✕</button></span>`;
    }).join('');
    return `<div id="ts-queue">
      <span class="ts-q-label" title="Programmes waiting for a free front, in order. The road never commits a doctrine — it parks at the fork and waits to be asked.">⏩ The road</span>
      ${items}
      <button class="ts-q-clear" id="ts-q-clear" title="Clear the whole road">clear</button>
    </div>`;
  }

  // Field-data cost chips: green once the evidence is in hand, amber with
  // the shortfall and an ETA at the current rate while it is not. The ETA
  // is the whole point — a locked frontier tech should read as a to-do
  // list ("go and survey something"), never as a wall.
  function dataCostHtml(t) {
    const cost = SE.techDataCost(t);
    if (!cost) return '';
    const paid = SE.techDataPaid(state, t);
    const short = SE.techDataShortfall(state, t);
    const chips = Object.keys(cost).map(k => {
      const f = SE.fieldById[k];
      const gap = short && short[k];
      const cls = paid ? 'paid' : gap ? 'short' : 'have';
      const tail = paid ? ' paid' : gap ? ` <span class="ts-gap">(${SE.fmtNum(gap)} short)</span>` : ' ✓';
      return `<span class="ts-data ${cls}" title="${SE.escapeHtml(f.name)} — ${SE.escapeHtml(f.blurb)}">${f.icon} ${SE.fmtNum(cost[k])}${tail}</span>`;
    }).join('');
    let note = '';
    if (!paid && short) {
      const eta = SE.techDataEta(state, t);
      note = `<div class="ts-data-eta">${isFinite(eta)
        ? `~${SE.fmtDur(eta)} of evidence at the current rate`
        : 'Nothing in the programme is producing this — go and do the thing'}</div>`;
    }
    return `<div class="ts-datas">${chips}</div>${note}`;
  }

  function doctrineHtml(t) {
    if (!t.doctrine) return '';
    const d = SE.doctrineById[t.doctrine] || { icon: '⚖️', name: t.doctrine, question: '' };
    const chosen = SE.doctrineChosen(state, t.doctrine);
    const rivals = SE.doctrineRivals(t).map(x => x.name).join(', ');
    if (chosen && chosen.id === t.id) {
      return `<div class="ts-doctrine taken">${d.icon} <b>${d.name}</b> — this road was taken. ${SE.escapeHtml(rivals)} never will be.</div>`;
    }
    if (chosen) {
      return `<div class="ts-doctrine lost">${d.icon} <b>${d.name}</b> — foreclosed. The Assembly committed to ${SE.escapeHtml(chosen.name)}.</div>`;
    }
    return `<div class="ts-doctrine open">${d.icon} <b>${d.name}</b> — a FORK. ${SE.escapeHtml(d.question)}<br>
      Beginning this forecloses <b>${SE.escapeHtml(rivals)}</b> for the rest of the programme. There is no way back.</div>`;
  }

  // ---------- the grid: TILES ----------
  // A tile answers "is this worth opening?" and nothing else. Two effect
  // chips maximum; if a tech's payload is an unlock rather than an fx (which
  // is true of 24 of them) the chip is the unlock, because "Fusion Torch
  // Drives" telling you nothing was the original complaint.
  function techTileHtml(t, rates) {
    const st = techState(t);
    const fx = SE.techEffects(t);
    const unlocks = SE.techUnlockDetails(t.id);
    const banked = SE.researchProgress(state, t.id);
    // An ETA has to be quoted at the rate the tech would ACTUALLY get: the
    // share of a front, not the whole of Earth's output, or every number on
    // the screen lies the moment a second programme opens.
    const rate = st === 'active' ? frontShare(rates)
      : rates.research * SE.researchParallelEff(Math.min(SE.activeResearch(state).length + 1, SE.researchSlots(state)))
        / Math.min(SE.activeResearch(state).length + 1, SE.researchSlots(state));
    const eta = rate > 0 ? (t.cost - banked) / rate : Infinity;

    const chips = [];
    for (const e of fx.slice(0, 2)) {
      chips.push(`<span class="ts-chip fx">${e.icon} ${SE.escapeHtml(e.short)}</span>`);
    }
    // 24 techs have no fx at all — their whole payload is a part. Naming it
    // here is the difference between "Fusion Torch Drives" and knowing what
    // researching it actually puts in the shipyard.
    const namedUnlock = !chips.length && unlocks.length ? 1 : 0;
    if (namedUnlock) {
      const u = unlocks[0];
      chips.push(`<span class="ts-chip unlock">🔓 ${u.icon} ${SE.escapeHtml(u.name)}</span>`);
    }
    const moreN = Math.max(0, fx.length - 2) + unlocks.length - namedUnlock;
    if (moreN > 0) chips.push(`<span class="ts-chip more">+${moreN} more</span>`);

    let status;
    if (st === 'done') status = '✓ Researched';
    else if (st === 'active') {
      // Keyed by tech id, not a fixed element id: with several fronts under
      // way there is more than one live gauge on the screen at once.
      status = `<span class="bar"><span class="bar-fill" data-live-bar="${t.id}" style="width:${SE.clamp(banked / t.cost, 0, 1) * 100}%"></span></span>
        <span class="mono" data-live-text="${t.id}">${Math.round(banked / t.cost * 100)}%</span>`;
    } else if (st === 'lost') status = '⚖️ Never';
    else if (st === 'queued') {
      const pos = state.research.queue.indexOf(t.id) + 1;
      status = `⏩ <span class="mono">#${pos} on the road</span>`;
    } else {
      const icon = st === 'avail' ? '▶' : st === 'needdata' ? '⏳' : '🔒';
      status = `${icon} <span class="mono">${SE.fmtNum(t.cost)}🔬</span>`
        + (st === 'avail' && isFinite(eta) ? ` <span class="muted">~${SE.fmtDur(eta)}</span>` : '');
    }

    const tag = t.hidden ? '<span class="ts-tag found" title="Not on the tree until a discovery turned it up">✨</span>'
      : t.doctrine ? '<span class="ts-tag fork" title="A permanent fork — beginning it forecloses the other road">⚖️</span>'
      : t.spine ? '' : '<span class="ts-tag side" title="A side programme: narrower, cheaper, and its effects STACK instead of being superseded">◦</span>';

    return `<div class="ts-tile ${st} ${t.spine ? 'spine' : 'side'}${t.hidden ? ' found' : ''}${techSel === t.id ? ' sel' : ''}" data-card="${t.id}">
      <div class="ts-tile-head"><span class="ts-tile-name">${SE.escapeHtml(t.name)}</span>${tag}</div>
      ${chips.length ? `<div class="ts-chips">${chips.join('')}</div>` : ''}
      <div class="ts-tile-state">${status}</div>
    </div>`;
  }

  // ---------- the rail: everything the tile dropped ----------
  function techDetailHtml(rates) {
    const t = techSel ? SE.techById[techSel] : null;
    if (!t || !SE.techVisible(state, t)) {
      return `<div class="ts-detail-empty">
        <div class="ts-detail-empty-icon">🔬</div>
        <p>Select a programme to see what it gives you.</p>
        <p class="muted small">Every number here is generated from the tech's own effects and from the parts and installations it opens — the Archive never describes itself in prose.</p>
      </div>`;
    }
    const st = techState(t);
    const fx = SE.techEffects(t);
    const unlocks = SE.techUnlockDetails(t.id);
    const banked = SE.researchProgress(state, t.id);
    // An ETA has to be quoted at the rate the tech would ACTUALLY get: the
    // share of a front, not the whole of Earth's output, or every number on
    // the screen lies the moment a second programme opens.
    const rate = st === 'active' ? frontShare(rates)
      : rates.research * SE.researchParallelEff(Math.min(SE.activeResearch(state).length + 1, SE.researchSlots(state)))
        / Math.min(SE.activeResearch(state).length + 1, SE.researchSlots(state));
    const eta = rate > 0 ? (t.cost - banked) / rate : Infinity;

    const fxHtml = fx.length ? `<div class="ts-sec-h">What you get</div>
      <div class="ts-fx-list">${fx.map(e => `<div class="ts-fx">
        <span class="ts-fx-icon">${e.icon}</span>
        <span class="ts-fx-body"><b>${SE.escapeHtml(e.text)}</b>
        <span class="ts-fx-agg ${e.agg || ''}">${SE.escapeHtml(e.note)}</span></span>
      </div>`).join('')}</div>` : '';

    // The line the whole rework exists for: a part is no longer a bare name.
    const unlockHtml = unlocks.length ? `<div class="ts-sec-h">What it opens</div>
      <div class="ts-unlock-list">${unlocks.map(u => `<div class="ts-unlock ${u.kind}">
        <div class="ts-unlock-head"><span class="ts-unlock-icon">${u.icon}</span>
          <b>${SE.escapeHtml(u.name)}</b>
          <span class="ts-unlock-meta">${SE.escapeHtml(u.meta)}</span></div>
        ${u.effect ? `<div class="ts-unlock-fx">${SE.escapeHtml(u.effect)}</div>` : ''}
      </div>`).join('')}</div>` : '';

    const reqHtml = (t.req || []).length ? `<div class="ts-sec-h">Needs first</div>
      <div class="ts-reqs">${t.req.map(id => {
        const met = state.researched.includes(id);
        const rt = SE.techById[id] || { name: id, branch: '' };
        const cross = rt.branch !== t.branch ? ` <span class="muted">(${rt.branch})</span>` : '';
        return `<span class="ts-req ${met ? 'met' : 'unmet'}">${met ? '✓' : '○'} ${SE.escapeHtml(rt.name)}${cross}</span>`;
      }).join('')}</div>` : '';

    const dc = dataCostHtml(t);
    const dataHtml = dc ? `<div class="ts-sec-h">Evidence owed at commission</div>${dc}` : '';

    const fronts = SE.activeResearch(state);
    const slots = SE.researchSlots(state);
    const full = fronts.length >= slots;

    let action;
    if (st === 'done') action = `<div class="ts-action done">✓ Researched</div>`;
    else if (st === 'active') {
      action = `<div class="ts-action active">
        <div class="bar"><div class="bar-fill" style="width:${SE.clamp(banked / t.cost, 0, 1) * 100}%"></div></div>
        <span class="mono">${SE.fmtNum(banked)} / ${SE.fmtNum(t.cost)} 🔬 · ~${isFinite(eta) ? SE.fmtDur(eta) : '—'}</span>
      </div>
      <button class="ts-aside" id="ts-aside" title="Free the front. Every point already spent stays banked against this programme — nothing is lost, and beginning it again picks up exactly where it stopped.">⏸ Set aside</button>`;
    } else if (st === 'lost') {
      action = `<div class="ts-action lost">⚖️ This road can never be taken.</div>`;
    } else if (st === 'avail') {
      const verb = SE.techDataCost(t) && !SE.techDataPaid(state, t) ? 'Commission' : 'Begin';
      // With every front busy, beginning something DISPLACES the newest one —
      // say which, because silently swapping a century-long programme out is
      // exactly the kind of thing this screen exists to stop doing.
      const displaced = full && fronts.length ? SE.techById[fronts[fronts.length - 1]] : null;
      action = `<button class="primary ts-begin" id="ts-begin">${verb} — ${SE.fmtNum(t.cost)} 🔬 · ~${isFinite(eta) ? SE.fmtDur(eta) : '—'}</button>
        ${displaced ? `<div class="warn small">All ${slots} front${slots === 1 ? '' : 's'} busy — this sets aside <b>${SE.escapeHtml(displaced.name)}</b>, which keeps its ${SE.fmtNum(SE.researchProgress(state, displaced.id))} banked points.</div>` : ''}
        ${banked ? `<div class="muted small">${SE.fmtNum(banked)} already banked toward it.</div>` : ''}`;
    } else if (st === 'needdata') {
      action = `<div class="ts-action needdata">⏳ The theory is affordable. The evidence is not — go and do the thing.</div>`;
    } else if (st === 'queued') {
      const pos = state.research.queue.indexOf(t.id) + 1;
      action = `<div class="ts-action queued">⏩ #${pos} on the road — it starts as soon as a front frees up.</div>
        <button class="ts-aside" id="ts-unqueue">✕ Take it off the road</button>`;
    } else {
      action = `<div class="ts-action locked">🔒 Prerequisites unmet.</div>`;
    }

    // THE ROAD. The prerequisite chain was always visible and never
    // actionable: the player read it, then walked back into the grid and
    // clicked Begin five times over four hundred years. One button now
    // queues the whole chain — and the queue still refuses to commit a
    // doctrine, so the one irreversible decision stays a decision.
    let roadHtml = '';
    if (st !== 'done' && st !== 'active' && st !== 'lost' && st !== 'queued') {
      const road = SE.techRoadTo(state, t.id);
      const blocked = SE.techRoadBlocked(state, road);
      const forks = road.filter(id => (SE.techById[id] || {}).doctrine && !SE.techCommitted(state, id));
      const totalCost = road.reduce((s, id) => s + Math.max(0, SE.techById[id].cost - SE.researchProgress(state, id)), 0);
      const roadEta = rate > 0 ? totalCost / rate : Infinity;
      if (blocked) {
        roadHtml = `<div class="ts-road blocked">⛔ There is no road here — ${SE.escapeHtml(blocked)}.</div>`;
      } else if (road.length > 1) {
        roadHtml = `<button class="ts-road-btn" id="ts-road">⏩ Queue the road here — ${road.length} programmes · ${SE.fmtNum(totalCost)} 🔬 · ~${isFinite(roadEta) ? SE.fmtDur(roadEta) : '—'}</button>
          <div class="ts-road-list">${road.map((id, i) => {
            const rt = SE.techById[id];
            const isFork = rt.doctrine && !SE.techCommitted(state, id);
            return `<span class="ts-road-step${isFork ? ' fork' : ''}">${i + 1}. ${SE.escapeHtml(rt.name)}${isFork ? ' ⚖️' : ''}</span>`;
          }).join('')}</div>
          ${forks.length ? `<div class="ts-road-note">⚖️ The road crosses ${forks.length === 1 ? 'a fork' : `${forks.length} forks`} (${SE.escapeHtml(forks.map(id => SE.techById[id].name).join(', '))}). It will stop there and wait to be asked — a doctrine is never committed for you.</div>` : ''}`;
      }
    }

    const kind = t.hidden ? '✨ found — not on the tree until a discovery turned it up'
      : t.doctrine ? '⚖️ a permanent fork'
      : t.spine ? 'spine programme' : '◦ side programme — its effects stack instead of being superseded';

    return `<div class="ts-detail-in">
      <div class="ts-detail-head">
        <div class="ts-detail-br">${SE.BRANCH_ICONS[t.branch]} ${t.branch} · tier ${TIER_NUMERALS[t.tier - 1] || t.tier}</div>
        <div class="ts-detail-name">${SE.escapeHtml(t.name)}</div>
        <div class="ts-detail-kind">${kind}</div>
      </div>
      <div class="ts-detail-desc">${SE.escapeHtml(t.desc)}</div>
      ${doctrineHtml(t)}
      ${fxHtml}
      ${unlockHtml}
      ${reqHtml}
      ${dataHtml}
      <div class="ts-detail-action">${action}</div>
      ${roadHtml}
    </div>`;
  }

  // Which techs the grid shows. "Available" is the default because at game
  // start the old screen rendered 65 cards of which SIX could be clicked —
  // the tree is a planning surface, not the turn's to-do list.
  // ---------- search: the Archive as an index of its own effects ----------
  // "Show me everything that touches ship speed." The haystack is built from
  // the SAME rendered strings the player is shown — SE.techFxLabel and
  // SE.techUnlockDetails — so anything findable is something the screen can
  // actually explain, and a new fx key becomes searchable the moment it gets
  // a label. Never search the raw fx KEY names: `dataSurvey` is not a word.
  const searchCache = {};
  function techHaystack(t) {
    if (searchCache[t.id]) return searchCache[t.id];
    const bits = [t.name, t.branch, t.desc];
    for (const e of SE.techEffects(t)) bits.push(e.text, e.short);
    for (const u of SE.techUnlockDetails(t.id)) bits.push(u.name, u.slot, u.meta, u.effect);
    if (t.doctrine) {
      const d = SE.doctrineById[t.doctrine];
      if (d) bits.push(d.name, d.question);
    }
    if (t.spine) bits.push('spine'); else bits.push('side');
    if (t.hidden) bits.push('found hidden discovery');
    return (searchCache[t.id] = bits.filter(Boolean).join(' ').toLowerCase());
  }

  // Every term must appear somewhere — "speed hull" finds the techs that do
  // both, which is the query a player actually has.
  function techMatchesSearch(t) {
    if (!techSearch) return true;
    const hay = techHaystack(t);
    return techSearch.split(/\s+/).every(term => !term || hay.includes(term));
  }

  function techInView(t) {
    if (!SE.techVisible(state, t)) return false;
    if (!techMatchesSearch(t)) return false;
    // A search is a question about the WHOLE tree, so it overrides the view
    // filter — otherwise "ship speed" silently answers "…among the six things
    // you can afford today", which is never what was meant.
    if (techSearch) return true;
    if (techView === 'all') return true;
    if (techView !== 'avail') return t.branch === techView;
    const st = techState(t);
    return st === 'done' || st === 'active' || st === 'queued' || st === 'avail' || st === 'needdata';
  }

  function renderTechScreen() {
    if (!techScreenOpen) return;
    const box = el('tech-screen');
    const scroller = el('ts-scroll');
    const scroll = scroller ? { x: scroller.scrollLeft, y: scroller.scrollTop } : { x: 0, y: 0 };
    // The whole screen is rebuilt from a template string, and a tick can
    // trigger that while the player is mid-word in the search box — so the
    // caret is carried across every re-render, not just the typing one.
    const focused = document.activeElement;
    const keepCaret = focused && focused.id === 'ts-search'
      ? { start: focused.selectionStart, end: focused.selectionEnd } : null;
    const rates = SE.earthRates(state);
    techScreenSig = techSignature();

    const shown = SE.TECHS.filter(techInView);
    const branches = techView === 'avail' || techView === 'all'
      ? SE.TECH_BRANCHES : [techView];

    // Tier rows COLLAPSE when nothing in view sits on them, so the default
    // view is one or two rows tall instead of a five-row grid of blanks.
    const tiers = [];
    for (let i = 1; i <= SE.techMaxTier(); i++) {
      if (shown.some(t => t.tier === i)) tiers.push(i);
    }

    const branchHeads = branches.map((b, i) =>
      `<div class="ts-branch-head" style="grid-column:${i + 2};grid-row:1">
        <span class="ts-branch-name">${SE.BRANCH_ICONS[b]} ${b}</span>
        <span class="ts-branch-blurb">${BRANCH_BLURBS[b] || ''}</span>
      </div>`).join('');

    const tierLabels = tiers.map((tier, row) =>
      `<div class="ts-tier-label" style="grid-column:1;grid-row:${row + 2}"><span>${TIER_NUMERALS[tier - 1] || tier}</span></div>`).join('');

    const cells = [];
    branches.forEach((b, bi) => {
      tiers.forEach((tier, row) => {
        const group = shown.filter(t => t.branch === b && t.tier === tier)
          .sort((a, x) => (x.spine ? 1 : 0) - (a.spine ? 1 : 0));
        if (!group.length) return;
        cells.push(`<div class="ts-cell" style="grid-column:${bi + 2};grid-row:${row + 2}">`
          + group.map(t => techTileHtml(t, rates)).join('') + '</div>');
      });
    });

    const empty = shown.length ? '' : techSearch
      ? `<div class="ts-empty">Nothing in the Archive matches <b>${SE.escapeHtml(techSearch)}</b>. The search reads the same effect and unlock lines the cards show — try an effect ("speed", "comfort", "horizon"), a part ("hold", "armor"), or a place ("Luna", "Watchtower").</div>`
      : `<div class="ts-empty">Nothing is available right now. Everything reachable is either researched or waiting on evidence — switch to <b>All</b> to plan ahead.</div>`;

    const foundN = (state.techFound || []).length;
    const hiddenN = SE.hiddenTechCount();
    const availN = SE.TECHS.filter(t => SE.techVisible(state, t) && SE.canResearch(state, t)).length;

    const views = [
      { id: 'avail', label: `Available${availN ? ` (${availN})` : ''}`, title: 'Researched, under way, and everything you could begin or are waiting on evidence for' },
      { id: 'all', label: 'All', title: 'The whole tree, for planning a road' },
    ].concat(SE.TECH_BRANCHES.map(b => ({ id: b, label: SE.BRANCH_ICONS[b], title: b })));

    box.innerHTML = `
      <div id="ts-header">
        <span id="ts-title">🔬 Research Archive</span>
        <div id="ts-stats">${techHeaderStatsHtml(rates)}</div>
        <div id="ts-fields" title="FIELD DATA — evidence, as opposed to theory. Every programme from tier III up is COMMISSIONED with it, and no laboratory produces any of it: you have to go and do the thing.">${fieldGaugesHtml()}</div>
        <div id="ts-views">${views.map(v =>
          `<button class="ts-view${!techSearch && techView === v.id ? ' on' : ''}" data-view="${v.id}" title="${SE.escapeHtml(v.title)}">${v.label}</button>`).join('')}</div>
        <div id="ts-search-box">
          <input id="ts-search" type="text" placeholder="🔎 search effects, parts, places…"
            value="${SE.escapeHtml(techSearch)}"
            title="Searches what the CARDS say — every rendered effect line, every part and Sol/Works stage a tech opens, and the flavour.&#10;&#10;“speed” finds every programme that touches a ship's cruise speed. “berth”, “horizon”, “mishaps”, “Luna”, “fork” all work. Several words narrow.&#10;&#10;A search looks at the WHOLE tree, not just what you can afford today.">
          ${techSearch ? `<button id="ts-search-x" title="Clear the search">✕</button>` : ''}
        </div>
        <span class="ts-found-count" title="Techs that are not on the tree at all until a discovery turns them up">✨ ${foundN}/${hiddenN}</span>
        <button id="ts-close" title="Close — Esc">✕</button>
      </div>
      ${techQueueHtml()}
      <div id="ts-body">
        <div id="ts-scroll">
          <svg id="ts-edges"></svg>
          ${empty}
          <div id="ts-grid" style="grid-template-columns:40px ${branches.length === 1
            ? 'minmax(260px, 460px)'   // one branch: a column, not a banner
            : `repeat(${branches.length}, minmax(200px, 1fr))`}">${branchHeads}${tierLabels}${cells.join('')}</div>
        </div>
        <div id="ts-detail">${techDetailHtml(rates)}</div>
      </div>`;

    el('ts-close').onclick = UI.closeTechScreen;
    box.querySelectorAll('.ts-view').forEach(b => {
      // Picking a view answers the search — the two filters would otherwise
      // fight and the grid would look broken.
      b.onclick = () => { techSearch = ''; techView = b.dataset.view; renderTechScreen(); };
    });

    // The search re-renders as you type, so the caret has to be put back
    // where it was — the whole screen is rebuilt from a template string.
    const search = el('ts-search');
    if (search) {
      search.oninput = () => {
        techSearch = search.value.trim().toLowerCase();
        renderTechScreen();   // focus and caret are restored below
      };
      search.onkeydown = (e) => {
        e.stopPropagation();                    // T / Esc / 1–5 are game keys
        if (e.key === 'Escape') {
          if (techSearch) { techSearch = ''; renderTechScreen(); el('ts-search').focus(); }
          else UI.closeTechScreen();
        }
      };
    }
    const searchX = el('ts-search-x');
    if (searchX) searchX.onclick = () => { techSearch = ''; renderTechScreen(); };

    // ---- the road ----
    const qClear = el('ts-q-clear');
    if (qClear) qClear.onclick = () => { SE.clearResearchQueue(state); renderTechScreen(); UI.renderTopBar(); };
    box.querySelectorAll('[data-unqueue]').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        SE.dequeueResearch(state, b.dataset.unqueue);
        renderTechScreen(); UI.renderTopBar();
      };
    });
    const road = el('ts-road');
    if (road) road.onclick = () => {
      SE.queueResearch(state, SE.techRoadTo(state, techSel));
      renderTechScreen(); UI.renderTopBar();
    };
    const unqueue = el('ts-unqueue');
    if (unqueue) unqueue.onclick = () => {
      SE.dequeueResearch(state, techSel);
      renderTechScreen(); UI.renderTopBar();
    };
    const aside = el('ts-aside');
    if (aside) aside.onclick = () => {
      SE.stopResearch(state, techSel);
      SE.fillResearchSlots(state);   // the road takes the front it just freed
      renderTechScreen(); UI.renderTopBar();
    };
    // A tile SELECTS. Committing happens on the rail's button, so the grid
    // stays pure navigation and an irreversible doctrine can never be one
    // stray click away.
    box.querySelectorAll('.ts-tile').forEach(tile => {
      tile.onclick = () => { techSel = tile.dataset.card; renderTechScreen(); };
      tile.onmouseenter = () => highlightEdges(tile.dataset.card, true);
      tile.onmouseleave = () => highlightEdges(tile.dataset.card, false);
    });
    const begin = el('ts-begin');
    if (begin) begin.onclick = () => {
      const t = SE.techById[techSel];
      if (!t) return;
      if (t.doctrine && !SE.doctrineChosen(state, t.doctrine)) {
        const d = SE.doctrineById[t.doctrine] || { name: t.doctrine, question: '' };
        const rivals = SE.doctrineRivals(t).map(x => x.name).join(', ');
        if (!window.confirm(`${d.name} — ${d.question}\n\nCommitting to ${t.name} forecloses ${rivals} for the rest of the programme. There is no way back.\n\nCommit?`)) return;
      }
      SE.startResearch(state, t.id);
      renderTechScreen();
      UI.renderTopBar();
    };

    drawTechEdges();
    const ns = el('ts-scroll');
    ns.scrollLeft = scroll.x; ns.scrollTop = scroll.y;
    if (keepCaret) {
      const again = el('ts-search');
      if (again) { again.focus(); again.setSelectionRange(keepCaret.start, keepCaret.end); }
    }
  }

  // Edges are drawn for the SELECTED tech and the researched spine only.
  // Drawing all ~90 of them produced a grey lattice across the whole grid
  // that carried no information at the opacity it had to be drawn at.
  function drawTechEdges() {
    const body = el('ts-scroll');
    const svg = el('ts-edges');
    if (!body || !svg) return;
    const bodyRect = body.getBoundingClientRect();
    const w = body.scrollWidth, h = body.scrollHeight;
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const posOf = (elem) => {
      const r = elem.getBoundingClientRect();
      return {
        top: { x: r.left - bodyRect.left + body.scrollLeft + r.width / 2, y: r.top - bodyRect.top + body.scrollTop },
        bot: { x: r.left - bodyRect.left + body.scrollLeft + r.width / 2, y: r.bottom - bodyRect.top + body.scrollTop },
      };
    };

    let paths = '';
    for (const t of SE.TECHS) {
      if (!SE.techVisible(state, t)) continue;   // a found tech has no edges until it is found
      const touchesSel = techSel && (t.id === techSel || (t.req || []).includes(techSel));
      for (const rq of (t.req || [])) {
        if (!touchesSel && !(techSel && rq === techSel)) continue;
        const a = body.querySelector(`[data-card="${rq}"]`);
        const b = body.querySelector(`[data-card="${t.id}"]`);
        if (!a || !b) continue;
        const from = posOf(a).bot, to = posOf(b).top;
        const met = state.researched.includes(rq);
        const bend = Math.max(24, (to.y - from.y) * 0.4);
        paths += `<path class="ts-edge ${met ? 'met' : 'unmet'}" data-from="${rq}" data-to="${t.id}"
          d="M ${from.x} ${from.y} C ${from.x} ${from.y + bend}, ${to.x} ${to.y - bend}, ${to.x} ${to.y}"/>`;
      }
    }
    svg.innerHTML = paths;
  }

  function highlightEdges(techId, on) {
    const svg = el('ts-edges');
    if (!svg) return;
    svg.querySelectorAll(`[data-from="${techId}"], [data-to="${techId}"]`).forEach(p =>
      p.classList.toggle('hi', on));
  }

  // Light-touch refresh while open: header numbers + active progress gauge.
  function updateTechScreenLive() {
    if (!techScreenOpen) return;
    if (pressHeldIn(el('tech-screen'))) return;   // a tile is mid-click
    if (techSignature() !== techScreenSig) { renderTechScreen(); return; }
    const rates = SE.earthRates(state);
    const stats = el('ts-stats');
    if (stats) stats.innerHTML = techHeaderStatsHtml(rates);
    // Evidence accumulates every tick; the gauges are the one part of the
    // screen that has to keep moving between full re-renders.
    const fields = el('ts-fields');
    if (fields) fields.innerHTML = fieldGaugesHtml();
    for (const id of SE.activeResearch(state)) {
      const t = SE.techById[id];
      if (!t) continue;
      const pct = SE.clamp(SE.researchProgress(state, id) / t.cost, 0, 1);
      const bar = document.querySelector(`[data-live-bar="${id}"]`);
      const txt = document.querySelector(`[data-live-text="${id}"]`);
      if (bar) bar.style.width = (pct * 100) + '%';
      if (txt) txt.textContent = Math.round(pct * 100) + '%';
    }
  }

  // =====================================================
  // SHIP DESIGNER MODAL
  // =====================================================
  // Every ship is assembled from parts: pick a hull (shipyard-gated), a
  // drive, and modules that physically occupy cells of the hull's frame
  // grid. The player picks a part from the palette, rotates it (R) and
  // clicks it into place; clicking a placed part picks it back up. Role
  // presets auto-fit a starting loadout via SE.packDesign — the player is
  // free to rebuild it cell by cell.
  let designerKeys = null;
  UI.openDesigner = function (destId, forceRole) {
    designerOpen = true;
    const modal = el('modal-root');
    // Only charted systems can be targeted — an uncatalogued star has no
    // ephemeris to aim at (js/galaxy.js).
    const stars = [...state.stars].filter(s => !s.isSol && SE.starKnown(s)).sort((a, b) => a.distLy - b.distLy);
    const startRole = forceRole || 'colony';
    const d = {
      design: SE.presetDesign(state, startRole) || { hullId: 'skiff', driveId: 'ion', modules: { probe_core: 1 } },
      destId: destId !== null && destId !== undefined ? destId : stars[0].id,
      colonists: 0, supplyLoad: 0, supplyAuto: true,
      assignRoute: forceRole === 'freighter',
      name: '',
      hand: null, // { id, rot } — module currently being placed
    };
    if (!Array.isArray(d.design.layout)) d.design.layout = SE.packDesign(d.design) || [];

    // What a part does is defined ONCE, in ship.js, so the palette and the
    // Research Archive can never describe the same module differently.
    const modFxLabel = SE.modFxLabel;
    const techName = (id) => (SE.techById[id] || { name: id }).name;

    // tiny footprint preview for palette entries
    function shapePreview(m) {
      const cells = SE.moduleCells(m, 0);
      let w = 0, h = 0;
      for (const [x, y] of cells) { w = Math.max(w, x + 1); h = Math.max(h, y + 1); }
      const set = new Set(cells.map(([x, y]) => y * w + x));
      let out = `<span class="shape-mini" style="grid-template-columns:repeat(${w},6px);grid-template-rows:repeat(${h},6px)">`;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        out += `<span class="${set.has(y * w + x) ? 'on' : ''}"></span>`;
      }
      return out + '</span>';
    }

    // the hull frame with every placed module drawn into its cells
    function gridHtml() {
      const hull = SE.hullById[d.design.hullId];
      if (!hull) return '';
      const G = SE.hullGrid(hull);
      const cell = Math.max(13, Math.min(26, Math.floor(300 / Math.max(G.w, G.h))));
      const occ = new Array(G.w * G.h).fill(-1);
      const anchors = {};
      (d.design.layout || []).forEach((p, i) => {
        const m = SE.moduleById[p.id];
        SE.moduleCells(m, p.rot).forEach(([cx, cy], k) => {
          const idx = (p.y + cy) * G.w + (p.x + cx);
          occ[idx] = i;
          if (k === 0) anchors[idx] = i;
        });
      });
      let cells = '';
      for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) {
        const idx = y * G.w + x;
        if (!G.mask[idx]) { cells += `<span class="sg-void"></span>`; continue; }
        const i = occ[idx];
        const m = i >= 0 ? SE.moduleById[d.design.layout[i].id] : null;
        const icon = anchors[idx] !== undefined ? (m.icon || '') : '';
        cells += `<span class="sg-cell${m ? ` sg-mod t-${m.type} v${i % 2}` : ''}" data-x="${x}" data-y="${y}"${m ? ` data-inst="${i}" title="${SE.escapeHtml(m.name)} — click to pick up"` : ''}>${icon}</span>`;
      }
      return `<div class="ship-grid hull-${hull.id}" id="d-grid"
        style="grid-template-columns:repeat(${G.w},${cell}px);grid-template-rows:repeat(${G.h},${cell}px);font-size:${Math.floor(cell * 0.6)}px">${cells}</div>`;
    }

    function render() {
      const stats = SE.designStats(state, d.design);
      const dest = state.stars[d.destId];
      const distLy = dest.distLy;
      const travelYears = stats.speedC > 0 ? distLy / stats.speedC : Infinity;
      const colony = SE.starColony(state, dest);
      const fx = state.effects;

      // mission loads follow the design
      let needed = 0, supplyYears = Infinity;
      if (stats.capacity > 0) {
        if (!d.colonists) d.colonists = stats.capacity;
        d.colonists = SE.clamp(d.colonists, Math.min(100, stats.capacity), stats.capacity);
        const usePerYr = d.colonists * SE.CONST.SHIP_USE_PER_COLONIST_YR * fx.consumption * stats.consumptionMult;
        needed = isFinite(travelYears) ? Math.ceil(usePerYr * travelYears) : Infinity;
        if (d.supplyAuto !== false) d.supplyLoad = Math.min(stats.cargoMax, Math.ceil(needed * 1.35 + 150));
        d.supplyLoad = Math.min(d.supplyLoad, stats.cargoMax);
        supplyYears = usePerYr > 0 ? d.supplyLoad / usePerYr : Infinity;
      } else {
        d.colonists = 0;
        if (stats.cargoMax > 0) {
          if (d.supplyAuto !== false) d.supplyLoad = Math.min(stats.cargoMax, Math.floor(state.supplies * 0.8));
          d.supplyLoad = Math.min(d.supplyLoad, stats.cargoMax);
        } else d.supplyLoad = 0;
      }
      const supplyOk = stats.capacity === 0 || supplyYears >= travelYears;
      if (!d.name) d.name = SE.SHIP_NAMES[state.shipNameIdx % SE.SHIP_NAMES.length];

      const starOpts = stars.map(s => {
        const c = SE.starColony(state, s);
        const tag = c ? ` [${c.name}]` : s.surveyed ? ` [${SE.fmtPct(s.hab)} hab]` : ' [?]';
        return `<option value="${s.id}" ${s.id === d.destId ? 'selected' : ''}>${s.name} — ${SE.fmtLy(s.distLy)}${tag}</option>`;
      }).join('');

      // ---- parts pickers ----
      const hullBtns = SE.HULLS.map(h => {
        const researched = SE.partResearched(state, h);
        const yardOk = h.yardReq <= state.shipyard;
        const sel = d.design.hullId === h.id;
        const G = SE.hullGrid(h);
        const lockNote = !researched ? `🔒 ${techName(h.techReq)}` : !yardOk ? `🔒 yard lv ${h.yardReq}` : '';
        return `<button class="part-btn ${sel ? 'active' : ''} ${lockNote ? 'locked' : ''}" data-hull="${h.id}"
          title="${SE.escapeHtml(h.desc)}">${h.name}<br>
          <span class="small muted">${G.count} cells (${G.w}×${G.h}) · 🛡️${h.hullHp} · ⚡×${h.speedMult} · ⛏️${h.costMat}${lockNote ? '<br>' + lockNote : ''}</span></button>`;
      }).join('');

      const driveBtns = SE.DRIVES.map(dr => {
        const researched = SE.partResearched(state, dr);
        const sel = d.design.driveId === dr.id;
        return `<button class="part-btn ${sel ? 'active' : ''} ${researched ? '' : 'locked'}" data-drive="${dr.id}"
          title="${SE.escapeHtml(dr.desc)}">${dr.name}<br>
          <span class="small muted">${(dr.speedC * 100).toFixed(1)}% c · ⛏️${dr.costMat}${researched ? '' : '<br>🔒 ' + techName(dr.techReq)}</span></button>`;
      }).join('');

      const handMod = d.hand ? SE.moduleById[d.hand.id] : null;
      const palette = SE.MODULES.map(m => {
        const researched = SE.partResearched(state, m);
        const sz = SE.moduleSize(m);
        if (!researched) {
          return `<div class="pal-item locked" title="${SE.escapeHtml(m.desc)}">
            ${shapePreview(m)}<div>${m.icon} ${m.name}<br>
            <span class="small muted">${sz.w}×${sz.h} · 🔒 ${techName(m.techReq)}</span></div></div>`;
        }
        const count = d.design.modules[m.id] || 0;
        return `<button class="pal-item ${handMod && handMod.id === m.id ? 'active' : ''}" data-pal="${m.id}"
          title="${SE.escapeHtml(m.desc)}">
          ${shapePreview(m)}<div>${m.icon} ${m.name}${count ? ` <b class="pal-count">×${count}</b>` : ''}<br>
          <span class="small muted">${sz.w}×${sz.h} · ⛏️${m.costMat} · ${modFxLabel(m)}</span></div></button>`;
      }).join('');

      const frameStatus = d.hand
        ? `<span class="good">placing ${handMod.icon} ${SE.escapeHtml(handMod.name)}</span>
           <button class="mini" id="d-rotate" title="Rotate (R)">⟳</button>
           <button class="mini" id="d-drop" title="Put back (Esc / right-click)">✕</button>`
        : `<span class="muted">pick a part, click the frame · click a placed part to move it</span>`;

      const totalCost = stats.costMat;
      const canAfford = state.materials >= totalCost && state.supplies >= d.supplyLoad;
      const roleIcon = stats.cls === 'colony' ? '🟠' : stats.cls === 'probe' ? '🔵' : '🟢';

      modal.innerHTML = `
      <div class="modal-backdrop"><div class="modal designer">
        <h2>🛠️ Ship Designer <span class="muted small">${roleIcon} ${stats.label}</span></h2>
        <div class="btn-row cls-row">
          <button data-preset="colony">🟠 Colony preset</button>
          <button data-preset="freighter">🟢 Freighter preset</button>
          <button data-preset="probe">🔵 Probe preset</button>
        </div>
        <label>Name <input id="d-name" type="text" value="${SE.escapeHtml(d.name)}" maxlength="30"></label>
        <label>Destination <select id="d-dest">${starOpts}</select></label>

        <div><b>Hull</b> <span class="muted small">shipyard lv ${state.shipyard}</span></div>
        <div class="btn-row part-row">${hullBtns}</div>
        <div><b>Drive</b></div>
        <div class="btn-row part-row">${driveBtns}</div>
        <div class="frame-head"><b>Frame</b>
          <span class="${stats.cellsUsed > stats.cells ? 'bad' : 'muted'} small">${stats.cellsUsed}/${stats.cells} cells</span>
          <span class="small frame-status">${frameStatus}</span>
          <span class="frame-tools">
            <button class="mini" id="d-autofit" title="Let the yard rearrange everything compactly">Auto-fit</button>
            <button class="mini" id="d-clearmods" title="Strip all modules">Clear</button>
          </span></div>
        <div class="designer-body">
          <div class="grid-pane">${gridHtml()}</div>
          <div class="palette-pane">${palette}</div>
        </div>

        <div class="stat-grid">
          <div>⚡ ${(stats.speedC * 100).toFixed(1)}% c</div>
          <div>🛡️ Hull ${Math.round(stats.hull)}</div>
          ${stats.capacity > 0 ? `<div>👥 ${SE.fmtNum(stats.capacity)}</div><div>🛋️ ${Math.round(stats.comfort)}</div>` : ''}
          <div>📦 ${SE.fmtNum(stats.cargoMax)} cargo</div>
          <div>🔨 ${SE.fmtDur(stats.buildYears)}</div>
        </div>
        <div class="small muted">Voyage ~${isFinite(travelYears) ? SE.fmtDur(travelYears) : '—'} · arrives ${isFinite(travelYears) ? SE.fmtYear(state.year + stats.buildYears + travelYears) : '—'}</div>
        ${!dest.surveyed && stats.cls === 'colony' ? `<div class="warn small">⚠️ ${dest.name} has never been surveyed. All Earth knows is its spectral class — ${SE.starPrior(dest)}. Its worlds could be anything. Send a probe before you commit ${SE.fmtNum(d.colonists)} lives.</div>` : ''}
        ${colony && stats.cls === 'colony' ? `<div class="small good">Existing colony ${colony.name} — settlers will reinforce it.</div>` : ''}

        ${stats.capacity > 0 ? `
          <label>Colonists: <b id="d-col-val">${SE.fmtNum(d.colonists)}</b> / ${SE.fmtNum(stats.capacity)}
            <input id="d-colonists" type="range" min="${Math.min(100, stats.capacity)}" max="${stats.capacity}" step="50" value="${d.colonists}"></label>` : ''}
        ${stats.cargoMax > 0 ? `
          <label>Supplies loaded: <b id="d-sup-val">${SE.fmtNum(d.supplyLoad)}</b> / ${SE.fmtNum(stats.cargoMax)} cargo
            <input id="d-supply" type="range" min="0" max="${stats.cargoMax}" step="10" value="${d.supplyLoad}"></label>` : ''}
        ${stats.capacity > 0 ? (stats.cargoMax === 0
          ? `<div class="bad small">⚠️ No cargo hold — colonists will have NOTHING to eat en route. Add a cargo module.</div>`
          : `<div class="small ${supplyOk ? 'good' : 'bad'}">Voyage needs ~${SE.fmtNum(needed)} supplies; loaded lasts ${isFinite(supplyYears) ? SE.fmtDur(supplyYears) : '∞'}. ${supplyOk ? 'Surplus becomes the colony’s starting stock.' : '⚠️ NOT ENOUGH — people will starve mid-voyage.'}</div>`) : ''}
        ${stats.cls === 'freighter' && colony ? `
          <label class="check"><input id="d-route" type="checkbox" ${d.assignRoute ? 'checked' : ''}> Assign to permanent supply route (auto-reload at Earth and repeat)</label>` : ''}

        ${stats.problems.length ? `<div class="bad small">${stats.problems.map(SE.escapeHtml).join('<br>')}</div>` : ''}
        <div class="cost-line ${canAfford ? '' : 'bad'}">Cost: ⛏️ ${SE.fmtNum(totalCost)} materials${d.supplyLoad ? ` + 📦 ${SE.fmtNum(d.supplyLoad)} supplies` : ''}${stats.capacity > 0 ? ` + 👥 ${SE.fmtNum(d.colonists)} volunteers` : ''}</div>
        <div class="btn-row">
          <button class="primary" id="d-build" ${stats.ok && canAfford ? '' : 'disabled'}>🔨 Build${stats.capacity > 0 && !supplyOk ? ' (dangerously undersupplied)' : ''}</button>
          <button id="d-cancel">Cancel</button>
        </div>
      </div></div>`;

      // ---- bindings ----
      const keepName = () => { const n = el('d-name'); if (n) d.name = n.value; };
      const touched = () => { d.colonists = 0; d.supplyAuto = true; keepName(); };
      modal.querySelectorAll('[data-preset]').forEach(b => {
        b.onclick = () => {
          const p = SE.presetDesign(state, b.dataset.preset);
          if (p) { d.design = p; d.hand = null; touched(); render(); }
        };
      });
      modal.querySelectorAll('[data-hull]').forEach(b => {
        b.onclick = () => {
          d.design.hullId = b.dataset.hull;
          d.hand = null;
          // refit the current loadout into the new frame; if it can't fit,
          // the yard strips the modules and the player starts placing fresh
          delete d.design.layout;
          const lay = SE.packDesign(d.design);
          if (lay) d.design.layout = lay;
          else { d.design.modules = {}; d.design.layout = []; }
          touched(); render();
        };
      });
      modal.querySelectorAll('[data-drive]').forEach(b => {
        b.onclick = () => { d.design.driveId = b.dataset.drive; d.supplyAuto = true; keepName(); render(); };
      });

      // palette: pick a part up / put it down
      modal.querySelectorAll('[data-pal]').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.pal;
          d.hand = (d.hand && d.hand.id === id) ? null : { id, rot: 0 };
          keepName(); render();
        };
      });

      // the frame grid: ghost preview, placement, pick-up
      const gridEl = el('d-grid');
      if (gridEl) {
        const G = SE.hullGrid(SE.hullById[d.design.hullId]);
        const occSet = new Set();
        (d.design.layout || []).forEach(p => {
          SE.moduleCells(SE.moduleById[p.id], p.rot)
            .forEach(([cx, cy]) => occSet.add((p.y + cy) * G.w + (p.x + cx)));
        });
        const footprint = (x, y) =>
          SE.moduleCells(SE.moduleById[d.hand.id], d.hand.rot).map(([cx, cy]) => [x + cx, y + cy]);
        const canPlace = (fp) => fp.every(([qx, qy]) =>
          qx >= 0 && qx < G.w && qy >= 0 && qy < G.h && G.mask[qy * G.w + qx] && !occSet.has(qy * G.w + qx));
        const clearGhost = () => gridEl.querySelectorAll('.ghost-ok,.ghost-bad')
          .forEach(c => c.classList.remove('ghost-ok', 'ghost-bad'));
        gridEl.addEventListener('mouseover', (e) => {
          if (!d.hand) return;
          const t = e.target.closest('[data-x]');
          if (!t) return;
          clearGhost();
          const fp = footprint(+t.dataset.x, +t.dataset.y);
          const ok = canPlace(fp);
          for (const [qx, qy] of fp) {
            const c = gridEl.querySelector(`[data-x="${qx}"][data-y="${qy}"]`);
            if (c) c.classList.add(ok ? 'ghost-ok' : 'ghost-bad');
          }
        });
        gridEl.addEventListener('mouseleave', clearGhost);
        gridEl.addEventListener('click', (e) => {
          const t = e.target.closest('[data-x]');
          if (!t) return;
          if (d.hand) {
            const x = +t.dataset.x, y = +t.dataset.y;
            const fp = footprint(x, y);
            if (!canPlace(fp)) return;
            d.design.layout.push({ id: d.hand.id, x, y, rot: d.hand.rot });
            d.design.modules[d.hand.id] = (d.design.modules[d.hand.id] || 0) + 1;
            touched(); render();
          } else if (t.dataset.inst !== undefined) {
            const i = +t.dataset.inst;
            const p = d.design.layout[i];
            d.design.layout.splice(i, 1);
            d.design.modules[p.id]--;
            if (!d.design.modules[p.id]) delete d.design.modules[p.id];
            d.hand = { id: p.id, rot: p.rot };
            touched(); render();
          }
        });
        gridEl.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (d.hand) { d.hand = null; keepName(); render(); }
        });
      }
      const rotBtn = el('d-rotate');
      if (rotBtn) rotBtn.onclick = () => { d.hand.rot = (d.hand.rot + 1) & 3; keepName(); render(); };
      const dropBtn = el('d-drop');
      if (dropBtn) dropBtn.onclick = () => { d.hand = null; keepName(); render(); };
      el('d-autofit').onclick = () => {
        const prev = d.design.layout;
        delete d.design.layout;
        const lay = SE.packDesign(d.design);
        d.design.layout = lay || prev;
        keepName(); render();
      };
      el('d-clearmods').onclick = () => {
        d.design.modules = {}; d.design.layout = []; d.hand = null;
        touched(); render();
      };
      el('d-dest').onchange = (e) => { d.destId = parseInt(e.target.value, 10); d.supplyAuto = true; keepName(); render(); };
      el('d-name').onchange = (e) => { d.name = e.target.value; };
      const colSlider = el('d-colonists');
      if (colSlider) colSlider.oninput = (e) => {
        d.colonists = parseInt(e.target.value, 10); d.supplyAuto = true; keepName(); render();
      };
      const supSlider = el('d-supply');
      if (supSlider) supSlider.oninput = (e) => {
        d.supplyLoad = parseInt(e.target.value, 10); d.supplyAuto = false;
        el('d-sup-val').textContent = SE.fmtNum(d.supplyLoad);
      };
      const routeChk = el('d-route');
      if (routeChk) routeChk.onchange = (e) => { d.assignRoute = e.target.checked; };
      el('d-cancel').onclick = UI.closeModal;
      el('d-build').onclick = () => {
        const final = SE.designStats(state, d.design);
        final.name = el('d-name').value.trim() || d.name;
        final.destId = d.destId;
        final.colonists = d.colonists;
        final.supplyLoad = d.supplyLoad;
        if (final.cls === 'freighter' && d.assignRoute) {
          const colonyAt = SE.starColony(state, state.stars[d.destId]);
          if (colonyAt) {
            let route = state.routes.find(r => r.colonyId === colonyAt.id);
            if (!route) route = SE.createRoute(state, colonyAt.id, d.supplyLoad || final.cargoMax);
            final.routeId = route.id;
          }
        }
        const res = SE.orderShip(state, final);
        if (!res.ok) { SE.notify(state, res.msg, 'bad'); return; }
        state.shipNameIdx++;
        UI.closeModal();
        UI.renderSelection(true); UI.renderTopBar();
      };
    }

    // R rotates the part in hand; Esc puts it back (and only closes the
    // designer when the hand is empty — the global Escape handler runs
    // after this one on the bubble path).
    if (designerKeys) document.removeEventListener('keydown', designerKeys);
    designerKeys = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (!d.hand) return;
      const n = el('d-name');
      if (n) d.name = n.value;
      if (e.code === 'KeyR') { d.hand.rot = (d.hand.rot + 1) & 3; render(); }
      else if (e.key === 'Escape') { e.stopPropagation(); d.hand = null; render(); }
    };
    document.addEventListener('keydown', designerKeys);
    render();
  };

  UI.closeModal = function () {
    designerOpen = false;
    shownDecision = null;
    if (designerKeys) { document.removeEventListener('keydown', designerKeys); designerKeys = null; }
    el('modal-root').innerHTML = '';
  };

  // =====================================================
  // DECISION EVENTS
  // =====================================================
  // Certain events (js/decisions.js) queue a pending decision instead of
  // auto-resolving. This hook halts the sim mid-frame; the modal is opened
  // from UI.update as soon as no other modal is in the way. The modal is
  // deliberately un-dismissable: Escape just lets it reopen — the world
  // stays paused until the Director answers.
  SE.onDecisionQueued = function (st, pd) {
    st.pauseRequested = true;
    const def = SE.decisionById[pd.defId];
    SE.notify(st, `${def.icon} Decision: ${def.title}`, 'bad');
  };

  // Standing orders on Assembly directives. Turning them ON also clears any
  // offer already waiting — otherwise the toggle would leave the very modal
  // that prompted it sitting there, still holding the clock.
  UI.setAutoDirectives = function (on) {
    state.autoDirectives = !!on;
    if (on) {
      const wasShowingOffer = shownDecision && shownDecision.defId === 'directive_offer';
      for (const pd of state.pendingDecisions.slice()) {
        if (pd.defId === 'directive_offer') SE.resolveDecision(state, pd, 'accept');
      }
      SE.notify(state, '📋 Standing orders: directives accepted automatically', 'info');
      if (wasShowingOffer) {
        UI.closeModal();   // UI.update reopens the next pending decision, if any
        if (!state.pendingDecisions.length) UI.setPaused(false);
      }
    } else {
      SE.notify(state, '📋 Directive offers will be put to you again', 'info');
    }
    UI.renderTab(true);
  };

  function decisionTargetLine(pd) {
    if (pd.data.shipId) {
      const ship = state.ships.find(s => s.id === pd.data.shipId);
      if (ship) {
        const dest = state.stars[ship.destId];
        const srep = SE.shipReport(state, ship);
        return `🚀 ${SE.escapeHtml(ship.name)} — ${ship.returning ? 'returning from' : 'bound for'} ${dest.name}, ${SE.fmtNum((srep ? srep.colonists : ship.colonists) || 0)} aboard`;
      }
    }
    if (pd.data.colonyId) {
      const colony = state.colonies.find(c => c.id === pd.data.colonyId);
      if (colony) {
        const star = state.stars[colony.starId];
        // What Earth knows of the place it is being asked about — which is
        // never more current than the question itself.
        const rep = SE.colonyReport(state, colony);
        if (!rep) return `📡 ${SE.escapeHtml(colony.name)} — ${star.name}. Nothing else about it has reached us.`;
        return `${SE.colonyStage(rep).icon} ${SE.escapeHtml(rep.name)} — ${star.name}, pop ${SE.fmtNum(rep.population)}, morale ${SE.fmtPct(rep.morale)} <span class="muted">(as of ${SE.fmtYear(rep.atYear)})</span>`;
      }
    }
    if (pd.data.siteId) {
      const site = SE.siteById[pd.data.siteId];
      if (site) {
        const lvl = SE.siteLevel(state, site.id);
        const job = SE.solState(state).queue.find(q => q.siteId === site.id);
        return `${site.icon} ${SE.escapeHtml(site.name)} — ${lvl}/${SE.siteMaxLevel(site.id)} stages built`
          + (job ? `, ${SE.escapeHtml(SE.siteStageName(site.id, job.stage))} ${Math.round(job.progress / job.work * 100)}% built` : '');
      }
    }
    return pd.data.name === 'Earth' ? `🌍 Earth — ${SE.fmtDate(state.year)}` : '';
  }

  // Which pending decision the modal is currently showing (null when none) —
  // so the standing-orders toggle knows whether it just dissolved the very
  // dialog the player is looking at.
  let shownDecision = null;

  function openDecisionModal(pd) {
    const def = SE.decisionById[pd.defId];
    if (!def) { SE.resolveDecision(state, pd, null); return; }
    // Target vanished while the save was closed? Resolve silently as default.
    if ((pd.data.shipId && !state.ships.find(s => s.id === pd.data.shipId)) ||
        (pd.data.colonyId && !state.colonies.find(c => c.id === pd.data.colonyId))) {
      SE.resolveDecision(state, pd, null);
      return;
    }
    const modal = el('modal-root');
    shownDecision = pd;
    const target = decisionTargetLine(pd);
    const opts = def.options.map(o => {
      const info = SE.decisionOptionInfo(state, pd, o);
      return `<button class="dec-opt" data-opt="${o.id}" ${info.enabled ? '' : 'disabled'}>
        <span class="dec-opt-label">${SE.escapeHtml(o.label)}${o.default ? ' <span class="muted small">(default)</span>' : ''}</span>
        <span class="dec-opt-desc small">${SE.escapeHtml(o.desc)}</span>
        ${info.costText ? `<span class="dec-opt-cost small ${info.enabled ? '' : 'bad'}">${info.costText}${info.enabled ? '' : ' — cannot afford'}</span>` : ''}
      </button>`;
    }).join('');
    // Directives are invitations with no failure penalty, so the modal
    // offers a way to stop being asked at all — accept this one and every
    // future one, without the clock ever stopping again.
    // The command window made this conversation possible at all: it is only
    // on the screen because the round trip fits inside what the situation can
    // bear. Say so — and say when the answer will actually get there.
    const lagNote = pd.lag > 0.01
      ? `<div class="dec-lag small" title="This crisis can wait ${SE.escapeHtml(SE.fmtDur(SE.decisionWindow(def)))} for an answer. The round trip fits inside that — shorten the loop further and more of the frontier will ask you instead of deciding for itself.">
           📡 Sent ${SE.fmtYear(pd.year)}, ${SE.fmtDur(pd.lag)} ago. <b>Whatever you choose reaches them in ${SE.fmtDur(pd.lag)}</b>, around ${SE.fmtYear(state.year + pd.lag)}.</div>`
      : '';
    const delegate = pd.defId === 'directive_offer'
      ? `<button class="dec-opt dec-delegate" id="dec-auto">
           <span class="dec-opt-label">⚡ Accept — and all future offers</span>
           <span class="dec-opt-desc small">Standing orders. Directives are accepted automatically from now on and never pause the simulation. Reversible from the Chronicle tab.</span>
         </button>`
      : '';
    modal.innerHTML = `
      <div class="modal-backdrop"><div class="modal decision">
        <h2>${def.icon} ${SE.escapeHtml(pd.data.title || def.title)}</h2>
        ${target ? `<div class="dec-target small">${target}</div>` : ''}
        <p>${SE.escapeHtml(pd.data.prompt || def.prompt)}</p>
        ${lagNote}
        <div class="dec-opts">${opts}${delegate}</div>
        <div class="muted small">⏸ The simulation is paused until you decide.</div>
      </div></div>`;
    const autoBtn = el('dec-auto');
    if (autoBtn) autoBtn.onclick = () => { UI.setAutoDirectives(true); UI.renderTopBar(); UI.renderSelection(true); };
    modal.querySelectorAll('.dec-opt:not(.dec-delegate)').forEach(btn => {
      btn.onclick = () => {
        SE.resolveDecision(state, pd, btn.dataset.opt);
        UI.closeModal();
        UI.renderTopBar(); UI.renderSelection(true); UI.renderTab(true);
        // resume, unless another decision is about to reopen the modal
        if (!state.pendingDecisions.length) UI.setPaused(false);
      };
    });
  }

  // =====================================================
  // INTRO
  // =====================================================
  UI.showIntro = function (onNew, onContinue) {
    const modal = el('modal-root');
    modal.innerHTML = `
      <div class="modal-backdrop"><div class="modal intro">
        <h1>🌌 SpaceExpander</h1>
        <p class="tagline">Humanity's thousand-year voyage to the stars.</p>
        <p>The year is 2075. Earth has committed everything to one dream: seeding humanity among the stars.
        There is no faster-than-light travel — only <b>generation ships</b>, crawling between suns at a few
        percent of lightspeed while whole lifetimes pass aboard.</p>
        <p>The chart begins nearly blank: telescopes resolve the systems within about twenty light-years
        and can name them, but nothing at that range can tell you whether a world is habitable — and
        everything beyond it is simply not on the map.</p>
        <p><b>🪐 Develop Sol</b> first. Earth alone produces what it produces and no more — every increase
        comes from a place you build: Luna's foundries, Mars' domes, the Belt, Mercury's solar fields, arrays
        out past the last planet. Select Earth to open the system.
        <b>🛰️ Probe</b> nearby stars to find worlds worth the crossing — a probe is the only thing that
        learns what a system actually holds, and every one it surveys becomes a vantage point that pushes
        the chart further out.
        <b>🏗️ Expand</b> Earth's orbital shipyard — bigger yards lay down bigger hulls.
        <b>🛠️ Design</b> each ship from parts: pick a hull, then fit habitats, cargo holds and gear into its frame grid — every chassis is a different shape, and what you manage to fit is what you get.
        <b>📦 Sustain</b> colonies with freighter routes — most worlds stay dependent on Earth for a century or more, and feeding them across light-years is the heart of the game.
        <b>🔬 Research</b> the technologies that unlock better parts and, eventually, colonies that feed themselves.</p>
        <p class="muted small">Drag to pan · scroll to zoom · click stars &amp; ships · Space pauses · drag the time bar (or keys 1–5, − / =) to set the pace · T opens the Research Archive. The game autosaves.</p>
        <div class="btn-row">
          <button class="primary" id="intro-new">🌍 New Game</button>
          ${onContinue ? '<button id="intro-continue">📂 Continue</button>' : ''}
        </div>
      </div></div>`;
    el('intro-new').onclick = () => { UI.closeModal(); onNew(); };
    const c = el('intro-continue');
    if (c) c.onclick = () => { UI.closeModal(); onContinue(); };
  };

  // =====================================================
  // TOASTS
  // =====================================================
  UI.renderToasts = function () {
    const box = el('toast-root');
    const now = performance.now();
    state.toasts = state.toasts.filter(t => now - t.born < 6000);
    setHtml(box, state.toasts.map(t =>
      `<div class="toast ${t.kind}">${t.msg}</div>`).join(''));
  };

  // =====================================================
  // periodic refresh
  // =====================================================
  UI.update = function (realDt) {
    // pending decisions grab the modal as soon as it's free
    if (state.pendingDecisions && state.pendingDecisions.length && !el('modal-root').innerHTML) {
      openDecisionModal(state.pendingDecisions[0]);
    }
    panelTimer += realDt;
    if (panelTimer > 0.35) {
      panelTimer = 0;
      UI.renderTopBar();
      if (!designerOpen) UI.renderSelection();
      UI.renderTab();
      updateTechScreenLive();
    }
    UI.renderToasts();
  };

})(window.SE);
