/* SpaceExpander — comms.js
   LIGHT LAG (Phase 6): nothing you know about a distant place is current.

   DESIGN NOTES (read before editing):
   • The premise of the game is that time and distance are real. This file is
     where that finally applies to INFORMATION. What Earth knows about a colony
     is a dated REPORT; what Earth tells a colony is a letter that lands years
     after it was written.

         lagYrs  = distanceLy(Sol → place) / signalC
         signalC = fx.signal × relay boost along the path × the colony's own
                   Relay Array project, capped by BALANCE.comms.relayMax

     fx.signal starts BELOW c (an unaided store-and-forward laser link does not
     travel as the crow flies), reaches true lightspeed at the Quantum Buoy
     Network, and only the two exotic tiers pass c. The lag never goes away.

   • THIS FILE DOES NOT CHANGE THE SIMULATION. Colonies grow, starve and build
     exactly as they did before; the player simply cannot watch it happen. The
     economy, the demography and the freighter loop all still read LIVE state.
     That is what keeps every pre-Phase-6 harness table byte-for-byte intact —
     verify with `diff`, not by eye.

   • THIS FILE TAKES NO RNG DRAW, EVER (the js/works.js discipline). Ids come
     from state.comms.seq, never SE.uid. A single Math.random() in here would
     desynchronise every table in the harness.

   • THREE PIPES, all delivered by SE.tickComms:
       reports  — the mirror. Each colony/ship transmits a snapshot of itself
                  on a cadence that scales with its own lag, so the number of
                  reports in flight per source is bounded however far it is.
       mail     — dispatches: every event, milestone and disaster out there,
                  logged on the year it ARRIVES and stamped with the year it
                  was sent (SE.logFrom).
       orders   — the outbound pipe: things you tell PEOPLE WHO ARE ALREADY
                  THERE (focus policy, a colony project, a decision answer).

   • WHAT IS DELIBERATELY *NOT* LAGGED, and why:
       – Trajectories. Earth can integrate a ballistic path perfectly; it
         cannot see how the crew is. Position is computed, life is reported.
       – Sol. It is the one place the Director is actually present.
       – Earth-side ACTS rather than messages: laying down a ship, upgrading
         the yard, commissioning a Deep Space Works station, pausing a supply
         route. Those are Earth loading its own freighters. An ORDER is
         something you tell someone else to do.
       – Colony research income. A continuous stream's throughput does not
         depend on its latency; only the first packet is late. Lagging it
         would re-tune every table in the game for nothing.
       – The CHART (js/galaxy.js). Survey knowledge is its own fog system with
         its own invariants and its own harness report. Lagging it is a
         separate change, not a free rider on this one.

   • All tuning lives in SE.BALANCE.comms. */
