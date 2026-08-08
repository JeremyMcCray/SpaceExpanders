/* SpaceExpander — sol.js
   Sol system development (Phase 4): the early-game layer.

   DESIGN NOTES (read before editing):
   • There are no flat "Industry +1 / Agri +1 / Labs +1" buttons any more.
     Earth contributes a FLAT base (SE.BALANCE.earth.baseMaterials etc.) and
     every increase after that comes from a PLACE — Luna, Mars, the Belt,
     Mercury, the Kuiper frontier — developed stage by stage.
   • A stage costs materials at commission (Earth ships the hardware) and
     then WORK, paid out of Sol's construction output over the years that
     follow. Only the head of state.sol.queue is worked on. This is exactly
     the colony-project pattern (js/colony.js): no timer, no separate
     workforce, and the cost of building one thing is not building another.
   • Luna's lean is `build`, which multiplies Sol's construction output — so
     developing Luna first makes every later stage anywhere in the system
     faster. That compounding IS the opening decision; `node tools/headless.js
     sol` exists to prove it pays off and when.
   • A site's fx are the ABSOLUTE contribution of its current stage (stage fx
     are monotonic within a site, so there is no aggregation rule to get
     wrong there). ACROSS sites: the summed keys add, the multiplied keys
     multiply — see SITE_FX_SUM / SITE_FX_MULT below.
   • An UNDEVELOPED system is a true no-op: every summed key is 0, every
     multiplied key is 1, and SE.tickSol takes no RNG draw at all until at
     least one site stands. That is what keeps every pre-Phase-4 harness
     table bit-identical.
   • All tuning lives in SE.BALANCE.sol; all flavour in SE.SOL_SITES. */
