/* SpaceExpander — colony.js
   Colony founding, demographic growth, food economy, development stages,
   late-game self-expansion.

   DESIGN NOTES (read before editing):
   • Population is a cohort model (js/demography.js). colony.population is a
     cached total kept in sync every tick — read it freely, never write it.
   • Self-sufficiency is EMERGENT, not scripted: local food production is
     infra × foodPerInfraYr × hab × biotech, and need is pop × usePerColonistYr.
     A booming colony's births outrun its construction crews, so young
     colonies plateau below 100% and stay dependent on Earth's freighters
     until growth slows, biotech lands, or the player over-invests early.
   • FOCUS POLICIES (Phase 3a) are multipliers on the SAME formulas, never a
     new subsystem: colony.focus names the policy, colony.focusW holds the
     *effective* weights, which ease toward the policy's weights over a few
     years (labour retraining — the morale relaxation pattern). 'balanced'
     is all 1.0, so an untouched colony is bit-identical to pre-Phase-3a.
   • PROJECTS (Phase 3b) are also multipliers on the same formulas, bought
     with the SAME construction labour that raises infra: while one is under
     way, BALANCE.colony.projects.laborShare of the colony's build output
     goes into the project instead of into farms. A colony that builds
     nothing is bit-identical to pre-Phase-3b (every fx neutral, no extra
     RNG draws).
   • All tuning numbers live in SE.BALANCE.colony / SE.BALANCE.demography /
     SE.BALANCE.events. Verify changes with `node tools/headless.js`. */