'use strict';
(function (SE) {

  const BC = () => SE.BALANCE.comms;

  SE.commsState = function (state) {
    if (!state.comms) state.comms = {};
    const c = state.comms;
    if (!c.reports) c.reports = {};      // key → the newest report that landed
    if (!c.inflight) c.inflight = [];    // snapshots still crossing
    if (!c.mail) c.mail = [];            // dispatches still crossing
    if (!c.orders) c.orders = [];        // orders still crossing, outbound
    if (!c.held) c.held = [];            // decisions whose news has not landed
    if (!c.seq) c.seq = 0;               // RNG-free id counter
    return c;
  };

  // ---- how fast a signal moves ----------------------------------------
  // The tech term alone: signal speed in c with no infrastructure help.
  SE.signalSpeedC = function (state) {
    return (state.effects && state.effects.signal) || BC().signalBase;
  };

  // What Communication Arrays do for a message crossing from a to b (world
  // coords). Every array within relayLy of the path COMPOUNDS, exactly as
  // mass drivers compound along a voyage in SE.worksLane — which is why a
  // corridor of modest arrays beats one magnificent one, and why it is
  // capped. Neutral (1) until something is built out there.
  SE.commsRelay = function (state, a, b) {
    const B = BC();
    let mult = 1, posts = 0;
    for (const star of SE.stationSystems(state)) {
      const fx = SE.stationFxAt(state, star.id);
      if (fx.relay <= 1) continue;
      if (SE.segDistLy(star.x, star.y, a.x, a.y, b.x, b.y) > B.relayLy) continue;
      mult *= fx.relay;
      posts++;
    }
    return { mult: Math.min(mult, B.relayMax), posts };
  };

  const SOL = { x: 0, y: 0 };

  // One-way years for a signal between Earth and a point in world coords.
  // `own` is the transmitter's own strength (a colony's Relay Array project).
  SE.commsLagAt = function (state, x, y, own) {
    const distLy = Math.hypot(x, y) / SE.CONST.LY_SCALE;
    if (!(distLy > 0)) return 0;
    const c = SE.signalSpeedC(state)
      * SE.commsRelay(state, SOL, { x, y }).mult
      * (own || 1);
    return c > 0 ? distLy / c : Infinity;
  };

  // The same, broken out for the UI: everything a panel wants to say about
  // a link in one call. `own` folded in as above.
  SE.commsLink = function (state, x, y, own) {
    const distLy = Math.hypot(x, y) / SE.CONST.LY_SCALE;
    const relay = SE.commsRelay(state, SOL, { x, y });
    const speedC = SE.signalSpeedC(state) * relay.mult * (own || 1);
    const lag = distLy > 0 && speedC > 0 ? distLy / speedC : 0;
    return { distLy, speedC, lag, roundTrip: lag * 2, relayPosts: relay.posts, relayMult: relay.mult };
  };

  SE.commsLagToColony = function (state, colony) {
    const star = state.stars[colony.starId];
    if (!star) return 0;
    return SE.commsLagAt(state, star.x, star.y, SE.colonyProjectFx(colony).signal);
  };

  SE.commsLinkToColony = function (state, colony) {
    const star = state.stars[colony.starId];
    if (!star) return SE.commsLink(state, 0, 0, 1);
    return SE.commsLink(state, star.x, star.y, SE.colonyProjectFx(colony).signal);
  };

  SE.commsLagToShip = function (state, ship) {
    const p = SE.shipPos(state, ship);
    return SE.commsLagAt(state, p.x, p.y, 1);
  };

  SE.commsLinkToShip = function (state, ship) {
    const p = SE.shipPos(state, ship);
    return SE.commsLink(state, p.x, p.y, 1);
  };

  SE.commsLagToStar = function (state, star) {
    return SE.commsLagAt(state, star.x, star.y, 1);
  };

  // ---- the mirror ------------------------------------------------------
  SE.colonyKey = function (colony) { return 'c' + colony.id; };
  SE.shipKey = function (ship) { return 's' + ship.id; };

  // The newest report that has actually reached Earth, or null if the place
  // has never been heard from. EVERY panel that shows the inside of a distant
  // place must go through this — reading the live object is the bug this
  // whole file exists to prevent.
  SE.report = function (state, key) {
    return SE.commsState(state).reports[key] || null;
  };
  SE.colonyReport = function (state, colony) { return SE.report(state, SE.colonyKey(colony)); };
  SE.shipReport = function (state, ship) { return SE.report(state, SE.shipKey(ship)); };

  // How stale the newest report is, in years (Infinity if never heard from).
  SE.reportAge = function (state, rep) {
    return rep ? Math.max(0, state.year - rep.atYear) : Infinity;
  };

  // When the next word from a place is due, or null if nothing is crossing.
  // The panel of a colony nobody has heard from yet is built out of this.
  SE.nextReportYear = function (state, key) {
    let best = null;
    for (const m of SE.commsState(state).inflight) {
      if (m.key !== key) continue;
      if (best === null || m.arriveYear < best) best = m.arriveYear;
    }
    return best;
  };

  // How often a source transmits. Scales with its OWN lag, so the number of
  // snapshots crossing at any moment is bounded no matter how far out it is:
  // a 200 ly colony simply sends less often than one next door.
  function cadence(lag) {
    const B = BC();
    return Math.max(B.snapshotMinYrs, lag / B.snapshotPerLag);
  }

  function snapColony(state, colony) {
    const star = state.stars[colony.starId];
    return {
      kind: 'colony',
      atYear: state.year,
      name: colony.name,
      starId: colony.starId,
      population: colony.population,
      morale: colony.morale,
      infra: colony.infra,
      supplies: colony.supplies,
      selfSuff: SE.selfSufficiency(state, colony),
      selfSufficient: colony.selfSufficient,
      starving: colony.starving,
      researchOut: colony.researchOut,
      foodNeed: SE.colonyFoodNeed(state, colony),
      foodProd: SE.colonyFoodProduction(state, colony),
      buildRate: SE.colonyBuildOutput(state, colony),
      focus: colony.focus,
      focusW: Object.assign({}, SE.focusWeights(colony)),
      focusProgress: SE.focusShiftProgress(colony),
      projectsDone: SE.colonyProjects(colony).done.slice(),
      projectJob: (function () {
        const j = SE.colonyProjects(colony).queue[0];
        return j ? { id: j.id, progress: j.progress, work: j.work } : null;
      })(),
      projectQueue: SE.colonyProjects(colony).queue.map(j => j.id),
      demo: colony.demo ? colony.demo.slice() : null,
      lastRates: colony.lastRates ? Object.assign({}, colony.lastRates) : null,
      stage: SE.colonyStage(colony).name,
      hab: star ? SE.colonyHab(state, colony) : 0,
    };
  }

  function snapShip(state, ship) {
    return {
      kind: 'ship',
      atYear: state.year,
      name: ship.name,
      colonists: ship.colonists,
      hull: ship.hull,
      hullMax: ship.hullMax,
      supplies: ship.supplies,
      comfort: ship.comfort,
      demo: ship.demo ? ship.demo.slice() : null,
      lastRates: ship.lastRates ? Object.assign({}, ship.lastRates) : null,
      starveWarned: !!ship.starveWarned,
    };
  }

  // A source transmits when its own clock says it is due. `nextSnap` lives on
  // the colony/ship itself so a save carries it and a fresh object starts by
  // transmitting immediately — a landing party's first act is to call home.
  //
  // `getLag` and `make` are thunks on purpose: this runs for every colony and
  // every ship on EVERY tick, and the lag walks the whole station list. Doing
  // that work only when a snapshot is actually due keeps the common tick down
  // to one number comparison per source.
  function maybeSnapshot(state, src, key, getLag, make) {
    if (src.nextSnap === undefined) src.nextSnap = state.year;   // report now
    if (state.year < src.nextSnap) return;
    const lag = getLag();
    src.nextSnap = state.year + cadence(lag);
    const c = SE.commsState(state);
    if (lag <= 0) { c.reports[key] = make(); return; }           // Sol: instant
    c.inflight.push({ key, arriveYear: state.year + lag, snap: make() });
  }

  // ---- dispatches ------------------------------------------------------
  // Everything that happens out there is NEWS. Use this instead of SE.log
  // anywhere the event happens somewhere other than Earth or Sol; the toast
  // (if any) fires on arrival too, or the notification would leak the very
  // information the dispatch is carrying.
  //   src: a colony, a ship, a star, or any {x, y}.
  SE.logFrom = function (state, src, kind, msg, toast) {
    const lag = SE.commsSrcLag(state, src);
    if (!(lag > 0.01)) { SE.log(state, kind, msg); if (toast) SE.notify(state, toast.msg, toast.kind); return; }
    SE.commsState(state).mail.push({
      sentYear: state.year, arriveYear: state.year + lag, kind, msg,
      toast: toast || null,
    });
  };

  // Lag from whatever a caller happens to be holding.
  SE.commsSrcLag = function (state, src) {
    if (!src) return 0;
    if (src.demo && src.starId !== undefined && src.foundedYear !== undefined) return SE.commsLagToColony(state, src);
    if (src.arriveYear !== undefined && src.destId !== undefined) return SE.commsLagToShip(state, src);
    if (src.x !== undefined && src.y !== undefined) return SE.commsLagAt(state, src.x, src.y, 1);
    return 0;
  };

  // ---- the outbound pipe ----------------------------------------------
  // An ORDER is something you tell people who are already out there. Earth's
  // own acts (laying down a ship, commissioning a station, pausing a route)
  // are not orders and are not delayed — see the header.
  const ORDER_LABELS = {
    focus: function (state, o) {
      const f = SE.focusById[o.focusId];
      return f ? `${f.icon} adopt the ${f.name} focus` : 'change focus';
    },
    project: function (state, o) {
      const p = SE.projectById[o.projectId];
      return p ? `${p.icon} begin the ${p.name}` : 'begin a project';
    },
    'project-abandon': function (state, o) {
      const p = SE.projectById[o.projectId];
      return `🚧 abandon the ${p ? p.name : 'project'}`;
    },
    decision: function (state, o) { return `📨 ${o.label || 'the Directorate’s answer'}`; },
  };

  SE.orderLabel = function (state, o) {
    const f = ORDER_LABELS[o.kind];
    return f ? f(state, o) : o.kind;
  };

  // Where an order is going, for the panel that should list it.
  SE.pendingOrdersFor = function (state, key) {
    return SE.commsState(state).orders.filter(o => o.key === key);
  };

  // Send an order. Returns {ok, msg, order}. RNG-free; the id is a counter.
  //   kind 'focus'            {colonyId, focusId}
  //   kind 'project'          {colonyId, projectId}
  //   kind 'project-abandon'  {colonyId, projectId}
  //   kind 'decision'         {pd, optionId, label}
  SE.issueOrder = function (state, kind, args) {
    const c = SE.commsState(state);
    if (c.orders.length >= BC().orderQueueMax) {
      return { ok: false, msg: 'Too many orders already in transit.' };
    }
    const o = Object.assign({ kind }, args);

    let lag = 0, key = null;
    if (o.colonyId !== undefined) {
      const colony = state.colonies.find(x => x.id === o.colonyId);
      if (!colony) return { ok: false, msg: 'No such settlement.' };
      lag = SE.commsLagToColony(state, colony);
      key = SE.colonyKey(colony);
      // Earth ships the hardware the day the order is written, sized to the
      // report it has. Ordering on old information underfunds the shipment;
      // the colony makes up the difference in sweat (the WORK is sized to the
      // colony that actually exists, when the order lands).
      if (kind === 'project') {
        const rep = SE.colonyReport(state, colony);
        const known = rep ? { population: rep.population } : colony;
        const cost = SE.projectCost(known, o.projectId);
        if (!cost) return { ok: false, msg: 'Unknown project.' };
        if (state.materials < cost.mat) {
          return { ok: false, msg: `Not enough materials — ${SE.fmtNum(cost.mat)} needed.` };
        }
        if (SE.projectStatus(colony, o.projectId) === 'done') {
          return { ok: false, msg: 'Already built there — as far as anyone here knows.' };
        }
        if (c.orders.some(q => q.kind === 'project' && q.colonyId === o.colonyId && q.projectId === o.projectId)) {
          return { ok: false, msg: 'That order is already on its way.' };
        }
        state.materials -= cost.mat;
        o.prepaid = { mat: cost.mat, estWork: cost.work };
      }
    } else if (o.shipId !== undefined) {
      const ship = state.ships.find(x => x.id === o.shipId);
      if (!ship) return { ok: false, msg: 'No such ship.' };
      lag = SE.commsLagToShip(state, ship);
      key = SE.shipKey(ship);
    }

    o.id = 'o' + (c.seq = (c.seq || 0) + 1);
    o.key = key;
    o.sentYear = state.year;
    o.arriveYear = state.year + lag;
    o.lag = lag;

    if (lag <= 0.01) { applyOrder(state, o); return { ok: true, instant: true, order: o }; }
    c.orders.push(o);
    SE.log(state, 'info', `📨 Transmitted to ${o.name || 'the frontier'}: ${SE.orderLabel(state, o)} — it arrives ${SE.fmtYear(o.arriveYear)}, ${SE.fmtDur(lag)} from now.`);
    return { ok: true, order: o };
  };

  // Recall an order that has not landed yet. Materials already shipped do not
  // come back — the freighter left with the message.
  SE.cancelOrder = function (state, orderId) {
    const c = SE.commsState(state);
    const i = c.orders.findIndex(o => o.id === orderId);
    if (i < 0) return false;
    const o = c.orders.splice(i, 1)[0];
    SE.log(state, 'info', `📭 Order recalled: ${SE.orderLabel(state, o)}.`
      + (o.prepaid ? ` The ${SE.fmtNum(o.prepaid.mat)} materials already shipped are gone.` : ''));
    return true;
  };

  // An order lands. The world has moved on since it was written — every
  // applier below must cope with that, exactly as decision appliers do.
  function applyOrder(state, o) {
    const colony = o.colonyId !== undefined ? state.colonies.find(x => x.id === o.colonyId) : null;
    switch (o.kind) {
      case 'focus':
        if (colony) SE.setColonyFocus(state, colony, o.focusId);
        break;
      case 'project': {
        if (!colony) break;
        const r = SE.commissionProject(state, colony, o.projectId, o.prepaid);
        if (!r.ok) {
          SE.logFrom(state, colony, 'event',
            `📨 ${colony.name} receives Earth's order of ${SE.fmtYear(o.sentYear)} and cannot carry it out: ${r.msg}`);
        }
        break;
      }
      case 'project-abandon':
        if (colony) SE.abandonProject(state, colony, o.projectId);
        break;
      case 'decision':
        // The Directorate's answer finally reaches the people who asked.
        if (o.pd) SE.applyDecisionOption(state, o.pd, o.optionId);
        break;
    }
  }

  // ---- the tick --------------------------------------------------------
  // Snapshot, deliver, apply. Pure arithmetic — no RNG, no events, so a game
  // played entirely inside Sol is not merely balanced the same, it is the
  // same run. Called from SE.tick after the world has finished moving, so
  // every snapshot is a picture of the year that just happened.
  SE.tickComms = function (state, dt) {
    const c = SE.commsState(state);

    // 1. everybody out there transmits on their own cadence
    for (const colony of state.colonies) {
      maybeSnapshot(state, colony, SE.colonyKey(colony),
        () => SE.commsLagToColony(state, colony), () => snapColony(state, colony));
    }
    for (const ship of state.ships) {
      maybeSnapshot(state, ship, SE.shipKey(ship),
        () => SE.commsLagToShip(state, ship), () => snapShip(state, ship));
    }

    // 2. reports land. Only the NEWEST wins: signals can overtake each other
    //    when a relay corridor is finished mid-flight, and a stale picture
    //    must never overwrite a fresher one.
    if (c.inflight.length) {
      const still = [];
      for (const m of c.inflight) {
        if (state.year < m.arriveYear) { still.push(m); continue; }
        const cur = c.reports[m.key];
        if (!cur || cur.atYear <= m.snap.atYear) c.reports[m.key] = m.snap;
      }
      c.inflight = still;
    }

    // 3. dispatches land — stamped with the year they were SENT
    if (c.mail.length) {
      const still = [];
      for (const m of c.mail) {
        if (state.year < m.arriveYear) { still.push(m); continue; }
        SE.log(state, m.kind, m.msg, m.sentYear);
        if (m.toast) SE.notify(state, m.toast.msg, m.toast.kind);
      }
      c.mail = still;
    }

    // 4. a crisis Earth CAN be consulted about: the news finally arrives and
    //    the Director is asked (js/decisions.js holds these).
    if (c.held.length) {
      const still = [];
      for (const h of c.held) {
        if (state.year < h.revealYear) { still.push(h); continue; }
        SE.revealHeldDecision(state, h);
      }
      c.held = still;
    }

    // 5. orders land
    if (c.orders.length) {
      const still = [];
      for (const o of c.orders) {
        if (state.year < o.arriveYear) { still.push(o); continue; }
        applyOrder(state, o);
      }
      c.orders = still;
    }
  };

  // ---- housekeeping ----------------------------------------------------
  // A colony or ship that no longer exists stops being interesting, but its
  // last report is the only thing Earth will ever have of it — keep it, and
  // let the dispatch announcing the loss arrive in its own time.
  SE.commsForget = function (state, key) {
    const c = SE.commsState(state);
    c.inflight = c.inflight.filter(m => m.key !== key);
    c.orders = c.orders.filter(o => o.key !== key);
  };

})(window.SE);
