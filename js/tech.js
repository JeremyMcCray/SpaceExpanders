/* SpaceExpander — tech.js
   The Research Archive: the tech DAG, the effects it aggregates, the FIELD
   DATA it is paid for in, and the DOCTRINES it forecloses.

   READ THIS BEFORE EDITING — the shape of the system:

   • The tree is a prerequisite DAG. Each branch has a five-tier SPINE
     (`spine: true`) plus SIDE TECHS hanging off it: cheaper, narrower,
     often cross-branch. `req` lists tech ids from any branch.

   • RESEARCH POINTS ARE THEORY; FIELD DATA IS EVIDENCE. From tier 3 up a
     tech also carries `data` — one of the three kinds in SE.FIELDS — and it
     is paid at COMMISSION, exactly as a Sol site or a Works station pays
     its materials at commission and its work over the years that follow.
     Research points are the work. This is the same pattern, not a new one.

   • A tech is COMMISSIONED once, ever (state.research.commissioned). You
     may switch the active programme freely afterwards — banked progress
     survives and the data is never charged twice, and never refunded.

   • DOCTRINES are hard forks. Techs sharing a `doctrine` group are mutually
     exclusive, and the commitment lands at COMMISSION, not at completion —
     so the data you spend is never stranded by a later choice.

   • HIDDEN techs (`hidden: true`) are not on the tree at all until a
     DISCOVERY turns them up (js/discoveries.js → state.techFound). They are
     the only techs whose numbers beat the tier-5 spine.

   ALL tuning lives in SE.BALANCE.knowledge and in the tech entries in
   data.js. Verify with `node tools/headless.js tech`. */
