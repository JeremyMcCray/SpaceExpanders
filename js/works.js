/* SpaceExpander — works.js
   THE DEEP SPACE WORKS (Phase 5): megaprojects at other stars.

   DESIGN NOTES (read before editing):
   • This is js/sol.js's machinery — a named place, staged, gated by tech,
     paid in materials at commission and then in WORK over the years, with
     absolute-per-stage fx aggregated across everything built — moved out of
     the solar system. Deliberately NOT a third construction system.
   • What makes it a different game from Sol is DISTANCE. Every job is priced
     and paced by its REMOTENESS: the light-years to the nearest ANCHOR, after
     that anchor's own pull is subtracted. Materials are hauled (cost ×haul);
     the crews out there work slowly (rate ×reach).
   • ANCHORS ARE THE THINGS YOU ALREADY BUILT — Sol, every colony, every
     system carrying a station. So the programme creeps outward in a CHAIN,
     and a Communication Array (fx `link`) is literally a machine for making
     the next system closer. Building the cheap waystation at 12 ly is what
     makes the institute at 30 ly affordable; skipping it is not.
   • ONE stage in the whole galaxy is worked on at a time (the head of
     state.works.queue). Choosing what the programme does this decade is the
     entire late-game decision, exactly as it is in Sol.
   • Stations stand at STARS, never at Sol. Sol has SE.SOL_SITES; the two
     tracks must never offer the same ground.
   • THIS FILE TAKES NO RNG DRAW, EVER. There are no station events. That is
     what keeps every pre-Phase-5 harness table byte-for-byte identical for a
     game that never builds one — verify with `diff`, not by eye.
   • All tuning lives in SE.BALANCE.works; all flavour in SE.STATIONS. */
