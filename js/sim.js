/* SpaceExpander — sim.js
   Game state creation and the master simulation tick. */
'use strict';
(function (SE) {

  const C = SE.CONST;

  SE.newGame = function (seed) {
    const B = SE.BALANCE;
    seed = seed || Math.floor(Math.random() * 2 ** 31);
    const state = {
      version: SE.SAVE_VERSION,
      seed,
      year: C.START_YEAR,
      // Time is a continuous dial: speedPos is the slider position (0..1),
      // mapped log-wise onto [speedMin, speedMax] by SE.speedFromPos.
      // `paused` is orthogonal, so unpausing always restores the same pace.
      speedPos: SE.posFromSpeed(B.time.startSpeed),
      paused: false,
      stars: SE.generateGalaxy(seed),
      earthPop: C.EARTH_POP,
      materials: C.START_MATERIALS,
      supplies: C.START_SUPPLIES,
      // Sol system development (Phase 4, js/sol.js). Nothing is built yet:
      // Earth's flat base IS the whole economy until the first site stands.
      sol: { sites: {}, queue: [], strikeUntil: 0 },
      // The Deep Space Works (Phase 5, js/works.js): megaprojects at other
      // stars. Nothing stands anywhere, so every fx is neutral and the
      // programme is invisible until the first stage is commissioned.
      works: { built: {}, queue: [], seq: 0 },
      // Light lag (Phase 6, js/comms.js): what Earth KNOWS about every
      // distant place, and what it has told them. Nothing has been heard
      // from anywhere yet because there is nowhere to hear from.
      comms: { reports: {}, inflight: [], mail: [], orders: [], held: [], seq: 0 },
      shipyard: B.shipyard.startLevel,
      prodModifier: 1,       // temporary event modifier
      prodModifierUntil: 0,
      researched: [],
      research: {
        // The programmes under way. One front at the start and one front
        // forever unless the Archive's capacity is BUILT (SE.researchSlots),
        // so a game that never buys breadth runs the single stream every
        // pacing table in the harness was measured against.
        active: [],
        // Points spent per tech id — for the fronts under way AND for
        // anything ever set aside. Progress is never lost, only parked.
        banked: {},
        // THE ROAD: ids to start as fronts free up (SE.techRoadTo feeds it).
        // It is a queue, not an autopilot — it parks at a doctrine fork.
        queue: [], queueStalled: null,
        stockpile: 0,
        // Techs whose FIELD DATA has been paid (js/tech.js). Charged once,
        // ever; never refunded; and for a doctrine tech this is the record
        // of the road taken, which is why it binds the fork.
        commissioned: {} },
      // Evidence, as opposed to theory. Three pools, each filled by a
      // different half of the game (js/tech.js SE.fieldRates). Empty at the
      // start because nothing has happened yet.
      field: SE.newFieldPools(),
      // Hidden techs a discovery has turned up — not on the tree until then.
      techFound: [],
      // What the galaxy has taught us by accident (js/discoveries.js).
      discoveries: SE.newDiscoveryState(),
      ships: [],
      buildQueue: [],
      colonies: [],
      routes: [],
      pendingDecisions: [],
      chronicle: [],
      directives: { active: [], seq: 0, done: 0, failed: 0,
        nextOfferYear: C.START_YEAR + B.directives.firstOfferYr, nextCheckYear: 0 },
      logs: [],
      toasts: [],
      stats: { launched: 0, arrived: 0, delivered: 0 },
      selected: { type: 'star', id: 0 },
      camera: { x: 0, y: 0, zoom: 2.2 },
      shipNameIdx: 0,
      // Standing order: when true, Assembly directive offers are accepted
      // automatically and never stop the clock (js/decisions.js).
      autoDirectives: false,
    };
    state.effects = SE.computeEffects(state.researched);
    // The opening chart: only what Sol's instruments can resolve. Silent —
    // the first ~20 ly are not a discovery, they are the starting position.
    SE.updateStarKnowledge(state, true);
    SE.initHistory(state);
    SE.log(state, 'milestone', `🌍 ${C.START_YEAR} — Humanity commits to the stars. Generation ships will carry us where light takes lifetimes to follow.`);
    return state;
  };

  // ---- logging / notifications ----
  // `sentYear` is set only by js/comms.js when a DISPATCH lands: the entry is
  // filed under the year Earth heard it and carries the year it was sent, so
  // the log and the Chronicle can both say how old the news was.
  SE.log = function (state, kind, msg, sentYear) {
    const entry = { year: state.year, kind, msg };
    if (sentYear !== undefined && sentYear < state.year - 0.01) entry.sent = sentYear;
    state.logs.push(entry);
    if (state.logs.length > 400) state.logs.splice(0, state.logs.length - 400);
    SE.chronicleCapture(state, entry); // milestones etc. are kept forever
    state.logDirty = true;
  };

  SE.notify = function (state, msg, kind) {
    state.toasts.push({ msg, kind: kind || 'info', born: performance.now() });
    if (state.toasts.length > 5) state.toasts.shift();
  };

  // ---- Earth economy ----
  // Earth's own contribution is FLAT (B.base*). Everything above it comes
  // from developed Sol sites (js/sol.js): the summed keys add to the base,
  // the `output` multiplier — Mercury's solar fields, the Dyson swarm —
  // multiplies the lot. With nothing developed, solFx is neutral and these
  // are exactly the pre-Phase-4 numbers.
  //
  // Interstellar STATIONS (js/works.js) add a SEPARATE term: they are not
  // inside Sol, so Mercury's solar fields and the Dyson swarm do not power
  // them — but Earth's industrial multiplier and its funding modifier still
  // decide what the programme can do with what comes home. Neutral (0) until
  // something is built out there.
  SE.earthRates = function (state) {
    const B = SE.BALANCE.earth;
    const fx = state.effects;
    const sfx = SE.solFx(state);
    const wfx = SE.worksFx(state);
    const mod = (state.year < state.prodModifierUntil) ? state.prodModifier : 1;
    const colonyResearch = state.colonies.reduce((s, c) => s + (c.researchOut || 0), 0);
    // relay arrays aboard ships in flight beam voyage science home
    const shipResearch = state.ships.reduce((s, sh) => s + (sh.researchPerYr || 0), 0);
    const worksMaterials = wfx.materials * fx.production * mod;
    const worksSupplies = wfx.supplies * fx.production * mod;
    const worksResearch = wfx.research * fx.research * mod;
    return {
      materials: (B.baseMaterials + sfx.materials) * sfx.output * fx.production * mod + worksMaterials,
      supplies: (B.baseSupplies + sfx.supplies) * sfx.output * fx.production * mod + worksSupplies,
      research: (B.baseResearch + sfx.research) * sfx.output * fx.research * mod
        + colonyResearch + shipResearch + worksResearch,
      colonyResearch, shipResearch,
      solMaterials: sfx.materials * sfx.output * fx.production * mod,
      solSupplies: sfx.supplies * sfx.output * fx.production * mod,
      solResearch: sfx.research * sfx.output * fx.research * mod,
      worksMaterials, worksSupplies, worksResearch,
    };
  };

  // ---- Earth events ----
  SE.maybeEarthEvent = function (state, dt) {
    const B = SE.BALANCE.earth;
    if (Math.random() >= B.eventChancePerYr * dt) return;
    const ev = SE.weightedPick(Math.random, SE.EARTH_EVENTS);
    switch (ev.id) {
      case 'funding':
        state.prodModifier = B.fundingBoost; state.prodModifierUntil = state.year + B.eventDurationYrs;
        SE.log(state, 'good', `📈 Earth: ${ev.name} — ${ev.desc}`);
        break;
      case 'turmoil':
        // Interactive: the player chooses how Earth responds (js/decisions.js).
        SE.queueDecision(state, 'earth_turmoil', { name: 'Earth' });
        break;
      case 'breakthrough': {
        const pts = B.breakthroughMin + Math.random() * (B.breakthroughMax - B.breakthroughMin);
        state.research.stockpile = (state.research.stockpile || 0) + pts;
        SE.log(state, 'good', `🎓 Earth: ${ev.name} — +${Math.round(pts)} research.`);
        break;
      }
    }
  };

  // ---- master tick (dt in game years) ----
  SE.tick = function (state, dt) {
    state.year += dt;

    // Earth economy
    const rates = SE.earthRates(state);
    state.materials += rates.materials * dt;
    state.supplies += rates.supplies * dt;
    SE.tickResearch(state, rates.research * dt);

    // Earth population drifts up slowly toward a carrying capacity
    const BE = SE.BALANCE.earth;
    state.earthPop *= (1 + BE.popGrowthRate * (1 - state.earthPop / BE.popCap) * dt);

    SE.maybeEarthEvent(state, dt);
    // Sol development: construction progress, milestones, site events. Takes
    // no RNG draw at all until something has been built out there.
    SE.tickSol(state, dt);
    // The Deep Space Works: one megaproject stage anywhere in the galaxy
    // creeps forward. Pure arithmetic — takes no RNG draw, ever.
    SE.tickWorks(state, dt);
    SE.tickDirectives(state);
    SE.tickDecisions(state);
    SE.tickConstruction(state, dt);
    SE.tickShips(state, dt);
    SE.tickColonies(state, dt);
    // Light lag: the world has finished moving, so now everybody out there
    // transmits a picture of it, and whatever was sent years ago arrives.
    // Pure arithmetic — takes no RNG draw, ever.
    SE.tickComms(state, dt);
    // The horizon can move without anything arriving anywhere — a finished
    // Communications tech widens every vantage point at once. RNG-free.
    SE.updateStarKnowledge(state);
    // Field data: the evidence the frontier tiers of the Archive are
    // commissioned with. Pure arithmetic over the world as it now stands —
    // takes no RNG draw, ever.
    SE.tickField(state, dt);
    // …and the things nobody set out to learn. Takes NO draw at all until
    // something has been surveyed or settled (js/discoveries.js).
    SE.tickDiscoveries(state, dt);
    SE.tickHistory(state);
  };

  // ---- the time dial ----
  // Slider position (0..1) ⇄ game-years per real second, logarithmically, so
  // each doubling of pace gets equal travel and the slow end stays usable.
  SE.speedFromPos = function (pos) {
    const T = SE.BALANCE.time;
    return T.speedMin * Math.pow(T.speedMax / T.speedMin, SE.clamp(pos, 0, 1));
  };

  SE.posFromSpeed = function (yrsPerSec) {
    const T = SE.BALANCE.time;
    const v = SE.clamp(yrsPerSec, T.speedMin, T.speedMax);
    return SE.clamp(Math.log(v / T.speedMin) / Math.log(T.speedMax / T.speedMin), 0, 1);
  };

  // The one number the rest of the game asks for: 0 while paused.
  SE.currentSpeed = function (state) {
    return state.paused ? 0 : SE.speedFromPos(state.speedPos);
  };

  // Pausing never loses the dial setting — it just gates it.
  SE.setPaused = function (state, paused) {
    state.paused = !!paused;
  };

  // Advance simulation by elapsed real seconds at current speed.
  // Step size scales with speed so slow speeds get fine-grained ticks
  // (the slow end advances ~1/52 yr per real second) and fast speeds stay
  // cheap. The dial is continuous, so these are thresholds, not cases.
  SE.advance = function (state, realDt) {
    const speed = SE.currentSpeed(state);
    if (speed <= 0) return;
    let remaining = speed * Math.min(realDt, 0.25);
    const step = speed >= 100 ? 0.5 : speed >= 20 ? 0.25 : speed >= 1 ? 0.1 : 0.02;
    let guard = 0;
    while (remaining > 1e-9 && guard++ < 2000) {
      const dt = Math.min(step, remaining);
      SE.tick(state, dt);
      remaining -= dt;
      // A queued decision (ui.js hook) halts time mid-frame so no more of
      // the world happens before the Director responds.
      if (state.pauseRequested) {
        state.pauseRequested = false;
        state.paused = true;
        break;
      }
    }
  };

  // ---- derived helpers for UI ----
  SE.totalOffworldPop = function (state) {
    // Sol's own settlements count: they live beyond Earth by any honest
    // definition, so the Assembly's "souls offworld" directives see them.
    // So do the crews and cities on interstellar stations (js/works.js).
    let p = SE.solPopulation(state) + SE.worksPopulation(state);
    for (const c of state.colonies) p += c.population;
    for (const s of state.ships) if (s.cls === 'colony') p += s.colonists;
    return p;
  };

  SE.starColony = function (state, star) {
    return state.colonies.find(c => c.starId === star.id) || null;
  };

})(window.SE);