'use strict';
(function (SE) {

  const BS = () => SE.BALANCE.sol;

  // The two aggregation rules, and nothing else. `pop` is people, not a rate.
  const SITE_FX_SUM = ['materials', 'supplies', 'research', 'pop'];
  const SITE_FX_MULT = ['output', 'build', 'yard', 'telescope'];

  SE.solState = function (state) {
    if (!state.sol) state.sol = { sites: {}, queue: [], strikeUntil: 0 };
    if (!state.sol.sites) state.sol.sites = {};
    if (!state.sol.queue) state.sol.queue = [];
    return state.sol;
  };

  // Completed stages at a site (0 = nothing has ever been built there).
  SE.siteLevel = function (state, id) {
    return SE.solState(state).sites[id] || 0;
  };

  SE.siteStages = function (id) {
    const d = BS().sites[id];
    return (d && d.stages) || [];
  };

  SE.siteMaxLevel = function (id) { return SE.siteStages(id).length; };

  // The stage a site would build NEXT (null once it is finished).
  SE.siteNextStage = function (state, id) {
    return SE.siteStages(id)[SE.siteLevel(state, id)] || null;
  };

  // Flavour name of stage n (1-based), for milestone lines and the picker.
  SE.siteStageName = function (id, n) {
    const s = SE.siteById[id];
    return (s && s.stages[n - 1]) || `stage ${n}`;
  };

  // ---- aggregated effects -------------------------------------------
  // Every site contributes exactly its current stage's fx. Neutral for an
  // undeveloped system, which is why nothing downstream had to change shape.
  SE.solFx = function (state) {
    const fx = { materials: 0, supplies: 0, research: 0, pop: 0,
      output: 1, build: 1, yard: 1, telescope: 1 };
    const sites = SE.solState(state).sites;
    for (const id in sites) {
      const lvl = sites[id];
      const stage = SE.siteStages(id)[lvl - 1];
      if (!stage || !stage.fx) continue;
      for (const k of SITE_FX_SUM) if (stage.fx[k] !== undefined) fx[k] += stage.fx[k];
      for (const k of SITE_FX_MULT) if (stage.fx[k] !== undefined) fx[k] *= stage.fx[k];
    }
    return fx;
  };

  // Souls living offworld but inside Sol. Counted by SE.totalOffworldPop, so
  // the Assembly's "N souls beyond Earth" directives see them too — they are
  // offworld by any honest definition.
  SE.solPopulation = function (state) { return SE.solFx(state).pop; };

  // ---- construction --------------------------------------------------
  // Work units per year the Sol program can lay down. The SINGLE source of
  // that term: the tick, the stage ETA and the harness all read it.
  SE.solBuildOutput = function (state) {
    const B = BS();
    const striking = state.year < (SE.solState(state).strikeUntil || 0);
    return B.buildBase * state.effects.buildSpeed * SE.solFx(state).build
      * (striking ? B.strikeMult : 1);
  };

  SE.siteQueueIndex = function (state, id) {
    return SE.solState(state).queue.findIndex(q => q.siteId === id);
  };

  // 'maxed' | 'building' | 'queued' | 'available' | 'locked'
  // `missing` lists the human-readable reasons a locked stage is locked.
  SE.siteStatus = function (state, id) {
    const stage = SE.siteNextStage(state, id);
    const qi = SE.siteQueueIndex(state, id);
    if (qi === 0) return { status: 'building', stage, missing: [] };
    if (qi > 0) return { status: 'queued', stage, missing: [] };
    if (!stage) return { status: 'maxed', stage: null, missing: [] };
    const missing = [];
    if (stage.techReq && !state.researched.includes(stage.techReq)) {
      missing.push((SE.techById[stage.techReq] || { name: stage.techReq }).name);
    }
    for (const dep in (stage.req || {})) {
      if (SE.siteLevel(state, dep) < stage.req[dep]) {
        const d = SE.siteById[dep];
        missing.push(`${d ? d.name : dep} — ${SE.siteStageName(dep, stage.req[dep])}`);
      }
    }
    return { status: missing.length ? 'locked' : 'available', stage, missing };
  };

  // Years until the head of the queue is done (Infinity if nothing builds).
  SE.siteEta = function (state, job) {
    const sol = SE.solState(state);
    job = job || sol.queue[0];
    if (!job) return null;
    if (job !== sol.queue[0]) return Infinity;   // waiting its turn
    const rate = SE.solBuildOutput(state);
    if (!(rate > 0)) return Infinity;
    return Math.max(0, job.work - job.progress) / rate;
  };

  // Commission the next stage of a site. Earth pays the hardware now; Sol's
  // construction crews pay the rest over the years. RNG-free — safe to call
  // from the UI or the harness at any moment.
  SE.commissionSite = function (state, id) {
    const sol = SE.solState(state);
    const site = SE.siteById[id];
    if (!site || !BS().sites[id]) return { ok: false, msg: 'Unknown site.' };
    const st = SE.siteStatus(state, id);
    if (st.status === 'maxed') return { ok: false, msg: `${site.name} is fully developed.` };
    if (st.status === 'building' || st.status === 'queued') return { ok: false, msg: `${site.name} is already commissioned.` };
    if (st.status === 'locked') return { ok: false, msg: `Not yet possible: ${st.missing.join(' · ')}.` };
    if (sol.queue.length >= BS().queueMax) return { ok: false, msg: 'The Sol program already has all the work it can carry.' };
    if (state.materials < st.stage.mat) return { ok: false, msg: `Not enough materials — ${SE.fmtNum(st.stage.mat)} needed.` };
    state.materials -= st.stage.mat;
    const n = SE.siteLevel(state, id) + 1;
    sol.queue.push({ siteId: id, stage: n, work: st.stage.work, progress: 0, startYear: state.year });
    SE.log(state, 'build', `${site.icon} ${site.name}: ${SE.siteStageName(id, n)} commissioned — ${SE.fmtNum(st.stage.mat)} materials lifted from Earth.`);
    return { ok: true };
  };

  // Cancel a commissioned stage. The hardware is already out there and the
  // work is already done: nothing comes back. Commitments are real.
  SE.abandonSite = function (state, id) {
    const sol = SE.solState(state);
    const i = SE.siteQueueIndex(state, id);
    if (i < 0) return false;
    const job = sol.queue.splice(i, 1)[0];
    const site = SE.siteById[id];
    SE.log(state, 'event', `🚧 ${site ? site.name : id}: ${SE.siteStageName(id, job.stage)} abandoned. The half-built works are left to the vacuum.`);
    return true;
  };

  SE.finishSiteStage = function (state) {
    const sol = SE.solState(state);
    const job = sol.queue.shift();
    if (!job) return null;
    sol.sites[job.siteId] = job.stage;
    const site = SE.siteById[job.siteId] || { name: job.siteId, icon: '🏗️' };
    const name = SE.siteStageName(job.siteId, job.stage);
    SE.log(state, 'milestone', `${site.icon} ${site.name}: ${name} is operational after ${SE.fmtDur(Math.max(0.1, state.year - job.startYear))} of work — ${SE.siteStageEffectText(job.siteId, job.stage)}.`);
    SE.notify(state, `${site.name}: ${name} complete`, 'milestone');
    return job;
  };

  // ---- the tick -------------------------------------------------------
  // Takes NO RNG draw until something has actually been built in Sol, so an
  // Earth-only game keeps the pre-Phase-4 random stream call for call.
  SE.tickSol = function (state, dt) {
    const sol = SE.solState(state);
    const job = sol.queue[0];
    if (job) {
      job.progress += SE.solBuildOutput(state) * dt;
      if (job.progress >= job.work) SE.finishSiteStage(state);
    }
    let developed = 0;
    for (const id in sol.sites) if (sol.sites[id] > 0) developed++;
    if (!developed) return;
    const B = BS();
    if (Math.random() < B.eventChancePerYr * Math.min(developed, B.eventSiteCap) * dt) {
      SE.solEvent(state);
    }
  };

  // ---- events ---------------------------------------------------------
  // Severity, the target site and every cost are rolled HERE, at queue time,
  // and stored in pd.data — the decision framework's rule (js/decisions.js).
  SE.solEvent = function (state) {
    const B = BS();
    const sol = SE.solState(state);
    const ev = SE.weightedPick(Math.random, SE.SOL_EVENTS);
    // Prefer the site under construction; otherwise any developed one.
    const built = Object.keys(sol.sites).filter(id => sol.sites[id] > 0);
    const job = sol.queue[0];
    const id = job ? job.siteId : built[Math.floor(Math.random() * built.length)];
    const site = SE.siteById[id] || { name: 'the Sol program', icon: '🏗️' };
    const rates = SE.earthRates(state);

    switch (ev.id) {
      case 'accident': {
        const frac = B.incidentProgressFrac[0] + Math.random() * B.incidentProgressFrac[1];
        if (!job) {
          // Nothing is being built, so there is nothing to decide: an
          // installation breaks and Earth pays to put it right.
          const cost = Math.round(rates.materials * B.incidentIdleMatFrac);
          state.materials = Math.max(0, state.materials - cost);
          SE.log(state, 'event', `${site.icon} ${site.name}: ${ev.name} — repairs consume ${SE.fmtNum(cost)} materials.`);
          break;
        }
        SE.queueDecision(state, 'sol_incident', {
          siteId: id, name: site.name, icon: site.icon,
          loss: job.work * frac,
          matLoss: 0,
          bail: Math.round((SE.siteStages(id)[job.stage - 1] || { mat: 0 }).mat * B.incidentBailFrac),
        });
        break;
      }
      case 'dispute':
        SE.queueDecision(state, 'sol_dispute', {
          siteId: id, name: site.name, icon: site.icon,
          supCost: Math.round(rates.supplies * B.disputeSupFrac),
        });
        break;
      case 'seam': {
        const gain = rates.materials * B.windfallMatYrs;
        state.materials += gain;
        SE.log(state, 'good', `${site.icon} ${site.name}: ${ev.name} — ${SE.fmtNum(gain)} materials.`);
        break;
      }
      case 'spinoff': {
        const gain = rates.research * B.windfallResYrs;
        state.research.stockpile = (state.research.stockpile || 0) + gain;
        SE.log(state, 'good', `${site.icon} ${site.name}: ${ev.name} — +${SE.fmtNum(gain)} research.`);
        break;
      }
      case 'bumper': {
        const gain = rates.supplies * B.windfallSupYrs;
        state.supplies += gain;
        SE.log(state, 'good', `${site.icon} ${site.name}: ${ev.name} — ${SE.fmtNum(gain)} supplies.`);
        break;
      }
    }
  };

  // ---- labels ---------------------------------------------------------
  // One place to describe a site fx key — the UI, the milestone lines and
  // the harness all read this, so a new key only needs describing once.
  SE.siteFxLabel = function (key, val) {
    switch (key) {
      case 'materials': return `⛏️ +${SE.fmtNum(val)} materials/yr`;
      case 'supplies':  return `📦 +${SE.fmtNum(val)} supplies/yr`;
      case 'research':  return `🔬 +${SE.fmtNum(val)} research/yr`;
      case 'pop':       return `👥 ${SE.fmtNum(val)} living there`;
      case 'output':    return `⚡ all Sol output ×${val.toFixed(2)}`;
      case 'build':     return `🏗️ Sol construction ×${val.toFixed(2)}`;
      case 'yard':      return `🔨 ship construction ×${val.toFixed(2)}`;
      case 'telescope': return `📡 Sol's survey horizon ×${val.toFixed(2)}`;
      default:          return `${key} ${val}`;
    }
  };

  SE.siteStageEffectText = function (id, n) {
    const stage = SE.siteStages(id)[n - 1];
    if (!stage || !stage.fx) return '';
    return Object.keys(stage.fx).map(k => SE.siteFxLabel(k, stage.fx[k])).join(' · ');
  };

  // What a stage ADDS over the one below it — the honest pitch for the
  // picker, since stage fx are absolute totals for the site.
  SE.siteStageDelta = function (id, n) {
    const stage = SE.siteStages(id)[n - 1];
    if (!stage) return [];
    const prev = (SE.siteStages(id)[n - 2] || { fx: {} }).fx;
    const out = [];
    for (const k in stage.fx) {
      const before = prev[k] !== undefined ? prev[k] : (SITE_FX_MULT.includes(k) ? 1 : 0);
      if (Math.abs(stage.fx[k] - before) < 1e-9) continue;
      out.push(SE.siteFxLabel(k, stage.fx[k]));
    }
    return out;
  };

})(window.SE);
