/* SpaceExpander — discoveries.js
   THE GALAXY TEACHES YOU THINGS YOU DID NOT SET OUT TO LEARN.

   The Research Archive (js/tech.js) is what humanity decided to study. This
   file is everything it found by accident: a deeper field a probe took
   because nobody told it to stop, a compound in the soil of a world that
   was only ever meant to be a farm, ninety years of drive logs from a
   crossing that should not have arrived.

   DESIGN NOTES (read before editing):

   • Discoveries are triggered by things ARRIVING, never by a timer:
       'survey'    a probe completes a survey            (js/ship.js)
       'landfall'  a colony is founded                   (js/ship.js)
       'crossing'  a ship arrives after a long haul      (js/ship.js)
       'ambient'   the slow return of a civilisation that is already out
                   there — and this one takes NO RNG DRAW AT ALL until
                   there IS something out there (SE.tickDiscoveries).
     That last property is the discipline of this file: a game that has
     surveyed nothing and settled nowhere rolls nothing, so the opening of
     the game is exactly the opening it has always been.

   • What they pay in is FIELD DATA — the currency the frontier tiers of the
     tree are commissioned with. Some also grant research points outright,
     and a few UNLOCK A HIDDEN TECH: a node that is not on the tree at all
     until it is found, and whose numbers are the only ones in the game that
     beat the tier-5 spine. That is the entire reason to go and look.

   • `once: true` fires a single time per run; everything else respects
     BALANCE.discoveries.repeatCooldownYrs so a probe swarm cannot farm the
     same finding eight times in a decade.

   • Ids come from state.discoveries.seq, never SE.uid — the works.js/comms.js
     discipline, so the id counter never perturbs the RNG stream.

   All tuning lives in SE.BALANCE.discoveries; the findings themselves are
   SE.DISCOVERIES in data.js. Verify with `node tools/headless.js tech`. */
