/* SpaceExpander — tech.js
   Research state + aggregated tech effects + ship-part availability.

   The tech tree is a prerequisite DAG: each tech lists `req` (tech ids,
   possibly cross-branch). Techs mostly UNLOCK ship parts (parts point back
   via part.techReq) and shipyard levels; passive fx are aggregated here. */
'use strict';
(function (SE) {

  SE.techById = {};
  for (const t of SE.TECHS) SE.techById[t.id] = t;

  // Per-key aggregation semantics (see data.js tech tree comment):
  //   MAX  — best researched value wins (multipliers ≥1, additive bonuses)
  //   MIN  — best researched value wins for reductions (multipliers ≤1)
  //   SUM  — stack across all researched techs
  const MAX_KEYS = ['research', 'colonyResearch', 'production', 'growth',
    'buildSpeed', 'habTolerance', 'warning', 'yardMax', 'telescope', 'signal'];
  const MIN_KEYS = ['consumption'];
  const SUM_KEYS = ['slipway', 'autoExpand'];

  SE.computeEffects = function (researched) {
    const fx = {
      research: 1, colonyResearch: 1, production: 1, growth: 1,
      buildSpeed: 1, habTolerance: 0, warning: 0,
      yardMax: SE.BALANCE.shipyard.yardMaxBase,
      consumption: 1, slipway: 0, autoExpand: 0,
      telescope: 1,   // multiplies every detection radius in BALANCE.survey
      // Signal speed in c — how old every piece of news from out there is
      // (js/comms.js). Starts BELOW light: an unaided link is store-and-
      // forward, not a straight line. MAX-aggregated like every multiplier.
      signal: SE.BALANCE.comms.signalBase,
    };
    for (const id of researched) {
      const t = SE.techById[id];
      if (!t || !t.fx) continue;
      for (const k of MAX_KEYS) if (t.fx[k] !== undefined) fx[k] = Math.max(fx[k], t.fx[k]);
      for (const k of MIN_KEYS) if (t.fx[k] !== undefined) fx[k] = Math.min(fx[k], t.fx[k]);
      for (const k of SUM_KEYS) if (t.fx[k] !== undefined) fx[k] += t.fx[k];
    }
    return fx;
  };

  SE.canResearch = function (state, tech) {
    if (state.researched.includes(tech.id)) return false;
    return (tech.req || []).every(id => state.researched.includes(id));
  };

  // Human-readable list of unmet prerequisites (for the tech tab).
  SE.missingReqs = function (state, tech) {
    return (tech.req || [])
      .filter(id => !state.researched.includes(id))
      .map(id => (SE.techById[id] || { name: id }).name);
  };

  // Everything a tech unlocks (parts referencing it via techReq), for UI.
  SE.techUnlocks = function (techId) {
    const out = [];
    for (const h of SE.HULLS) if (h.techReq === techId) out.push(h.name + ' hull');
    for (const d of SE.DRIVES) if (d.techReq === techId) out.push(d.name);
    for (const m of SE.MODULES) if (m.techReq === techId) out.push(m.name);
    return out;
  };

  // ---- part availability ----
  SE.partResearched = function (state, part) {
    return !part.techReq || state.researched.includes(part.techReq);
  };

  SE.hullById = {};
  for (const h of SE.HULLS) SE.hullById[h.id] = h;
  SE.driveById = {};
  for (const d of SE.DRIVES) SE.driveById[d.id] = d;
  SE.moduleById = {};
  for (const m of SE.MODULES) SE.moduleById[m.id] = m;

  // ---- research progression (unchanged mechanics) ----
  SE.startResearch = function (state, techId) {
    const t = SE.techById[techId];
    if (!t || !SE.canResearch(state, t)) return false;
    state.research.activeId = techId;
    if (state.research.progressFor !== techId) {
      state.research.progress = state.research.banked[techId] || 0;
      state.research.progressFor = techId;
    }
    return true;
  };

  SE.tickResearch = function (state, points) {
    const cap = SE.BALANCE.research.stockpileCap;
    const r = state.research;
    if (!r.activeId) { r.stockpile = Math.min((r.stockpile || 0) + points, cap); return; }
    if (r.stockpile) { points += r.stockpile; r.stockpile = 0; }
    r.progress += points;
    const t = SE.techById[r.activeId];
    if (r.progress >= t.cost) {
      state.researched.push(t.id);
      r.banked[t.id] = 0;
      const overflow = r.progress - t.cost;
      r.activeId = null; r.progress = 0; r.progressFor = null;
      r.stockpile = Math.min(overflow, cap);
      state.effects = SE.computeEffects(state.researched);
      const unlocks = SE.techUnlocks(t.id);
      const extra = unlocks.length ? ` Unlocked: ${unlocks.join(', ')}.` : '';
      SE.log(state, 'research', `🔬 Research complete: ${t.name} — ${t.desc}${extra}`);
      SE.notify(state, `Research complete: ${t.name}`, 'good');
    } else {
      r.banked[r.activeId] = r.progress;
    }
  };

})(window.SE);