'use strict';
(function (SE) {

  const BC = () => SE.BALANCE.colony;
  const BE = () => SE.BALANCE.events;

  // demoOrCount: a cohort array from an arriving ship, or a plain number
  // (legacy saves / debug), which gets a settler age pyramid.
  SE.foundColony = function (state, ship, star, demoOrCount) {
    const d = Array.isArray(demoOrCount) ? demoOrCount : SE.demo.settlers(demoOrCount || 0);
    const pop = SE.demo.total(d);
    const nameIdx = state.colonies.length % SE.COLONY_NAMES.length;
    const colony = {
      id: SE.uid(),
      name: SE.COLONY_NAMES[nameIdx],
      starId: star.id,
      foundedYear: state.year,
      demo: d,
      population: pop,
      supplies: ship ? ship.supplies : 0,
      infra: pop * BC().startInfraPerColonist,
      morale: 0.6,
      focus: SE.DEFAULT_FOCUS,
      focusW: null,               // effective weights; lazily seeded on tick
      projects: { done: [], queue: [] },
      starving: false,
      selfSufficient: false,
      lastExpandYear: state.year,
      researchOut: 0,
      lastRates: null,
    };
    state.colonies.push(colony);
    return colony;
  };

  SE.colonyStage = function (colony) {
    let stage = SE.STAGES[0];
    for (const s of SE.STAGES) if (colony.population >= s.min) stage = s;
    return stage;
  };

  // ---- focus policies -------------------------------------------------
  // Target weights of the policy a colony has been ordered to follow.
  SE.focusTarget = function (colony) {
    const W = BC().focus.weights;
    return W[(colony && colony.focus) || SE.DEFAULT_FOCUS] || W[SE.DEFAULT_FOCUS];
  };

  // The weights actually in force right now. Colonies retrain gradually, so
  // these lag the order (see SE.tickColonyFocus). Always returns every key.
  SE.focusWeights = function (colony) {
    if (!colony) return SE.focusTarget(null);
    if (!colony.focusW) colony.focusW = Object.assign({}, SE.focusTarget(colony));
    return colony.focusW;
  };

  // 0..1 — how far the retraining toward the ordered policy has got.
  // 1 when the effective weights have converged (or nothing was ordered).
  SE.focusShiftProgress = function (colony) {
    const t = SE.focusTarget(colony), w = SE.focusWeights(colony);
    let spread = 0, gap = 0;
    for (const k in t) {
      spread = Math.max(spread, Math.abs(t[k] - 1));
      gap = Math.max(gap, Math.abs(t[k] - w[k]));
    }
    if (spread <= 1e-9) return 1;                 // balanced: nothing to learn
    return SE.clamp(1 - gap / spread, 0, 1);
  };

  // Order a colony onto a new focus. Returns true if anything changed.
  // Adds no RNG draws — safe to call from UI or harness at any time.
  SE.setColonyFocus = function (state, colony, focusId) {
    if (!colony || !SE.focusById[focusId]) return false;
    if (colony.focus === focusId) return false;
    colony.focus = focusId;
    SE.focusWeights(colony); // make sure the lag starts from where we are
    const f = SE.focusById[focusId];
    SE.logFrom(state, colony, 'build', `${f.icon} ${colony.name} adopts a ${f.name} focus — crews will retrain over the next few years.`);
    return true;
  };

  // Ease the effective weights toward the ordered policy (dt game-years).
  SE.tickColonyFocus = function (colony, dt) {
    const target = SE.focusTarget(colony);
    const w = SE.focusWeights(colony);
    const k = Math.min(1, BC().focus.shiftRate * dt);
    for (const key in target) {
      const cur = (w[key] === undefined) ? 1 : w[key];
      w[key] = cur + (target[key] - cur) * k;
    }
    return w;
  };

  // ---- projects (Phase 3b) -------------------------------------------
  // Permanent installations built by the colony's own construction crews.
  // Every fx below is neutral until something is finished, so a colony that
  // never builds anything runs exactly as it did before this phase.
  // `signal` (Relay Array) multiplies the speed of this colony's own link to
  // Earth (js/comms.js). It is the one project fx that touches nothing in the
  // simulation — only how out of date the Director's picture of this place is.
  const PROJECT_FX_NEUTRAL = { delivery: 1, habFloor: 0, research: 1, wellbeing: 1, guard: 0, signal: 1 };

  SE.colonyProjects = function (colony) {
    if (!colony.projects) colony.projects = { done: [], queue: [] };
    return colony.projects;
  };

  // Aggregated effects of everything BUILT here. Projects are one-shot and
  // unique, so at most one of them writes any given key — no MAX/MIN/SUM
  // aggregation rule is needed (unlike tech fx).
  SE.colonyProjectFx = function (colony) {
    const fx = Object.assign({}, PROJECT_FX_NEUTRAL);
    if (!colony) return fx;
    const defs = BC().projects.defs;
    for (const id of SE.colonyProjects(colony).done) {
      const d = defs[id];
      if (!d) continue;
      for (const k in d.fx) fx[k] = d.fx[k];
    }
    return fx;
  };

  // What a project would cost THIS colony right now. Both costs scale with
  // population because the payoff does; the numbers are frozen into the
  // queue entry at commission, so growth mid-build doesn't move the target.
  SE.projectCost = function (colony, id) {
    const d = BC().projects.defs[id];
    if (!d) return null;
    const pop = Math.max(0, (colony && colony.population) || 0);
    return { mat: Math.round(d.mat[0] + d.mat[1] * pop), work: d.work[0] + d.work[1] * pop };
  };

  // 'done' | 'building' | 'queued' | 'available'
  SE.projectStatus = function (colony, id) {
    const pj = SE.colonyProjects(colony);
    if (pj.done.includes(id)) return 'done';
    const i = pj.queue.findIndex(q => q.id === id);
    if (i === 0) return 'building';
    if (i > 0) return 'queued';
    return 'available';
  };

  // Infra units per year this colony's working-age hands can lay down. The
  // single source of the construction term — the tick, the project ETA and
  // the harness all read it, so there is one formula to tune.
  SE.colonyBuildOutput = function (state, colony) {
    const C = BC();
    const star = state.stars[colony.starId];
    const workers = SE.demo.count(colony.demo, C.workFromCohort, C.workToCohort);
    // fx.colonyBuild is the MULT-class tech key (js/tech.js): prefab
    // foundations, frontier medicine, xenoadaptive colonists, self-
    // assembling frames. It stacks across every tech that grants it and is
    // exactly ×1 with none of them researched.
    return workers * C.buildPerWorkerYr * state.effects.production * star.res
      * (state.effects.colonyBuild || 1)
      * (0.3 + colony.morale) * SE.focusWeights(colony).build;
  };

  // Years until the project at the head of the queue is finished (Infinity
  // if nobody is building — a starving colony builds nothing).
  SE.projectEta = function (state, colony) {
    const job = SE.colonyProjects(colony).queue[0];
    if (!job) return null;
    const rate = SE.colonyBuildOutput(state, colony) * BC().projects.laborShare;
    if (!(rate > 0) || colony.starving) return Infinity;
    return Math.max(0, job.work - job.progress) / rate;
  };

  // Commission a project: Earth ships the equipment (materials, paid now),
  // the colony finds the hands (labour, paid over the years that follow).
  // Sim-side and RNG-free — safe from UI or harness at any time.
  //
  // `prepaid` is set ONLY by js/comms.js, when an order the Director wrote
  // years ago finally lands: Earth already paid, sized to the report it had
  // at the time. The WORK is still sized to the colony that actually exists —
  // ordering on old information underfunds the shipment and the colony makes
  // up the difference in sweat. Called with three arguments (the harness,
  // any sim-side caller) this behaves exactly as it always did.
  SE.commissionProject = function (state, colony, id, prepaid) {
    const P = BC().projects;
    const def = SE.projectById[id];
    if (!colony || !def || !P.defs[id]) return { ok: false, msg: 'Unknown project.' };
    const pj = SE.colonyProjects(colony);
    if (pj.done.includes(id)) return { ok: false, msg: `${def.name} already stands here.` };
    if (pj.queue.some(q => q.id === id)) return { ok: false, msg: `${def.name} is already commissioned.` };
    if (pj.queue.length >= P.queueMax) return { ok: false, msg: 'The colony already has all the work it can handle.' };
    const cost = SE.projectCost(colony, id);
    let paid = cost.mat;
    if (prepaid) {
      paid = prepaid.mat;                       // Earth settled this long ago
    } else {
      if (state.materials < cost.mat) return { ok: false, msg: `Not enough materials — ${SE.fmtNum(cost.mat)} needed.` };
      state.materials -= cost.mat;
    }
    pj.queue.push({ id, work: cost.work, progress: 0, startYear: state.year });
    SE.logFrom(state, colony, 'build', `${def.icon} ${colony.name} commissions ${def.name} — ${SE.fmtNum(paid)} materials shipped from Earth.`);
    return { ok: true };
  };

  // Move the head of the queue into `done` and announce it. Called from the
  // tick the moment its work is covered; adds no RNG draws.
  SE.finishProject = function (state, colony) {
    const pj = SE.colonyProjects(colony);
    const job = pj.queue.shift();
    if (!job) return null;
    pj.done.push(job.id);
    const def = SE.projectById[job.id];
    const name = def ? def.name : job.id;
    SE.logFrom(state, colony, 'milestone', `${def ? def.icon : '🏗️'} ${colony.name} completes its ${name} after ${SE.fmtDur(Math.max(0.1, state.year - job.startYear))} of work — ${SE.projectEffectText(job.id)}.`,
      { msg: `${colony.name}: ${name} complete`, kind: 'milestone' });
    return job.id;
  };

  // Abandon a commissioned project. The equipment is already out there and
  // the labour is already spent: nothing comes back. Commitments are real.
  SE.abandonProject = function (state, colony, id) {
    const pj = SE.colonyProjects(colony);
    const i = pj.queue.findIndex(q => q.id === id);
    if (i < 0) return false;
    pj.queue.splice(i, 1);
    const def = SE.projectById[id];
    SE.logFrom(state, colony, 'event', `🚧 ${colony.name} abandons ${def ? def.name : id}. The site is left to the weather.`);
    return true;
  };

  // Human-readable effect of a project fx pair — shared by the UI and the
  // harness so a new key only needs describing once.
  SE.projectFxLabel = function (key, val) {
    switch (key) {
      case 'delivery':  return `📦 freighter deliveries +${Math.round((val - 1) * 100)}%`;
      case 'habFloor':  return `🌡️ habitability floor ${Math.round(val * 100)}%`;
      case 'research':  return `🔬 colony research ×${val.toFixed(2)}`;
      case 'wellbeing': return `😊 wellbeing ×${val.toFixed(2)} (bigger families)`;
      case 'guard':     return `🛡️ ${Math.round(val * 100)}% of disasters averted`;
      case 'signal':    return `📡 signal to Earth ×${val.toFixed(2)} — fresher news, sooner orders`;
      default:          return `${key} ${val}`;
    }
  };

  SE.projectEffectText = function (id) {
    const d = BC().projects.defs[id];
    if (!d) return '';
    return Object.keys(d.fx).map(k => SE.projectFxLabel(k, d.fx[k])).join(' · ');
  };

  SE.colonyHab = function (state, colony) {
    const star = state.stars[colony.starId];
    // A Geothermal Grid puts a floor under a cold world: food, morale and
    // carrying capacity all read habitability, so they all follow it up.
    const floor = SE.colonyProjectFx(colony).habFloor;
    return SE.clamp(Math.max(star.hab + state.effects.habTolerance, floor), 0.02, 1);
  };

  // Supplies/yr the colony grows or makes for itself.
  // Focus enters here as a labour-allocation multiplier on yield.
  SE.colonyFoodProduction = function (state, colony) {
    const hab = SE.colonyHab(state, colony);
    return colony.infra * BC().foodPerInfraYr * hab * state.effects.growth
      * SE.focusWeights(colony).food;
  };

  // Supplies/yr the colony's population requires.
  SE.colonyFoodNeed = function (state, colony) {
    return colony.population * BC().usePerColonistYr * state.effects.consumption;
  };

  // Fraction of needs met locally (0..1). Purely production vs population.
  SE.selfSufficiency = function (state, colony) {
    const need = SE.colonyFoodNeed(state, colony);
    if (need <= 0) return 1;
    return SE.clamp(SE.colonyFoodProduction(state, colony) / need, 0, 1);
  };

  SE.tickColonies = function (state, dt) {
    const fx = state.effects;
    const C = BC();
    for (const colony of state.colonies) {
      const star = state.stars[colony.starId];
      SE.demo.ensure(colony, 'population', 'settlers'); // legacy-save repair
      const w = SE.tickColonyFocus(colony, dt);         // labour retraining
      const pfx = SE.colonyProjectFx(colony);           // what stands here
      const hab = SE.colonyHab(state, colony);

      // ---- food: local production first, imports cover the gap ----
      const need = SE.colonyFoodNeed(state, colony);
      const prod = SE.colonyFoodProduction(state, colony);
      const selfSuff = need > 0 ? SE.clamp(prod / need, 0, 1) : 1;
      colony.selfSufficient = selfSuff >= 0.999;

      const importNeed = Math.max(0, need - prod) * dt;
      let unmet = 0;
      if (importNeed > 0) {
        const got = Math.min(colony.supplies, importNeed);
        colony.supplies -= got;
        unmet = importNeed - got;
      }
      const hunger = need > 0 && dt > 0 ? SE.clamp(unmet / (need * dt), 0, 1) : 0;
      const fed = hunger < 0.02;

      // ---- morale follows conditions ----
      const moraleTarget = fed
        ? SE.clamp(0.4 + hab * 0.35 + selfSuff * 0.2, 0, 1)
        : SE.clamp(0.3 - hunger * 0.25, 0.05, 1);
      colony.morale += (moraleTarget - colony.morale) * Math.min(1, C.moraleAdjustRate * dt);

      // ---- demographics: births & deaths are emergent ----
      // Wellbeing drives family size (0.5–5 kids); famine drives death.
      const wellbeing = SE.clamp(
        (1 - hunger) * (0.30 + 0.45 * colony.morale + 0.25 * hab) * w.wellbeing * pfx.wellbeing, 0, 1);
      const cap = hab * C.carryCapPerHab;
      colony.lastRates = SE.demo.rates(colony.demo, { wellbeing, hunger });
      SE.demo.tick(colony.demo, dt, { wellbeing, hunger, birthCap: cap });
      colony.population = SE.demo.total(colony.demo);

      if (!fed) {
        if (!colony.starving && (!colony.lastStarveLog || state.year - colony.lastStarveLog > 20)) {
          colony.lastStarveLog = state.year;
          SE.logFrom(state, colony, 'danger', `🍽️ ${colony.name} is starving — send supplies or it will wither.`,
            { msg: `${colony.name} is starving!`, kind: 'bad' });
        }
        colony.starving = true;
      } else {
        colony.starving = false;
      }

      // ---- infrastructure & projects: the SAME hands, split ----
      // A commissioned project takes `laborShare` of the construction output
      // straight off the top: no timer, no separate workforce, and the farms
      // visibly grow slower while it is going up. Starving colonies build
      // neither.
      if (fed) {
        const buildOut = SE.colonyBuildOutput(state, colony);
        const job = SE.colonyProjects(colony).queue[0];
        const share = job ? C.projects.laborShare : 0;
        colony.infra += buildOut * (1 - share) * dt;
        if (job) {
          job.progress += buildOut * share * dt;
          if (job.progress >= job.work) SE.finishProject(state, colony);
        }
      }
      colony.infra = Math.max(0, colony.infra * (1 - C.infraDecayPerYr * dt));

      // ---- research output (settlement and up, needs comms) ----
      if (colony.population >= C.researchMinPop) {
        colony.researchOut = Math.pow(colony.population, C.researchPopExp)
          * C.researchScale * fx.colonyResearch * w.research * pfx.research;
      } else colony.researchOut = 0;

      // ---- milestones ----
      const stageNow = SE.colonyStage(colony);
      if (colony.lastStage && stageNow.name !== colony.lastStage) {
        SE.logFrom(state, colony, 'milestone', `${stageNow.icon} ${colony.name} has grown into a ${stageNow.name} (pop ${SE.fmtNum(colony.population)}).`,
          { msg: `${colony.name} is now a ${stageNow.name}`, kind: 'milestone' });
      }
      colony.lastStage = stageNow.name;

      if (!colony.selfSuffAnnounced && colony.selfSufficient) {
        colony.selfSuffAnnounced = true;
        SE.logFrom(state, colony, 'milestone', `🌱 ${colony.name} is fully self-sufficient. It no longer needs Earth.`,
          { msg: `${colony.name} is self-sufficient!`, kind: 'milestone' });
      } else if (colony.selfSuffAnnounced && selfSuff < 0.9) {
        // growth outran the farms again — that's the simulation talking
        colony.selfSuffAnnounced = false;
      }

      // ---- colony events ----
      if (Math.random() < C.eventChancePerYr * dt) SE.colonyEvent(state, colony);

      // ---- death ----
      if (colony.population < 10) {
        SE.logFrom(state, colony, 'danger', `🪦 ${colony.name} has perished. ${star.name} is silent once more.`,
          { msg: `${colony.name} has perished`, kind: 'bad' });
        state.colonies.splice(state.colonies.indexOf(colony), 1);
        state.routes = state.routes.filter(r => r.colonyId !== colony.id);
        return; // skip rest this tick; array mutated
      }

      // ---- LATE GAME: self-expansion ----
      // An Expansion focus shortens the gap between outbound arks; the
      // ark's size scales the same way in SE.colonySelfExpand.
      if (fx.autoExpand > 0 && colony.selfSufficient && colony.population > C.selfExpandMinPop) {
        if (state.year - colony.lastExpandYear > C.selfExpandCheckYrs / Math.max(0.1, w.expand)) {
          SE.colonySelfExpand(state, colony);
        }
      }
    }
  };

  SE.colonySelfExpand = function (state, colony) {
    const C = BC();
    const star = state.stars[colony.starId];
    // find nearest star with no colony, no inbound colony ship, decent estimated hab
    let best = null, bestD = 1e12;
    for (const s of state.stars) {
      if (s.isSol || s.id === colony.starId) continue;
      if (!SE.starKnown(s)) continue;   // a colony sails only where it has looked
      if (state.colonies.some(c => c.starId === s.id)) continue;
      if (state.ships.some(sh => sh.cls === 'colony' && sh.destId === s.id)) continue;
      if (s.hab + state.effects.habTolerance < 0.25) continue;
      const d = SE.dist(star, s);
      if (d < bestD) { bestD = d; best = s; }
    }
    colony.lastExpandYear = state.year;
    if (!best) return;
    const distLy = bestD / SE.CONST.LY_SCALE;
    if (distLy > C.selfExpandMaxLy) return;

    const fx = state.effects;
    const BS = SE.BALANCE.ship;
    const settlers = Math.min(C.selfExpandSettlerMax,
      Math.floor(colony.population * C.selfExpandSettlerFrac * SE.focusWeights(colony).expand));
    const shipDemo = SE.demo.split(colony.demo, settlers);
    colony.population = SE.demo.total(colony.demo);
    // Colonial yards fit the best researched parts (Earth's shipyard level
    // doesn't gate them — Colonial Shipyards tech is the gate).
    const design = SE.presetDesign(state, 'colony');
    const stats = design ? SE.designStats(state, design) : null;
    // Mass drivers and patrols along the route help a colonial ark exactly
    // as they help one built at Earth (js/works.js) — neutral until built.
    const lane = SE.worksLane(state, star, best);
    const speedC = (stats ? stats.speedC : 0.02) * lane.lane;
    const years = distLy / speedC;
    const ship = {
      id: SE.uid(),
      name: colony.name + ' Pioneer',
      cls: 'colony', label: 'Colonial Ark',
      fromX: star.x, fromY: star.y,
      destId: best.id,
      departYear: state.year,
      arriveYear: state.year + years,
      speedC,
      laneBoost: lane.lane,
      hull: stats ? stats.hull : 40, hullMax: stats ? stats.hull : 40,
      comfort: stats ? stats.comfort : 30,
      consumptionMult: stats ? stats.consumptionMult : 1,
      eventGuard: SE.clamp((stats ? stats.eventGuard : 0) + lane.guard, 0, 0.7),
      demo: shipDemo,
      colonists: SE.demo.total(shipDemo),
      capacity: settlers * 2,
      supplies: settlers * BS.usePerColonistYr * fx.consumption * years * BS.supplyReserveMult,
      routeId: null, returning: false, colonial: true,
    };
    state.ships.push(ship);
    SE.logFrom(state, colony, 'milestone', `🌟 ${colony.name} launches its own ark, ${ship.name}, toward ${best.name} — the children of Earth now sail on their own.`,
      { msg: `${colony.name} launched its own colony ship!`, kind: 'milestone' });
  };

  SE.colonyEvent = function (state, colony) {
    const E = BE();
    const ev = SE.weightedPick(Math.random, SE.COLONY_EVENTS);
    // Deep Shelters: a colony that can close its doors rides some disasters
    // out entirely. The extra draw only ever happens where the project was
    // built, so a shelterless galaxy keeps the baseline RNG stream.
    const guard = SE.colonyProjectFx(colony).guard;
    if (ev.bad && guard > 0 && Math.random() < guard) {
      SE.logFrom(state, colony, 'good', `🕳️ ${colony.name}: ${ev.name} — the deep shelters held. Nothing was lost.`);
      return;
    }
    switch (ev.id) {
      case 'disease': {
        // Interactive: severity rolled NOW (RNG stream matches old inline
        // code); quarantine-or-endure is the player's call (js/decisions.js).
        const frac = E.colonyDiseaseFrac[0] + Math.random() * E.colonyDiseaseFrac[1];
        SE.queueDecision(state, 'colony_disease', { colonyId: colony.id, name: colony.name, frac });
        break;
      }
      case 'storm': {
        const dmg = colony.infra * (E.colonyStormInfraFrac[0] + Math.random() * E.colonyStormInfraFrac[1]);
        colony.infra -= dmg;
        SE.logFrom(state, colony, 'event', `🌪️ ${colony.name}: ${ev.name} — infrastructure damaged.`);
        break;
      }
      case 'failure': {
        const cost = colony.supplies * (E.colonyFailureSupplyFrac[0] + Math.random() * E.colonyFailureSupplyFrac[1]);
        colony.supplies = Math.max(0, colony.supplies - cost);
        SE.logFrom(state, colony, 'event', `⚙️ ${colony.name}: ${ev.name} — emergency repairs consume supplies.`);
        break;
      }
      case 'unrest': {
        SE.queueDecision(state, 'colony_unrest', { colonyId: colony.id, name: colony.name });
        break;
      }
      case 'harvest': {
        colony.supplies += colony.population * E.colonyHarvestPerPop;
        colony.morale = Math.min(1, colony.morale + 0.08);
        SE.logFrom(state, colony, 'good', `🌾 ${colony.name}: ${ev.name} — stockpiles swell.`);
        break;
      }
      case 'minerals': {
        colony.infra *= E.colonyMineralsInfraMult;
        SE.logFrom(state, colony, 'good', `⛏️ ${colony.name}: ${ev.name} — local industry surges.`);
        break;
      }
      case 'festival': {
        colony.morale = Math.min(1, colony.morale + E.colonyFestivalMorale);
        SE.logFrom(state, colony, 'good', `🎆 ${colony.name}: ${ev.name} — morale rises.`);
        break;
      }
    }
  };

})(window.SE);