'use strict';
(function (SE) {

  const BD = () => SE.BALANCE.discoveries;

  SE.newDiscoveryState = function () {
    return { seen: {}, log: [], seq: 0, count: 0 };
  };

  SE.discoveryState = function (state) {
    if (!state.discoveries) state.discoveries = SE.newDiscoveryState();
    return state.discoveries;
  };

  // ------------------------------------------------------------------
  // Eligibility
  // ------------------------------------------------------------------
  // `need` predicates are named on the def and answered against the context
  // the trigger site handed in. Keep them cheap and keep them RNG-free —
  // they run inside the filter, before any draw is taken.
  const NEEDS = {
    // A star heavy enough to bend light usefully: the hot classes.
    heavyStar: (state, ctx) => !!ctx.star && 'OBAF'.includes(ctx.star.cls),
    // A world that did not need us to be habitable.
    livingWorld: (state, ctx) => !!ctx.star && ctx.star.hab >= 0.5
      && (ctx.star.world === 'ocean' || ctx.star.world === 'rocky'),
  };

  SE.discoveryEligible = function (state, def, ctx) {
    const D = SE.discoveryState(state);
    const last = D.seen[def.id];
    if (last !== undefined) {
      if (def.once) return false;
      if (state.year - last < BD().repeatCooldownYrs) return false;
    }
    // A finding whose whole point is a hidden tech is spent once that tech
    // is on the tree — there is nothing left for it to reveal.
    if (def.unlock && state.techFound && state.techFound.includes(def.unlock)) return false;
    if (def.need) {
      const fn = NEEDS[def.need];
      if (!fn || !fn(state, ctx || {})) return false;
    }
    return true;
  };

  // ------------------------------------------------------------------
  // Firing one
  // ------------------------------------------------------------------
  SE.applyDiscovery = function (state, def, ctx) {
    const D = SE.discoveryState(state);
    D.seen[def.id] = state.year;
    D.count++;

    const parts = [];
    if (def.data) {
      for (const k in def.data) {
        SE.grantField(state, k, def.data[k]);
        const f = SE.fieldById[k];
        parts.push(`${f ? f.icon : ''}+${SE.fmtNum(def.data[k])} ${f ? f.name.toLowerCase() : k}`);
      }
    }
    if (def.research) {
      const cap = SE.researchStockpileCap(state);
      const r = state.research;
      // A windfall is not throughput, so it is split across the fronts under
      // way WITHOUT the parallel tax — and with one front (the default) this
      // is the single `+= def.research` it always was.
      const active = SE.activeResearch(state);
      if (active.length) {
        const each = def.research / active.length;
        for (const id of active) r.banked[id] = (r.banked[id] || 0) + each;
      } else r.stockpile = Math.min((r.stockpile || 0) + def.research, cap);
      parts.push(`🔬+${SE.fmtNum(def.research)} research`);
    }

    let unlocked = null;
    if (def.unlock) {
      if (!state.techFound) state.techFound = [];
      if (!state.techFound.includes(def.unlock)) {
        state.techFound.push(def.unlock);
        unlocked = SE.techById[def.unlock];
      }
    }

    const where = ctx && ctx.where ? ` at ${ctx.where}` : '';
    const gains = parts.length ? ` (${parts.join(' · ')})` : '';
    const kind = unlocked ? 'milestone' : 'good';
    const line = `${def.icon} DISCOVERY${where} — ${def.name}: ${def.desc}${gains}`
      + (unlocked ? ` A new programme is open in the Archive: ${unlocked.name}.` : '');

    // Findings out at a colony or a ship are NEWS and travel at signal speed
    // (js/comms.js); ambient ones are the Archive at home noticing something.
    if (ctx && ctx.src) SE.logFrom(state, ctx.src, kind, line,
      unlocked ? { msg: `Discovery: ${def.name}`, kind: 'milestone' } : null);
    else SE.log(state, kind, line);
    if (unlocked && !(ctx && ctx.src)) SE.notify(state, `Discovery: ${def.name}`, 'milestone');

    D.log.push({ id: ++D.seq, defId: def.id, year: state.year });
    if (D.log.length > 200) D.log.splice(0, D.log.length - 200);
    return def;
  };

  // ------------------------------------------------------------------
  // The roll sites
  // ------------------------------------------------------------------
  // Called from js/ship.js at arrivals. Takes exactly ONE draw for the
  // chance gate and ONE for the weighted pick, and only when there is
  // something eligible to pick.
  SE.rollDiscovery = function (state, trigger, ctx) {
    const B = BD();
    const chance = trigger === 'survey' ? B.chanceSurvey
      : trigger === 'landfall' ? B.chanceLandfall
      : trigger === 'crossing' ? B.chanceCrossing : 0;
    if (!(chance > 0)) return null;
    if (Math.random() >= chance) return null;
    const pool = SE.DISCOVERIES.filter(d => d.trigger === trigger
      && SE.discoveryEligible(state, d, ctx));
    if (!pool.length) return null;
    const def = SE.weightedPick(Math.random, pool);
    return def ? SE.applyDiscovery(state, def, ctx) : null;
  };

  // The ambient stream: the Archive cross-referencing, a colony's centenary,
  // a derelict recovered. Scales with how much civilisation is out there and
  // — critically — TAKES NO DRAW AT ALL when there is none.
  SE.tickDiscoveries = function (state, dt) {
    const B = BD();
    // Sol carries `surveyed: true` from generation and is NOT somewhere
    // anybody went — counting it would make this roll every tick of a game
    // in which nothing has ever happened, which is exactly the thing the
    // guard below exists to prevent.
    let sources = state.colonies.length;
    for (const s of state.stars) if (s.surveyed && !s.isSol) sources++;
    if (sources <= 0) return;                       // ← the RNG-silence guard
    sources = Math.min(sources, B.ambientSourceCap);
    if (Math.random() >= B.ambientPerYr * sources * dt) return;
    const pool = SE.DISCOVERIES.filter(d => d.trigger === 'ambient'
      && SE.discoveryEligible(state, d, {}));
    if (!pool.length) return;
    const def = SE.weightedPick(Math.random, pool);
    if (def) SE.applyDiscovery(state, def, {});
  };

  // ------------------------------------------------------------------
  // Readouts (UI / harness)
  // ------------------------------------------------------------------
  SE.discoveriesFound = function (state) {
    const D = SE.discoveryState(state);
    return Object.keys(D.seen).length;
  };

  // Hidden techs turned up so far, as tech objects.
  SE.foundTechs = function (state) {
    return (state.techFound || []).map(id => SE.techById[id]).filter(Boolean);
  };

  // How many hidden techs exist at all — the Archive shows "3 of 5 found"
  // without ever naming the two you have not.
  SE.hiddenTechCount = function () {
    let n = 0;
    for (const t of SE.TECHS) if (t.hidden) n++;
    return n;
  };

})(window.SE);
