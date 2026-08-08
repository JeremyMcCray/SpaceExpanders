/* SpaceExpander — data.js
   Static game data: real nearby stars, name pools, tech tree, events, constants. */
'use strict';
(function (SE) {

  // ================================================================
  // SE.BALANCE — THE single source of truth for every tuning number.
  // Rebalancing the game should NEVER require touching formulas in
  // other files; change values here and verify with `node tools/headless.js`.
  // ================================================================
  SE.BALANCE = {

    time: {
      startYear: 2075,
      // Time is a continuous dial, not a gearbox. The top-bar slider's
      // position (0..1) maps LOGARITHMICALLY onto [speedMin, speedMax]
      // game-years advanced per real second, so every octave of pace gets
      // the same amount of travel. The slow end is deliberately slow (1
      // game-week per real second) — this is a simulation to inhabit, not an
      // idle game — and the fast end swallows the decades-long crossings.
      speedMin: 1 / 52,
      speedMax: 200,
      // Detents the slider snaps to and keys 1–5 jump to. Keep them inside
      // [speedMin, speedMax]; the ends should match so the handle can rest
      // exactly on the rails. These are the old discrete settings, preserved
      // as landmarks — the dial is free between them.
      speedNotches: [1 / 52, 0.25, 2, 20, 200],
      speedSnap: 0.03,       // snap radius, in slider-position units (0..1)
      speedStep: 0.05,       // − / = keyboard nudge, in slider-position units
      startSpeed: 1 / 52,
      autosaveSecs: 30,
    },

    earth: {
      startPop: 9.0e9,
      popCap: 11.5e9,
      popGrowthRate: 0.0012,     // logistic drift toward cap (realistic UN-ish)
      startMaterials: 320,
      startSupplies: 200,
      // Earth's own contribution to the program, per year, before any Sol
      // development. These are FLAT: the planet is what it is, and every
      // further increase comes from developing the solar system (Phase 4,
      // SE.BALANCE.sol). The three numbers are exactly the pre-Phase-4
      // starting rates, so a game that develops nothing in Sol has the same
      // economy it always had.
      baseMaterials: 27.5,
      baseSupplies: 32.5,
      baseResearch: 4.8,
      eventChancePerYr: 0.008,
      fundingBoost: 1.35, turmoilCut: 0.7, eventDurationYrs: 10,
      breakthroughMin: 10, breakthroughMax: 35,   // research points
    },

    // ================================================================
    // SOL SYSTEM DEVELOPMENT (Phase 4 — js/sol.js)
    // ================================================================
    // The early game is not "wait for research", it is BUILDING THE LAUNCH
    // CAPACITY. Every increase in Earth's output now comes from a PLACE:
    // Luna, Mars, the Belt, Mercury… Each site has 3–4 stages; a stage costs
    // materials at commission (shipped from Earth) and then WORK, paid out of
    // Sol's construction output over the years that follow. Only the head of
    // the queue is worked on, exactly like a colony's projects.
    //
    // Emergence, not timers: Luna's lean is `build`, so developing Luna first
    // makes every later stage anywhere in the system faster — the opening
    // decision (compound now vs. income now) is a real one, and the harness
    // `sol` report exists to prove it.
    //
    // fx keys — the site's TOTAL contribution at its current stage (stage fx
    // are absolute, not incremental, and are monotonic within a site):
    //   materials/supplies/research  SUMMED, added to Earth's flat base
    //   pop                          SUMMED, souls living offworld inside Sol
    //   output                       MULTIPLIED — energy: × all three rates
    //   build                        MULTIPLIED — × Sol construction output
    //   yard                         MULTIPLIED — × ship construction speed
    //   telescope                    MULTIPLIED — × SOL's survey horizon only
    // Neutral is 0 for the summed keys and ×1 for the multiplied ones, so an
    // undeveloped system is a true no-op on every formula it touches.
    sol: {
      buildBase: 1.2,            // work/yr at buildSpeed ×1, before site `build`
      queueMax: 3,               // commissioned stages; only the head is worked
      eventChancePerYr: 0.012,   // × developed sites (capped) — 0 when nothing
      eventSiteCap: 6,           //   is developed, so the RNG stream is intact
      // Labour dispute: Sol construction crawls until the term expires.
      strikeMult: 0.35,
      strikeYrs: 8,
      // Construction accident: work already done at the site is lost.
      incidentProgressFrac: [0.25, 0.35],  // [min, extra×rand] of the stage's work
      incidentIdleMatFrac: 0.35,           // …or of a year's materials if idle
      incidentBailFrac: 0.55,              // emergency hardware = this × stage mat
      disputeSupFrac: 0.30,                // charter goodwill = this × a year's supplies
      windfallMatYrs: 1.5,       // good events, in years of the CURRENT Sol rate
      windfallSupYrs: 1.5,
      windfallResYrs: 2.5,
      sites: {
        leo: { stages: [
          { mat: 90,   work: 2.5, techReq: null,      fx: { research: 3, pop: 300 } },
          { mat: 240,  work: 5,   techReq: 'struct1', fx: { research: 7, materials: 6, yard: 1.08, pop: 2000 } },
          { mat: 620,  work: 10,  techReq: 'struct2', fx: { research: 13, materials: 10, yard: 1.18, pop: 12000 } },
          { mat: 1600, work: 20,  techReq: 'struct4', fx: { research: 26, materials: 18, yard: 1.30, pop: 90000 } },
        ] },
        luna: { stages: [
          { mat: 100,  work: 3,   techReq: null,      fx: { build: 1.12, materials: 6, pop: 400 } },
          { mat: 260,  work: 6,   techReq: 'ind1',    fx: { build: 1.25, materials: 9, pop: 3000 } },
          { mat: 680,  work: 12,  techReq: 'ind2',    fx: { build: 1.45, materials: 19, yard: 1.10, pop: 20000 } },
          { mat: 1700, work: 22,  techReq: 'struct3', fx: { build: 1.70, materials: 32, yard: 1.20, pop: 120000 } },
        ] },
        mars: { stages: [
          { mat: 140,  work: 4,   techReq: null,      fx: { supplies: 12, pop: 2000 } },
          { mat: 340,  work: 8,   techReq: 'bio1',    fx: { supplies: 24, research: 3, pop: 25000 } },
          { mat: 850,  work: 15,  techReq: 'bio2',    fx: { supplies: 52, research: 7, pop: 200000 } },
          { mat: 2200, work: 28,  techReq: 'bio4',    fx: { supplies: 92, research: 14, pop: 900000 } },
        ] },
        belt: { stages: [
          { mat: 200,  work: 5,   techReq: 'ind1',    fx: { materials: 16, pop: 800 } },
          { mat: 500,  work: 10,  techReq: 'ind2',    fx: { materials: 26, yard: 1.08, pop: 6000 } },
          { mat: 1250, work: 18,  techReq: 'ind3',    fx: { materials: 50, yard: 1.14, pop: 40000 } },
          { mat: 3200, work: 32,  techReq: 'ind4',    fx: { materials: 88, yard: 1.20, pop: 250000 } },
        ] },
        venus: { stages: [
          { mat: 320,  work: 8,   techReq: 'hab1',    fx: { research: 4, supplies: 4, pop: 3000 } },
          { mat: 800,  work: 15,  techReq: 'hab3',    fx: { research: 9, supplies: 10, pop: 60000 } },
          { mat: 2000, work: 26,  techReq: 'hab5',    fx: { research: 20, supplies: 26, pop: 400000 } },
        ] },
        mercury: { stages: [
          { mat: 420,  work: 10,  techReq: 'ind2',    fx: { output: 1.06, materials: 6, pop: 400 } },
          { mat: 1050, work: 18,  techReq: 'ind3',    fx: { output: 1.14, materials: 16, pop: 3000 } },
          { mat: 2600, work: 30,  techReq: 'ind4',    fx: { output: 1.24, materials: 30, pop: 15000 } },
        ] },
        jovian: { stages: [
          { mat: 380,  work: 9,   techReq: 'prop1',   fx: { supplies: 10, research: 5, pop: 1000 } },
          { mat: 950,  work: 16,  techReq: 'bio2',    fx: { supplies: 20, research: 10, pop: 15000 } },
          { mat: 2400, work: 28,  techReq: 'prop3',   fx: { supplies: 40, research: 20, output: 1.08, pop: 90000 } },
        ] },
        saturn: { stages: [
          { mat: 520,  work: 12,  techReq: 'prop2',   fx: { materials: 8, supplies: 6, pop: 600 } },
          { mat: 1300, work: 20,  techReq: 'bio3',    fx: { materials: 18, supplies: 18, pop: 8000 } },
          { mat: 3000, work: 32,  techReq: 'prop4',   fx: { materials: 32, supplies: 36, pop: 50000 } },
        ] },
        kuiper: { stages: [
          { mat: 460,  work: 12,  techReq: 'com_interf', fx: { research: 6, telescope: 1.15, pop: 200 } },
          { mat: 1150, work: 20,  techReq: 'com_dopp',  fx: { research: 15, telescope: 1.35, pop: 2000 } },
          { mat: 2900, work: 34,  techReq: 'obs5',      fx: { research: 32, telescope: 1.60, pop: 12000 } },
        ] },
        dyson: { stages: [
          { mat: 3600, work: 40,  techReq: 'ind4', req: { mercury: 2 }, fx: { output: 1.15, research: 10, pop: 5000 } },
          { mat: 8000, work: 60,  techReq: 'ind5', req: { mercury: 3 }, fx: { output: 1.35, research: 24, pop: 25000 } },
          { mat: 18000, work: 90, techReq: 'ind5',                      fx: { output: 1.60, research: 50, pop: 120000 } },
        ] },
      },
    },

    // ================================================================
    // DEEP SPACE WORKS — MEGAPROJECTS AT OTHER STARS (Phase 5 — js/works.js)
    // ================================================================
    // Sol answered "what do I do for the first thirty years". This answers
    // "what do I do once the ships fly themselves". A STATION is the same
    // machinery as a Sol site — a named place, staged, gated by tech, paid
    // in materials at commission and then in WORK over the years — but it
    // stands at a STAR, and that changes everything about it:
    //
    //   • DISTANCE IS THE COST. Materials are hauled out (`haul`, ×cost) and
    //     the crews out there work slower the further they are from anything
    //     (`reach`, ×work rate). Both are measured from the nearest ANCHOR.
    //   • ANCHORS ARE THINGS YOU BUILT. Sol, every colony, and every system
    //     that already carries a station. So the programme reaches outward in
    //     a CHAIN: the waystation you put at 12 ly is what makes the research
    //     station at 30 ly affordable. Communication Arrays (`link`) extend
    //     an anchor's pull directly — that is the whole point of them.
    //   • Only ONE stage in the whole galaxy is worked on at a time (the head
    //     of state.works.queue), exactly like Sol and like colony projects.
    //
    // fx keys — a station's TOTAL contribution at its current stage (stage fx
    // are absolute and monotonic within a station, like Sol's):
    //   materials/supplies/research  SUMMED globally, added to Earth's income
    //   pop                          SUMMED globally, souls living out there
    //   slipway                      SUMMED globally, +Earth build slots
    //   works                        MULTIPLIED globally — × works construction
    //   yard                         MULTIPLIED globally — × ship build speed
    //   lane / guard                 SPATIAL, best-in-range along a VOYAGE
    //   deliver                      SPATIAL, best-in-range of a COLONY
    //   watch                        SPATIAL, a survey vantage point (ly)
    //   link                         SPATIAL, extra anchor pull (ly)
    //   relay                        SPATIAL, × signal speed for MESSAGES
    //                                passing nearby (js/comms.js)
    // Neutral is 0 for summed/spatial keys and ×1 for multiplied ones, so a
    // galaxy with no stations is a true no-op — and js/works.js takes NO RNG
    // draw, ever, so every pre-Phase-5 harness table is byte-for-byte intact.
    works: {
      buildBase: 0.8,        // work/yr at buildSpeed ×1, before Rings and reach
      queueMax: 3,           // commissioned stages; only the head is worked
      // Orbital Rings multiply the works output and there is no limit on how
      // many stars can carry one, so the `works` term is the ONE place this
      // phase could run away exponentially. It is capped: past the cap a Ring
      // is still worth building for its people and its supplies, but it stops
      // buying construction speed. (Sol needs no such cap — there is one Luna.)
      // `yard` has exactly the same shape and the same guard.
      worksMultMax: 6,
      yardMultMax: 3,
      // Remoteness, measured in light-years from the nearest anchor AFTER
      // that anchor's own pull is subtracted.
      anchorSolLy: 2,        // Sol's logistics reach into its own neighbourhood
      anchorColonyLy: 6,     // a settled world provisions its own orbit
      anchorStationLy: 3,    // a station is a foothold for the next one
      reachHalfLy: 12,       // work rate ×1/(1+d/this) — halves every 12 ly
      haulRefLy: 25,         // materials ×(1+d/this) — doubles every 25 ly
      // Spatial ranges.
      laneLy: 12,            // a driver/patrol touches voyages passing this close
      // Drivers COMPOUND along a route, so a corridor is worth building — and
      // so this needs a ceiling. Two Great Drivers reach ×1.74; three hit the
      // cap. Past it a driver is still worth its materials income and its
      // people, it just stops making the crossing shorter.
      laneMax: 2.0,          // cap on the cruise-speed multiplier from drivers
      depotLy: 15,           // a waystation serves colonies this close
      types: {
        watchpost: { stages: [
          { mat: 600,   work: 18, techReq: 'com_interf', fx: { watch: 20, research: 2, pop: 60 } },
          { mat: 1500,  work: 34, techReq: 'com_dopp', fx: { watch: 32, research: 6, pop: 400 } },
          { mat: 3800,  work: 60, techReq: 'obs4', fx: { watch: 45, research: 14, pop: 2500 } },
        ] },
        depot: { stages: [
          { mat: 700,   work: 22, techReq: 'ind2', fx: { deliver: 1.15, supplies: 6, pop: 300 } },
          { mat: 1800,  work: 40, techReq: 'ind3', fx: { deliver: 1.30, supplies: 16, pop: 2000 } },
          { mat: 4500,  work: 70, techReq: 'ind4', fx: { deliver: 1.50, supplies: 40, pop: 15000 } },
        ] },
        patrol: { stages: [
          { mat: 550,   work: 20, techReq: 'struct2', fx: { guard: 0.10, pop: 150 } },
          { mat: 1400,  work: 36, techReq: 'struct3', fx: { guard: 0.20, pop: 1200 } },
          { mat: 3400,  work: 62, techReq: 'struct4', fx: { guard: 0.32, pop: 8000 } },
        ] },
        driver: { stages: [
          { mat: 900,   work: 26, techReq: 'prop2', fx: { lane: 1.08, materials: 8, pop: 200 } },
          { mat: 2200,  work: 48, techReq: 'prop3', fx: { lane: 1.18, materials: 22, pop: 1500 } },
          { mat: 5500,  work: 85, techReq: 'prop4', fx: { lane: 1.32, materials: 50, pop: 10000 } },
        ] },
        // `relay` (js/comms.js) COMPOUNDS along a message's path exactly as a
        // driver's `lane` compounds along a voyage — a corridor of arrays
        // beats one magnificent array, and both are capped for the same
        // reason. This is the only thing in the game that makes news younger.
        array: { stages: [
          { mat: 750,   work: 24, techReq: 'sig3', fx: { link: 8, research: 5, pop: 250, relay: 1.15 } },
          { mat: 1900,  work: 42, techReq: 'sig4', fx: { link: 16, research: 14, pop: 2000, relay: 1.28 } },
          { mat: 4800,  work: 75, techReq: 'sig5', fx: { link: 28, research: 32, pop: 12000, relay: 1.45 } },
        ] },
        lab: { stages: [
          { mat: 800,   work: 24, techReq: 'com3', fx: { research: 12, pop: 500 } },
          { mat: 2000,  work: 44, techReq: 'com4', fx: { research: 30, pop: 4000 } },
          { mat: 5000,  work: 78, techReq: 'com5', fx: { research: 70, pop: 25000, programmes: 1 } },
        ] },
        yard: { stages: [
          { mat: 1200,  work: 30, techReq: 'struct3', fx: { yard: 1.10, pop: 800 } },
          { mat: 3000,  work: 55, techReq: 'struct4', fx: { yard: 1.22, slipway: 1, pop: 6000 } },
          { mat: 7000,  work: 95, techReq: 'struct5', fx: { yard: 1.40, slipway: 2, pop: 40000 } },
        ] },
        ring: { stages: [
          { mat: 2000,  work: 40,  techReq: 'struct4', fx: { works: 1.20, pop: 50000, supplies: 20 } },
          { mat: 5000,  work: 75,  techReq: 'struct5', req: { yard: 1 }, fx: { works: 1.45, pop: 400000, supplies: 60 } },
          { mat: 12000, work: 130, techReq: 'ind5',    fx: { works: 1.80, pop: 2.5e6, supplies: 150 } },
        ] },
      },
    },

    research: {
      stockpileCap: 120,   // idle research banks up to this many points
      // PARALLEL PROGRAMMES. One front at the start — `programmes` is a SUM
      // fx neutral at 0, so slotsBase 1 is what every pre-existing table was
      // measured at. Breadth is bought (Communications spine, Research
      // Stations) and it is TAXED: each extra front costs this fraction of
      // the TOTAL output, and what is left is split evenly. Two roads at once
      // always land later than two roads in a row; what breadth buys is not
      // having to guess the order.
      slotsBase: 1,
      slotsMax: 4,
      parallelTax: 0.09,
    },

    // ================================================================
    // FIELD DATA — the second currency of the Research Archive
    // (Phase 7 — js/tech.js, js/discoveries.js)
    // ================================================================
    // Research points are THEORY: labs on Earth, in Sol and on colony
    // worlds grind them out whether or not anything is happening. Field
    // data is EVIDENCE, and there is exactly one way to get it — go and
    // do the thing. Three kinds, each produced by a different half of the
    // game, and from tier 3 up every programme in the tree needs one of
    // them to be COMMISSIONED (the Sol/Works pattern: pay the hardware at
    // commission, pay the years afterwards).
    //
    //   🧭 survey  — probes landing, systems charted, watchtowers staring
    //   🧪 voyage  — ship-years in the dark, light-years actually crossed
    //   🌱 settle  — colony-years lived, and the harder the world the more
    //                it teaches
    //
    // The rates are DELIBERATELY small. A century of real activity buys a
    // frontier tier; a century of sitting in Sol buys a fraction of one.
    // Nothing deadlocks: each kind has a floor that Sol itself produces
    // (Earth's telescopes chart, Sol's traffic flies, Sol's settlements
    // live), so a passive Director still creeps forward — just slowly
    // enough to feel the wall.
    knowledge: {
      survey: {
        perChartedYr: 0.014,   // × systems on the chart (telescopes keep looking)
        perSurveyedYr: 0.185,  // × systems a probe actually reached
        perWatchLy: 0.004,     // × Σ station `watch` radii — a built vantage point
        onSurvey: 12,          // one-off, when a probe completes a survey
      },
      voyage: {
        perShipYr: 0.22,       // × ships under way (a crossing IS the experiment)
        speedBonus: 1.6,       // …× (1 + speedBonus × speedC): fast runs teach more
        perLyCrossed: 0.45,    // one-off on arrival, × light-years actually flown
        solTrafficYr: 0.14,    // floor: Sol's own traffic, always flying
      },
      settle: {
        perColonyYr: 0.30,     // × colonies, before the hardship weighting
        hardship: 1.8,         // × (1 + hardship × (1 − hab)): bad worlds teach more
        popExp: 0.22,          // × (pop / popRef)^popExp — scale helps, mildly
        popRef: 1000,
        onLandfall: 25,        // one-off, when a colony is founded
        solPopYr: 0.65,         // floor: × (solOffworldPop / 1e6)^0.5
      },
      // Every kind is worth this much research if you had to buy the
      // theory instead — used only for the "pure theory" readout in the
      // Archive, never spent automatically.
      theoryPerData: 9,
    },

    // Discoveries: the galaxy teaching you things you did not set out to
    // learn (js/discoveries.js). Triggered by ARRIVALS (a probe finishing a
    // survey, a landfall, a long crossing ending) and by a slow ambient
    // roll that only turns at all once there is something out there.
    discoveries: {
      chanceSurvey: 0.30,      // per completed survey
      chanceLandfall: 0.45,    // per colony founded
      chanceCrossing: 0.22,    // per colony/freighter arrival past minLy
      crossingMinLy: 8,
      ambientPerYr: 0.010,     // × eligible sources (surveyed systems + colonies)
      ambientSourceCap: 12,
      repeatCooldownYrs: 60,   // a repeatable discovery will not re-fire sooner
    },

    // ---- Fog of war: what humanity can SEE (js/galaxy.js) ----
    // The chart is NOT given. Sol's instruments resolve a bubble of
    // `telescopeLy` light-years; beyond it the sky is empty as far as the
    // Directorate is concerned — those systems cannot be selected, targeted
    // or counted. Probes and colonies are the only things that push the
    // horizon outward, and a telescope NEVER reports habitability: the only
    // way to learn what a world is actually like is to send something there.
    // (SE.starPrior offers a spectral-class hunch and nothing more.)
    // The stars thin out sharply toward Sol (only ~22 of 174 systems sit
    // inside 20 ly), so these radii are tuned against that density: a probe
    // sent to the FRONTIER buys about one new system per flight, while one
    // sent to the doorstep buys none — it pays in habitability data instead.
    survey: {
      telescopeLy: 20,        // Sol's chart radius at game start, × fx.telescope
      probeDetectLy: 20,      // a surveyed system becomes a forward vantage point…
      colonyTelescopeLy: 30,  // …and a colony builds real observatories
    },

    // ================================================================
    // LIGHT LAG — what Earth KNOWS, and when (Phase 6 — js/comms.js)
    // ================================================================
    // Nothing about a distant place is current. A colony's panel is a dated
    // REPORT; an order to that colony is a letter that lands years after it
    // was written. The one number behind all of it:
    //
    //   lagYrs = distanceLy / signalC
    //   signalC = fx.signal (Communications tech, MAX) × relay boost on path
    //
    // `signalBase` is deliberately BELOW c: with no comms tech the link is a
    // weak store-and-forward laser — acquisition, integration, retransmits and
    // dwell at every hop — so the message does not travel as the crow flies.
    // Tech buys that overhead back (com3 Quantum Buoy Network is the first
    // true-lightspeed link) and only the two exotic tiers pass c at all.
    // The floor never disappears: at com5 a 90 ly colony is still 30 years
    // away, which is the point of the whole phase.
    comms: {
      signalBase: 0.55,        // signal speed in c with no Communications tech
      relayLy: 14,             // a Communication Array serves traffic this close
      relayMax: 2.6,           // cap on the compounded relay boost along a path
      // The mirror: each colony/ship transmits a snapshot on this cadence, so
      // the number of reports in flight per source is bounded no matter how
      // far away it is (a 200 ly colony simply sends less often).
      snapshotPerLag: 25,      // snapshots in flight per source, roughly
      snapshotMinYrs: 1,       // …but never more often than this
      orderQueueMax: 12,       // outbound orders the Directorate can have open
      // A crisis waits this long for Earth's answer before the people on the
      // ground decide for themselves (per-decision `window` overrides this).
      defaultWindowYrs: 15,
    },

    // ---- Cohort demographic model (see js/demography.js) ----
    // Population is tracked in 5-year age cohorts. Births come from a
    // total fertility rate (kids per family, 0.5–5) driven by wellbeing;
    // deaths come from age-specific mortality. Growth is EMERGENT.
    demography: {
      cohortYears: 5,
      cohorts: 20,               // ages 0–99
      femaleFrac: 0.5,
      fertileFromCohort: 4,      // ages 20–44 inclusive …
      fertileToCohort: 8,        // … cohorts 4..8
      fertileSpanYears: 25,      // births/yr = fertileWomen × TFR / span
      tfrMin: 0.5,               // kids per family in misery
      tfrMax: 5.0,               // kids per family in a healthy frontier boom
      tfrCurve: 1.35,            // TFR = min + (max-min) × wellbeing^curve
      // Annual death chance per cohort (ages 0-4, 5-9, … 95-99).
      // Roughly modern-frontier: real infant mortality, exponential senescence.
      baseMortality: [0.008, 0.0006, 0.0004, 0.0006, 0.0008, 0.0009, 0.0011,
        0.0014, 0.0019, 0.0027, 0.004, 0.0065, 0.011, 0.019, 0.033, 0.055,
        0.09, 0.15, 0.25, 0.4],
      starvationMortalityAdd: 0.30, // extra flat annual death chance at total famine
      starvationFertilityLoss: 0.85, // fraction of fertility lost in full famine
      // Age mix of volunteer settlers boarding a generation ship:
      // [childFrac (0-14), youngAdultFrac (15-34), adultFrac (35-49)]
      settlerAgeMix: [0.12, 0.66, 0.22],
    },

    colony: {
      usePerColonistYr: 0.010,   // supplies consumed per colonist per year
      // Self-sufficiency is EMERGENT: local food = infra × foodPerInfra × hab.
      // A colony is self-sufficient only when local production covers need —
      // fast population growth outruns infrastructure, so booming colonies
      // stay dependent on Earth until growth slows or biotech catches up.
      // Tuned deliberately harsh: keeping colonies fed via freighter routes
      // IS the core loop — a good world takes over a century of imports.
      foodPerInfraYr: 0.40,      // supplies/yr produced per infra unit at hab 1
      buildPerWorkerYr: 0.0009,  // infra built per working-age colonist per yr
      infraDecayPerYr: 0.006,    // wear: fraction of infra lost per year
      startInfraPerColonist: 0.003, // prefab landed with the ship
      workFromCohort: 3, workToCohort: 12, // ages 15–64 build & farm
      moraleAdjustRate: 0.3,
      carryCapPerHab: 12e9,      // planet carrying capacity at hab 1
      researchMinPop: 2000,
      researchScale: 0.02, researchPopExp: 0.42,
      eventChancePerYr: 0.015,
      selfExpandCheckYrs: 40, selfExpandMinPop: 1e6, selfExpandMaxLy: 60,
      selfExpandSettlerFrac: 0.01, selfExpandSettlerMax: 20000,

      // ---- Focus policies (Phase 3a) ----
      // A colony's working-age hands are a fixed labour pool; a focus policy
      // decides how they split. These are pure multipliers folded into the
      // EXISTING emergent formulas (food production, infra construction,
      // research output, wellbeing→TFR, self-expansion) — no timers, no new
      // resources. `balanced` is all 1.0, so a colony that is never given an
      // order behaves exactly as it did before this phase.
      //
      // The interesting tension is TIME, not raw strength: `food` multiplies
      // yield instantly, while `build` compounds through the infra stock and
      // only pays off over decades. Agriculture therefore wins the first ~50
      // years and Industry wins the long run (see `headless.js focus`).
      focus: {
        // Retraining lag: effective weights ease toward the chosen policy at
        // this fraction per year (same relaxation pattern as morale), so
        // flip-flopping policies every freighter arrival achieves nothing.
        shiftRate: 0.22,
        weights: {
          balanced:    { food: 1.00, build: 1.00, research: 1.00, wellbeing: 1.00, expand: 1.00 },
          agriculture: { food: 1.35, build: 0.85, research: 0.55, wellbeing: 1.00, expand: 0.80 },
          industry:    { food: 0.90, build: 1.35, research: 0.75, wellbeing: 0.95, expand: 1.00 },
          science:     { food: 0.92, build: 0.80, research: 2.30, wellbeing: 1.00, expand: 0.70 },
          expansion:   { food: 0.90, build: 0.90, research: 0.60, wellbeing: 1.18, expand: 1.80 },
        },
      },

      // ---- Colony projects (Phase 3b) ----
      // A project is a permanent installation a colony BUILDS. It is not a
      // timer: progress comes out of the very same construction labour that
      // raises `infra`, so while one is under way the farms and habitats
      // grow slower. That diversion IS the price — plus a one-off shipment
      // of specialist equipment paid from Earth's materials at commission.
      //
      // Costs are [base, perColonist] and are SNAPSHOTTED at commission
      // time, so a project is a comparable commitment at every scale: its
      // effects are multipliers, and a multiplier is worth more on a bigger
      // world. Each project is one-shot and unique, so no two of them write
      // the same fx key and there is nothing to aggregate.
      //
      // fx keys — every one folds into a formula that already existed:
      //   delivery  ×freighter cargo actually landed (ship.js handleArrival)
      //   habFloor  effective habitability floor (SE.colonyHab: food, morale,
      //             carrying capacity all follow)
      //   research  ×colony.researchOut
      //   wellbeing ×the wellbeing term feeding TFR
      //   guard     chance a BAD colony event is averted outright
      projects: {
        laborShare: 0.35,   // fraction of build output diverted while building
        queueMax: 3,
        defs: {
          depot:      { mat: [200, 0.020], work: [3, 0.0030], fx: { delivery: 1.20 } },
          geothermal: { mat: [260, 0.030], work: [4, 0.0045], fx: { habFloor: 0.40 } },
          university: { mat: [320, 0.030], work: [5, 0.0040], fx: { research: 1.80 } },
          family:     { mat: [150, 0.015], work: [2, 0.0025], fx: { wellbeing: 1.12 } },
          shelters:   { mat: [220, 0.025], work: [3, 0.0035], fx: { guard: 0.40 } },
          // A colony's own transmitter. `signal` multiplies the speed of
          // everything on THIS colony's link — its reports come in fresher and
          // Earth's orders land sooner, which is the only project that buys
          // the Director information instead of food, people or safety.
          relay_array: { mat: [280, 0.020], work: [4, 0.0030], fx: { signal: 1.35 } },
        },
      },
    },

    ship: {
      usePerColonistYr: 0.002,   // closed-loop life support en route
      minBuildYears: 0.4,        // no design finishes faster than this
      // Shipboard wellbeing: comfort 0-100 maps into fertility/mortality.
      // wellbeing = base + comfort/100 × scale. Replacement fertility sits
      // around comfort ≈ 40: spartan early ships slowly lose people across
      // generations; comfortable late-tech arks grow into their hulls.
      wellbeingBase: 0.2,
      wellbeingComfortScale: 0.8,
      comfortNeutral: 35,        // below this, mortality also creeps up
      eventChanceColony: 0.02, eventChanceFreighter: 0.008,
      insightMin: 4, insightMax: 12,
      salvageMin: 8, salvageMax: 30,
      supplyReserveMult: 1.5,    // self-expanding colonies overpack by this
      speedBoostMax: 0.35,       // cap on summed module speedBoost fx
      packNodeBudget: 20000,     // backtracking budget for SE.packDesign
      // Tech-side caps (Phase 7). fx.shipSpeed and fx.comfort STACK across
      // side techs — that is what stops a tier-1 pick from becoming worthless
      // — so both need a ceiling, or a fully-committed branch would rewrite
      // the voyage-survival tables the whole game is balanced against.
      techSpeedMax: 1.50,        // cap on the multiplied fx.shipSpeed
      techComfortMax: 18,        // cap on the summed fx.comfort, in points
    },

    // Earth's orbital shipyard: its LEVEL gates which hulls can be laid down
    // (see SE.HULLS[].yardReq). Upgrades cost materials; the max level is
    // capped by Structures tech (fx.yardMax). Slipways scale with level.
    shipyard: {
      startLevel: 1,
      yardMaxBase: 2,            // before any Structures tech
      investBase: 150,           // upgrade cost = base × level^exp
      investExp: 1.6,
      slipwaysBase: 1,
      slipwaysPerLevels: 2,      // +1 slipway per this many yard levels
      buildQueueMax: 8,
    },

    // ---- Interactive decision events (js/decisions.js) ----
    // Some events queue a DECISION instead of auto-resolving: the game
    // pauses and the player picks a response. The DEFAULT option of every
    // decision reproduces the pre-decision behavior exactly, so headless
    // runs (which auto-take defaults) keep the same balance as before.
    decisions: {
      expireYears: 5,               // unanswered decisions take the default
      turmoilAppeaseMatFrac: 0.25,  // pay this frac of stockpiled materials…
      turmoilAppeaseMatMin: 40,     // …(option needs at least this much stock)
      turmoilAppeaseCut: 0.9,       // …for a milder production cut
      turmoilAppeaseYrs: 5,         // …and a shorter one
      mutinyConcedeComfort: 8,      // comfort gained by conceding reforms
      mutinyConcedeSupplyFrac: 0.08,// fraction of ship supplies spent on them
      driveHotfixFailChance: 0.45,  // hot restart: chance it goes wrong
      driveHotfixHullDmg: [8, 14],  // [min, extra×rand] hull damage on failure
      driveHotfixFailDelayMult: 1.5,// failed hotfix delay vs safe-repair delay
      quarantineDeathMult: 0.35,    // epidemic deaths under quarantine
      quarantineMorale: 0.22,       // morale cost of quarantine
      unrestAirliftSupPerPop: 0.02, // Earth supplies per colonist to airlift
      unrestAirliftMorale: 0.05,    // morale GAIN if comforts are airlifted
    },

    // ---- Assembly directives (js/directives.js) ----
    // Optional, time-boxed objectives offered through the decision system.
    // Declining/ignoring is always safe (headless default = decline, so the
    // harness economy is untouched by offers). Targets and deadlines are
    // computed FROM sim state so they stay reachable-but-stretchy.
    directives: {
      firstOfferYr: 8,            // first offer this many years into a game
      offerIntervalYrs: 14,       // then roughly every this often…
      offerJitterYrs: 8,          // …± up to this much
      maxActive: 2,               // no new offers while this many are active
      checkEveryYrs: 0.5,         // progress/deadline evaluation cadence
      surveyCount: [2, 4],        // systems to survey [min, max]
      surveySlack: 1.6,           // deadline = probe travel estimate × this…
      surveyBaseYrs: 6,           // …plus build/launch margin
      offworldMin: 800,           // "N souls offworld" floor
      offworldMult: 1.6,          // …or current offworld × this
      offworldYrs: [35, 65],      // deadline window [min, max]
      selfSuffYrs: 90,            // deadline for "a colony feeds itself"
      deliverMin: 300,            // supplies-delivered floor
      deliverYrsOfGap: 15,        // …or this many years of current import gap
      deliverWindowYrs: 30,       // deadline
      techTierSlack: 1.8,         // deadline = cost/current rate × this…
      techTierBaseYrs: 8,         // …plus margin (clamped 15..120)
      materialsGrantYrsIncome: 4, // materials reward = years of current income
      researchGrantYrsOutput: 3,  // research reward = years of current output
      selfSuffGrantYrsOutput: 6,  // the self-sufficiency prize is bigger
      fundingBoost: 1.25,         // funding reward: production × this…
      fundingYrs: 12,             // …for this long
    },

    // ---- History sampling & chronicle (js/history.js) ----
    history: {
      sampleYears: 1,       // one sample per game-year initially…
      maxSamples: 1000,     // …decimating 2× whenever this cap is reached
      chronicleMax: 400,    // persistent milestone/danger/launch entries
    },

    events: {
      colonyDiseaseFrac: [0.02, 0.06],   // [min, extra×rand] pop killed
      colonyStormInfraFrac: [0.05, 0.12],
      colonyFailureSupplyFrac: [0.15, 0.2],
      colonyUnrestMorale: 0.2,
      colonyHarvestPerPop: 0.01,
      colonyMineralsInfraMult: 1.1,
      colonyFestivalMorale: 0.15,
      shipMeteorDmg: [5, 15],
      shipPlagueFrac: [0.03, 0.09],
      shipMutinySlow: [0.05, 0.1],
      shipDriveDelay: [0.05, 0.15],
      shipBoomBirthFrac: [0.02, 0.05],
    },
  };

  // Save/state-shape version. Bump this ONE number whenever the state shape
  // changes; saves from any other version are refused (no migrations — see
  // CLAUDE.md, "Saves are disposable"). sim.js stamps it, save.js checks it.
  SE.SAVE_VERSION = 17;

  // Legacy constant view — derived from SE.BALANCE. Prefer SE.BALANCE in new
  // code; SE.CONST remains so existing call sites keep working.
  const B = SE.BALANCE;
  SE.CONST = {
    START_YEAR: B.time.startYear,
    EARTH_POP: B.earth.startPop,
    START_MATERIALS: B.earth.startMaterials,
    START_SUPPLIES: B.earth.startSupplies,
    LY_SCALE: 14,            // canvas units per light-year (rendering only)
    SUPPLY_USE_PER_COLONIST_YR: B.colony.usePerColonistYr,
    SHIP_USE_PER_COLONIST_YR: B.ship.usePerColonistYr,
    AUTOSAVE_SECS: B.time.autosaveSecs,
    SPEED_MIN: B.time.speedMin,
    SPEED_MAX: B.time.speedMax,
    SPEED_NOTCHES: B.time.speedNotches,
  };

  // ---------------------------------------------------------------
  // Real nearby stars (approx. distances in light-years).
  // hab: base habitability of best world (0-1). res: resource richness.
  // haz: hazard level. These are gamified, loosely inspired by reality.
  // ---------------------------------------------------------------
  SE.REAL_STARS = [
    { name: 'Alpha Centauri', dist: 4.4,  cls: 'G', hab: 0.62, res: 1.1, haz: 0.9,  world: 'rocky' },
    { name: "Barnard's Star", dist: 6.0,  cls: 'M', hab: 0.18, res: 0.9, haz: 1.1,  world: 'barren' },
    { name: 'Wolf 359',       dist: 7.9,  cls: 'M', hab: 0.08, res: 0.7, haz: 1.5,  world: 'barren' },
    { name: 'Lalande 21185',  dist: 8.3,  cls: 'M', hab: 0.22, res: 1.0, haz: 1.0,  world: 'ice' },
    { name: 'Sirius',         dist: 8.6,  cls: 'A', hab: 0.12, res: 1.6, haz: 1.4,  world: 'barren' },
    { name: 'Luyten 726-8',   dist: 8.7,  cls: 'M', hab: 0.07, res: 0.8, haz: 1.7,  world: 'barren' },
    { name: 'Ross 154',       dist: 9.7,  cls: 'M', hab: 0.15, res: 0.9, haz: 1.2,  world: 'desert' },
    { name: 'Ross 248',       dist: 10.3, cls: 'M', hab: 0.14, res: 1.0, haz: 1.1,  world: 'ice' },
    { name: 'Epsilon Eridani',dist: 10.5, cls: 'K', hab: 0.55, res: 1.3, haz: 1.0,  world: 'rocky' },
    { name: 'Lacaille 9352',  dist: 10.7, cls: 'M', hab: 0.30, res: 1.0, haz: 0.9,  world: 'desert' },
    { name: 'Ross 128',       dist: 11.0, cls: 'M', hab: 0.48, res: 0.9, haz: 0.7,  world: 'rocky' },
    { name: '61 Cygni',       dist: 11.4, cls: 'K', hab: 0.42, res: 1.1, haz: 0.9,  world: 'rocky' },
    { name: 'Procyon',        dist: 11.5, cls: 'F', hab: 0.20, res: 1.4, haz: 1.2,  world: 'barren' },
    { name: 'Epsilon Indi',   dist: 11.9, cls: 'K', hab: 0.50, res: 1.2, haz: 0.8,  world: 'ocean' },
    { name: 'Tau Ceti',       dist: 11.9, cls: 'G', hab: 0.68, res: 1.2, haz: 0.8,  world: 'ocean' },
    { name: 'Groombridge 34', dist: 11.6, cls: 'M', hab: 0.25, res: 0.9, haz: 1.0,  world: 'ice' },
    { name: "Luyten's Star",  dist: 12.4, cls: 'M', hab: 0.44, res: 1.0, haz: 0.8,  world: 'rocky' },
    { name: "Kapteyn's Star", dist: 12.8, cls: 'M', hab: 0.35, res: 1.3, haz: 1.0,  world: 'desert' },
    { name: "Teegarden's Star",dist: 12.5,cls: 'M', hab: 0.52, res: 0.8, haz: 0.7,  world: 'rocky' },
    { name: 'Gliese 667',     dist: 23.6, cls: 'K', hab: 0.58, res: 1.2, haz: 0.9,  world: 'rocky' },
    { name: 'Gliese 581',     dist: 20.5, cls: 'M', hab: 0.46, res: 1.1, haz: 0.9,  world: 'rocky' },
    { name: 'TRAPPIST-1',     dist: 40.7, cls: 'M', hab: 0.72, res: 1.4, haz: 0.9,  world: 'ocean' },
    { name: 'Gliese 876',     dist: 15.2, cls: 'M', hab: 0.28, res: 1.2, haz: 1.0,  world: 'ice' },
    { name: 'Van Maanen 2',   dist: 14.1, cls: 'D', hab: 0.03, res: 1.8, haz: 1.6,  world: 'barren' },
  ];

  // Name generation pools for procedural stars
  SE.NAME_PREFIX = ['Kep', 'Vel', 'Ory', 'Thal', 'Zau', 'Nym', 'Cald', 'Eri', 'Vor', 'Lyr',
    'Ax', 'Bel', 'Cyr', 'Dra', 'Fen', 'Hel', 'Ith', 'Jun', 'Kor', 'Mira',
    'Nar', 'Oph', 'Pax', 'Quel', 'Rig', 'Sar', 'Tyr', 'Umb', 'Vex', 'Wyn', 'Xan', 'Yal', 'Zeph'];
  SE.NAME_SUFFIX = ['ara', 'eos', 'ion', 'ius', 'anth', 'oria', 'ese', 'ax', 'ium', 'aris',
    'one', 'etta', 'ova', 'yne', 'ador', 'iel', 'os', 'une', 'era', 'ith'];
  SE.CAT_PREFIX = ['HD', 'GJ', 'HIP', 'LHS', 'WISE', 'TYC'];

  SE.COLONY_NAMES = ['New Hope', 'Haven', 'First Light', 'Meridian', 'Concordia', 'Elysium',
    'Asylum', 'Landfall', 'Kaguya', 'Nova Roma', 'Ultima', 'Beacon', 'Sanctuary',
    'Horizon', 'Genesis', 'Providence', 'Refuge', 'Dawn', 'Endurance', 'Legacy',
    'Perseverance', 'Unity', 'Solace', 'Frontera', 'Amanecer', 'Jannah', 'Arcadia',
    'Nyumbani', 'Terranova', 'Clarity', 'Bastion', 'Emberfall', 'Stillwater', 'Highgate'];

  SE.SHIP_NAMES = ['Exodus', 'Odyssey', 'Pilgrim', 'Vanguard', 'Covenant', 'Argosy',
    'Stellar Ark', 'Long Home', 'Prometheus', 'Ad Astra', 'Celestine', 'Wayfarer',
    'Star Sower', 'Chrysalis', 'Magellan', 'Zheng He', 'Amundsen', 'Ibn Battuta',
    'Sacagawea', 'Yuri Gagarin', 'Valentina', 'Kon-Tiki', 'Beagle', 'Santa Maria',
    'Morning Star', 'Second Sun', 'Distant Shore', 'Everdawn', 'Aeon', 'Herald'];

  SE.STAR_CLASSES = {
    O: { color: '#9db4ff', size: 3.4, w: 0.5 },
    B: { color: '#aabfff', size: 3.0, w: 1 },
    A: { color: '#cad7ff', size: 2.6, w: 3 },
    F: { color: '#f8f7ff', size: 2.3, w: 6 },
    G: { color: '#fff4ea', size: 2.1, w: 8 },
    K: { color: '#ffd2a1', size: 1.9, w: 14 },
    M: { color: '#ffb56c', size: 1.6, w: 60 },
    D: { color: '#e8e8f4', size: 1.2, w: 3 },
  };

  SE.WORLD_TYPES = {
    ocean:  { label: 'Ocean world',   emoji: '🌊', habBonus: 0.05 },
    rocky:  { label: 'Rocky world',   emoji: '🪨', habBonus: 0 },
    desert: { label: 'Desert world',  emoji: '🏜️', habBonus: -0.02 },
    ice:    { label: 'Ice world',     emoji: '🧊', habBonus: -0.03 },
    barren: { label: 'Barren world',  emoji: '🌑', habBonus: -0.05 },
  };

  // ---------------------------------------------------------------
  // SHIP PARTS — ships are DESIGNED from a hull + a drive + modules.
  // • Hulls set a FRAME GRID (`grid`: rows of 'X' = usable cell), base
  //   integrity, and a speed factor (mass); each silhouette is distinct —
  //   the grid IS the chassis. Gated by SHIPYARD LEVEL (yardReq) + tech.
  // • Drives set base cruise speed.
  // • Modules occupy a SHAPE of cells (`shape`, same format, rotatable):
  //   habitats carry colonists (capacity-weighted comfort), cargo holds
  //   supplies, life-support cuts consumption, armor adds integrity, and
  //   aux/util parts add speed, repair, guidance or research. Advanced
  //   parts are often SMALLER for the same job — fitting a hull together
  //   is part of ship management. SE.packDesign (ship.js) does the
  //   fitting; it is deterministic (no RNG draws).
  // A part is buildable once its techReq (null = from the start) is
  // researched. Role is EMERGENT: habitats → colony ship, survey core →
  // probe, otherwise freighter.
  // ---------------------------------------------------------------
  SE.HULLS = [
    { id: 'skiff',    name: 'Skiff',     yardReq: 1, techReq: null,
      grid: ['..XX..',
             'XXXXXX',
             'XXXXXX',
             '..XX..'],                     // 16 cells — a compact diamond with unusable corners
      speedMult: 1.2,  hullHp: 15, costMat: 75,   buildYrs: 0.8,
      desc: 'A drone-scale diamond frame with dead corners and a larger usable spine.' },
    { id: 'clipper',  name: 'Clipper',   yardReq: 2, techReq: null,
      grid: ['...XX...',
             '..XXXX..',
             '.XXXXXX.',
             'XXX..XXX',
             '.XXXXXX.',
             '..XXXX..',
             '...XX...'],                   
      speedMult: 0.8,  hullHp: 30, costMat: 260,  buildYrs: 1.8,
      desc: 'The workhorse mid-hull: a broader diamond spine with distinct unusable corners and more modular room.' },
    { id: 'hauler',   name: 'Hauler',    yardReq: 3, techReq: 'struct2',
      grid: ['..XXXXXX..',
             '.XXXXXXXX.',
             'XXX....XXX',
             'XX......XX',
             'X........X',
             'XX......XX',
             'XXX....XXX',
             '.XXXXXXXX.',
             '..XXXXXX..'],                 
      speedMult: 0.55, hullHp: 45, costMat: 440,  buildYrs: 2.8,
      desc: 'A donut-ring barge. The center is dead space, so cargo and living quarters hug the hull.' },
    { id: 'ark',      name: 'Ark',       yardReq: 4, techReq: 'struct3',
      grid: ['....XXXX....',
             '...XXXXXX...',
             '..XXXXXXXX..',
             '.XXXXXXXXXX.',
             'XX..X..X..XX',
             'XX..X..X..XX',
             'XX..X..X..XX',
             'XX..X..X..XX',
             '.XXXXXXXXXX.',
             '..XXX..XXX..',
             '...XX..XX...',
             '....X..X....'],             
      speedMult: 0.45, hullHp: 60, costMat: 960,  buildYrs: 5.2,
      desc: 'A toroidal city-scale frame. The core is unusable, making the hull shape more interesting to pack.' },
    { id: 'grandark', name: 'Grand Ark', yardReq: 6, techReq: 'struct4',
      grid: ['....XX....',
             '..XXXXXX..',
             '.XXXXXXXX.',
             'XXXX....XX',
             'XXXXX....X',
             'XXXXXX....',
             'XXXXXXX..X',
             'XXXXXX....',
             'XXXXX....X',
             'XXXX....XX',
             '.XXXXXXXX.',
             '..XXXXXX..',
             '..XXXXXX..',
             '..XXXXX...',
             '....XX....'],                 
      speedMult: 0.4,  hullHp: 90, costMat: 2000, buildYrs: 9,
      desc: 'The largest thing humanity has ever built. A ring-like frame with a distinctive central void.' },
  ];

  SE.DRIVES = [
    { id: 'ion',        name: 'Ion Lattice Drive',    techReq: null,    speedC: 0.035,
      costMat: 40,  buildYrs: 0.3, desc: 'Slow, proven, cheap.' },
    { id: 'fusion',     name: 'Fusion Torch',         techReq: 'prop1', speedC: 0.05,
      costMat: 90,  buildYrs: 0.6, desc: 'The first drive worth aiming at another star.' },
    { id: 'magsail',    name: 'Magsail Cruiser',      techReq: 'prop2', speedC: 0.07,
      costMat: 150, buildYrs: 0.8, desc: 'Magnetic braking saves fuel for speed.' },
    { id: 'antimatter', name: 'Antimatter Catalyst',  techReq: 'prop3', speedC: 0.11,
      costMat: 320, buildYrs: 1.2, desc: 'A drop of antimatter, a torrent of thrust.' },
    { id: 'beamcore',   name: 'Beamed-Core Engine',   techReq: 'prop4', speedC: 0.18,
      costMat: 700, buildYrs: 2,   desc: 'Pure annihilation exhaust.' },
    { id: 'ramjet',     name: 'Relativistic Ramjet',  techReq: 'prop5', speedC: 0.32,
      costMat: 1500, buildYrs: 3,  desc: 'The interstellar medium is the fuel tank.' },
    // The two DOCTRINE drives (js/tech.js): whichever road you took at
    // Beamed-Core, one of these exists for you and the other never will.
    { id: 'overburn',   name: 'Overburn Torch',       techReq: 'prop_hot', speedC: 0.26,
      costMat: 900, buildYrs: 2.4, desc: 'A beamed core run past its own margins. Nobody pretends it is safe; it is simply faster than anything else the yards can fit.' },
    { id: 'steady',     name: 'Steady-State Torch',   techReq: 'prop_cold', speedC: 0.20,
      costMat: 480, buildYrs: 1.6, desc: 'Derated, redundant, cheap and utterly boring. It is still running in year ninety, which is the entire argument.' },
  ];

  // Module fx keys: capacity (colonists), comfort (hab modules: rating for
  // their residents; other modules: additive bonus), cargo, hullHp,
  // shipConsumption (multiplier on en-route life support), survey (probe),
  // eventGuard (additive mishap reduction for this ship), speedBoost
  // (additive cruise-speed bonus, summed & capped by BALANCE.ship
  // .speedBoostMax), repair (hull HP regained per year en route),
  // researchPerYr (science beamed home while the ship flies).
  // `shape` is the module's cell footprint (rows of 'X', rotatable);
  // `icon` is the glyph drawn on its block in the designer grid.
  SE.MODULES = [
    { id: 'probe_core', type: 'util',  name: 'Survey Core',        techReq: null,
      shape: ['X', 'X'], icon: '🛰️',
      costMat: 60,  buildYrs: 0.2, fx: { survey: 1 },
      desc: 'Uncrewed sensor suite. Surveys a system on arrival.' },
    { id: 'cargo_pod',  type: 'cargo', name: 'Cargo Pod',          techReq: null,
      shape: ['XX', 'XX'], icon: '📦',
      costMat: 70,  buildYrs: 0.3, fx: { cargo: 200 },
      desc: 'Holds 200 supplies.' },
    { id: 'micro_relay', type: 'util',  name: 'Micro Relay Node',   techReq: null,
      shape: ['X'], icon: '📶',
      costMat: 30,  buildYrs: 0.1, fx: { researchPerYr: 0.25 },
      desc: 'A tiny uplink node. A cheap way to squeeze science return into tight corners.' },
    { id: 'micro_plate', type: 'armor', name: 'Micro Plating',      techReq: null,
      shape: ['X'], icon: '🛡️',
      costMat: 30,  buildYrs: 0.1, fx: { hullHp: 12 },
      desc: 'A tiny armor patch for edges and cramped corners.' },
    { id: 'micro_pod',  type: 'hab',   name: 'Micro Pod',          techReq: 'hab1',
      shape: ['X'], icon: '🛏️',
      costMat: 60,  buildYrs: 0.2, fx: { capacity: 40, comfort: 10 },
      desc: 'A very compact habitation module for tight hull nooks.' },
    { id: 'corner_truss', type: 'util', name: 'Corner Truss',      techReq: 'struct_dc',
      shape: ['XX', 'X.'], icon: '🔧',
      costMat: 120, buildYrs: 0.3, fx: { hullHp: 20, eventGuard: 0.05 },
      desc: 'An L-shaped reinforcement for awkward hull corners.' },
    { id: 'command_hub', type: 'util',  name: 'Command Hub',       techReq: 'com2',
      shape: ['.X.', 'XXX', '.X.'], icon: '🧠',
      costMat: 240, buildYrs: 0.7, fx: { eventGuard: 0.08, researchPerYr: 1.0 },
      desc: 'A compact command spine with advanced sensors and beaming systems.' },
    { id: 'bulk_hold',  type: 'cargo', name: 'Bulk Freight Hold',  techReq: 'ind1',
      shape: ['XX', 'XX', 'XX'], icon: '🗄️',
      costMat: 160, buildYrs: 0.5, fx: { cargo: 550 },
      desc: 'Automated mass cargo handling. Holds 550 supplies.' },
    { id: 'comp_silo',  type: 'cargo', name: 'Compression Silo',   techReq: 'ind3',
      shape: ['XX', 'XX'], icon: '🧊',
      costMat: 300, buildYrs: 0.6, fx: { cargo: 700 },
      desc: 'Foundry-compressed freight. 700 supplies in a pod-sized frame.' },
    { id: 'berths',     type: 'hab',   name: 'Cold Berth Stacks',  techReq: null,
      shape: ['XX', 'XX'], icon: '🛏️',
      costMat: 120, buildYrs: 0.5, fx: { capacity: 150, comfort: 22 },
      desc: '150 colonists in spartan tiered bunks. Grim on long crossings.' },
    { id: 'rot_hab',    type: 'hab',   name: 'Rotational Habitat', techReq: 'hab1',
      shape: ['XX', 'XX', 'XX'], icon: '🌀',
      costMat: 200, buildYrs: 0.8, fx: { capacity: 250, comfort: 42 },
      desc: 'Spin gravity, parks, families. 250 colonists at real comfort.' },
    { id: 'arcology',   type: 'hab',   name: 'Arcology Section',   techReq: 'hab3',
      shape: ['XX', 'XX', 'XX'], icon: '🏙️',
      costMat: 480, buildYrs: 1.5, fx: { capacity: 700, comfort: 52 },
      desc: 'A vertical city in a can. 700 colonists.' },
    { id: 'gen_dome',   type: 'hab',   name: 'Generation Dome',    techReq: 'hab4',
      shape: ['XXX', 'XXX', 'XXX'], icon: '🌄',
      costMat: 950, buildYrs: 2.5, fx: { capacity: 1600, comfort: 65 },
      desc: 'Weather, horizons, a sky. 1,600 colonists barely notice the void.' },
    { id: 'world_hab',  type: 'hab',   name: 'Worldship District', techReq: 'hab5',
      shape: ['XXX', 'XXX', 'XXX', 'XXX'], icon: '🌍',
      costMat: 1900, buildYrs: 4, fx: { capacity: 4000, comfort: 80 },
      desc: 'Better than most places on Earth. 4,000 colonists.' },
    { id: 'medbay',     type: 'life',  name: 'Medical Bay',        techReq: 'bio1',
      shape: ['X', 'X'], icon: '🏥',
      costMat: 100, buildYrs: 0.4, fx: { comfort: 8 },
      desc: 'Surgery, gene screening, pediatrics. Comfort +8.' },
    { id: 'eco_loop',   type: 'life',  name: 'Closed-Loop Ecology', techReq: 'hab2',
      shape: ['XX', 'XX'], icon: '🌿',
      costMat: 150, buildYrs: 0.5, fx: { comfort: 10, shipConsumption: 0.75 },
      desc: 'Gardens that eat the air scrubbers. Comfort +10, life support −25%.' },
    { id: 'recycler',   type: 'life',  name: 'Matter Recycler',    techReq: 'bio2',
      shape: ['X', 'X'], icon: '♻️',
      costMat: 120, buildYrs: 0.4, fx: { shipConsumption: 0.85 },
      desc: 'Nothing is waste. Life support −15%.' },
    { id: 'whipple',    type: 'armor', name: 'Whipple Armor',      techReq: 'struct_shield',
      shape: ['X', 'X', 'X'], icon: '🛡️',
      costMat: 90,  buildYrs: 0.3, fx: { hullHp: 25 },
      desc: 'Layered debris strip along the frame. Hull +25.' },
    { id: 'aegis',      type: 'armor', name: 'Aegis Field Plating', techReq: 'struct_field',
      shape: ['XX', 'XX'], icon: '🔰',
      costMat: 260, buildYrs: 0.6, fx: { hullHp: 60, eventGuard: 0.15 },
      desc: 'Active deflection. Hull +60, mishaps −15% for this ship.' },
    { id: 'deflector',  type: 'armor', name: 'Deflection Matrix',  techReq: 'struct_emit',
      shape: ['XX'], icon: '💠',
      costMat: 300, buildYrs: 0.5, fx: { hullHp: 40, eventGuard: 0.2 },
      desc: 'Nanofactory-era field emitter, two cells wide. Hull +40, mishaps −20%.' },
    { id: 'sail_foil',  type: 'aux',   name: 'Photon Foil Sail',   techReq: null,
      shape: ['X', 'X', 'X', 'X'], icon: '⛵',
      costMat: 50,  buildYrs: 0.2, fx: { speedBoost: 0.05 },
      desc: 'A long furled lightsail rib. Cheap +5% cruise speed — if the frame has a spine free.' },
    { id: 'booster',    type: 'aux',   name: 'Torch Booster',      techReq: 'prop1',
      shape: ['X.', 'XX'], icon: '🔥',
      costMat: 130, buildYrs: 0.4, fx: { speedBoost: 0.10 },
      desc: 'Auxiliary fusion stage in an awkward corner mount. +10% cruise speed.' },
    { id: 'astro_nav',  type: 'util',  name: 'Astrogation Suite',  techReq: 'com1',
      shape: ['X', 'X'], icon: '🧭',
      costMat: 110, buildYrs: 0.3, fx: { eventGuard: 0.08, speedBoost: 0.03 },
      desc: 'Course optimization and hazard plotting. +3% speed, mishaps −8%.' },
    { id: 'eng_bay',    type: 'util',  name: 'Engineering Bay',    techReq: 'struct_dc',
      shape: ['XX', 'XX'], icon: '🔧',
      costMat: 140, buildYrs: 0.5, fx: { repair: 2, eventGuard: 0.08 },
      desc: 'Machine shops and damage-control crews. Repairs 2 hull/yr, mishaps −8%.' },
    { id: 'relay_arr',  type: 'util',  name: 'Deep Relay Array',   techReq: 'sig2',
      shape: ['XXX'], icon: '📡',
      costMat: 150, buildYrs: 0.4, fx: { researchPerYr: 1.2 },
      desc: 'A laser mast beaming voyage science home: +1.2 research/yr while underway.' },

    // ---- parts behind a DOCTRINE or a DISCOVERY (js/tech.js) ----
    // These exist only for a Director who committed to one road, or who
    // found something. They are the reason a fork is a build and not a
    // number: the loser's part is never available at all.
    { id: 'crate_rack', type: 'cargo', name: 'Crate Rack',         techReq: 'ind_logi',
      shape: ['X', 'X'], icon: '📦',
      costMat: 70,  buildYrs: 0.25, fx: { cargo: 230 },
      desc: 'Standard containers on an open rack. 230 supplies in the two-cell slivers a pod will never fit.' },
    { id: 'mono_hold',  type: 'cargo', name: 'Monopole Hold',      techReq: 'ind_ns',
      shape: ['XX', 'XX'], icon: '⚗️',
      costMat: 420, buildYrs: 0.8, fx: { cargo: 1000 },
      desc: 'Synthesised-matter containment. 1,000 supplies in a pod-sized frame.' },
    { id: 'warren',     type: 'hab',   name: 'Warren Block',       techReq: 'hab_dense',
      shape: ['XX', 'XX', 'XX'], icon: '🏚️',
      costMat: 520, buildYrs: 1.4, fx: { capacity: 1100, comfort: 30 },
      desc: 'DENSITY CODES. 1,100 souls in six cells, at a standard of living nobody would choose and everybody accepted. They will land. They will remember.' },
    { id: 'sanctuary',  type: 'hab',   name: 'Sanctuary Deck',     techReq: 'hab_sanct',
      shape: ['XX', 'XX', 'XX'], icon: '🌳',
      costMat: 620, buildYrs: 1.8, fx: { capacity: 420, comfort: 72 },
      desc: 'SANCTUARY DECKS. 420 souls at a comfort the Worldship era barely improves on. Fewer arrive — and a crew this whole arrives with children.' },
    { id: 'artisan_deck', type: 'hab', name: 'Artisan Deck',       techReq: 'struct_bespoke',
      shape: ['XX', 'XX'], icon: '🛋️',
      costMat: 400, buildYrs: 1.2, fx: { capacity: 300, comfort: 66 },
      desc: 'Drawn for this hull and no other. 300 colonists in four cells, at a comfort that has no business fitting there.' },
    { id: 'cryo_vault', type: 'hab',   name: 'Cryo Vault',         techReq: 'bio_cryo',
      shape: ['XX', 'XX'], icon: '❄️',
      costMat: 560, buildYrs: 1.5, fx: { capacity: 900, comfort: 28 },
      desc: '900 sleepers in four cells. They do not age, they do not riot, and they do not have children on the way.' },
    { id: 'flux_damper', type: 'util', name: 'Flux Damper',        techReq: 'prop_cold',
      shape: ['X', 'X'], icon: '🧯',
      costMat: 190, buildYrs: 0.5, fx: { repair: 4, eventGuard: 0.10 },
      desc: 'Cold-running gear that catches a transient before it becomes an incident. 4 hull/yr repaired, mishaps −10%.' },
    { id: 'precursor_plate', type: 'armor', name: 'Precursor Plate', techReq: 'x_alloy',
      shape: ['X'], icon: '⬛',
      costMat: 340, buildYrs: 0.4, fx: { hullHp: 90, eventGuard: 0.12 },
      desc: 'One cell. Ninety points of hull. Nothing humanity knows how to make behaves like this, which is the whole reason it is interesting.' },
  ];

  // ---------------------------------------------------------------
  // SOL SYSTEM SITES (Phase 4). Flavour ONLY — every cost, work value and
  // effect lives in SE.BALANCE.sol.sites, keyed by these ids, one entry per
  // stage in the same order. `stages` here are just the NAMES the milestones
  // announce; `orbit` (0..1) and `ang` place the site on the zoomed-in Sol
  // inset drawn by render.js, and `lean` is the one-line pitch shown in the
  // picker. Adding a site means adding it in BOTH places and nowhere else.
  // ---------------------------------------------------------------
  SE.SOL_SITES = [
    { id: 'leo', name: 'Earth Orbit', icon: '🛰️', color: '#7fd0ff',
      orbit: 0.10, ang: -0.6, lean: 'Research · shipyards',
      blurb: 'The first rung of the ladder',
      desc: 'Stations, laboratories and drydocks a few hundred kilometres up. Everything humanity sends anywhere is assembled here first, and the science comes home the same day it is done.',
      stages: ['Orbital Laboratories', 'Zero-G Foundry', 'Skyhook Terminal', 'Geostationary Arcologies'] },
    { id: 'luna', name: 'Luna', icon: '🌙', color: '#d8dbe6',
      orbit: 0.20, ang: 2.2, lean: 'Construction speed',
      blurb: 'The workshop of the program',
      desc: 'Regolith into metal, metal into hulls, and a gravity well shallow enough to throw them out of. Luna does not make the program rich — it makes everything the program builds go up faster, everywhere in the system.',
      stages: ['Shackleton Base', 'Regolith Foundries', 'Mass Driver Complex', 'Lunar Industrial Belt'] },
    { id: 'mars', name: 'Mars', icon: '🔴', color: '#e08a5a',
      orbit: 0.32, ang: 0.7, lean: 'Supplies · people',
      blurb: 'The second home',
      desc: 'Domes in the Hellas basin, then aquifers, then a sky. Mars is where the program stops being an expedition and starts being a civilisation — it grows food, and it grows people.',
      stages: ['Hellas Landing', 'Domed Agriculture', 'Valles Aquifers', 'Areoforming Program'] },
    { id: 'belt', name: 'The Belt', icon: '⛏️', color: '#b9a37e',
      orbit: 0.44, ang: 3.6, lean: 'Materials',
      blurb: 'Where the metal is',
      desc: 'Ceres, Vesta and ten thousand nameless rocks, each one a mine that never has to be lifted out of a gravity well. The Belt is the single largest source of materials humanity will ever have inside Sol.',
      stages: ['Prospector Flotilla', 'Ceres Refinery', 'Vesta Foundries', 'The Belt Combine'] },
    { id: 'venus', name: 'Venus', icon: '☁️', color: '#e8d9a0',
      orbit: 0.26, ang: 4.7, lean: 'People · research',
      blurb: 'Cities in the clouds',
      desc: 'Fifty kilometres up, the pressure is Earth\'s and the air outside is a lifting gas. Nobody will ever walk on Venus, and millions will live above it.',
      stages: ['Aerostat Colonies', 'Cloud Cities', 'Venusian Commonwealth'] },
    { id: 'mercury', name: 'Mercury', icon: '🌑', color: '#a89a86',
      orbit: 0.06, ang: 1.4, lean: 'Energy multiplier',
      blurb: 'Sunlight and heavy metal',
      desc: 'The closest rock to the furnace, and the feedstock for everything that will ever be built around it. Mercury\'s solar fields do not add to the program\'s output — they multiply it.',
      stages: ['Caloris Solar Fields', 'Polar Mass Drivers', 'Sunside Foundries'] },
    { id: 'jovian', name: 'Jovian System', icon: '🪐', color: '#d9b98a',
      orbit: 0.58, ang: 5.4, lean: 'Supplies · research',
      blurb: 'Water, hydrogen, and pressure',
      desc: 'Callisto for a foothold, Europa for an ocean, and Jupiter itself for the fuel that gets anyone out to Saturn. The radiation is a permanent argument against being here.',
      stages: ['Callisto Station', 'Europan Sea Farms', 'Helium-3 Scoops'] },
    { id: 'saturn', name: 'Saturnian Reach', icon: '💍', color: '#e5d3a8',
      orbit: 0.72, ang: 2.9, lean: 'Materials · supplies',
      blurb: 'Hydrocarbons and clean ice',
      desc: 'Titan has lakes of fuel and a sky you can walk under; the rings are the cleanest water in the system. Everything out here is cheap except the journey.',
      stages: ['Titan Cryoworks', 'Ring Ice Harvest', 'Enceladus Reach'] },
    { id: 'kuiper', name: 'Kuiper Frontier', icon: '❄️', color: '#9fd8e8',
      orbit: 0.88, ang: 0.2, lean: 'Research · survey horizon',
      blurb: 'Eyes at the edge of the dark',
      desc: 'Instruments parked beyond the last planet, with no sun to squint through and a baseline the width of the solar system. The chart of the nearby stars is redrawn from out here.',
      stages: ['Kuiper Listening Post', 'Deep Field Array', 'Oort Watchtowers'] },
    { id: 'dyson', name: 'Dyson Swarm', icon: '☀️', color: '#ffd479',
      orbit: 0.02, ang: 3.1, lean: 'Energy multiplier (late)',
      blurb: 'Take the star itself',
      desc: 'Collectors by the million, poured out of Mercury and flown into orbits nobody has to maintain. There is no larger lever inside this solar system, and there never will be.',
      stages: ['Swarm Seed Foundry', 'First Swarm Shell', 'The Dyson Swarm'] },
  ];
  SE.siteById = {};
  for (const s of SE.SOL_SITES) SE.siteById[s.id] = s;

  // ---------------------------------------------------------------
  // DEEP SPACE STATIONS (Phase 5). Flavour ONLY — every cost, work value
  // and effect lives in SE.BALANCE.works.types, keyed by these ids, one
  // entry per stage in the same order. `stages` here are the NAMES the
  // milestones announce, `glyph` is what render.js draws on the star map,
  // and `lean` is the one-line pitch in the picker. Adding a station means
  // adding it in BOTH places and nowhere else.
  //
  // These stand at STARS, never at Sol — Sol has its own development track
  // (SE.SOL_SITES) and the two must not compete for the same ground.
  // ---------------------------------------------------------------
  SE.STATIONS = [
    { id: 'watchpost', name: 'Watchtower', icon: '🔭', glyph: '◇', color: '#9fd8e8',
      lean: 'Survey horizon',
      blurb: 'Eyes where nobody has been',
      desc: 'Interferometer masts and a deep-field mirror parked at the edge of another star\'s gravity well. Everything within its reach joins the chart — including systems Sol will never resolve, at any magnification, from where it sits.' ,
      stages: ['Listening Mast', 'Deep Field Mirror', 'Far Horizon Array'] },
    { id: 'depot', name: 'Waystation', icon: '🏬', glyph: '▣', color: '#d5b98a',
      lean: 'Cargo actually landed',
      blurb: 'Break bulk at the frontier',
      desc: 'Tank farms, transfer cradles and a yard of lighters. One heavy hauler drops its whole load here and small craft take it the rest of the way, so far more of every consignment reaches ground that would otherwise sit in a hot hold waiting for a window.',
      stages: ['Transfer Cradles', 'Bonded Warehouses', 'The Great Waystation'] },
    { id: 'patrol', name: 'Patrol Station', icon: '🛡️', glyph: '✚', color: '#8fb8ff',
      lean: 'Safer crossings nearby',
      blurb: 'Somebody is watching the lane',
      desc: 'Cutters, beacons and a wrecking crew on permanent standby. Nothing out here is hostile — it is debris, drive failures and bad luck — but a crossing with someone listening on the emergency band goes wrong far less often.',
      stages: ['Rescue Cutters', 'Lane Beacons', 'Standing Patrol'] },
    { id: 'driver', name: 'Mass Driver Array', icon: '⛰️', glyph: '⌁', color: '#ffc878',
      lean: 'Speed for passing ships',
      blurb: 'Throw them on their way',
      desc: 'Kilometres of linear accelerator anchored to a dead moon, flinging reaction mass and sail-pellets down the lane. A ship that passes within reach is boosted without spending a gram of its own fuel — the single largest thing that can be done to a voyage after it has left.',
      stages: ['Pellet Launcher', 'Beam Track', 'The Great Driver'] },
    { id: 'array', name: 'Communication Array', icon: '📡', glyph: '≋', color: '#7fd0ff',
      lean: 'Logistics reach · research',
      blurb: 'Shorten the distance',
      desc: 'A relay throat with the bandwidth of a civilisation. Orders, designs and telemetry stop taking decades to cross, which is the difference between a work site nobody can supervise and one that is simply far away — every project further out gets closer.',
      stages: ['Relay Throat', 'Bandwidth Cathedral', 'The Long Conversation'] },
    { id: 'lab', name: 'Research Station', icon: '🔬', glyph: '✳', color: '#b8a6ff',
      lean: 'Research home to Earth',
      blurb: 'Science nobody could do at home',
      desc: 'Instruments that need a different star to point at, vacuum nobody has breathed in, and gravity wells to drop things down. The findings are beamed back to Earth and enter the archive whether or not anyone ever goes there again.',
      stages: ['Field Laboratory', 'Stellar Observatory', 'Institute of the Deep'] },
    { id: 'yard', name: 'Frontier Shipyard', icon: '🔨', glyph: '⌸', color: '#e0e6f2',
      lean: 'Ship construction · slipways',
      blurb: 'Build hulls out here',
      desc: 'Slipways, foundries and a workforce that never has to lift anything out of Earth\'s gravity again. Subassemblies come home faster than Earth can make them, and the programme gains berths it could not otherwise afford.',
      stages: ['Fitting Berths', 'Deep Slipways', 'The Frontier Yards'] },
    { id: 'ring', name: 'Orbital Ring', icon: '🛞', glyph: '◎', color: '#ffd479',
      lean: 'Construction · millions of people',
      blurb: 'A world you build instead of find',
      desc: 'A rigid band held above a world by nothing but its own speed, carrying cities, farms and the heavy industry to build the next one. There is no larger structure humanity knows how to make, and every one of them makes the next one faster.',
      stages: ['Tether Anchor', 'The Ring Closes', 'Ringworld Cities'] },
  ];
  SE.stationById = {};
  for (const s of SE.STATIONS) SE.stationById[s.id] = s;

  // ---------------------------------------------------------------
  // FIELD DATA — the three kinds of evidence (js/tech.js). Flavour only;
  // every rate lives in SE.BALANCE.knowledge. `axis` names the half of the
  // game that produces it, and the Archive's gauges read in that order.
  // ---------------------------------------------------------------
  SE.FIELDS = [
    { id: 'survey', name: 'Survey Data', icon: '🧭', color: '#7fd0ff',
      axis: 'Charts, spectra and assays',
      blurb: 'Probes that landed, systems on the chart, watchtowers staring',
      desc: 'Every system a probe actually reached keeps paying: the deep field, the assay, the spectra nobody could take from Sol. Telescopes contribute a trickle for everything merely charted — but the number that matters is how many worlds you have BEEN to.' },
    { id: 'voyage', name: 'Voyage Data', icon: '🧪', color: '#ffb35c',
      axis: 'Ship-years in the dark',
      blurb: 'What only a crossing can teach — and the longer, the more',
      desc: 'Drives that ran for ninety years without a dock. Hulls that took what the interstellar medium does to a hull. There is no laboratory on Earth that reproduces a century at 8% of light, so the only way to learn it is to fly it.' },
    { id: 'settle', name: 'Settlement Data', icon: '🌱', color: '#7fe0a0',
      axis: 'Colony-years lived',
      blurb: 'What a world teaches the people who have to live on it',
      desc: 'Soil that is not soil, a year that is not a year, a disease nobody has a name for. A marginal world is a harsher teacher than a good one and pays more for it — and Sol\'s own settlements, being places people live, quietly teach a little of the same lesson.' },
  ];
  SE.fieldById = {};
  for (const f of SE.FIELDS) SE.fieldById[f.id] = f;

  // ---------------------------------------------------------------
  // DOCTRINES — the permanent forks. Two techs sharing a `doctrine` group
  // are MUTUALLY EXCLUSIVE: commissioning one forecloses the other for the
  // rest of the run (js/tech.js SE.doctrineChosen). Both roads are good and
  // neither is superseded by a later spine tier — that is the whole point,
  // and the harness `tech` report's doctrine table exists to prove it.
  // ---------------------------------------------------------------
  SE.DOCTRINES = [
    { id: 'runs',     name: 'The Crossing', icon: '🔥',
      question: 'Do ships run hot, or run for ever?' },
    { id: 'yards',    name: 'The Yards', icon: '🏗️',
      question: 'Many ships built fast, or few ships built well?' },
    { id: 'decks',    name: 'The Decks', icon: '🏙️',
      question: 'How many souls per hull — or how whole they arrive?' },
    { id: 'lifeways', name: 'The Living World', icon: '🌾',
      question: 'Make the world feed us, or make us fit the world?' },
    { id: 'output',   name: 'The Programme', icon: '⚙️',
      question: 'More berths, or less waste?' },
    { id: 'antenna',  name: 'The Great Antenna', icon: '📡',
      question: 'See further than you will ever go — or hear sooner?' },
  ];
  SE.doctrineById = {};
  for (const d of SE.DOCTRINES) SE.doctrineById[d.id] = d;

  // ---------------------------------------------------------------
  // TECH TREE — a prerequisite DAG (req lists other tech ids, including
  // cross-branch). Techs mostly UNLOCK ship parts and shipyard levels
  // (parts reference techs via techReq); fx keys are passive effects:
  //   max-aggregated: research, colonyResearch, production, growth,
  //                   buildSpeed, habTolerance, warning, yardMax, telescope,
  //                   signal, shipSpeed, hullIntegrity, colonyBuild,
  //                   dataSurvey, dataVoyage, dataSettle, stockpile
  //   min-aggregated: consumption
  //   summed:         slipway, autoExpand, comfort
  //
  // Per-tech fields beyond the obvious:
  //   spine     true for the five-tier backbone of a branch; false for the
  //             side techs that hang off it (cheaper, narrower, optional)
  //   data      FIELD DATA owed at COMMISSION — the Sol/Works pattern moved
  //             into the Archive: pay the evidence up front, pay the theory
  //             over the years that follow. Absent below tier 3 by design,
  //             so the opening of the game is the opening it always was.
  //   doctrine  group id: committing to this tech forecloses its siblings
  //   hidden    not in the tree at all until a DISCOVERY turns it up
  //             (js/discoveries.js). These are the only techs whose numbers
  //             beat the tier-5 spine, and the only way to get them is to
  //             have been somewhere.
  // ---------------------------------------------------------------
  SE.TECHS = [
    // ============ PROPULSION — how fast a hull crosses the dark ============
    { id: 'prop1', branch: 'Propulsion', tier: 1, spine: true, name: 'Fusion Torch Drives', cost: 120, req: [],
      fx: {}, desc: 'Sustained fusion burns hot enough to matter between stars.' },
    { id: 'prop_aero', branch: 'Propulsion', tier: 1, name: 'Aerobraking Doctrine', cost: 70, req: ['prop1'],
      fx: { shipSpeed: 1.04 }, desc: 'Shed velocity on the target\'s own atmosphere instead of on the drive. Nothing has to hoard fuel to stop any more, and everything it saves goes into the cruise.' },
    { id: 'prop2', branch: 'Propulsion', tier: 2, spine: true, name: 'Magnetoplasma Sails', cost: 420, req: ['prop1'],
      fx: {}, desc: 'Brake on the target star\'s wind — spend the savings on cruise speed.' },
    { id: 'prop_trim', branch: 'Propulsion', tier: 2, name: 'Continuous Trim Burns', cost: 320, req: ['prop2'],
      fx: { shipSpeed: 1.06, dataVoyage: 1.30 }, desc: 'Stop coasting. A drive that never quite shuts down holds a course no ballistic crossing can — and a drive that never shuts down is a drive that is always reporting.' },
    { id: 'prop3', branch: 'Propulsion', tier: 3, spine: true, name: 'Antimatter Catalysis', cost: 1500, req: ['prop2', 'ind2'],
      data: { voyage: 30 },
      fx: {}, desc: 'Industrial antimatter production. Requires heavy orbital industry — and drive telemetry nobody on Earth can fake.' },
    { id: 'prop_sling', branch: 'Propulsion', tier: 3, name: 'Slingshot Cartography', cost: 900, req: ['prop2', 'com_interf'],
      data: { survey: 20 },
      fx: { shipSpeed: 1.05 }, desc: 'A crossing planned around every mass on the way. Costs nothing but charts, and the charts are the hard part.' },
    { id: 'prop4', branch: 'Propulsion', tier: 4, spine: true, name: 'Beamed-Core Engines', cost: 5200, req: ['prop3'],
      data: { voyage: 110 },
      fx: {}, desc: 'Annihilation products channeled straight out the nozzle.' },
    { id: 'prop_hot', branch: 'Propulsion', tier: 4, doctrine: 'runs', name: 'Overburn Protocols', cost: 3800, req: ['prop4'],
      data: { voyage: 80 },
      fx: { shipSpeed: 1.18 },
      desc: 'Run the core past every margin its designers wrote down and accept what that does to a drive. The Overburn Torch is the fastest thing the programme will ever fly short of a ramjet, and nothing about it is safe.' },
    { id: 'prop_cold', branch: 'Propulsion', tier: 4, doctrine: 'runs', name: 'Cold-Running Cores', cost: 3800, req: ['prop4'],
      data: { voyage: 80 },
      fx: { shipSpeed: 1.06, warning: 0.24 },
      desc: 'Derate everything. A drive that never runs hot is a drive that is still running in year ninety — cheaper than a beamed core, and it never stops.' },
    { id: 'prop5', branch: 'Propulsion', tier: 5, spine: true, name: 'Relativistic Ramjets', cost: 18000, req: ['prop4', 'struct4'],
      data: { voyage: 260 },
      fx: {}, desc: 'Scoop the void itself. Needs nanofactory-grade construction and a century of crossings to prove the intake.' },

    // ============ STRUCTURES — hulls, yards, slipways, build speed ============
    { id: 'struct1', branch: 'Structures', tier: 1, spine: true, name: 'Orbital Assembly Yards', cost: 110, req: [],
      fx: { yardMax: 3, buildSpeed: 1.2 }, desc: 'Proper zero-g slipways: a keel can be laid without fighting a gravity well for every tonne of it.' },
    { id: 'struct_prefab', branch: 'Structures', tier: 1, name: 'Prefabricated Foundations', cost: 65, req: ['struct1'],
      fx: { colonyBuild: 1.10 }, desc: 'Standard footings, standard spans, shipped flat. The one Structures tech that helps out there rather than here.' },
    // ---- the SURVIVABILITY road ----
    // Armour and damage control used to be riders bolted onto the three
    // shipyard-level techs, which is why Structures read as "hulls and yards"
    // and a card announcing a shipyard level also handed you three unrelated
    // parts. They are their own line now: shield the hull, then crew it, then
    // stop hitting it at all.
    { id: 'struct_shield', branch: 'Structures', tier: 1, name: 'Debris Shielding', cost: 75, req: ['struct1'],
      fx: { warning: 0.05 }, desc: 'At a fraction of light speed a paint fleck is an artillery shell. The answer is not a thicker wall — it is a sacrificial one, standing off the hull.' },
    { id: 'struct_dc', branch: 'Structures', tier: 1, name: 'Damage Control Doctrine', cost: 90, req: ['struct_shield'],
      fx: { warning: 0.12 }, desc: 'Nobody is coming. Whatever breaks in year forty is fixed by the people who are already aboard, with what is already aboard.' },
    { id: 'struct2', branch: 'Structures', tier: 2, spine: true, name: 'Modular Megastructures', cost: 400, req: ['struct1'],
      fx: { yardMax: 4, buildSpeed: 1.5 }, desc: 'Truss-and-node construction at any scale: the same joint holds a gantry or a city.' },
    { id: 'struct_shell', branch: 'Structures', tier: 2, name: 'Monocoque Shells', cost: 300, req: ['struct2'],
      fx: { hullIntegrity: 1.20 }, desc: 'One continuous load path instead of forty bolted ones — and no seam for the void to work at.' },
    { id: 'struct3', branch: 'Structures', tier: 3, spine: true, name: 'Orbital Drydocks', cost: 1450, req: ['struct2'],
      data: { voyage: 25 },
      fx: { yardMax: 5, buildSpeed: 2, slipway: 1 }, desc: 'Enclosed docks big enough to hold a city-scale hull still while it is worked on.' },
    { id: 'struct_slip', branch: 'Structures', tier: 3, name: 'Parallel Slipways', cost: 1100, req: ['struct3'],
      data: { voyage: 15 },
      fx: { slipway: 1 }, desc: 'Two keels down at once in the space one used to need.' },
    { id: 'struct_field', branch: 'Structures', tier: 3, name: 'Active Deflection', cost: 950, req: ['struct3', 'struct_dc'],
      data: { voyage: 15 },
      fx: { warning: 0.22 }, desc: 'Stop absorbing the impact and start refusing it. A charged screen standing a hundred metres off the bow, sweeping the path clear.' },
    { id: 'struct4', branch: 'Structures', tier: 4, spine: true, name: 'Nanofactory Yards', cost: 5000, req: ['struct3', 'ind3'],
      data: { voyage: 100 },
      fx: { yardMax: 6, buildSpeed: 3, slipway: 1 }, desc: 'Hulls that assemble themselves out of feedstock and a drawing.' },
    { id: 'struct_emit', branch: 'Structures', tier: 4, name: 'Field Emitters', cost: 3400, req: ['struct4', 'struct_field'],
      data: { voyage: 60 },
      fx: { warning: 0.32 }, desc: 'The screen no longer needs the mast. Nanofactory-era emitters do the same work from a fraction of the frame — and the space they give back is the real prize.' },
    { id: 'struct_std', branch: 'Structures', tier: 4, doctrine: 'yards', name: 'Standard Pattern Fleets', cost: 4200, req: ['struct4'],
      data: { voyage: 70 },
      fx: { buildSpeed: 3.6, slipway: 1 },
      desc: 'One drawing, ten thousand times. The fleet is identical, replaceable, and out of the yard before the argument about it finishes.' },
    { id: 'struct_bespoke', branch: 'Structures', tier: 4, doctrine: 'yards', name: 'Bespoke Hull Craft', cost: 4200, req: ['struct4'],
      data: { voyage: 70 },
      fx: { hullIntegrity: 1.55, comfort: 5 },
      desc: 'Every hull drawn for its own crossing, by people who will be dead before it lands.' },
    { id: 'struct5', branch: 'Structures', tier: 5, spine: true, name: 'Colonial Shipyards', cost: 15000, req: ['struct4'],
      data: { settle: 260 },
      fx: { buildSpeed: 4, autoExpand: 1 }, desc: 'A colony that can build what carried it there stops being a destination and becomes a departure point.' },
    { id: 'struct_screen', branch: 'Structures', tier: 5, name: 'Standing Screens', cost: 12500, req: ['struct_emit', 'struct5'],
      data: { voyage: 200 },
      fx: { warning: 0.45 },
      desc: 'The screen stops being something you raise. It is simply on, from the day the keel is laid to the day the hull is broken up at the other end, and the crew forgets it is there.' },
    { id: 'struct_self', branch: 'Structures', tier: 5, name: 'Self-Assembling Frames', cost: 12000, req: ['struct5'],
      data: { voyage: 170 },
      fx: { buildSpeed: 5, colonyBuild: 1.35 }, desc: 'A frame that unfolds itself out of a shipping canister — the first structure tech that builds cities as readily as hulls.' },

    // ============ HABITATION — who survives the crossing, and how whole ============
    { id: 'hab1', branch: 'Habitation', tier: 1, spine: true, name: 'Rotational Habitats', cost: 100, req: [],
      fx: {}, desc: 'Spin gravity keeps bones, babies and morale intact.' },
    { id: 'hab_ward', branch: 'Habitation', tier: 1, name: 'Hydroponic Wardrooms', cost: 70, req: ['hab1'],
      fx: { comfort: 3 }, desc: 'Green things where people eat. Absurdly cheap, and every crossing since has kept them.' },
    { id: 'hab2', branch: 'Habitation', tier: 2, spine: true, name: 'Closed-Loop Ecology', cost: 380, req: ['hab1', 'bio1'],
      fx: {}, desc: 'A ship that grows its own air and food. Builds on hydroponics.' },
    { id: 'hab_school', branch: 'Habitation', tier: 2, name: 'Shipboard Schooling', cost: 300, req: ['hab1'],
      fx: { comfort: 4 }, desc: 'The third generation aboard has never seen a horizon and has to be taught what one is for — and taught the work waiting at the other end.' },
    { id: 'hab3', branch: 'Habitation', tier: 3, spine: true, name: 'Arcology Hulls', cost: 1400, req: ['hab2'],
      data: { voyage: 22 },
      fx: {}, desc: 'Habitation at urban density without urban despair.' },
    { id: 'hab_dense', branch: 'Habitation', tier: 3, doctrine: 'decks', name: 'Density Codes', cost: 1200, req: ['hab3'],
      data: { voyage: 30 },
      fx: {},
      desc: 'Rewrite what a person needs downward until the arithmetic works. You will land more people than anyone else, and they will remember the crossing.' },
    { id: 'hab_sanct', branch: 'Habitation', tier: 3, doctrine: 'decks', name: 'Sanctuary Decks', cost: 1200, req: ['hab3'],
      data: { voyage: 30 },
      fx: { comfort: 5 },
      desc: 'Rewrite it upward instead. Fewer arrive, and they arrive whole — and a whole crew has children on the way.' },
    { id: 'hab4', branch: 'Habitation', tier: 4, spine: true, name: 'Generation Domes', cost: 4800, req: ['hab3', 'struct3'],
      data: { voyage: 95 },
      fx: {}, desc: 'Landscapes under glass. Needs drydock-scale construction.' },
    { id: 'hab_grav', branch: 'Habitation', tier: 4, name: 'Variable-Gravity Decks', cost: 3600, req: ['hab4'],
      data: { settle: 60 },
      fx: { comfort: 6, habTolerance: 0.06 }, desc: 'Raise the children at the gravity of the world they are going to, not the one they left.' },
    { id: 'hab5', branch: 'Habitation', tier: 5, spine: true, name: 'Worldship Design', cost: 16000, req: ['hab4', 'struct4'],
      data: { settle: 280 },
      fx: {}, desc: 'The voyage stops being a sacrifice.' },
    { id: 'hab_mem', branch: 'Habitation', tier: 5, name: 'The Long Memory', cost: 13000, req: ['hab5', 'com4'],
      data: { voyage: 200 },
      fx: { comfort: 8, colonyResearch: 5, dataVoyage: 1.50 },
      desc: 'An archive, a liturgy and a school that survive twelve generations without anyone alive remembering why — and colonies that land still knowing what they were sent to do.' },

    // ============ BIOTECH — food, tolerance, and the road off Earth's leash ============
    { id: 'bio1', branch: 'Biotech', tier: 1, spine: true, name: 'Hydroponic Mastery', cost: 100, req: [],
      fx: { growth: 1.2, consumption: 0.9 }, desc: 'Soil is optional. Water, light and a nutrient loop are not.' },
    { id: 'bio_soil', branch: 'Biotech', tier: 1, name: 'Regolith Pedology', cost: 80, req: ['bio1'],
      fx: { dataSettle: 1.25 }, desc: 'A discipline for reading dirt that was never alive — the first tech that makes the frontier teach faster.' },
    { id: 'bio2', branch: 'Biotech', tier: 2, spine: true, name: 'Cryogenic Seedbanks', cost: 370, req: ['bio1'],
      fx: { growth: 1.45, consumption: 0.8, habTolerance: 0.04 }, desc: 'Every crop humanity has ever domesticated, kept at absolute zero against the day a world needs it.' },
    { id: 'bio_med', branch: 'Biotech', tier: 2, name: 'Frontier Medicine', cost: 330, req: ['bio1', 'hab1'],
      fx: { comfort: 3, colonyBuild: 1.06 }, desc: 'Field surgery, gene screening and a pharmacy that fits in a crate. Healthy hands are hands.' },
    { id: 'bio3', branch: 'Biotech', tier: 3, spine: true, name: 'Gene-Tailored Crops', cost: 1350, req: ['bio2'],
      data: { settle: 30 },
      fx: { growth: 1.9, consumption: 0.65, habTolerance: 0.10 }, desc: 'Stop shipping Earth\'s crops and start drawing the crop the world in front of you would have evolved.' },
    { id: 'bio_yield', branch: 'Biotech', tier: 3, doctrine: 'lifeways', name: 'Saturation Agronomy', cost: 2400, req: ['bio3'],
      data: { settle: 55 },
      fx: { growth: 2.9, dataSettle: 1.40 },
      desc: 'Make the world feed us. Every hectare driven to its theoretical ceiling and held there, by farms so heavily instrumented that they are themselves the experiment.' },
    { id: 'bio_tol', branch: 'Biotech', tier: 3, doctrine: 'lifeways', name: 'Xenoadaptive Medicine', cost: 2400, req: ['bio3'],
      data: { settle: 55 },
      fx: { habTolerance: 0.24, comfort: 6, colonyBuild: 1.18 },
      desc: 'Make us fit the world. Stop fighting the biosphere and edit the colonists instead. The food problem is unchanged; the people are not.' },
    { id: 'bio4', branch: 'Biotech', tier: 4, spine: true, name: 'Terraforming Microbes', cost: 4700, req: ['bio3', 'ind3'],
      data: { settle: 120 },
      fx: { growth: 2.5, consumption: 0.5, habTolerance: 0.18 }, desc: 'Seed the atmosphere and wait a century. Needs industrial-scale seeding to reach a whole sky.' },
    { id: 'bio_cryo', branch: 'Biotech', tier: 4, name: 'Deep Cryonics', cost: 4000, req: ['bio4', 'hab2'],
      data: { voyage: 90 },
      fx: {}, desc: 'A crossing you sleep through, at a cost in years of life nobody discusses in the brochure.' },
    { id: 'bio5', branch: 'Biotech', tier: 5, spine: true, name: 'Panspecies Adaptation', cost: 16500, req: ['bio4'],
      data: { settle: 340 },
      fx: { growth: 3.2, consumption: 0.35, habTolerance: 0.3 }, desc: 'Humanity stops being one species with one tolerance and becomes a genus that fits wherever it lands.' },
    { id: 'bio_world', branch: 'Biotech', tier: 5, name: 'Living Worlds', cost: 14000, req: ['bio5'],
      data: { settle: 300 },
      fx: { colonyBuild: 1.30, dataSettle: 1.60 }, desc: 'A biosphere that builds for you: engineered forests that lay down structure, reefs that make cement.' },

    // ============ INDUSTRY — what the programme can afford ============
    { id: 'ind1', branch: 'Industry', tier: 1, spine: true, name: 'Asteroid Mining', cost: 105, req: [],
      fx: { production: 1.3 }, desc: 'The metal was never down a gravity well. It was always up here, waiting to be caught.' },
    { id: 'ind_logi', branch: 'Industry', tier: 1, name: 'Standard Containerisation', cost: 85, req: ['ind1'],
      fx: {}, desc: 'A box everything fits in, and a frame everything bolts to — for the corners a pod will never fit.' },
    { id: 'ind2', branch: 'Industry', tier: 2, spine: true, name: 'Lunar Mass Drivers', cost: 390, req: ['ind1'],
      fx: { production: 1.7 }, desc: 'A rail down the side of a crater and a shallow enough well to throw the cargo out of.' },
    { id: 'ind_auto', branch: 'Industry', tier: 2, name: 'Autonomous Prospectors', cost: 340, req: ['ind1'],
      fx: { dataSurvey: 1.25 }, desc: 'Machines that land, dig, assay and transmit without waiting to be told — so every probe you have already flown is worth more.' },
    { id: 'ind3', branch: 'Industry', tier: 3, spine: true, name: 'Automated Foundries', cost: 1400, req: ['ind2'],
      data: { settle: 25 },
      fx: { production: 2.4 }, desc: 'A foundry with nobody in it, running the shift nobody wants, for as long as there is feedstock.' },
    { id: 'ind_speed', branch: 'Industry', tier: 3, doctrine: 'output', name: 'Just-In-Time Yards', cost: 2200, req: ['ind3'],
      data: { settle: 45 },
      fx: { slipway: 2, buildSpeed: 2.6 },
      desc: 'Nothing is stockpiled and nothing waits. The programme lays down more keels than it can quite justify.' },
    { id: 'ind_thrift', branch: 'Industry', tier: 3, doctrine: 'output', name: 'Total Reclamation', cost: 2200, req: ['ind3'],
      data: { settle: 45 },
      fx: { consumption: 0.5, production: 2.9, dataSettle: 1.30 },
      desc: 'There is no waste stream, only feedstock nobody has sorted yet — and a programme that needs a whole tier less than its own era says it should.' },
    { id: 'ind4', branch: 'Industry', tier: 4, spine: true, name: 'Dyson Swarm Seeds', cost: 4900, req: ['ind3', 'prop3'],
      data: { settle: 105 },
      fx: { production: 3.6 }, desc: 'The first mirrors of a shell around the Sun. Needs antimatter-era launch capacity to put them there.' },
    { id: 'ind_ns', branch: 'Industry', tier: 4, name: 'Nucleosynthesis Plants', cost: 4400, req: ['ind4'],
      data: { settle: 90 },
      fx: { production: 4.4 }, desc: 'Stop looking for the element and make it.' },
    { id: 'ind5', branch: 'Industry', tier: 5, spine: true, name: 'Matter Compilers', cost: 17000, req: ['ind4'],
      data: { settle: 300 },
      fx: { production: 5.5 }, desc: 'Feedstock in, anything out. Scarcity becomes a scheduling problem.' },
    { id: 'ind_selfrep', branch: 'Industry', tier: 5, name: 'Self-Replicating Foundries', cost: 15000, req: ['ind5', 'struct5'],
      data: { settle: 320 },
      fx: { production: 7.0, colonyBuild: 1.50 }, desc: 'A foundry whose first product is another foundry — the point at which the programme stops being paid for and starts paying.' },

    // ============ COMMUNICATIONS — science, the chart, and how old the news is ============
    // fx.telescope multiplies every detection radius in BALANCE.survey;
    // fx.signal is HOW OLD THE NEWS IS (js/comms.js). Signal starts BELOW c —
    // a store-and-forward laser link does not travel as the crow flies —
    // reaches true lightspeed at the quantum buoys, and only the exotic tiers
    // pass it. It never removes the lag, only shortens it.
    // Communications is THREE ROADS off one trunk, not one mandatory column.
    // It used to be five spine nodes each carrying four or five keys across
    // four unrelated systems — Earth labs, colony labs, ship mishap rates,
    // the survey horizon and signal speed — which is why it was never a
    // decision: it was compulsory for four separate reasons at every tier.
    //
    //   SPINE (com1…com5)  the ARCHIVE itself: research, colony science, and
    //                      how many programmes can run at once
    //   OBSERVATION        the CHART: telescope + survey data, ending at
    //                      The Long Eye
    //   SIGNAL             how old the news is: signal speed, ending at
    //                      The Short Wire
    //
    // 📡 The Great Antenna therefore stops being a fork bolted onto a spine
    // that already did both jobs. It is the moment two roads you have been
    // running side by side demand that you pick one.
    //
    // `warning` (ship mishaps) left the branch entirely — it lives on the
    // Structures survivability road above, where a hull that does not get hit
    // is a thing you BUILT rather than a thing you transmitted.
    { id: 'com1', branch: 'Communications', tier: 1, spine: true, name: 'Deep Space Network II', cost: 90, req: [],
      fx: { research: 1.2 }, desc: 'Bigger dishes, colder receivers, and a schedule that assumes the answer will take years to come back. Everything humanity later points at the dark starts here.' },
    { id: 'com_arch', branch: 'Communications', tier: 1, name: 'The Great Archive', cost: 80, req: ['com1'],
      fx: { stockpile: 3 }, desc: 'Somewhere to put a result nobody has a use for yet, so it is still there when somebody does.' },
    { id: 'com2', branch: 'Communications', tier: 2, spine: true, name: 'Automated Data Reduction', cost: 350, req: ['com1'],
      fx: { research: 1.45, colonyResearch: 1.5 }, desc: 'The bottleneck was never the instrument. It was the six years of graduate students standing between the instrument and an answer.' },
    { id: 'com3', branch: 'Communications', tier: 3, spine: true, name: 'Standing Research Cadres', cost: 1300, req: ['com2'],
      data: { survey: 28 },
      fx: { research: 1.8, colonyResearch: 2.5, programmes: 1 },
      desc: 'Permanent institutes with their own budgets and their own quarrels. For the first time the Archive can chase two questions at once instead of arguing about which one comes first.' },
    { id: 'com4', branch: 'Communications', tier: 4, spine: true, name: 'The Interstellar Academy', cost: 4600, req: ['com3'],
      data: { survey: 115 },
      fx: { research: 2.4, colonyResearch: 4 }, desc: 'One faculty, spread over four star systems, that has never once been in the same room and has never needed to be.' },
    { id: 'com5', branch: 'Communications', tier: 5, spine: true, name: 'Continuous Peer Networks', cost: 15500, req: ['com4'],
      data: { survey: 330 },
      fx: { research: 3.2, colonyResearch: 7, programmes: 1 },
      desc: 'Every result anyone anywhere has ever produced, checked by everyone else, on a rolling basis, forever. Knowledge stops being a series of announcements and becomes a standing condition.' },
    { id: 'com_cog', branch: 'Communications', tier: 5, name: 'Distributed Cognition', cost: 14000, req: ['com5'],
      data: { survey: 300 },
      fx: { research: 4.2, colonyResearch: 10, stockpile: 8 }, desc: 'One mind, running on every archive humanity has ever built, as fast as light between them allows.' },

    // ---- the OBSERVATION road: what you can SEE ----
    // The only line in the game that widens the survey horizon. It runs
    // parallel to the Archive spine and ends at The Long Eye.
    { id: 'obs1', branch: 'Communications', tier: 1, name: 'Wide-Field Survey Optics', cost: 85, req: ['com1'],
      fx: { telescope: 1.4 }, desc: 'Stop staring at the stars somebody already named and photograph the whole sky instead, one strip a night, forever.' },
    { id: 'com_interf', branch: 'Communications', tier: 2, name: 'Long-Baseline Interferometry', cost: 320, req: ['obs1'],
      fx: { telescope: 2.2, dataSurvey: 1.20 }, desc: 'Two dishes a light-hour apart are one dish a light-hour across — and you never launched a thing.' },
    { id: 'com_dopp', branch: 'Communications', tier: 3, name: 'Doppler Cartography', cost: 1200, req: ['com_interf'],
      data: { survey: 25 },
      fx: { telescope: 3.0, dataSurvey: 1.35 }, desc: 'Read a system\'s whole architecture off the wobble of its star — the cheapest way to make probes you already flew worth more.' },
    { id: 'obs4', branch: 'Communications', tier: 4, name: 'Synthetic Aperture Arrays', cost: 4200, req: ['com_dopp'],
      data: { survey: 100 },
      fx: { telescope: 3.6 }, desc: 'A hundred small mirrors flying in formation, holding station to a wavelength, behaving as one mirror nobody could ever have launched.' },
    { id: 'com_eye', branch: 'Communications', tier: 4, doctrine: 'antenna', name: 'The Long Eye', cost: 4300, req: ['obs4'],
      data: { survey: 90 },
      fx: { telescope: 6.5, dataSurvey: 1.60 },
      desc: 'Point everything humanity owns outward and leave it there. You will chart the far half of the galaxy, and hear about your own colonies exactly as late as you do now.' },
    { id: 'obs5', branch: 'Communications', tier: 5, name: 'The Deep Field Programme', cost: 14500, req: ['obs4'],
      data: { survey: 300 },
      fx: { telescope: 5 }, desc: 'Aim at an empty patch of sky and hold it for eleven years. What comes back is a catalogue nobody expected and a queue of destinations for the next three centuries.' },

    // ---- the SIGNAL road: how old the news is ----
    // fx.signal is the age of every dispatch (js/comms.js). It starts BELOW c
    // — a store-and-forward laser link does not travel as the crow flies —
    // reaches true lightspeed at the quantum buoys, and only the exotic tiers
    // pass it. It never removes the lag, only shortens it.
    { id: 'sig1', branch: 'Communications', tier: 1, name: 'Beam Steering', cost: 85, req: ['com1'],
      fx: { signal: 0.70 }, desc: 'Aim at where the receiver will be, not where it was. Most of the old lag was never distance — it was waiting for the next scheduled pass.' },
    { id: 'sig2', branch: 'Communications', tier: 2, name: 'Laser Relay Chains', cost: 330, req: ['sig1'],
      fx: { signal: 0.85 }, desc: 'A chain of stations that catch a beam and throw it onward. Nothing travels faster; it simply stops having to shout.' },
    { id: 'sig3', branch: 'Communications', tier: 3, name: 'Quantum Buoy Network', cost: 1250, req: ['sig2'],
      data: { survey: 25 },
      fx: { signal: 1.00 }, desc: 'Entangled buoys strung along every lane. The link finally travels in a straight line and no longer waits to be relayed — which is as fast as physics has ever allowed.' },
    { id: 'sig4', branch: 'Communications', tier: 4, name: 'Interstellar Internet', cost: 4400, req: ['sig3'],
      data: { survey: 100 },
      fx: { signal: 1.60 }, desc: 'Not a link between two places any more, but a network that routes around whatever is in the way.' },
    { id: 'com_wire', branch: 'Communications', tier: 4, doctrine: 'antenna', name: 'The Short Wire', cost: 4300, req: ['sig4'],
      data: { survey: 90 },
      fx: { signal: 3.60, colonyResearch: 5 },
      desc: 'Point everything inward instead. The Director\'s writ runs half again as far as any beacon will ever carry it, and the far sky stays dark.' },
    { id: 'sig5', branch: 'Communications', tier: 5, name: 'Tachyon Beacons', cost: 14800, req: ['sig4'],
      data: { survey: 300 },
      fx: { signal: 3.00 }, desc: 'Something that was never supposed to carry information does. The lag does not go away — it stops being the thing that decides what you can do.' },

    // ============ THE FOUND THINGS ============
    // Not in the tree until a DISCOVERY turns them up (js/discoveries.js).
    // These are the ONLY techs whose numbers beat the tier-5 spine, and the
    // only way to reach them is to have been somewhere.
    { id: 'x_alloy', branch: 'Structures', tier: 4, hidden: true, name: 'Precursor Alloys', cost: 3000, req: ['struct3'],
      data: { voyage: 50 },
      fx: { hullIntegrity: 1.80 },
      desc: 'The salvage would not yield to anything in the catalogue. Twenty years later, a foundry can make it.' },
    { id: 'x_spore', branch: 'Biotech', tier: 4, hidden: true, name: 'Cryptobiotic Spores', cost: 3200, req: ['bio3'],
      data: { settle: 60 },
      fx: { growth: 3.4, habTolerance: 0.22 },
      desc: 'Something on that world had already solved the problem, and had been solving it for two billion years.' },
    { id: 'x_signal', branch: 'Communications', tier: 4, hidden: true, name: 'The Persistent Signal', cost: 3400, req: ['sig3'],
      data: { survey: 60 },
      fx: { signal: 2.20, telescope: 4.2, research: 2.8 },
      desc: 'It is not a message and it is not natural, and the third thing it is has kept the Archive busy for a century.' },
    { id: 'x_lens', branch: 'Communications', tier: 3, hidden: true, name: 'Gravitational Lens Astronomy', cost: 1600, req: ['com_interf'],
      data: { survey: 30 },
      fx: { telescope: 3.4, dataSurvey: 1.50 },
      desc: 'Use the star itself as the objective, for the price of standing in exactly the right place.' },
    { id: 'x_drift', branch: 'Propulsion', tier: 3, hidden: true, name: 'Drift Navigation', cost: 1500, req: ['prop2'],
      data: { voyage: 30 },
      fx: { shipSpeed: 1.08, warning: 0.15, dataVoyage: 1.40 },
      desc: 'A century of logs from a crossing nobody planned, reduced to a method.' },
  ];

  SE.TECH_BRANCHES = ['Propulsion', 'Structures', 'Habitation', 'Biotech', 'Industry', 'Communications'];
  SE.BRANCH_ICONS = { Propulsion: '🚀', Structures: '🔧', Habitation: '🏠', Communications: '📡', Biotech: '🧬', Industry: '🏭' };

  // ---------------------------------------------------------------
  // DISCOVERIES (js/discoveries.js) — what the galaxy teaches you that you
  // did not set out to learn. Every one is triggered by something ARRIVING
  // somewhere, or by a slow ambient roll that does not turn at all until
  // there is something out there to turn it.
  //   trigger  'survey' | 'landfall' | 'crossing' | 'ambient'
  //   w        weight within its trigger
  //   need     optional predicate name checked against the context
  //   data     field data granted
  //   research one-off research points granted
  //   unlock   a hidden tech id put on the tree, forever
  //   once     true if it can only ever fire a single time in a run
  // ---------------------------------------------------------------
  SE.DISCOVERIES = [
    // — from a probe completing a survey —
    { id: 'deepfield', trigger: 'survey', w: 24, name: 'A deeper field', icon: '🔭',
      data: { survey: 18 },
      desc: 'The probe kept its aperture open for eleven years after it had finished the job nobody had told it to stop.' },
    { id: 'assay', trigger: 'survey', w: 20, name: 'An impossible assay', icon: '⛏️',
      data: { survey: 10 }, research: 90,
      desc: 'The crust reads wrong. Every geologist on Earth spends a decade being wrong about why.' },
    { id: 'lensing', trigger: 'survey', w: 10, once: true, need: 'heavyStar', unlock: 'x_lens',
      name: 'The star as a lens', icon: '🌟',
      data: { survey: 20 },
      desc: 'Standing behind that much mass, the probe returned an image of something forty light-years further on — sharper than anything Sol has ever resolved.' },
    { id: 'beacon', trigger: 'survey', w: 8, once: true, unlock: 'x_signal',
      name: 'Something is transmitting', icon: '📻',
      data: { survey: 24 },
      desc: 'A carrier, modulated, repeating on a period of 19 years, from a system with nothing in it. The Archive has been arguing about it ever since.' },
    { id: 'living', trigger: 'survey', w: 12, once: true, need: 'livingWorld', unlock: 'x_spore',
      name: 'It is already alive', icon: '🧬',
      data: { survey: 12, settle: 20 },
      desc: 'Not ruins. Not chemistry that looks like life. Life — older than the Sun, and entirely uninterested in us.' },

    // — from a colony being founded —
    { id: 'groundtruth', trigger: 'landfall', w: 30, name: 'Ground truth', icon: '🌱',
      data: { settle: 30 },
      desc: 'Everything the probes said was true and none of it was the point. The first year of actually standing there rewrites the manual.' },
    { id: 'pharma', trigger: 'landfall', w: 18, name: 'Something in the soil', icon: '💊',
      data: { settle: 18 }, research: 140,
      desc: 'A compound that should not exist, in a bacterium that should not either, doing something to human tissue that Earth\'s pharmacopeia spends fifty years catching up with.' },
    { id: 'ruins', trigger: 'landfall', w: 10, once: true, unlock: 'x_alloy',
      name: 'Somebody was here', icon: '🏛️',
      data: { settle: 20, survey: 15 },
      desc: 'Regular. Load-bearing. Not ours, and not recent. The alloy is the part that matters — nothing in the catalogue will cut it.' },

    // — from a long crossing ending —
    { id: 'logs', trigger: 'crossing', w: 30, name: 'Ninety years of logs', icon: '📓',
      data: { voyage: 22 },
      desc: 'Every bearing, every micrometeorite, every hour the drive spent out of tolerance. Nobody could have simulated it and now nobody has to.' },
    { id: 'medium', trigger: 'crossing', w: 20, name: 'The medium is not empty', icon: '🌫️',
      data: { voyage: 14 }, research: 120,
      desc: 'The interstellar medium did something to the leading edge of the hull that eighty years of laboratory work had said it would not.' },
    { id: 'drift', trigger: 'crossing', w: 9, once: true, unlock: 'x_drift',
      name: 'The long drift', icon: '🧭',
      data: { voyage: 26 },
      desc: 'Somewhere in the third decade the navigator stopped correcting and started listening, and the ship arrived four years early.' },

    // — ambient: the slow accumulation of a civilisation that is out there —
    { id: 'centenary', trigger: 'ambient', w: 22, name: 'A hundred years down', icon: '🎂',
      data: { settle: 26 },
      desc: 'A colony passes a century. The people who wrote the founding survey have been dead for sixty years and every line of it is now wrong.' },
    { id: 'archive', trigger: 'ambient', w: 20, name: 'The archives cross-reference', icon: '🗂️',
      data: { survey: 10, settle: 10 }, research: 160,
      desc: 'Two datasets nobody thought were related, taken ninety light-years and forty years apart, turn out to describe the same thing.' },
    { id: 'salvor', trigger: 'ambient', w: 14, name: 'A derelict recovered', icon: '🛠️',
      data: { voyage: 20 },
      desc: 'One of ours, lost in the second century, found where nothing put it. The recorder still turned.' },
  ];
  SE.discoveryById = {};
  for (const d of SE.DISCOVERIES) SE.discoveryById[d.id] = d;

  // ---------------------------------------------------------------
  // EVENTS
  // ---------------------------------------------------------------
  SE.SHIP_EVENTS = [
    { id: 'meteor', w: 20, name: 'Micrometeorite storm', bad: true,
      desc: 'A debris field peppers the hull.' },
    { id: 'plague', w: 12, name: 'Outbreak aboard', bad: true,
      desc: 'Disease spreads through the decks.' },
    { id: 'mutiny', w: 8, name: 'Unrest aboard', bad: true,
      desc: 'A generation born in transit questions the mission.' },
    { id: 'drive', w: 14, name: 'Drive malfunction', bad: true,
      desc: 'The main drive falters; engineers work around the clock.' },
    { id: 'rays', w: 10, name: 'Cosmic ray burst', bad: true,
      desc: 'Radiation sickness sweeps the outer decks.' },
    { id: 'boom', w: 10, name: 'Generation boom', bad: false,
      desc: 'A wave of births lifts spirits across the ship.' },
    { id: 'insight', w: 8, name: 'Voyage breakthrough', bad: false,
      desc: 'Shipboard scientists radio home a discovery.' },
    { id: 'salvage', w: 6, name: 'Derelict salvage', bad: false,
      desc: 'The crew recovers usable material from ancient debris.' },
  ];

  SE.COLONY_EVENTS = [
    { id: 'disease', w: 14, name: 'Epidemic', bad: true, desc: 'A local pathogen adapts to humans.' },
    { id: 'storm', w: 16, name: 'Planetary storm season', bad: true, desc: 'Infrastructure takes a beating.' },
    { id: 'failure', w: 12, name: 'Life support failure', bad: true, desc: 'Critical machinery breaks down.' },
    { id: 'unrest', w: 8, name: 'Colonial unrest', bad: true, desc: 'Isolation and hardship strain the colony.' },
    { id: 'harvest', w: 14, name: 'Bumper harvest', bad: false, desc: 'The fields outproduce every projection.' },
    { id: 'minerals', w: 12, name: 'Mineral strike', bad: false, desc: 'Prospectors hit a rich vein.' },
    { id: 'festival', w: 8, name: 'Founding festival', bad: false, desc: 'Morale soars as the colony celebrates its roots.' },
  ];

  // Sol-system events. These only ever roll where something has actually
  // been built (js/sol.js gates the draw on developed sites), so a game that
  // never leaves Earth keeps the exact RNG stream it had before Phase 4.
  SE.SOL_EVENTS = [
    { id: 'accident', w: 16, name: 'Construction accident', bad: true,
      desc: 'A pressure failure on site kills the schedule.' },
    { id: 'dispute',  w: 10, name: 'Settlement petition', bad: true,
      desc: 'The people living out there want a say in what they are building.' },
    { id: 'seam',     w: 14, name: 'Rich seam', bad: false,
      desc: 'Survey crews hit something far better than the assay promised.' },
    { id: 'spinoff',  w: 12, name: 'Engineering spinoff', bad: false,
      desc: 'A workaround invented on site turns out to be worth publishing.' },
    { id: 'bumper',   w: 10, name: 'Bumper cycle', bad: false,
      desc: 'The habitats out-produce every projection this cycle.' },
  ];

  SE.EARTH_EVENTS = [
    { id: 'funding', w: 10, name: 'Colonization fervor', bad: false, desc: 'Public support surges; production climbs for a decade.' },
    { id: 'turmoil', w: 8, name: 'Political turmoil', bad: true, desc: 'Program budgets are slashed for a decade.' },
    { id: 'breakthrough', w: 8, name: 'Research windfall', bad: false, desc: 'A university consortium donates a breakthrough.' },
  ];

  // ---------------------------------------------------------------
  // DECISIONS — interactive responses to events (framework in
  // js/decisions.js; magnitudes in SE.BALANCE.decisions).
  // Pure data: option effects are applied by SE.applyDecisionOption.
  // The option marked `default: true` MUST reproduce the original
  // non-interactive event behavior — headless runs auto-take it.
  //
  // `window` is THE COMMAND WINDOW (Phase 6, js/comms.js): how many years
  // the situation can wait for Earth's answer. If the round trip to the
  // Director does not fit inside it, the people on the ground decide for
  // themselves — they take the default and Earth reads about it later. So
  // shortening the loop (Communications tech, Communication Arrays, a
  // colony's own Relay Array) is what buys the Director a say at all.
  // Earth- and Sol-scoped decisions have no lag and so no window.
  // ---------------------------------------------------------------
  SE.DECISIONS = [
    {
      id: 'earth_turmoil', scope: 'earth', icon: '📉',
      title: 'Political turmoil',
      prompt: 'Anti-expansion factions have taken the assembly. The colonization budget is on the block.',
      options: [
        { id: 'austerity', default: true, label: 'Weather the storm',
          desc: 'Take the cuts. Production falls hard for a decade.' },
        { id: 'appease', label: 'Buy political peace',
          desc: 'Spend a quarter of the materials stockpile on domestic programs; the cut is milder and shorter.' },
      ],
    },
    {
      id: 'ship_mutiny', scope: 'ship', icon: '✊',
      window: 25,   // A shipboard political crisis IS a generation long.
      title: 'Unrest aboard',
      prompt: 'A generation born in transit questions a mission they never chose. Delegates demand change.',
      options: [
        { id: 'crackdown', default: true, label: 'Restore order',
          desc: 'Security prevails, but the disruption lengthens the voyage.' },
        { id: 'concede', label: 'Concede reforms',
          desc: 'Open the command decks, expand rations and commons. Comfort rises for good; supplies take a hit.' },
      ],
    },
    {
      id: 'ship_drive', scope: 'ship', icon: '🔥',
      window: 8,   // They can limp on secondary thrust while Earth's engineers answer.
      title: 'Drive malfunction',
      prompt: 'The main drive falters. Engineering offers two ways out.',
      options: [
        { id: 'safe', default: true, label: 'Safe repair',
          desc: 'Power down and rebuild properly. The ETA slips.' },
        { id: 'hotfix', label: 'Hot restart',
          desc: 'Restart the reaction at pressure. Likely no delay at all — but if it goes wrong, the hull pays and the delay is worse.' },
      ],
    },
    {
      id: 'colony_disease', scope: 'colony', icon: '🦠',
      window: 12,   // Years of outbreak before the ruling on sealing the districts.
      title: 'Epidemic',
      prompt: 'A local pathogen has adapted to humans and is moving through the settlement.',
      options: [
        { id: 'endure', default: true, label: 'Treat and endure',
          desc: 'Clinics do what they can while life continues. Deaths run their course.' },
        { id: 'quarantine', label: 'Hard quarantine',
          desc: 'Seal the districts. Far fewer die — but the isolation cuts deep into morale.' },
      ],
    },
    {
      // Directive offers ride the decision framework. Title/prompt are
      // OVERRIDDEN per-offer via pd.data.title / pd.data.prompt (the offer
      // text carries the target, deadline and reward). Default = decline,
      // so unattended/headless games take no reward and stay baseline-pure.
      id: 'directive_offer', scope: 'earth', icon: '📋',
      title: 'Assembly Directive',
      prompt: 'The Earth Assembly proposes a directive for the colonization program.',
      options: [
        { id: 'decline', default: true, label: 'Decline respectfully',
          desc: 'No penalty. The Assembly moves on to other business.' },
        { id: 'accept', label: 'Accept the directive',
          desc: 'It joins your Chronicle. Deliver by the deadline and the reward is yours; lapse and nothing is lost but pride.' },
      ],
    },
    {
      // Sol-system decisions (Phase 4). Scope 'sol': the target is a SITE,
      // named in pd.data.name. Severity, the site and every cost are rolled
      // at queue time in js/sol.js, so resolving late never rerolls anything.
      id: 'sol_incident', scope: 'sol', icon: '🛠️',
      title: 'Accident in the Sol program',
      prompt: 'A pressure hull has failed on site. Nobody was killed; a great deal of finished work was not so lucky.',
      options: [
        { id: 'absorb', default: true, label: 'Absorb the loss',
          desc: 'The crews rebuild it with what they have on hand. Weeks of finished work are simply gone.' },
        { id: 'emergency', label: 'Emergency reconstruction',
          desc: 'Fly replacement hardware out on the next window. Costs materials; the schedule holds.' },
      ],
    },
    {
      id: 'sol_dispute', scope: 'sol', icon: '✊',
      title: 'The settlements petition Earth',
      prompt: 'The people who live and work in the outer system have stopped asking politely for a say in what they build and for whom.',
      options: [
        { id: 'hold', default: true, label: 'Hold the line',
          desc: 'Sol is Earth\'s program and will be governed as one. Construction across the system slows to a crawl for years.' },
        { id: 'charter', label: 'Grant them a charter',
          desc: 'A seat in the Assembly and a shipment of everything they have been going without. Costs supplies; the work never stops.' },
      ],
    },
    {
      id: 'colony_unrest', scope: 'colony', icon: '📢',
      window: 30,   // A colonial assembly can debate a whole generation.
      title: 'Colonial unrest',
      prompt: 'Isolation and hardship boil over. The colony demands to know Earth still remembers them.',
      options: [
        { id: 'wait', default: true, label: 'Let it run its course',
          desc: 'Say nothing. Morale falls.' },
        { id: 'airlift', label: 'Airlift comforts',
          desc: 'Load the next window with luxuries, medicine, letters from home. Costs Earth supplies; morale rises instead.' },
      ],
    },
  ];

  // ---------------------------------------------------------------
  // Colony focus policies (Phase 3a). Flavour only — every number lives
  // in SE.BALANCE.colony.focus.weights, keyed by these ids. A colony
  // always has exactly one focus; `balanced` is the neutral default and
  // its weights are all 1.0, so it is a true no-op.
  // ---------------------------------------------------------------
  SE.COLONY_FOCUSES = [
    { id: 'balanced', name: 'Balanced', icon: '⚖️',
      blurb: 'No standing orders',
      desc: 'Hands go where they are needed. No bonuses, no sacrifices — the colony finds its own equilibrium.' },
    { id: 'agriculture', name: 'Agriculture', icon: '🌾',
      blurb: 'Feed ourselves now',
      desc: 'Every spare pair of hands into the fields and the vats. Yields rise immediately, but construction crews thin out and the labs go quiet — relief today, paid for in decades.' },
    { id: 'industry', name: 'Industry', icon: '🏗️',
      blurb: 'Build for the century',
      desc: 'Foundries, habitats, irrigation works. Harvests dip while the crews are away from the fields, but infrastructure compounds — the long game on any world.' },
    { id: 'science', name: 'Science', icon: '🔬',
      blurb: 'Study this world',
      desc: 'Survey teams, laboratories, a real university. Research flowing home to Earth multiplies, and the colony stays on the freighter manifest far longer.' },
    { id: 'expansion', name: 'Expansion', icon: '🌱',
      blurb: 'A seedbed for more',
      desc: 'Family support, schools, outbound shipyards. The population booms and colonial arks leave sooner and fuller — at the cost of everything else, and of self-sufficiency, since mouths outrun farms.' },
  ];
  SE.focusById = {};
  for (const f of SE.COLONY_FOCUSES) SE.focusById[f.id] = f;
  SE.DEFAULT_FOCUS = 'balanced';

  // ---------------------------------------------------------------
  // Colony projects (Phase 3b). Flavour only — costs and effects live in
  // SE.BALANCE.colony.projects.defs, keyed by these ids. Every project is
  // one-shot per colony; the choice is WHICH one this world's hands build
  // first, and what the diverted construction labour costs meanwhile.
  // ---------------------------------------------------------------
  SE.PROJECTS = [
    { id: 'depot', name: 'Orbital Depot', icon: '🛰️',
      blurb: 'Every freighter goes further',
      desc: 'A transfer station and tank farm in orbit. Cargo no longer waits in a hot hold for lighters — more of every load Earth sends actually reaches the ground.' },
    { id: 'geothermal', name: 'Geothermal Grid', icon: '♨️',
      blurb: 'Heat and light from below',
      desc: 'Boreholes, turbines and heated growing halls. On a cold or marginal world this puts a floor under habitability itself; on a temperate one the planet already does the job.' },
    { id: 'university', name: 'University', icon: '🎓',
      blurb: 'A world that studies itself',
      desc: 'Lecture halls, deep archives, a telescope on the far ridge. The colony stops being a place science is done TO and starts sending real work home.' },
    { id: 'family', name: 'Family Support Programs', icon: '👶',
      blurb: 'Room for children',
      desc: 'Crèches, clinics, housing for growing households. Families get larger — which means more mouths long before it means more hands.' },
    { id: 'shelters', name: 'Deep Shelters', icon: '🕳️',
      blurb: 'Ride out the bad years',
      desc: 'Buried habitats, sealed districts, stockpiled everything. Storms, outbreaks and breakdowns often pass over a colony that can simply close its doors.' },
    { id: 'relay_array', name: 'Relay Array', icon: '📡',
      blurb: 'Speak to Earth, and be heard',
      desc: 'A field of phased dishes on the high ground and a power plant to drive them. The colony stops whispering: its reports reach Earth sooner and Earth\'s orders reach it sooner. It changes nothing about the world — only about how out of date you are.' },
  ];
  SE.projectById = {};
  for (const p of SE.PROJECTS) SE.projectById[p.id] = p;

  // Colony development stages by population
  SE.STAGES = [
    { min: 0,      name: 'Outpost',       icon: '⛺' },
    { min: 2000,   name: 'Settlement',    icon: '🏘️' },
    { min: 20000,  name: 'Township',      icon: '🏙️' },
    { min: 200000, name: 'Colony City',   icon: '🌆' },
    { min: 2e6,    name: 'Metropolis',    icon: '🌃' },
    { min: 2e7,    name: 'Stellar Nation', icon: '💫' },
  ];

})(window.SE);