'use strict';
(function (SE) {

  SE.techById = {};
  for (const t of SE.TECHS) SE.techById[t.id] = t;

  // Techs grouped by doctrine id — the fork's siblings.
  SE.doctrineTechs = {};
  for (const t of SE.TECHS) {
    if (!t.doctrine) continue;
    (SE.doctrineTechs[t.doctrine] = SE.doctrineTechs[t.doctrine] || []).push(t);
  }

  // ------------------------------------------------------------------
  // EFFECT AGGREGATION
  // ------------------------------------------------------------------
  // Per-key semantics — the list a key is on IS its meaning:
  //   MAX   best researched value wins (multipliers ≥1, additive bonuses).
  //         A later spine tier SUPERSEDES an earlier one, which is why the
  //         spine uses these and side techs mostly do not.
  //   MIN   best researched value wins for reductions (multipliers ≤1).
  //   SUM   stacks additively across every researched tech.
  //   MULT  stacks MULTIPLICATIVELY. This is the class the side techs live
  //         in: a tier-1 pick keeps paying for the whole run instead of
  //         being erased by tier 4. Every MULT key is neutral at 1, and the
  //         two that touch ship performance are capped at their call sites
  //         (BALANCE.ship.techSpeedMax / techComfortMax).
  const MAX_KEYS = ['research', 'colonyResearch', 'production', 'growth',
    'buildSpeed', 'habTolerance', 'warning', 'yardMax', 'telescope', 'signal',
    'stockpile'];
  const MIN_KEYS = ['consumption'];
  const SUM_KEYS = ['slipway', 'autoExpand', 'comfort', 'programmes'];
  const MULT_KEYS = ['shipSpeed', 'hullIntegrity', 'colonyBuild',
    'dataSurvey', 'dataVoyage', 'dataSettle'];

  SE.TECH_FX_CLASS = { max: MAX_KEYS, min: MIN_KEYS, sum: SUM_KEYS, mult: MULT_KEYS };

  SE.computeEffects = function (researched) {
    const fx = {
      research: 1, colonyResearch: 1, production: 1, growth: 1,
      buildSpeed: 1, habTolerance: 0, warning: 0,
      yardMax: SE.BALANCE.shipyard.yardMaxBase,
      consumption: 1, slipway: 0, autoExpand: 0,
      telescope: 1,   // multiplies every detection radius in BALANCE.survey
      // Signal speed in c — how old every piece of news from out there is
      // (js/comms.js). Starts BELOW c: an unaided link is store-and-
      // forward, not a straight line. MAX-aggregated like every multiplier.
      signal: SE.BALANCE.comms.signalBase,
      stockpile: 1,   // × BALANCE.research.stockpileCap
      // MULT class — neutral at 1, stack across every tech that grants them
      shipSpeed: 1, hullIntegrity: 1, colonyBuild: 1,
      dataSurvey: 1, dataVoyage: 1, dataSettle: 1,
      // SUM class
      comfort: 0,
      // How many programmes the Archive can run AT ONCE. Neutral 0: a game
      // that researches nothing has exactly the one front it always had, so
      // every pacing table stays where it was (SE.researchSlots).
      programmes: 0,
    };
    for (const id of researched) {
      const t = SE.techById[id];
      if (!t || !t.fx) continue;
      for (const k of MAX_KEYS) if (t.fx[k] !== undefined) fx[k] = Math.max(fx[k], t.fx[k]);
      for (const k of MIN_KEYS) if (t.fx[k] !== undefined) fx[k] = Math.min(fx[k], t.fx[k]);
      for (const k of SUM_KEYS) if (t.fx[k] !== undefined) fx[k] += t.fx[k];
      for (const k of MULT_KEYS) if (t.fx[k] !== undefined) fx[k] *= t.fx[k];
    }
    return fx;
  };

  // The two tech fx that touch a ship's stats are capped, so a fully
  // committed branch cannot rewrite the voyage-survival tables. Both are
  // read by SE.designStats and nowhere else.
  SE.techShipSpeedMult = function (state) {
    return Math.min(state.effects.shipSpeed || 1, SE.BALANCE.ship.techSpeedMax);
  };
  SE.techComfortBonus = function (state) {
    return Math.min(state.effects.comfort || 0, SE.BALANCE.ship.techComfortMax);
  };
  SE.researchStockpileCap = function (state) {
    return SE.BALANCE.research.stockpileCap * ((state.effects && state.effects.stockpile) || 1);
  };

  // ------------------------------------------------------------------
  // VISIBILITY, DOCTRINES, PREREQUISITES
  // ------------------------------------------------------------------
  // A hidden tech is not in the tree at all until a discovery turns it up.
  // Everything that walks SE.TECHS — the Archive, the harness, unlock
  // listings — filters through here, so there is one definition of "on the
  // tree" and no way for a panel to leak a found thing early.
  SE.techVisible = function (state, tech) {
    if (!tech.hidden) return true;
    return !!(state.techFound && state.techFound.includes(tech.id));
  };

  SE.visibleTechs = function (state) {
    return SE.TECHS.filter(t => SE.techVisible(state, t));
  };

  // Everything the Director has committed to: researched OR paid for.
  // Commissioning is the moment a doctrine binds — the data is spent then,
  // so binding any later would let a fork strand it.
  SE.techCommitted = function (state, techId) {
    if (state.researched.includes(techId)) return true;
    const c = state.research.commissioned;
    return !!(c && c[techId]);
  };

  // The tech that closed a doctrine group, or null while it is still open.
  SE.doctrineChosen = function (state, groupId) {
    const sibs = SE.doctrineTechs[groupId] || [];
    for (const t of sibs) if (SE.techCommitted(state, t.id)) return t;
    return null;
  };

  // The sibling(s) a tech would foreclose. Empty for everything else.
  SE.doctrineRivals = function (tech) {
    if (!tech.doctrine) return [];
    return (SE.doctrineTechs[tech.doctrine] || []).filter(t => t.id !== tech.id);
  };

  // Permanently out of reach: a rival road was taken.
  SE.techForeclosed = function (state, tech) {
    if (!tech.doctrine) return false;
    const chosen = SE.doctrineChosen(state, tech.doctrine);
    return !!chosen && chosen.id !== tech.id;
  };

  SE.canResearch = function (state, tech) {
    if (!tech) return false;
    if (state.researched.includes(tech.id)) return false;
    if (!SE.techVisible(state, tech)) return false;
    if (SE.techForeclosed(state, tech)) return false;
    if (!(tech.req || []).every(id => state.researched.includes(id))) return false;
    return SE.techDataPaid(state, tech) || SE.techDataAffordable(state, tech);
  };

  // Prerequisites met but the evidence is not in hand — the state that makes
  // the Archive a map of what you have not done yet rather than a queue.
  SE.techBlockedByData = function (state, tech) {
    if (state.researched.includes(tech.id)) return false;
    if (SE.techForeclosed(state, tech)) return false;
    if (!(tech.req || []).every(id => state.researched.includes(id))) return false;
    return !SE.techDataPaid(state, tech) && !SE.techDataAffordable(state, tech);
  };

  // Human-readable list of unmet prerequisites (for the tech tab).
  SE.missingReqs = function (state, tech) {
    return (tech.req || [])
      .filter(id => !state.researched.includes(id))
      .map(id => (SE.techById[id] || { name: id }).name);
  };

  // ------------------------------------------------------------------
  // WHAT A TECH ACTUALLY GIVES YOU
  // ------------------------------------------------------------------
  // The Archive is the fourth construction system in the game and it was the
  // only one rendering its effects from an English sentence a human typed by
  // hand — which is why its cards could not be read. This is the same shape
  // as SE.siteFxLabel (sol.js), SE.stationFxLabel (works.js) and
  // SE.projectFxLabel (colony.js): ONE table, effects rendered from `fx`.
  //
  // THE INVARIANT: never write a number into a tech's `desc`. If it is not
  // rendered from `fx` here, or off an unlock's own data below, it is not
  // real — and `node tools/headless.js tech` will say so.
  //
  // Each label carries its own AGGREGATION, because that is the mechanic the
  // whole Phase 7 tree is built on and the player had no way to learn it: a
  // MAX key is superseded by the next tier, a SUM/MULT key never is. That is
  // the entire reason to buy a 70-point tier-1 side tech.
  // `short` is the tile chip — the Archive shows at most two of these before
  // you open a tech, so they have to be readable at a glance and unambiguous
  // between branches. `text` is the detail rail's full sentence.
  const FX_LABEL = {
    research:       (v) => ({ icon: '🔬', text: `Earth research ×${v}`, short: `research ×${v}` }),
    colonyResearch: (v) => ({ icon: '🔬', text: `Colony science ×${v}`, short: `colony sci ×${v}` }),
    production:     (v) => ({ icon: '🏭', text: `Earth & colony production ×${v}`, short: `production ×${v}` }),
    growth:         (v) => ({ icon: '🌾', text: `Colony food yield ×${v}`, short: `food ×${v}` }),
    buildSpeed:     (v) => ({ icon: '🏗️', text: `Ship construction ×${v}`, short: `build ×${v}` }),
    habTolerance:   (v) => ({ icon: '🌍', text: `+${Math.round(v * 100)}% habitability on every world`, short: `+${Math.round(v * 100)}% hab` }),
    warning:        (v) => ({ icon: '⚠️', text: `Ship mishaps −${Math.round(v * 100)}%`, short: `−${Math.round(v * 100)}% mishaps` }),
    yardMax:        (v) => ({ icon: '🏗️', text: `Shipyard upgradable to level ${v}`, short: `yard to lv ${v}` }),
    telescope:      (v) => ({ icon: '🔭', text: `Survey horizon ×${v}`, short: `horizon ×${v}` }),
    signal:         (v) => ({ icon: '📡', text: `News travels at ${v.toFixed(2)}c`, short: `news ${v.toFixed(2)}c` }),
    stockpile:      (v) => ({ icon: '🗂️', text: `Idle research banks ×${v} as deep`, short: `bank ×${v}` }),
    programmes:     (v) => ({ icon: '🧵', text: `+${v} research programme${v === 1 ? '' : 's'} at once`, short: `+${v} front${v === 1 ? '' : 's'}` }),
    consumption:    (v) => ({ icon: '📦', text: `Supply needs −${Math.round((1 - v) * 100)}%`, short: `−${Math.round((1 - v) * 100)}% needs` }),
    slipway:        (v) => ({ icon: '🛠️', text: `+${v} building berth${v === 1 ? '' : 's'}`, short: `+${v} berth${v === 1 ? '' : 's'}` }),
    autoExpand:     () => ({ icon: '🚀', text: 'Mature colonies launch their own arks', short: 'self-expansion' }),
    comfort:        (v) => ({ icon: '🛋️', text: `+${v} comfort on every ship`, short: `+${v} comfort` }),
    shipSpeed:      (v) => ({ icon: '⚡', text: `Every ship ×${v} cruise speed`, short: `speed ×${v}` }),
    hullIntegrity:  (v) => ({ icon: '🛡️', text: `Every hull ×${v} tougher`, short: `hull ×${v}` }),
    colonyBuild:    (v) => ({ icon: '👷', text: `Colony construction crews ×${v}`, short: `crews ×${v}` }),
    dataSurvey:     (v) => ({ icon: '🧭', text: `Survey data ×${v}`, short: `🧭 data ×${v}` }),
    dataVoyage:     (v) => ({ icon: '🧪', text: `Voyage data ×${v}`, short: `🧪 data ×${v}` }),
    dataSettle:     (v) => ({ icon: '🌱', text: `Settlement data ×${v}`, short: `🌱 data ×${v}` }),
  };

  // The two fx that touch a ship's stats are capped at their call sites, so
  // the label has to say so — otherwise a fifth stacking speed tech reads as
  // a purchase when it is a rounding error.
  const FX_CAP = {
    shipSpeed:  () => `capped at ×${SE.BALANCE.ship.techSpeedMax}`,
    comfort:    () => `capped at +${SE.BALANCE.ship.techComfortMax}`,
    programmes: () => `${SE.BALANCE.research.slotsMax} fronts in all, and each extra front costs ${Math.round(SE.BALANCE.research.parallelTax * 100)}% of the total output`,
  };

  SE.techFxAgg = function (key) {
    for (const cls of ['max', 'min', 'sum', 'mult']) {
      if (SE.TECH_FX_CLASS[cls].includes(key)) return cls;
    }
    return null;
  };

  // "replaces" vs "stacks" — the single most important thing a card can say
  // and the one it never said.
  SE.techFxAggNote = function (key) {
    const agg = SE.techFxAgg(key);
    const cap = FX_CAP[key] ? `, ${FX_CAP[key]()}` : '';
    if (agg === 'max' || agg === 'min') return 'best value wins — a later tier replaces this';
    if (agg === 'sum') return `adds — never replaced${cap}`;
    if (agg === 'mult') return `multiplies — never replaced${cap}`;
    return '';
  };

  // One rendered effect: { key, icon, text, agg, note }. Unknown keys return
  // null rather than inventing a sentence, so a new fx key added without a
  // label here shows up as MISSING in the harness instead of silently
  // vanishing off the card.
  SE.techFxLabel = function (key, val) {
    const f = FX_LABEL[key];
    if (!f) return null;
    const o = f(val);
    return { key, icon: o.icon, text: o.text, short: o.short || o.text,
      agg: SE.techFxAgg(key), note: SE.techFxAggNote(key) };
  };

  SE.techEffects = function (tech) {
    const out = [];
    for (const k of Object.keys(tech.fx || {})) {
      const lab = SE.techFxLabel(k, tech.fx[k]);
      out.push(lab || { key: k, icon: '❓', text: `MISSING LABEL: ${k} = ${tech.fx[k]}`,
        short: `MISSING: ${k}`, agg: null, note: '' });
    }
    return out;
  };

  // Flat text, for the log line and the harness.
  SE.techEffectText = function (tech) {
    return SE.techEffects(tech).map(e => `${e.icon} ${e.text}`).join(' · ');
  };

  // ---- what a tech OPENS ----
  // Parts (hulls/drives/modules reference techs via techReq), and — new, and
  // previously invisible on 14 techs — the Sol site stages and Deep Space
  // Works station stages this tech is the key to. `com3` alone opens four of
  // them and the card used to say nothing at all.
  const unlockCache = {};
  SE.techUnlockDetails = function (techId) {
    if (unlockCache[techId]) return unlockCache[techId];
    const out = [];
    for (const h of SE.HULLS) {
      if (h.techReq !== techId) continue;
      out.push({ kind: 'hull', icon: '🛳️', name: h.name, slot: 'hull',
        meta: `yard ${h.yardReq} · ${SE.hullGrid(h).count} cells · ⛏️${h.costMat}`,
        effect: `🛡️ ${h.hullHp} hull · ×${h.speedMult} speed` });
    }
    for (const d of SE.DRIVES) {
      if (d.techReq !== techId) continue;
      out.push({ kind: 'drive', icon: '🔥', name: d.name, slot: 'drive',
        meta: `⛏️${d.costMat}`,
        effect: `⚡ ${(d.speedC * 100).toFixed(1)}% c cruise` });
    }
    for (const m of SE.MODULES) {
      if (m.techReq !== techId) continue;
      const sz = SE.moduleSize(m), area = SE.moduleArea(m);
      // An L-shaped part's bounding box lies about its size, and fitting the
      // frame is half of ship design — so say the cell count, always.
      const fit = area === sz.w * sz.h ? `${sz.w}×${sz.h}` : `${area} cells in ${sz.w}×${sz.h}`;
      out.push({ kind: 'module', icon: m.icon, name: m.name, slot: m.type,
        meta: `${m.type} · ${fit} · ⛏️${m.costMat}`,
        effect: SE.modFxLabel(m) });
    }
    for (const s of SE.SOL_SITES) {
      const stages = (SE.BALANCE.sol.sites[s.id] || {}).stages || [];
      stages.forEach((st, i) => {
        if (st.techReq !== techId) return;
        out.push({ kind: 'site', icon: s.icon, name: `${s.name} — ${s.stages[i]}`,
          slot: 'Sol', meta: `stage ${i + 1} · ⛏️${SE.fmtNum(st.mat)} · ${st.work} work`,
          effect: SE.siteStageDelta(s.id, i + 1).join(' · ') });
      });
    }
    for (const s of SE.STATIONS) {
      const stages = (SE.BALANCE.works.types[s.id] || {}).stages || [];
      stages.forEach((st, i) => {
        if (st.techReq !== techId) return;
        out.push({ kind: 'station', icon: s.icon, name: `${s.name} — ${s.stages[i]}`,
          slot: 'Works', meta: `stage ${i + 1} · ⛏️${SE.fmtNum(st.mat)} at haul ×1 · ${st.work} work`,
          effect: SE.stationStageDelta(s.id, i + 1).join(' · ') });
      });
    }
    return (unlockCache[techId] = out);
  };

  // Kept for the log line and anything that only wants names.
  SE.techUnlocks = function (techId) {
    return SE.techUnlockDetails(techId).map(u => u.name);
  };

  // ------------------------------------------------------------------
  // FIELD DATA — the evidence pools and what fills them
  // ------------------------------------------------------------------
  SE.newFieldPools = function () {
    const f = {};
    for (const k of SE.FIELDS) f[k.id] = 0;
    return f;
  };

  SE.fieldPools = function (state) {
    if (!state.field) state.field = SE.newFieldPools();
    return state.field;
  };

  SE.grantField = function (state, kind, amount) {
    if (!(amount > 0)) return 0;
    const f = SE.fieldPools(state);
    f[kind] = (f[kind] || 0) + amount;
    return amount;
  };

  // Per-year production of each kind. PURE ARITHMETIC over live state — it
  // takes no RNG draw, and it is the only place the rates are defined.
  //
  // Each kind is produced by a different half of the game, and each has a
  // FLOOR that Sol itself supplies (telescopes chart, Sol's traffic flies,
  // Sol's settlements live) — so nothing can deadlock, it can only be slow.
  SE.fieldRates = function (state) {
    const K = SE.BALANCE.knowledge;
    const fx = state.effects || {};

    // 🧭 survey — what the instruments and the probes bring in
    // Sol is flagged `surveyed` at generation and is NOT a probe's work —
    // it counts as charted (it is on the map) but never as a system anybody
    // went to. js/galaxy.js draws the same distinction for observatories.
    let charted = 0, surveyed = 0;
    for (const s of state.stars) {
      if (!SE.starKnown(s)) continue;
      charted++;
      if (s.surveyed && !s.isSol) surveyed++;
    }
    let watchLy = 0;
    for (const o of SE.observatories(state)) if (o.kind === 'station') watchLy += o.r;
    const survey = (charted * K.survey.perChartedYr
      + surveyed * K.survey.perSurveyedYr
      + watchLy * K.survey.perWatchLy) * (fx.dataSurvey || 1);

    // 🧪 voyage — ship-years in the dark, and the faster the more
    let voyage = K.voyage.solTrafficYr;
    for (const sh of state.ships) {
      if (sh.waiting) continue;
      voyage += K.voyage.perShipYr * (1 + K.voyage.speedBonus * (sh.speedC || 0));
    }
    voyage *= (fx.dataVoyage || 1);

    // 🌱 settle — colony-years lived, weighted by how hard the world is
    let settle = 0;
    for (const c of state.colonies) {
      const star = state.stars[c.starId];
      const hardship = 1 + K.settle.hardship * (1 - SE.clamp(star ? star.hab : 0.5, 0, 1));
      const scale = Math.pow(Math.max(1, c.population) / K.settle.popRef, K.settle.popExp);
      settle += K.settle.perColonyYr * hardship * scale;
    }
    const solPop = SE.solPopulation(state) + SE.worksPopulation(state);
    if (solPop > 0) settle += K.settle.solPopYr * Math.sqrt(solPop / 1e6);
    settle *= (fx.dataSettle || 1);

    return { survey, voyage, settle, charted, surveyed, watchLy, solPop };
  };

  // Called once per tick from SE.tick. RNG-free.
  SE.tickField = function (state, dt) {
    const r = SE.fieldRates(state);
    const f = SE.fieldPools(state);
    f.survey += r.survey * dt;
    f.voyage += r.voyage * dt;
    f.settle += r.settle * dt;
  };

  // ---- what a tech costs in evidence ----
  SE.techDataCost = function (tech) {
    return (tech && tech.data) || null;
  };

  SE.techDataPaid = function (state, tech) {
    const c = state.research.commissioned;
    return !!(c && c[tech.id]);
  };

  SE.techDataAffordable = function (state, tech) {
    const cost = SE.techDataCost(tech);
    if (!cost) return true;
    const f = SE.fieldPools(state);
    for (const k in cost) if ((f[k] || 0) < cost[k] - 1e-9) return false;
    return true;
  };

  // What is still missing, per kind — the Archive quotes this, and it is
  // what makes a locked frontier tech a to-do list instead of a wall.
  SE.techDataShortfall = function (state, tech) {
    const cost = SE.techDataCost(tech);
    if (!cost || SE.techDataPaid(state, tech)) return null;
    const f = SE.fieldPools(state);
    const out = {};
    let any = false;
    for (const k in cost) {
      const gap = cost[k] - (f[k] || 0);
      if (gap > 1e-9) { out[k] = gap; any = true; }
    }
    return any ? out : null;
  };

  // Years of the CURRENT rate needed to close the shortfall (Infinity if a
  // kind is not being produced at all). Purely informational.
  SE.techDataEta = function (state, tech) {
    const gap = SE.techDataShortfall(state, tech);
    if (!gap) return 0;
    const rates = SE.fieldRates(state);
    let worst = 0;
    for (const k in gap) {
      const rate = rates[k] || 0;
      if (!(rate > 0)) return Infinity;
      worst = Math.max(worst, gap[k] / rate);
    }
    return worst;
  };

  // ------------------------------------------------------------------
  // HOW MANY FRONTS — the Archive's own capacity
  // ------------------------------------------------------------------
  // Research used to be one programme at a time and the ordering was the
  // whole decision. It still is at the start: `slotsBase` is 1, `programmes`
  // is a SUM key neutral at 0, and NOTHING grants it until the Communications
  // spine and a Research Station do — so a game that has not built the
  // capacity runs exactly the single stream it always ran, arithmetic for
  // arithmetic.
  //
  // Breadth is never free. Splitting the output across n fronts costs
  // `parallelTax` of the TOTAL per extra front (n=1 → ×1.00 exactly, which
  // is what keeps the baseline byte-identical), and the remainder is split
  // evenly. Two roads at once always finish later than two roads in a row —
  // what you buy is not speed, it is not having to guess the order.
  SE.researchSlots = function (state) {
    const B = SE.BALANCE.research;
    let n = B.slotsBase + ((state.effects && state.effects.programmes) || 0);
    // Capacity is a place you built as much as a thing you learned: the
    // Deep Space Works' Research Stations count too (js/works.js `programmes`).
    if (SE.worksFx && state.works) n += (SE.worksFx(state).programmes || 0);
    return Math.max(1, Math.min(n, B.slotsMax));
  };

  // Total throughput at n fronts, as a fraction of the one-front rate.
  SE.researchParallelEff = function (n) {
    if (n <= 1) return 1;
    return Math.max(0, 1 - SE.BALANCE.research.parallelTax * (n - 1));
  };

  SE.activeResearch = function (state) {
    return (state.research && state.research.active) || [];
  };

  SE.researchProgress = function (state, techId) {
    return (state.research.banked && state.research.banked[techId]) || 0;
  };

  // ------------------------------------------------------------------
  // COMMISSIONING & PROGRESSION
  // ------------------------------------------------------------------
  // Commissioning spends the field data, binds the doctrine, and puts the
  // tech on a front. Sim-side, DOM-free, RNG-free — the harness and the UI
  // call exactly this.
  //
  // With one slot (the default, and every pre-existing harness scenario) this
  // is the old function: calling it while something else is under way
  // REPLACES that programme and the displaced one keeps its banked points.
  SE.startResearch = function (state, techId) {
    const t = SE.techById[techId];
    if (!t || !SE.canResearch(state, t)) return false;
    const r = state.research;
    if (r.active.includes(techId)) return true;

    if (!r.commissioned) r.commissioned = {};
    if (!SE.techDataPaid(state, t)) {
      const cost = SE.techDataCost(t);
      if (cost) {
        const f = SE.fieldPools(state);
        for (const k in cost) f[k] = Math.max(0, (f[k] || 0) - cost[k]);
      }
      r.commissioned[t.id] = true;
      if (t.doctrine) {
        const d = SE.doctrineById[t.doctrine];
        const lost = SE.doctrineRivals(t).map(x => x.name).join(', ');
        SE.log(state, 'milestone',
          `${d ? d.icon : '⚖️'} DOCTRINE — the Assembly commits to ${t.name}.`
          + (lost ? ` ${lost} will not be pursued, now or ever.` : ''));
      }
    }

    const slots = SE.researchSlots(state);
    if (r.active.length < slots) r.active.push(techId);
    else r.active[r.active.length - 1] = techId;   // the newest front yields
    if (r.banked[techId] === undefined) r.banked[techId] = 0;
    return true;
  };

  // Set a programme aside. The points already spent on it stay banked
  // against its id forever — nothing is lost, the front is simply freed.
  SE.stopResearch = function (state, techId) {
    const r = state.research;
    const i = r.active.indexOf(techId);
    if (i < 0) return false;
    r.active.splice(i, 1);
    return true;
  };

  // ------------------------------------------------------------------
  // THE ROAD — a queue, not an autopilot
  // ------------------------------------------------------------------
  // Every prerequisite of `techId` that is not already researched, in an
  // order that always satisfies its own dependencies. Includes the target.
  SE.techRoadTo = function (state, techId) {
    const out = [], seen = {};
    const walk = (id) => {
      if (seen[id]) return;
      seen[id] = true;
      const t = SE.techById[id];
      if (!t || state.researched.includes(id)) return;
      for (const rq of (t.req || [])) walk(rq);
      out.push(id);
    };
    walk(techId);
    return out;
  };

  // Is this road walkable at all, or does it cross something foreclosed or
  // still undiscovered? The Archive says so before the player queues it.
  SE.techRoadBlocked = function (state, ids) {
    for (const id of ids) {
      const t = SE.techById[id];
      if (!t) return `${id} is not a programme`;
      if (SE.techForeclosed(state, t)) return `${t.name} was foreclosed by a doctrine already taken`;
      if (!SE.techVisible(state, t)) return `${t.name} is not on the tree yet`;
    }
    return null;
  };

  SE.queueResearch = function (state, ids) {
    const r = state.research;
    r.queue = ids.filter(id => SE.techById[id] && !state.researched.includes(id));
    r.queueStalled = null;
    SE.fillResearchSlots(state);
    return r.queue.length;
  };

  SE.clearResearchQueue = function (state) {
    state.research.queue = [];
    state.research.queueStalled = null;
  };

  SE.dequeueResearch = function (state, techId) {
    const q = state.research.queue;
    const i = q.indexOf(techId);
    if (i >= 0) q.splice(i, 1);
    state.research.queueStalled = null;
  };

  // Pull from the head of the road into every free front. The queue is
  // ORDERED and it stops at the first thing it cannot start — so a chain
  // whose evidence has not arrived waits in plain sight instead of being
  // silently skipped over.
  //
  // It will not commit a DOCTRINE. A fork is the one research decision the
  // game asks for out loud, and an autopilot must never answer it: the queue
  // parks there, says so once, and waits for the Director.
  SE.fillResearchSlots = function (state) {
    const r = state.research;
    if (!r.queue) r.queue = [];
    const slots = SE.researchSlots(state);
    while (r.active.length < slots && r.queue.length) {
      const id = r.queue[0];
      if (state.researched.includes(id) || r.active.includes(id)) { r.queue.shift(); continue; }
      const t = SE.techById[id];
      if (t && t.doctrine && !SE.techCommitted(state, id)) {
        if (r.queueStalled !== id) {
          r.queueStalled = id;
          const d = SE.doctrineById[t.doctrine] || { icon: '⚖️', name: t.doctrine };
          SE.log(state, 'research',
            `${d.icon} The road reaches ${d.name} and stops. ${t.name} is a fork — the Assembly will not commit to it without being asked.`);
          SE.notify(state, `The research road waits on ${d.name}`, 'warn');
        }
        return;
      }
      if (!SE.startResearch(state, id)) { r.queueStalled = id; return; }
      r.queue.shift();
      r.queueStalled = null;
    }
  };

  SE.tickResearch = function (state, points) {
    const cap = SE.researchStockpileCap(state);
    const r = state.research;
    SE.fillResearchSlots(state);

    if (!r.active.length) { r.stockpile = Math.min((r.stockpile || 0) + points, cap); return; }
    if (r.stockpile) { points += r.stockpile; r.stockpile = 0; }

    // The tax and the split. At one front both are identities.
    const n = r.active.length;
    const share = points * SE.researchParallelEff(n) / n;

    let overflow = 0;
    // Iterate over a copy: a completing programme leaves `active` mid-loop.
    for (const id of r.active.slice()) {
      const t = SE.techById[id];
      if (!t) { SE.stopResearch(state, id); continue; }
      const banked = (r.banked[id] || 0) + share;
      if (banked >= t.cost) {
        overflow += banked - t.cost;
        r.banked[id] = 0;
        SE.stopResearch(state, id);
        state.researched.push(t.id);
        state.effects = SE.computeEffects(state.researched);
        // The log line says what was GAINED, rendered from fx and unlock data
        // — never from the flavour text, which no longer carries numbers.
        const bits = [SE.techEffectText(t)].filter(Boolean);
        const unlocks = SE.techUnlocks(t.id);
        if (unlocks.length) bits.push(`Unlocked: ${unlocks.join(', ')}`);
        const extra = bits.length ? ` — ${bits.join(' · ')}.` : '';
        SE.log(state, 'research', `🔬 Research complete: ${t.name}. ${t.desc}${extra}`);
        SE.notify(state, `Research complete: ${t.name}`, 'good');
      } else {
        r.banked[id] = banked;
      }
    }
    // A finished programme frees a front, so the road advances the same tick
    // it opens up — otherwise every completion would waste a year.
    SE.fillResearchSlots(state);
    if (overflow > 0) r.stockpile = Math.min(overflow, cap);
  };

  // ------------------------------------------------------------------
  // TREE SHAPE — one definition, used by the Archive and the harness
  // ------------------------------------------------------------------
  // Techs of a branch at a tier, spine first. The Archive stacks these in
  // one grid cell, which is what lets a branch hold more than one node per
  // row without the tiers falling out of alignment across columns.
  SE.techsAt = function (state, branch, tier) {
    return SE.TECHS.filter(t => t.branch === branch && t.tier === tier
      && (!t.hidden || !state || SE.techVisible(state, t)))
      .sort((a, b) => (b.spine ? 1 : 0) - (a.spine ? 1 : 0));
  };

  SE.techMaxTier = function () {
    let m = 1;
    for (const t of SE.TECHS) m = Math.max(m, t.tier);
    return m;
  };

  // The road the harness (and any "what if" readout) takes through the
  // forks when nobody has chosen. Deliberately the CONSERVATIVE side of
  // each doctrine — the one that moves the pre-Phase-7 pacing tables least
  // — so the reference numbers stay legible. Overridable per call.
  SE.DOCTRINE_DEFAULT = {
    runs: 'prop_cold', yards: 'struct_std', decks: 'hab_sanct',
    lifeways: 'bio_yield', output: 'ind_speed', antenna: 'com_eye',
  };

  // Every tech up to `maxTier` reachable on ONE road: hidden techs excluded
  // (they are not on the tree until found) and exactly one side of every
  // doctrine taken. This is what "all tech" means now — there is no state
  // in which a Director holds both halves of a fork.
  SE.techPath = function (maxTier, picks) {
    const chosen = Object.assign({}, SE.DOCTRINE_DEFAULT, picks || {});
    return SE.TECHS.filter(t => {
      if (t.tier > maxTier) return false;
      if (t.hidden) return false;
      if (t.doctrine) return chosen[t.doctrine] === t.id;
      return true;
    }).map(t => t.id);
  };

  // The highest spine tier fully researched in a branch — the number the
  // Assembly's tech-tier directives and the harness both read.
  SE.branchTier = function (state, branch) {
    let n = 0;
    for (const t of SE.TECHS) {
      if (t.branch !== branch || !t.spine) continue;
      if (state.researched.includes(t.id)) n = Math.max(n, t.tier);
    }
    return n;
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

})(window.SE);