'use strict';
(function (SE) {

  const BW = () => SE.BALANCE.works;

  // Aggregation rules, and nothing else.
  //   SUM/MULT are GLOBAL — the programme's total, wherever it stands.
  //   SPATIAL keys never aggregate globally: they are asked for at a place
  //   (a voyage's path, a colony's orbit, a vantage point) and answered with
  //   the BEST station in range. Adding a key means adding it to exactly one
  //   of these three lists and to SE.stationFxLabel.
  const FX_SUM = ['materials', 'supplies', 'research', 'pop', 'slipway', 'programmes'];
  const FX_MULT = ['works', 'yard'];
  const FX_SPATIAL = ['lane', 'guard', 'deliver', 'watch', 'link', 'relay'];

  const NEUTRAL_SUM = 0, NEUTRAL_MULT = 1;

  SE.worksState = function (state) {
    if (!state.works) state.works = { built: {}, queue: [], seq: 0 };
    if (!state.works.built) state.works.built = {};
    if (!state.works.queue) state.works.queue = [];
    return state.works;
  };

  // ---- the roster ------------------------------------------------------
  SE.stationStages = function (typeId) {
    const d = BW().types[typeId];
    return (d && d.stages) || [];
  };
  SE.stationMaxLevel = function (typeId) { return SE.stationStages(typeId).length; };

  // Completed stages of one station type at one system (0 = nothing there).
  SE.stationLevel = function (state, starId, typeId) {
    const at = SE.worksState(state).built[starId];
    return (at && at[typeId]) || 0;
  };

  // Everything standing at a system: { typeId: level }. Never null.
  SE.starStations = function (state, starId) {
    return SE.worksState(state).built[starId] || {};
  };

  SE.starHasStation = function (state, starId) {
    const at = SE.starStations(state, starId);
    for (const k in at) if (at[k] > 0) return true;
    return false;
  };

  // Every system carrying anything at all, as star objects.
  SE.stationSystems = function (state) {
    const out = [];
    for (const id in SE.worksState(state).built) {
      const star = state.stars[id];
      if (star && SE.starHasStation(state, star.id)) out.push(star);
    }
    return out;
  };

  SE.stationNextStage = function (state, starId, typeId) {
    return SE.stationStages(typeId)[SE.stationLevel(state, starId, typeId)] || null;
  };

  SE.stationStageName = function (typeId, n) {
    const s = SE.stationById[typeId];
    return (s && s.stages[n - 1]) || `stage ${n}`;
  };

  // ---- effects ---------------------------------------------------------
  // What one SYSTEM contributes: every station type there at its current
  // stage. Spatial keys take the best of the local stations; the summed and
  // multiplied ones are folded in the same pass so the global aggregate can
  // just walk systems.
  SE.stationFxAt = function (state, starId) {
    const fx = { materials: 0, supplies: 0, research: 0, pop: 0, slipway: 0, programmes: 0,
      works: 1, yard: 1, lane: 1, guard: 0, deliver: 1, watch: 0, link: 0, relay: 1 };
    const at = SE.starStations(state, starId);
    for (const typeId in at) {
      const stage = SE.stationStages(typeId)[at[typeId] - 1];
      if (!stage || !stage.fx) continue;
      for (const k of FX_SUM) if (stage.fx[k] !== undefined) fx[k] += stage.fx[k];
      for (const k of FX_MULT) if (stage.fx[k] !== undefined) fx[k] *= stage.fx[k];
      for (const k of FX_SPATIAL) if (stage.fx[k] !== undefined) fx[k] = Math.max(fx[k], stage.fx[k]);
    }
    return fx;
  };

  // The programme's GLOBAL contribution. Spatial keys are deliberately absent
  // — asking "how much lane boost does the galaxy have" is a category error.
  SE.worksFx = function (state) {
    const fx = { materials: NEUTRAL_SUM, supplies: NEUTRAL_SUM, research: NEUTRAL_SUM,
      pop: NEUTRAL_SUM, slipway: NEUTRAL_SUM, programmes: NEUTRAL_SUM,
      works: NEUTRAL_MULT, yard: NEUTRAL_MULT };
    const built = SE.worksState(state).built;
    for (const starId in built) {
      const at = built[starId];
      for (const typeId in at) {
        const stage = SE.stationStages(typeId)[at[typeId] - 1];
        if (!stage || !stage.fx) continue;
        for (const k of FX_SUM) if (stage.fx[k] !== undefined) fx[k] += stage.fx[k];
        for (const k of FX_MULT) if (stage.fx[k] !== undefined) fx[k] *= stage.fx[k];
      }
    }
    return fx;
  };

  // Souls living on stations. Counted by SE.totalOffworldPop like Sol's.
  SE.worksPopulation = function (state) { return SE.worksFx(state).pop; };

  // ---- distance: the whole point ---------------------------------------
  // Everywhere the programme can work FROM, and how far each place reaches.
  // The shape mirrors SE.observatories (js/galaxy.js) on purpose: one list,
  // one definition, everything else asks it.
  SE.worksAnchors = function (state) {
    const B = BW();
    const out = [{ x: 0, y: 0, ly: B.anchorSolLy, what: 'Sol' }];
    for (const c of state.colonies || []) {
      const s = state.stars[c.starId];
      if (s) out.push({ x: s.x, y: s.y, ly: B.anchorColonyLy, what: c.name });
    }
    for (const s of SE.stationSystems(state)) {
      // A Communication Array does not move anything closer — it makes the
      // distance manageable, which in this model is the same number.
      out.push({ x: s.x, y: s.y, ly: B.anchorStationLy + SE.stationFxAt(state, s.id).link, what: s.name });
    }
    return out;
  };

  // Light-years from `star` to the nearest anchor, net of that anchor's pull.
  // 0 means the programme is already established there.
  SE.worksRemoteness = function (state, star) {
    const S = SE.CONST.LY_SCALE;
    let best = Infinity, from = null;
    for (const a of SE.worksAnchors(state)) {
      const d = Math.max(0, Math.hypot(star.x - a.x, star.y - a.y) / S - a.ly);
      if (d < best) { best = d; from = a; }
    }
    return { ly: isFinite(best) ? best : 0, from };
  };

  // Multiplier on the work rate of a job out there (1 at an anchor).
  SE.worksReach = function (state, star) {
    return 1 / (1 + SE.worksRemoteness(state, star).ly / BW().reachHalfLy);
  };

  // Multiplier on the materials a stage costs (1 at an anchor).
  SE.worksHaul = function (state, star) {
    return 1 + SE.worksRemoteness(state, star).ly / BW().haulRefLy;
  };

  // ---- construction ----------------------------------------------------
  // Work units per year the programme can lay down before remoteness. Rings
  // multiply it (they are the Luna of this phase — the compounding pick),
  // and Sol's own construction machine underwrites the whole thing.
  SE.worksOutput = function (state) {
    return BW().buildBase * state.effects.buildSpeed
      * SE.solFx(state).build * SE.worksRingMult(state);
  };

  // The two GLOBAL multipliers this phase can stack without limit, capped.
  // Sol needs no such guard — there is exactly one Luna — but every star in
  // the galaxy could carry a Ring or a shipyard, so these two would grow
  // exponentially in the number of systems developed. Past the cap the
  // station is still a city, still feeds the programme and still houses
  // millions; it just stops making things faster.
  SE.worksRingMult = function (state) {
    return Math.min(SE.worksFx(state).works, BW().worksMultMax);
  };
  SE.worksYardMult = function (state) {
    return Math.min(SE.worksFx(state).yard, BW().yardMultMax);
  };

  // What this stage costs at THIS system right now (haul applied).
  SE.stationCost = function (state, star, typeId) {
    const stage = SE.stationNextStage(state, star.id, typeId);
    if (!stage) return null;
    return { mat: Math.round(stage.mat * SE.worksHaul(state, star)), work: stage.work };
  };

  SE.stationQueueIndex = function (state, starId, typeId) {
    return SE.worksState(state).queue.findIndex(q => q.starId === starId && q.type === typeId);
  };

  // 'maxed' | 'building' | 'queued' | 'available' | 'locked'
  // `missing` lists the human-readable reasons a locked stage is locked.
  SE.stationStatus = function (state, starId, typeId) {
    const stage = SE.stationNextStage(state, starId, typeId);
    const qi = SE.stationQueueIndex(state, starId, typeId);
    if (qi === 0) return { status: 'building', stage, missing: [] };
    if (qi > 0) return { status: 'queued', stage, missing: [] };
    if (!stage) return { status: 'maxed', stage: null, missing: [] };
    const missing = [];
    if (stage.techReq && !state.researched.includes(stage.techReq)) {
      missing.push((SE.techById[stage.techReq] || { name: stage.techReq }).name);
    }
    // `req` names OTHER stations at the SAME system: a ring needs a yard to
    // build it, and the frontier grows in the order it can physically grow.
    for (const dep in (stage.req || {})) {
      if (SE.stationLevel(state, starId, dep) < stage.req[dep]) {
        const d = SE.stationById[dep];
        missing.push(`${d ? d.name : dep} — ${SE.stationStageName(dep, stage.req[dep])} (here)`);
      }
    }
    return { status: missing.length ? 'locked' : 'available', stage, missing };
  };

  // Can the programme work at this system at all? The chart is the limit:
  // nothing may be commissioned at a star nobody has detected, and Sol runs
  // its own development track.
  SE.stationSiteOk = function (state, star) {
    if (!star || star.isSol) return false;
    return SE.starKnown(star);
  };

  // Years until the head of the queue is done (Infinity if nothing builds).
  SE.stationEta = function (state, job) {
    const w = SE.worksState(state);
    job = job || w.queue[0];
    if (!job) return null;
    if (job !== w.queue[0]) return Infinity;      // waiting its turn
    const star = state.stars[job.starId];
    if (!star) return Infinity;
    const rate = SE.worksOutput(state) * SE.worksReach(state, star);
    if (!(rate > 0)) return Infinity;
    return Math.max(0, job.work - job.progress) / rate;
  };

  // Commission the next stage of a station. Earth pays the hardware and the
  // haul now; the crews out there pay the rest over the years. RNG-free (the
  // job id comes from a counter, never SE.uid) — safe from UI or harness.
  SE.commissionStation = function (state, starId, typeId) {
    const w = SE.worksState(state);
    const star = state.stars[starId];
    const def = SE.stationById[typeId];
    if (!def || !BW().types[typeId]) return { ok: false, msg: 'Unknown station.' };
    if (!SE.stationSiteOk(state, star)) {
      return { ok: false, msg: star && star.isSol
        ? 'Sol is developed through its own programme.'
        : 'That system is not on the chart.' };
    }
    const st = SE.stationStatus(state, starId, typeId);
    if (st.status === 'maxed') return { ok: false, msg: `The ${def.name} at ${star.name} is complete.` };
    if (st.status === 'building' || st.status === 'queued') return { ok: false, msg: `Already commissioned.` };
    if (st.status === 'locked') return { ok: false, msg: `Not yet possible: ${st.missing.join(' · ')}.` };
    if (w.queue.length >= BW().queueMax) return { ok: false, msg: 'The Deep Space Works already has all the work it can carry.' };
    const cost = SE.stationCost(state, star, typeId);
    if (state.materials < cost.mat) return { ok: false, msg: `Not enough materials — ${SE.fmtNum(cost.mat)} needed to ship it that far.` };
    state.materials -= cost.mat;
    const n = SE.stationLevel(state, starId, typeId) + 1;
    const rem = SE.worksRemoteness(state, star);
    w.queue.push({
      id: 'w' + (w.seq = (w.seq || 0) + 1),
      starId, type: typeId, stage: n,
      work: cost.work, progress: 0, startYear: state.year,
    });
    SE.log(state, 'build', `${def.icon} ${star.name}: ${SE.stationStageName(typeId, n)} commissioned — ${SE.fmtNum(cost.mat)} materials`
      + (rem.ly > 0.05 ? ` hauled ${SE.fmtLy(rem.ly)} beyond ${rem.from ? rem.from.what : 'the frontier'}.` : ' shipped out.'));
    return { ok: true };
  };

  // Cancel a commissioned stage. The hardware is already out there and the
  // work is already done: nothing comes back. Commitments are real.
  SE.abandonStation = function (state, starId, typeId) {
    const w = SE.worksState(state);
    const i = SE.stationQueueIndex(state, starId, typeId);
    if (i < 0) return false;
    const job = w.queue.splice(i, 1)[0];
    const def = SE.stationById[typeId] || { name: typeId };
    const star = state.stars[starId] || { name: 'a distant system' };
    SE.log(state, 'event', `🚧 ${star.name}: ${SE.stationStageName(typeId, job.stage)} abandoned. The half-built works are left to the dark.`);
    return true;
  };

  SE.finishStation = function (state) {
    const w = SE.worksState(state);
    const job = w.queue.shift();
    if (!job) return null;
    if (!w.built[job.starId]) w.built[job.starId] = {};
    w.built[job.starId][job.type] = job.stage;
    const def = SE.stationById[job.type] || { name: job.type, icon: '🏗️' };
    const star = state.stars[job.starId] || { name: 'a distant system' };
    const name = SE.stationStageName(job.type, job.stage);
    SE.log(state, 'milestone', `${def.icon} ${star.name}: ${name} is operational after ${SE.fmtDur(Math.max(0.1, state.year - job.startYear))} of work — ${SE.stationStageEffectText(job.type, job.stage)}.`);
    SE.notify(state, `${star.name}: ${name} complete`, 'milestone');
    return job;
  };

  // ---- the tick --------------------------------------------------------
  // Pure arithmetic on the head of one queue. No RNG, no events, so a galaxy
  // with no stations is not merely balanced the same — it is the same run.
  SE.tickWorks = function (state, dt) {
    const w = SE.worksState(state);
    const job = w.queue[0];
    if (!job) return;
    const star = state.stars[job.starId];
    if (!star) { w.queue.shift(); return; }      // system vanished (debug states)
    job.progress += SE.worksOutput(state) * SE.worksReach(state, star) * dt;
    if (job.progress >= job.work) SE.finishStation(state);
  };

  // ---- spatial queries -------------------------------------------------
  // Perpendicular distance in light-years from a system to a path. Exported
  // because js/comms.js asks the same question of a MESSAGE's path — one
  // definition, two kinds of traffic.
  const segDistLy = SE.segDistLy = function (px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? SE.clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1) : 0;
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t)) / SE.CONST.LY_SCALE;
  }

  // What the infrastructure does for a crossing from a to b (world coords).
  // Mass drivers throw a passing ship along its lane; patrol stations put
  // someone on the emergency band.
  //
  // Every qualifying station on the route COMPOUNDS: one driver is a shove,
  // a line of them is a highway. That is the entire reason to build a
  // CORRIDOR rather than one excellent facility, and it is why both terms
  // are capped (BALANCE.works.laneMax here, the ship's 0..0.7 guard clamp
  // at launch).
  //
  // Resolved ONCE, at launch — a station finished mid-voyage does not reach
  // back and rescue a ship already flying, which is both fairer and keeps a
  // ship's stats an honest snapshot of the day it left.
  SE.worksLane = function (state, a, b) {
    const B = BW();
    let lane = 1, guard = 0, posts = 0;
    for (const star of SE.stationSystems(state)) {
      const fx = SE.stationFxAt(state, star.id);
      if (fx.lane <= 1 && fx.guard <= 0) continue;
      if (segDistLy(star.x, star.y, a.x, a.y, b.x, b.y) > B.laneLy) continue;
      lane *= fx.lane;
      guard += fx.guard;
      posts++;
    }
    return { lane: Math.min(lane, B.laneMax), guard, posts };
  };

  // Fraction of a freighter's hold that a nearby waystation gets on the
  // ground. Multiplies with the colony's own Orbital Depot project.
  SE.worksDeliveryAt = function (state, star) {
    const B = BW();
    let best = 1;
    for (const s of SE.stationSystems(state)) {
      const d = Math.hypot(star.x - s.x, star.y - s.y) / SE.CONST.LY_SCALE;
      if (d > B.depotLy) continue;
      best = Math.max(best, SE.stationFxAt(state, s.id).deliver);
    }
    return best;
  };

  // Vantage points contributed by Watchtowers, in the shape SE.observatories
  // wants. Radii are multiplied there by Communications tech like every
  // other eye humanity owns.
  SE.worksWatchers = function (state) {
    const out = [];
    for (const s of SE.stationSystems(state)) {
      const watch = SE.stationFxAt(state, s.id).watch;
      if (watch > 0) out.push({ x: s.x, y: s.y, ly: watch });
    }
    return out;
  };

  // ---- labels ----------------------------------------------------------
  // One place to describe a station fx key — the UI, the milestone lines and
  // the harness all read this, so a new key only needs describing once.
  SE.stationFxLabel = function (key, val) {
    switch (key) {
      case 'materials': return `⛏️ +${SE.fmtNum(val)} materials/yr`;
      case 'supplies':  return `📦 +${SE.fmtNum(val)} supplies/yr`;
      case 'research':  return `🔬 +${SE.fmtNum(val)} research/yr`;
      case 'pop':       return `👥 ${SE.fmtNum(val)} living there`;
      case 'slipway':   return `🔨 +${val} Earth slipway${val === 1 ? '' : 's'}`;
      case 'programmes': return `🧵 +${val} research programme${val === 1 ? '' : 's'} at once`;
      case 'works':     return `🏗️ deep-space construction ×${val.toFixed(2)}`;
      case 'yard':      return `🔨 ship construction ×${val.toFixed(2)}`;
      case 'lane':      return `⌁ passing ships ×${val.toFixed(2)} speed`;
      case 'guard':     return `🛡️ passing ships −${Math.round(val * 100)}% mishaps`;
      case 'deliver':   return `📦 nearby deliveries +${Math.round((val - 1) * 100)}%`;
      case 'watch':     return `🔭 charts ${SE.fmtLy(val)} around it`;
      case 'link':      return `📡 logistics reach +${SE.fmtLy(val)}`;
      case 'relay':     return `📡 messages passing within ${SE.fmtLy(SE.BALANCE.comms.relayLy)} travel ×${val.toFixed(2)}`;
      default:          return `${key} ${val}`;
    }
  };

  SE.stationStageEffectText = function (typeId, n) {
    const stage = SE.stationStages(typeId)[n - 1];
    if (!stage || !stage.fx) return '';
    return Object.keys(stage.fx).map(k => SE.stationFxLabel(k, stage.fx[k])).join(' · ');
  };

  // What a stage ADDS over the one below it — the honest pitch for the
  // picker, since stage fx are absolute totals for the station.
  SE.stationStageDelta = function (typeId, n) {
    const stage = SE.stationStages(typeId)[n - 1];
    if (!stage) return [];
    const prev = (SE.stationStages(typeId)[n - 2] || { fx: {} }).fx;
    const out = [];
    for (const k in stage.fx) {
      const before = prev[k] !== undefined ? prev[k]
        : (FX_MULT.includes(k) || k === 'lane' || k === 'deliver' || k === 'relay') ? 1 : 0;
      if (Math.abs(stage.fx[k] - before) < 1e-9) continue;
      out.push(SE.stationFxLabel(k, stage.fx[k]));
    }
    return out;
  };

})(window.SE);
