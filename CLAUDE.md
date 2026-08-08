# CLAUDE.md — development guide for SpaceExpander

This game is built by Claude AI sessions. This file is the orientation every
session should read FIRST. It explains the architecture, the design
philosophy, the invariants that must not break, and — most importantly — how
to verify changes numerically before shipping them.

## What this game is

A slow, deliberate **simulation** of humanity's thousand-year expansion to
nearby stars. No FTL. Generation ships take decades to centuries. It is NOT
an arcade/idle game: numbers are small, growth is human-scale, and outcomes
emerge from interacting systems rather than scripted timers.

## The golden rules

1. **All tuning numbers live in `SE.BALANCE` (top of `js/data.js`).**
   Rebalancing must never require editing formulas in other files. If you
   find a magic number in a formula, that's a bug — move it into `SE.BALANCE`.
2. **Verify balance changes with the headless harness, not by feel:**
   ```
   node tools/headless.js            # all reports
   node tools/headless.js colony     # one report (earth|ships|colony|voyage|
                                     #   speed|decisions|directives|focus|
                                     #   projects|demography|survey|
                                     #   autodirectives|sol|stations|comms)
   node tools/headless.js --seed 99  # different RNG seed
   ```
   Reports share ONE seeded RNG stream, so a new scenario inserted mid-file
   shifts every later report's numbers. Append new reports at the END.
   It runs the real simulation code in Node and prints pacing tables
   (Earth economy, research timelines, colony lifecycles, voyage survival,
   real-time pacing). Add a scenario to it when you add a system.
3. **Prefer emergence over scripts.** Colony self-sufficiency is not a
   timer; it's food production vs population. Population growth is not a
   rate; it's births minus deaths from an age-structured model. When adding
   features, follow this pattern.
4. **`node --check js/*.js` before finishing.** The game is plain browser JS
   (no build step, no modules) — a syntax error kills the whole page.
5. **Saves are disposable.** Bump `SE.SAVE_VERSION` (top of `js/data.js`,
   the single source of truth) whenever the state shape changes — and stop
   there. **Do NOT write migrations.** `deserialize` refuses any save whose
   version isn't current and the player starts a new game. Development moves
   too fast for backward compatibility to be worth its weight; never let
   "an old save must still load" constrain a design change.

## Architecture

Plain JS, no dependencies, no build. `index.html` loads scripts in strict
order into a single `window.SE` namespace:

```
util.js        helpers, seeded RNG, formatting          (no deps)
data.js        SE.BALANCE ← ALL tuning · stars · SHIP PARTS (hulls/drives/
               modules) · tech DAG · SOL SITES · events · SE.CONST
demography.js  cohort population model (SE.demo.*)      ← the heart of the sim
galaxy.js      procedural galaxy from seed + THE FOG OF WAR (star knowledge,
               observatories, spectral-class priors)
tech.js        research state, effect aggregation, part availability
sol.js         SOL SYSTEM DEVELOPMENT — the sites (Luna/Mars/Belt/…), their
               stages, Sol's construction output, site events
works.js       THE DEEP SPACE WORKS — megaprojects at OTHER STARS: anchors,
               remoteness (haul/reach), station fx, one galaxy-wide queue
comms.js       LIGHT LAG — signal speed, the report mirror, dispatches, the
               outbound order queue. NOTHING you know about a distant place
               is current (Phase 6)
decisions.js   interactive decision events (queue/resolve/expire framework)
               + THE COMMAND WINDOW (who is close enough to be consulted)
history.js     yearly stat sampling (adaptive decimation) + persistent chronicle
directives.js  Assembly directives: offers, progress tracking, rewards
ship.js        frame-grid ship design (SE.designStats, SE.packDesign —
               deterministic, RNG-free), shipyard, construction, voyages,
               supply routes, arrivals
colony.js      colony food economy, infra, growth, focus policies,
               PROJECTS (labour-built installations), self-expansion
sim.js         game state factory + master tick + speed control
render.js      canvas star map (browser only)
save.js        localStorage + export/import, SAVE_VERSION (browser only)
ui.js          all panels/modals/input (browser only)
main.js        bootstrap + rAF loop (browser only)
```

## Ships are DESIGNED from parts on a FRAME GRID (js/ship.js + data.js)

There is no "build colony ship" button. A design is
`{ hullId, driveId, modules: {moduleId: count}, layout: [{id,x,y,rot}] }`:

- **Hulls** (`SE.HULLS`) carry a `grid` — rows of `'X'` cells forming a
  distinct silhouette per chassis (Skiff dart 8 cells → Grand Ark lens
  112 cells) — plus base integrity and a speed factor (big hulls are
  slow). Each hull is gated by **Earth's shipyard level** (`hull.yardReq`
  vs `state.shipyard`) AND by tech (`hull.techReq`).
- **Drives** (`SE.DRIVES`) set base cruise speed;
  ship speed = drive × hull × (1 + summed module `speedBoost`, capped by
  `BALANCE.ship.speedBoostMax`).
- **Modules** (`SE.MODULES`) each occupy a `shape` (same `'X'`-mask format,
  rotatable): habitats carry colonists (ship comfort = capacity-weighted
  average of hab comfort + amenity bonuses), cargo holds supplies,
  life-support cuts en-route consumption, armor adds hull HP and mishap
  resistance, a survey core makes a probe. Aux/util parts add `speedBoost`
  (sails, boosters, astrogation), `repair` (engineering bay heals hull/yr
  en route) and `researchPerYr` (relay array; flows through
  `SE.earthRates` → `tickResearch`). **Advanced parts are often smaller
  for the same job** (deflector 2×1 vs whipple 1×3, compression silo 2×2
  vs bulk hold 2×3) — Tetris-fitting the frame is part of ship management.
- **Fitting is enforced**: `SE.designStats` honors a valid hand-made
  `layout`, else calls `SE.packDesign` — a deterministic cell-driven
  backtracking packer (**zero RNG draws**, bounded by
  `BALANCE.ship.packNodeBudget`) — and reports a `problems[]` entry when
  the loadout physically can't fit. `SE.layoutPlaceOne` appends one part
  first-fit; `SE.hullGrid` / `SE.moduleCells(m, rot)` / `SE.moduleRots`
  are the parsed-geometry helpers (cached on the static part objects).
- **Role is emergent** from parts: habitats → colony ship, survey core →
  probe, otherwise freighter. `SE.presetDesign(state, role)` auto-fits the
  best researched parts grid-aware (cascading to smaller habs/holds as the
  frame fills; used by the UI presets, colony self-expansion and the
  harness).
- The **shipyard** is upgraded with materials (`SE.upgradeShipyard`), capped
  by Structures tech (`fx.yardMax`); slipways scale with yard level. A fresh
  game (yard 1) can only lay down Skiffs — probes first, then invest.
- The designer UI (ui.js) is a place-rotate-click puzzle: pick a part from
  the palette, `R` rotates, click the frame to place, click a placed part
  to pick it up, Auto-fit repacks. The frame grid render IS the chassis
  art — every hull looks different because its mask is different.

## Earth's economy is FLAT — Sol is where growth comes from (js/sol.js)

There are no "Industry +1 / Agri +1 / Labs +1" buttons any more. Earth
contributes three fixed numbers (`BALANCE.earth.baseMaterials` 27.5 /
`baseSupplies` 32.5 / `baseResearch` 4.8 — exactly the old starting rates)
and **every increase after that is a place you built**:

```
materials = (earthBase + Σ site materials) × Π site output × fx.production × mod
supplies  = (earthBase + Σ site supplies ) × Π site output × fx.production × mod
research  = (earthBase + Σ site research ) × Π site output × fx.research   × mod
            + colony research + ship relay research
```

Ten sites (`SE.SOL_SITES` flavour ↔ `SE.BALANCE.sol.sites` numbers, same
ids, one entry per stage in the same order), 3–4 stages each:

| Site | Lean | First stage needs |
|---|---|---|
| 🛰️ Earth Orbit | research · ship construction | — open at start |
| 🌙 Luna | **Sol construction speed** | — open at start |
| 🔴 Mars | supplies · people | — open at start |
| ⛏️ The Belt | materials | Asteroid Mining |
| ☁️ Venus | people · research | Rotational Habitats |
| 🌑 Mercury | energy (output ×) | Lunar Mass Drivers |
| 🪐 Jovian System | supplies · research | Fusion Torch Drives |
| 💍 Saturnian Reach | materials · supplies | Magnetoplasma Sails |
| ❄️ Kuiper Frontier | research · **survey horizon** | Laser Relay Chains |
| ☀️ Dyson Swarm | energy (late, huge) | Dyson Swarm Seeds + Mercury II |

A stage costs **materials at commission** (Earth ships the hardware) and then
**work**, paid out of Sol's construction output over the years that follow —
the colony-project pattern, one queue, only the head is worked on:

```
SE.solBuildOutput = BALANCE.sol.buildBase × fx.buildSpeed × Π site `build`
```

Stage fx are the site's **absolute total at that stage** (monotonic within a
site, so there is nothing to aggregate there). Across sites:
`materials/supplies/research/pop` SUM, `output/build/yard/telescope`
MULTIPLY. `yard` cuts ship build time in `SE.designStats`; `telescope`
widens **Sol's own** vantage point only (js/galaxy.js); `pop` counts into
`SE.totalOffworldPop`, so Sol's settlements show up in the offworld tile,
the history graphs and the Assembly's "souls offworld" directives.

Four invariants:

1. **A game that develops nothing in Sol is bit-identical to pre-Phase-4.**
   Every summed key is 0, every multiplied key is ×1, and `SE.tickSol` takes
   **no RNG draw at all** until at least one site stands. Every pacing table
   in the harness must stay byte-for-byte the same — `diff` it.
2. **Luna is the compounding pick and must stay that way.** Its lean is the
   construction term itself, so it barely shows in its own column; the
   `sol` report's "Luna question" table (the same 34 stages in three orders,
   construction only, RNG-free) is where it has to pay for itself: Luna
   first finishes the programme in ~340 years, Luna last in ~560.
3. **Build capacity, not materials, is the century-scale bottleneck.** That
   is what makes the ORDER of development a decision. If a tuning change
   makes materials the binding constraint, every priority collapses into the
   same game.
4. **Sol events roll only where something was built**, and their severity is
   rolled at queue time (decision discipline, see below).

Entry points (all sim-side, DOM-free): `SE.solFx`, `SE.solBuildOutput`,
`SE.siteStatus`, `SE.commissionSite`, `SE.abandonSite`, `SE.siteEta`,
`SE.siteStageDelta`, `SE.solPopulation`, `SE.tickSol`. ui.js `solBlock` /
`sitePanel` render it, render.js `drawSolInset` / `R.solInsetLayout` draw the
zoomed-in system (Sun, orbits, one body per site, development pips) whenever
Sol or a site is selected — `R.pick` hit-tests the same layout, so clicking a
body selects `{type:'site', id}`.

**The inset is the one piece of UI laid out by arithmetic instead of CSS**, so
it is the one piece that can silently put a body outside its own panel. Its
rules: it fills the free strip between the two side panels (`INSET` in
render.js — capped at 980×560, centred in what is left, hidden entirely below
500px of free width because ten labels cannot be read in less); every distance
in it scales off `L.scale`; the outermost orbit is bounded by the panel's
half-width minus a label so the WHOLE ellipse is inside the frame; orbit radii
run through a power curve because the raw `orbit` values crowd Dyson/Mercury/
Earth Orbit into the Sun; and `placeLabels` gives each name and pip row the
first free spot around its body (above / below / beside), so authored `ang`
values can never make two labels collide. Verify with
`node tools/insetcheck.js` (`-v` for every body) — it runs the real layout
function in Node at eight window sizes, fresh and fully developed, and fails
on anything outside the frame, any label overlap, and any two bodies closer
than the click radius. Run it after touching the inset or adding a site.

**The inset closes.** It covers a strip of star map, so selecting Sol must not
cost the player the sky: `R.solInsetHidden` (render.js) collapses it to a
`🪐 Sol system` chip drawn in the same corner as the ✕ that closed it, and
`R.solInsetLayout` returns null while it is hidden — so drawing, hit-testing
and the click-blocking frame all switch off together and can never disagree.
`R.solInsetToggle` is the geometry of that one control in BOTH states (it hangs
off `insetFrame`, the position the inset would occupy either way), `R.pick`
returns `{type:'inset-toggle'}` for it, and ui.js's mouseup intercepts that
type before it can be assigned to `state.selected`. The same switch is offered
in the panel (`insetToggleBtn` in `solBlock`, and a button on `sitePanel`),
guarded by `R.solInsetAvailable` so it is not offered when the window is too
narrow to hold a chart at all. **It is a VIEW preference, not sim state** — it
lives in render.js, never in `state`, so nothing is saved, no `SAVE_VERSION`
moves, and `tools/insetcheck.js` (which never sets it) still measures the
open layout.

## Megaprojects stand at OTHER STARS — and DISTANCE is the cost (js/works.js)

Sol answered "what do I do for the first thirty years". The **Deep Space
Works** answers "what do I do once the ships fly themselves". A **station**
is deliberately the *same machinery* as a Sol site — a named place, staged,
gated by tech, paid in materials at commission and then in **work** over the
years, with absolute-per-stage fx aggregated across everything built. There
is no third construction system. What makes it a different *game* is that it
stands at a star:

```
remoteness = ly to the nearest ANCHOR, minus that anchor's own pull
haul  = 1 + remoteness/haulRefLy    ← × the materials the stage costs
reach = 1/(1 + remoteness/reachHalfLy) ← × the work rate of the crews there
```

**Anchors are the things you already built**: Sol (2 ly of pull), every
colony (6 ly), every system already carrying a station (3 ly + its
Communication Arrays' `link`). So the programme creeps outward in a **chain**,
and a relay is literally a machine for making the next system closer. **Only
one stage in the whole galaxy is worked on at a time** (the head of
`state.works.queue`) — choosing what the programme does this decade is the
entire late-game decision, exactly as in Sol.

Eight stations (`SE.STATIONS` flavour ↔ `SE.BALANCE.works.types` numbers,
same ids, one entry per stage in the same order), 3 stages each:

| Station | Lean | First stage needs |
|---|---|---|
| 🔭 Watchtower | **survey horizon** — the only way to chart the far map | Laser Relay Chains |
| 🏬 Waystation | cargo actually landed, nearby | Lunar Mass Drivers |
| 🛡️ Patrol Station | safer crossings along the lane | Modular Megastructures |
| ⛰️ Mass Driver Array | **speed for passing ships** | Magnetoplasma Sails |
| 📡 Communication Array | **logistics reach** (`link`) · research | Quantum Buoy Network |
| 🔬 Research Station | research home to Earth | Quantum Buoy Network |
| 🔨 Frontier Shipyard | ship construction · slipways | Orbital Drydocks |
| 🛞 Orbital Ring | **construction speed** · millions of people | Nanofactory Yards |

fx aggregate three different ways, and which list a key is on IS its
semantics (`FX_SUM` / `FX_MULT` / `FX_SPATIAL` at the top of works.js):

- **SUM, globally** — `materials`/`supplies`/`research`/`pop`/`slipway`.
- **MULT, globally** — `works` (Ring: × the works construction output) and
  `yard` (× ship build speed). Every star could carry one, so these are the
  only multipliers in the game with no natural ceiling: both are **capped**
  (`worksMultMax` 6, `yardMultMax` 3) via `SE.worksRingMult` /
  `SE.worksYardMult`. Past the cap a Ring is still a city, it just stops
  making things faster. Sol needs no such guard — there is one Luna.
- **SPATIAL** — never aggregated globally; asked for at a *place* and
  answered by the stations in range. `lane`/`guard` along a voyage's path
  (`SE.worksLane`, within `laneLy`), `deliver` around a colony
  (`SE.worksDeliveryAt`, within `depotLy`), `watch` as a vantage point
  (`SE.worksWatchers` → `SE.observatories`), `link` as anchor pull.

Five invariants:

1. **A galaxy with no station is bit-identical to pre-Phase-5, and
   js/works.js takes NO RNG DRAW, EVER.** There are no station events. Every
   summed key is 0, every multiplied key ×1, every spatial key neutral. Prove
   it with `diff`, not by eye — the first 692 lines of the harness output
   must be byte-for-byte the baseline.
2. **Distance must stay the binding constraint.** If a tuning change makes a
   200 ly system as cheap to build at as a 10 ly one, the chain, the relays
   and the whole geography of the phase collapse into "click the best system".
   The `stations` report's distance table is the regression test.
3. **A relay is an investment in every project PAST it, never a shortcut for
   the first one.** The harness proves both halves: the relay plan reaches
   one target at ~35% of the materials and ~24% of the time *once the relays
   stand*, and ~1.5× the total for that single building. Relays pay along
   their own bearing and nowhere else — the report says so with numbers.
4. **Lanes compound; a corridor beats one excellent facility.** `lane`
   multiplies and `guard` sums across every station within `laneLy` of the
   path, both capped. The lane is resolved **once, at launch** — a driver
   finished mid-crossing does not reach back and rescue a ship already
   flying, which also keeps a ship's stats an honest snapshot of its
   departure.
5. **Stations stand at charted stars, never at Sol.** `SE.stationSiteOk`
   gates on `SE.starKnown` and excludes Sol, whose own track is
   `SE.SOL_SITES`. A Watchtower may stand at an *unsurveyed* system — and
   still cannot quote a habitability. Probing is still the game.

Entry points (all sim-side, DOM-free): `SE.worksFx`, `SE.stationFxAt`,
`SE.worksOutput`, `SE.worksAnchors`, `SE.worksRemoteness`, `SE.worksReach`,
`SE.worksHaul`, `SE.stationCost`, `SE.stationStatus`, `SE.commissionStation`,
`SE.abandonStation`, `SE.stationEta`, `SE.worksPopulation`, `SE.worksLane`,
`SE.worksDeliveryAt`, `SE.worksWatchers`, `SE.tickWorks`. ui.js `worksBlock`
(on Earth's panel) and `stationBlock` (on every star's panel) render it;
render.js `drawStationMarks` draws a crown of glyphs on each system that
carries anything, with a progress arc on the stage under construction, and
`drawStationRanges` draws the lane/depot/watch radii of the SELECTED system —
those radii are the only reason to prefer one system over another and are
otherwise invisible.

Reference numbers (seed 1234, endgame: all tech, Sol fully developed):

| | |
|---|---|
| Works output at an established system | 5.4 work/yr (endgame) · 1.5 (mid-game) · 17.6 with two Rings |
| A 40-work stage 0 / 20 / 80 ly out | 7 / 20 / 56 yrs endgame (×1.00 / ×1.80 / ×4.20 materials) |
| One of everything, everywhere | 72.3k materials · 1,233 work · at haul ×1 |
| A Field Laboratory 68 ly out, direct | 2,901 mat · 29 yrs |
| …the same, after a 3-relay chain | 1,009 mat · 7 yrs (chain itself: 3,315 mat, 27 yrs) |
| The chain's effect on its own bearing | frontier median 23.9 ly out, vs 39.1 direct (whole sky: unmoved) |
| 1 / 3 / 6 systems fully built | 1,515 / 2,257 / 3,371 research/yr · 2.6M / 7.8M / 15.7M souls |
| A 90 ly Grand Ark crossing | 703 yrs · 532 with one Great Driver · 351 with a 3-driver corridor (cap) |
| Charted with com4 alone / + one Far Horizon Array | 48 / 175 → **102 / 175** |

## Communication is NOT instant — you manage a memory (js/comms.js)

Sol is where the Director stands. Everywhere else is a **dated report**. What
Earth knows about a colony is what that colony looked like when the signal
left; what Earth tells a colony is a letter that lands years after it was
written. One number does all of it:

```
lagYrs  = distanceLy(Sol → place) / signalC
signalC = fx.signal × relay boost along the path × the colony's own Relay Array
```

`fx.signal` is a MAX-aggregated Communications-branch key and starts **below
c** — an unaided store-and-forward laser link does not travel as the crow
flies. It reaches true lightspeed at the quantum buoys, and only the two
exotic tiers pass it:

| | none | com1 | com2 | com3 | com4 | com5 |
|---|---|---|---|---|---|---|
| signal | 0.55c | 0.70c | 0.85c | **1.00c** | 1.60c | 3.00c |
| 15 ly, one way | 27 yrs | 21 | 18 | 15 | 9 | 5 |
| 60 ly, one way | 109 yrs | 86 | 71 | 60 | 38 | 20 |

**Communication Arrays** (the `array` station, js/works.js) carry the SPATIAL
fx key `relay`: every array within `BALANCE.comms.relayLy` of a message's path
COMPOUNDS, capped by `relayMax` — the exact rule that governs a driver `lane`
along a voyage, so a corridor beats one magnificent facility and three arrays
reach the cap. A sixth **colony project**, 📡 Relay Array, is the colony's
own transmitter (`signal` ×1.35) and stacks with the corridor.

### The three pipes (all delivered by `SE.tickComms`)

```
reports  the MIRROR. Every colony/ship transmits a snapshot of itself on a
         cadence that scales with its OWN lag, so the number in flight per
         source is bounded however far out it is. SE.colonyReport /
         SE.shipReport are the ONLY door a panel may use.
mail     DISPATCHES. SE.logFrom(state, src, kind, msg, toast) — filed under
         the year Earth HEARD it, stamped with the year it was sent. The
         toast rides along, or the alert would outrun its own explanation.
orders   the OUTBOUND pipe. SE.issueOrder(state, kind, args) — focus policy,
         a colony project, a decision answer. Applied on arrival by calling
         the SAME immediate functions everything else calls.
```

### The command window — comms buys AGENCY, not just information

Every `SE.DECISIONS` def carries a `window`: how long the situation can wait
for Earth. If the round trip fits, the Director is asked when the news arrives
and the answer applies a further lag later. **If it does not fit, the people on
the ground take the default and Earth reads about it years later** —
deliberately the same code path headless takes, `SE.uid()` skip included.

| Crisis | Can wait | Earth is consulted out to… (no tech → com5) |
|---|---|---|
| 📢 Colonial unrest | 30 yrs | 8.3 → 11 → 13 → 15 → 24 → 45 ly |
| ✊ Unrest aboard | 25 yrs | 6.9 → 8.8 → 11 → 13 → 20 → 38 ly |
| 🦠 Epidemic | 12 yrs | 3.3 → 4.2 → 5.1 → 6.0 → 9.6 → 18 ly |
| 🔥 Drive malfunction | 8 yrs | 2.2 → 2.8 → 3.4 → 4.0 → 6.4 → 12 ly |

Read it as *"the Director's writ runs to HERE and no further."* A relay
corridor extends every row along its own bearing. A ship near Sol can be
commanded and then passes out of reach mid-voyage — that gradient is free.

### Five invariants

1. **js/comms.js takes NO RNG DRAW, EVER** (the works.js discipline). Ids come
   from `state.comms.seq`, never `SE.uid`.
2. **The SIMULATION is untouched.** Economy, demography, food, construction and
   the freighter loop all read LIVE state. Only the *view*, the *orders* and
   the *decision routing* changed. Proof, and the way to re-prove it: remove
   the `relay_array` entry from `SE.PROJECTS`, run the harness and `diff` —
   every number in every pre-Phase-6 report is byte-identical, and the only
   textual change is the station catalogue widening for the new `relay` fx.
   (With the project in, the `projects` report gains a sixth scenario, which
   shifts the shared RNG stream for every report after it. That is the
   documented golden-rule hazard, not a balance change.)
3. **Headless is unchanged by construction.** It installs no
   `SE.onDecisionQueued`, so it never issues an order and already takes every
   default; the local-authority branch is the path it was already on.
4. **The existing entry points stay IMMEDIATE.** `SE.setColonyFocus`,
   `SE.commissionProject`, `SE.abandonProject` are still the direct, RNG-free,
   DOM-free functions the harness and colony self-expansion call.
   `SE.issueOrder` is a *wrapper* the UI uses — never a replacement.
   (`SE.commissionProject` takes an optional 4th `prepaid` argument, set only
   by comms when an order lands: Earth already paid, sized to the report it
   had at the time, and the colony still owes the work its real size demands.
   Called with three arguments it behaves exactly as it always did.)
5. **Sol has no lag and must never grow one.** It is the one place the Director
   is actually present.

### What is deliberately NOT lagged

- **Trajectories.** Earth can integrate a ballistic path perfectly; it cannot
  see how the crew is. *Position is computed, life is reported.*
- **Earth-side ACTS rather than messages**: laying down a ship, upgrading the
  yard, commissioning a Deep Space Works station, pausing a supply route. An
  ORDER is something you tell someone else to do.
- **Colony research income.** A continuous stream's throughput does not depend
  on its latency; only the first packet is late. Lagging it would re-tune every
  table in the game for nothing.
- **The CHART** (js/galaxy.js). Survey knowledge is its own fog system with its
  own invariants and its own harness report. Lagging it is a separate change,
  not a free rider on this one — which is why a probe still quotes
  habitability the moment it lands while the colony panel beside it is 27
  years out of date.

Entry points (all sim-side, DOM-free): `SE.signalSpeedC`, `SE.commsRelay`,
`SE.commsLagAt`, `SE.commsLink`, `SE.commsLagToColony` / `ToShip` / `ToStar`,
`SE.commsLinkToColony` / `ToShip`, `SE.colonyReport`, `SE.shipReport`,
`SE.reportAge`, `SE.nextReportYear`, `SE.logFrom`, `SE.issueOrder`,
`SE.pendingOrdersFor`, `SE.cancelOrder`, `SE.orderLabel`, `SE.tickComms`,
`SE.decisionLag`, `SE.decisionWindow`, `SE.revealHeldDecision`. ui.js
`linkLine` / `reportBanner` / `ordersBlock` render it, `colonyBlock` /
`shipPanel` / `coloniesHtml` are built entirely out of reports, and render.js
`drawStationRanges` draws the relay radius of the selected system.

**The one way to break this feature is to read the live object in a panel.**
It will look right and it will silently hand the Director back the omniscience
the whole phase exists to take away. If you add a field to a colony or a ship
that the UI should show, add it to `snapColony` / `snapShip` — not to the
panel.

### Recipes

- **New lagged surface**: never read `colony.*` / `ship.*` in a panel. Add the
  field to `snapColony` / `snapShip` (js/comms.js), read it off the report, and
  label it with the year it was written.
- **New thing the player can ORDER a colony to do**: add a kind to
  `ORDER_LABELS` and a case to `applyOrder` (js/comms.js) that calls the
  existing immediate function, then have ui.js call `SE.issueOrder` instead of
  that function. Leave the immediate function exactly as it was.
- **New decision**: give the def a `window` — how many years the situation can
  bear to wait. Everything else is automatic.
- **New way to shorten the loop** (a tech, a station, a project): a MAX
  Communications fx (`signal`), a SPATIAL station key already on `FX_SPATIAL`
  (`relay`), or a colony-project fx key with a neutral of 1. Rerun
  `node tools/headless.js comms`.

## The map is FOGGED — probes are the only eyes (js/galaxy.js)

The galaxy is generated whole, but the player is shown almost none of it.
Every star carries two independent flags and there are exactly three states:

```
unknown   — not drawn, not clickable, not targetable, not countable.
            (render.js and R.pick skip it; the designer's destination list,
             SE.directiveOfferFor('survey') and colony self-expansion all
             filter on SE.starKnown.)
known     — catalogued: name, position, distance, spectral class. NOTHING
            about its worlds. `SE.starPrior(star)` returns a class-based
            sentence and DELIBERATELY never reads star.hab.
surveyed  — a probe arrived (or a ship made landfall): hab, res, world type.
```

Knowledge is **monotonic** — a system never leaves the chart — which is what
lets `SE.updateStarKnowledge(state)` run every tick: it walks only the
shrinking unknown set, is pure geometry, and **consumes zero RNG draws**.

The horizon is the union of bubbles around every *vantage point*
(`SE.observatories`), each radius from `SE.BALANCE.survey` × `fx.telescope`:

```
Sol                20 ly   ← the whole starting chart: 22 of 174 systems
every surveyed sys 20 ly   ← a probe's flyby is a permanent forward station
every colony       30 ly   ← settled worlds build real observatories
every Watchtower  20–45 ly ← BUILT (js/works.js, station fx `watch`) — the
                             only radius that is a construction decision, and
                             the only way to chart the far half of the galaxy
fx.telescope       Communications tech, ×1.4 → ×5 (MAX-aggregated)
```

Three invariants:

1. **A telescope must never quote habitability.** The old `SE.habEstimate`
   (a ±15% band around the true value) is gone precisely because it made
   probes optional. If a number about a world ever appears before
   `star.surveyed`, the exploration loop is dead. The `survey` report's
   "what a telescope will say" table exists to catch that regression.
2. **Nothing reveals a star except probes, colonies and Communications
   tech.** Anything that reasons over `state.stars` must filter through
   `SE.starKnown` or it will silently leak the map (or worse, let a
   generation ship be aimed at a system nobody has ever detected).
3. **The knowledge pass stays RNG-free and monotonic.** It runs inside
   `SE.tick`, so a single `Math.random()` in there would desynchronise every
   harness table downstream.

Reference: probing the **nearest** unsurveyed stars is cheap and fast and
buys habitability data but barely widens the sky (chart 22 → 26 over 8
probes, frontier 10 ly). Probing the **farthest charted** star compounds —
each survey becomes the next one's vantage point (chart 22 → 29, frontier
61 ly, same 1400 materials, centuries more flight time). Communications
tech is the other lever: tier 1 → 26 charted, tier 3 → 38, tier 5 → 61.

## The tech tree is a prerequisite DAG (js/tech.js)

(`fx.telescope` is a MAX key like the rest; it multiplies every detection
radius in `SE.BALANCE.survey` — see the fog-of-war section above.)

`SE.TECHS[].req` lists prerequisite tech ids, INCLUDING cross-branch links
(e.g. Antimatter Catalysis needs Lunar Mass Drivers; Closed-Loop Ecology
needs Hydroponics). Most techs exist to unlock parts (parts point back via
`techReq`) or raise `yardMax`; passive fx are aggregated per key: MAX for
multipliers/bonuses, MIN for `consumption`, SUM for `slipway`/`autoExpand`.
There is no per-branch supersede rule anymore — keep per-branch fx values
monotonic across tiers so MAX/MIN aggregation stays correct.

`tools/headless.js` loads everything up to `sim.js` in Node — keep the
sim-side files free of `document`/`window`-API usage (using the `window.SE`
namespace object is fine; DOM calls are not).

## Decision events (js/decisions.js)

Some events pause the game and ask the Director to choose a response
(turmoil, mutiny, drive malfunction, epidemic, colonial unrest, and the two
Sol-scoped ones — a construction accident and a settlement petition — see
`SE.DECISIONS` in data.js and the roadmap in ROADMAP.md for planned
slates). In the browser, ui.js installs `SE.onDecisionQueued`, which sets
`state.pauseRequested`; `SE.advance` halts mid-frame and the modal opens
from `UI.update`. Unanswered decisions (stale saves) expire after
`SE.BALANCE.decisions.expireYears` and take the default. Headless runs have
no hook, so the default applies immediately and synchronously — which is
why every default must equal the old inline behavior (see the recipe below).

**Standing orders on directives.** `state.autoDirectives` (the Chronicle
tab's ⚡ toggle, and the third button on any directive modal) makes
`SE.queueDecision` resolve a `directive_offer` as ACCEPT inline — no modal,
no pending item, no `pauseRequested`, and no `SE.uid()` draw, exactly like
the headless path. It defaults to **false**, so harness pacing is untouched;
`node tools/headless.js autodirectives` proves both columns. Only directives
are delegable: they are penalty-free invitations, so nothing is lost by not
being asked. A real crisis must always stop the clock.

## Directives & the Chronicle (js/directives.js, js/history.js)

The Assembly periodically offers optional, time-boxed objectives through the
decision framework ('directive_offer'; default = DECLINE, so headless runs
never bank rewards and pacing stays baseline-pure — though offer *generation*
does consume RNG draws on schedule, which is why harness tables drifted
within noise when this landed). Targets/deadlines are computed from sim
state (`SE.directiveOfferFor`); progress is a metric vs a baseline
snapshotted at offer time; missing a deadline only logs. Directive ids come
from `state.directives.seq`, not SE.uid (RNG discipline).

`history.js` samples earth/offworld pop, colony count and research rate once
per game-year into parallel arrays, decimating 2× at 1000 samples (a
13,000-year game stays bounded). `SE.log` mirrors milestone/danger/launch
entries into `state.chronicle` (capped 400), which survives the rolling
400-entry log. The Chronicle tab (ui.js) renders directives, three canvas
graphs with hover readouts, and the filterable timeline.

## The demographic model (js/demography.js)

Populations (colonies AND generation ships) are arrays of 20 five-year age
cohorts (0–99). Each tick:

- **Births** = fertile women × TFR / fertileSpanYears, into cohort 0.
  TFR ("kids per family") runs `tfrMin`(0.5)–`tfrMax`(5.0) with wellbeing —
  happy, healthy, well-fed frontiers boom (~+1.9%/yr); miserable ones shrink.
- **Deaths** = age-specific mortality (`baseMortality`) + flat famine term
  (`starvationMortalityAdd × hunger`) that endangers every age.
- **Aging** = 1/5 of each cohort flows onward per year; the 95–99 band ages
  out as deaths of old age.

`colony.population` / `ship.colonists` are cached totals synced every tick —
**read them freely, never write them**; mutate the cohort array via
`SE.demo.*` (kill / addBirths / merge / split) and re-sync the total.
Settlers boarding ships skew young-adult (`settlerAgeMix`), so new colonies
boom and century-long voyages see founding generations die aboard.

The colony and generation-ship panels draw this array directly (Phase 3c):
`pyramidHtml` in ui.js renders 20 bands, oldest at the top, women left and
men right (the model splits every cohort 50/50 via `femaleFrac`), each band
coloured by the role it plays in the sim — fertile bands make the births,
working-age bands build the infrastructure and the projects. It is the
model, not a decoration: `node tools/headless.js demography` prints the same
arrays in ASCII (settler mix → founding bulge → settled pyramid, and the
top-heavy inverted pyramid of a below-replacement 200-year crossing).

## Emergent self-sufficiency (js/colony.js)

```
production = infra × foodPerInfraYr × hab × biotech(growth fx)
need       = population × usePerColonistYr × consumption fx
selfSuff   = clamp(production / need, 0, 1)     ← no timers anywhere
```

Infra is built by working-age colonists (ages 15–64) and decays slowly —
`SE.colonyBuildOutput` is the single source of that construction term (the
tick, project ETAs and the harness all read it).
**Focus policies** (Phase 3a) and **projects** (Phase 3b) are multipliers
folded into exactly these formulas — see the sections below.
**Supplying colonies IS the core loop**: without Biotech, even a good world
(hab ~0.6) plateaus around ~65% self-sufficient forever — its births outrun
its construction crews at equilibrium — so every colony is a permanent
freighter commitment until the right tech lands. Biotech II flips good
worlds to independence; marginal worlds (hab ~0.3, plateau ~35%) need
Biotech IV. Protect this tension when tuning.

Current reference numbers (seed 1234 — rerun the harness after any change):

| Scenario | Outcome |
|---|---|
| 1000 settlers, hab 0.62, supplied, no tech | plateaus ~65%; imports 27/yr @ yr100 growing with pop forever |
| same, Industry focus from founding | plateaus ~87%, 13.4k total imports over 300 yrs (vs 41.2k balanced) |
| same, Agriculture focus from founding | plateaus ~73%; a mid-life switch adds ~14 pts within 5 yrs |
| same, Science focus | ~46% self-suff, 7.4/yr research to Earth (vs 3.4 balanced) |
| same, Expansion focus | 1.0M pop at yr 300 (vs 204k), ~41% self-suff, 6.5× the import bill |
| same + Biotech II | self-sufficient year ~61 |
| same, abandoned | famine die-back to ~100, tiny remnant stabilizes |
| same, University commissioned yr 40 | built yr 65, research 6.2/yr (vs 3.4), self-suff −2 pts |
| same, Family Support commissioned yr 40 | 501k pop at yr 300 (vs 204k), 110k imports (vs 41k), ~55% self-suff |
| 1000 settlers, hab 0.30, supplied | plateaus ~30–40%, imports grow forever |
| same + Geothermal Grid yr 40 | built yr 75, plateaus ~45%, 38k pop at yr 300 (vs 22k) |
| same + Biotech IV | self-sufficient year ~20 (late-game payoff) |
| 200-yr voyage, comfort 25 | ~260/1000 arrive (below-replacement TFR 1.8) |
| 200-yr voyage, comfort 70 | full ship arrives (TFR 3.6 refills the hull) |
| Research tier 1 | ~25 yrs on Earth alone; ~13 yrs with Earth Orbit built |
| Sol at game start | 1.2 work/yr · 3 sites open: Earth Orbit 90 mat, Luna 100, Mars 140 |
| A developed Sol, yr 40 | 43.6 mat/yr and 17.8 research/yr (vs 27.5 / 5.8 doing nothing) |
| Sol fully built, all tech | 2,681 mat/yr · 2,669 sup/yr · 1,144 res/yr · 2.05M living in Sol |
| Whole Sol programme | ~63.8k materials and ~700 work across 34 stages |
| Opening chart (seed 1234) | 22 of 174 systems inside the 20 ly horizon; 0 surveyed |
| 8 probes, nearest-first | chart 22 → 26, frontier 10 ly |
| 8 probes, farthest-charted-first | chart 22 → 29, frontier 61 ly |
| Communications I / III / V | chart 26 / 38 / 61 with no probes flown at all |
| News from a 15 ly colony | 27 yrs old with no comms tech · 15 at com3 · 5 at com5 |
| News from a 60 ly colony | 109 / 60 / 20 yrs — and 8 with a 3-array corridor |
| Earth's picture of a growing colony | understates its population by ~35–40%, permanently |
| The Director is consulted about an epidemic out to | 3.3 ly (no tech) → 18 ly (com5) |
| …about colonial unrest out to | 8.3 ly → 45 ly |
| Probe (yard 1) | 160 mat ≈ 6 yrs of starting income, 4.2% c |
| Clipper pioneer ship (yard 2) | 550 mat, 300 colonists @ comfort 22, 2.8% c (1 pod + 2 berth stacks fit the 16-cell frame) |
| Clipper freighter (yard 2) | 450 mat, 600 cargo (3 pods) |
| Hauler generation ship (yard 4, tier-2 tech) | ~1700 mat, 1000 colonists @ comfort 52 (bulk hold + eco-loop + 4 rot-habs in 38 cells) |
| Grand Ark generation ship (all tech) | ~17.9k mat, ~29k colonists @ comfort 89 |

## Colony focus policies (js/colony.js + SE.BALANCE.colony.focus)

Every colony carries a `focus` (one of `SE.COLONY_FOCUSES`: balanced,
agriculture, industry, science, expansion) — the Director's standing orders
for how its working-age hands split. There is **no new subsystem**: a policy
is five multipliers folded into the formulas that already existed —

```
food      → SE.colonyFoodProduction  (yield, applies INSTANTLY)
build     → the infra construction term (compounds through the infra STOCK)
research  → colony.researchOut
wellbeing → the wellbeing term feeding TFR (clamped 0..1)
expand    → self-expansion ark size and the years between attempts
```

`balanced` is all ×1.00, so a colony nobody ever gives orders to behaves
exactly as it did pre-Phase-3a — the harness baseline is byte-identical.

Two invariants to protect:

1. **The lag is the cost of switching.** `colony.focusW` holds the
   *effective* weights and eases toward the ordered policy at
   `focus.shiftRate` per year (the morale relaxation pattern), so ~14 years
   pass before a policy is fully in force. Nothing is paid in materials;
   flip-flopping simply achieves nothing. Never snap `focusW` to the target
   outside of a fresh colony's founding.
2. **Focus must not break the freighter tension.** On a good world with no
   Biotech, the best policy still plateaus below self-sufficiency (industry
   ~87%, agriculture ~73% vs balanced ~65%). If a tuning change lets any
   policy reach 100% without tech, the core loop is gone.

The readable trade-off is *time*, not strength, and it only shows up when a
mature colony changes orders (the `focus` report's switch table): agriculture
adds ~14 points of self-sufficiency within five years and then flattens;
industry dips for a decade, crosses agriculture around +50 years, and is far
ahead by +200. Science buys ~2.2× research output at ~15 points of
self-sufficiency. Expansion multiplies population (~2.5× at 300 years) and
*lowers* self-sufficiency — mouths outrun farms — so it is a deliberate
permanent import bill in exchange for outbound arks.

`SE.setColonyFocus(state, colony, id)` is the only entry point (sim-side,
DOM-free, adds no RNG draws); ui.js `focusBlock` renders the picker.

## Colony projects (js/colony.js + SE.BALANCE.colony.projects)

Where a focus policy re-weights labour, a **project** spends it. Each colony
can build the six installations in `SE.PROJECTS` — Orbital Depot,
Geothermal Grid, University, Family Support Programs, Deep Shelters and the
Relay Array (the one that buys information rather than food, people or
safety — see the light-lag section) — once
each, and every one is permanent.

```
commission → Earth pays  cost.mat  materials NOW  (SE.commissionProject)
             the colony owes cost.work of CONSTRUCTION LABOUR
each tick  → laborShare (0.35) of SE.colonyBuildOutput goes into the head of
             the queue instead of into infra; the rest still builds farms
done       → SE.finishProject moves it to colony.projects.done, forever
```

There is **no project workforce, no timer and no new resource**: the farms
visibly grow slower for ~20 years, which is the entire price. A starving
colony builds nothing (same `fed` gate as infra). Both costs are
`[base, perColonist]` and are **snapshotted at commission**, so a project
takes roughly the same ~20 years at any scale while costing Earth far more
on a big world — commissioning early is cheap and slow to matter, which is
the intended pressure.

Effects are single-key multipliers folded into formulas that already
existed (`SE.colonyProjectFx` aggregates; each project owns a distinct key,
so there is no MAX/MIN/SUM rule to get wrong):

```
delivery  → ship.js handleArrival: freighter cargo actually landed (+20%)
habFloor  → SE.colonyHab, so food, morale AND carrying capacity follow
research  → colony.researchOut (×1.8)
wellbeing → the wellbeing term feeding TFR (×1.12 — more mouths first)
guard     → chance a BAD colony event is averted outright (40%)
```

Three invariants:

1. **A colony that builds nothing is bit-identical to pre-Phase-3b.** Every
   neutral fx is an exact ×1 / floor 0, the infra line is the same product
   in the same order, and the guard roll is the only added RNG draw — it
   happens only where Deep Shelters actually stand. The `colony`, `focus`
   and every other pre-existing harness table must not move.
2. **Projects must not break the freighter tension either.** The best
   good-world project run still plateaus in the 60s; Geothermal takes a
   marginal world from ~36% to ~45%, not to independence.
3. **Every project is a trade, not an upgrade.** Family Support buys 2.5×
   the population and a 2.7× import bill; the University costs ~2 points of
   self-sufficiency; the Depot's payoff is in freighter runs Earth never has
   to fly (~6 clipper runs over 300 years), never in the self-suff column.

Entry points (all sim-side, DOM-free): `SE.commissionProject`,
`SE.abandonProject` (no refund — commitments are real), `SE.projectCost`,
`SE.projectStatus`, `SE.projectEta`, `SE.projectEffectText`. ui.js
`projectBlock` renders the list; `node tools/headless.js projects` proves
the pacing.

## Pacing philosophy

- Time is a **continuous dial**, not a gearbox: a draggable bar in the top
  bar maps its position 0..1 logarithmically onto
  `BALANCE.time.speedMin`..`speedMax` (1 game-week → 200 game-years per real
  second). `SE.speedFromPos` / `SE.posFromSpeed` / `SE.currentSpeed` (sim.js)
  are the only mapping; `state.speedPos` + `state.paused` are the only state.
  **Pause is orthogonal** to the dial — unpausing always restores the pace
  that was dialled in, so nothing needs a `lastSpeed` memo.
  `BALANCE.time.speedNotches` are detents the drag snaps to (Shift ignores
  them) and keys 1–5 jump to; they are the five old discrete settings, kept
  as landmarks. Adding or moving a notch needs no code changes — the UI ticks
  and the harness `speed` report both iterate the array.
- The slow end is **1 game-week per real second** (~87 real minutes per
  century). Players are expected to ride the fast end through the long
  crossings; the slow end exists to watch a landfall, a famine, a launch.
- Science is slow at the start (tier 1 ≈ 25 yrs) and accelerates only through
  invested labs and colony research feeding back from grown settlements.
- Resources are scarce: a generation ship is decades of materials income.
  Every launch should feel like a national commitment.
- Earth's population uses realistic logistic drift (~0.12%/yr toward 11.5B).

## How to add things (recipes)

- **New tech**: append to `SE.TECHS` in data.js (branch, tier, cost, `req`
  list of prerequisite ids, `fx`). fx keys aggregate MAX (most), MIN
  (`consumption`) or SUM (`slipway`, `autoExpand`) — see tech.js.
- **New ship part**: append to `SE.HULLS` / `SE.DRIVES` / `SE.MODULES` in
  data.js with a `techReq` (and `yardReq` + `grid` mask for hulls; `shape`
  mask + `icon` for modules — advanced parts should trend SMALLER for the
  same job). `SE.designStats` picks up module `fx` keys automatically
  (capacity/comfort/cargo/hullHp/shipConsumption/eventGuard/survey/
  speedBoost/repair/researchPerYr); a genuinely new fx key needs handling
  in designStats + launchShip (+ tickShips or earthRates if it acts over
  time) and a line in ui.js `modFxLabel`. Check
  `node tools/headless.js ships` — it prints preset stats, ASCII frame
  packings per era, and an aux/util fx wiring table. When adding a hull,
  make sure the colony preset still packs sensibly (grids need enough
  contiguous room for the era's hab shapes, plus a little slack).
- **New event**: add to `SE.SHIP_EVENTS` / `SE.COLONY_EVENTS` /
  `SE.EARTH_EVENTS` with a weight, then handle its `id` in the matching
  `*Event` switch. Put magnitudes in `SE.BALANCE.events`.
- **New DECISION event** (player chooses the response): add the def to
  `SE.DECISIONS` in data.js, magnitudes to `SE.BALANCE.decisions`, call
  `SE.queueDecision(state, defId, data)` from the event site, and handle
  each `defId:optionId` pair in `SE.applyDecisionOption` (decisions.js).
  THE INVARIANTS: (1) the `default: true` option must reproduce the event's
  non-interactive behavior exactly — headless auto-takes it, keeping the
  harness baseline comparable; (2) roll all severity RNG at QUEUE time into
  `pd.data` (never at resolve time), so the headless RNG stream is
  call-for-call identical to inline event code — even `SE.uid()` is skipped
  on the headless path for this reason; (3) appliers must no-op gracefully
  if the target ship/colony no longer exists. Cover every option in the
  harness `decisions` report (`node tools/headless.js decisions`). NOTE the
  RNG trap there: that report shares one stream with every report AFTER it,
  so a new decision whose test state consumes draws (e.g. `SE.foundColony` →
  `SE.uid`) shifts them all. The Sol decisions are therefore covered by a
  second, DRAW-FREE table at the end of the same report — do the same for
  any new scope.
- **New directive type**: add flavor to `FLAVOR` and a case to
  `SE.directiveOfferFor` + `SE.directiveMetric` (directives.js), weights to
  `TYPE_WEIGHTS`, knobs to `SE.BALANCE.directives`, and a row in the
  harness `directives` report. Targets must be computed FROM state
  (reachable-but-stretchy), cumulative metrics need a `baseline`, and
  failure must stay penalty-free — directives are invitations.
- **New colony focus policy**: add flavour (`id/name/icon/blurb/desc`) to
  `SE.COLONY_FOCUSES` in data.js and a weight row with the SAME id to
  `SE.BALANCE.colony.focus.weights` — every key must be present. Nothing
  else needs touching: the UI picker and the harness `focus` report both
  iterate `SE.COLONY_FOCUSES`. A genuinely new *axis*
  (a sixth weight key) needs a call site in colony.js plus a row in
  `FOCUS_KEYS` (ui.js). Rerun `node tools/headless.js focus` and check no
  policy reaches 100% self-sufficiency on a good world without Biotech.
- **New colony project**: add flavour (`id/name/icon/blurb/desc`) to
  `SE.PROJECTS` in data.js and a row with the SAME id to
  `SE.BALANCE.colony.projects.defs` (`mat: [base, perPop]`,
  `work: [base, perPop]`, `fx`). Reuse an existing fx key and you are done —
  the UI list and the harness `projects` report both iterate `SE.PROJECTS`.
  A genuinely NEW fx key needs: a neutral value in `PROJECT_FX_NEUTRAL`
  (colony.js), a call site folding it into the formula it belongs to, and a
  case in `SE.projectFxLabel`. The neutral value MUST be a true no-op (×1,
  floor 0, chance 0) or the baseline tables move. Rerun
  `node tools/headless.js projects` and check no project reaches 100%
  self-sufficiency on a good world without Biotech.
- **New Sol site**: add flavour (`id/name/icon/color/orbit/ang/lean/blurb/
  desc/stages[]`) to `SE.SOL_SITES` in data.js and a row with the SAME id to
  `SE.BALANCE.sol.sites` — one entry per stage NAME, in the same order, each
  `{ mat, work, techReq, req?, fx }`. Reuse an existing fx key and you are
  done: the panel, the inset and the harness `sol` report all iterate
  `SE.SOL_SITES`. Stage fx are ABSOLUTE totals for the site and must stay
  monotonic across its stages. A genuinely NEW fx key needs: a neutral value
  in `SE.solFx` (0 if summed, 1 if multiplied) plus its name in
  `SITE_FX_SUM` / `SITE_FX_MULT` (sol.js), a call site folding it into the
  formula it belongs to, and a case in `SE.siteFxLabel`. The neutral value
  MUST be a true no-op or every baseline table moves. Rerun
  `node tools/headless.js sol` and re-diff the other reports.
- **New deep-space station**: add flavour (`id/name/icon/glyph/color/lean/
  blurb/desc/stages[]`) to `SE.STATIONS` in data.js and a row with the SAME id
  to `SE.BALANCE.works.types` — one entry per stage NAME, in the same order,
  each `{ mat, work, techReq, req?, fx }` (`req` names OTHER stations at the
  SAME system). Reuse an existing fx key and you are done: the panel, the map
  crown and the harness `stations` report all iterate `SE.STATIONS`. Stage fx
  are ABSOLUTE totals for that station and must stay monotonic across its
  stages. A genuinely NEW fx key needs: a neutral value in `SE.stationFxAt`
  plus its name in exactly one of `FX_SUM` / `FX_MULT` / `FX_SPATIAL`
  (works.js — the list IS the semantics), a call site folding it into the
  formula it belongs to, and a case in `SE.stationFxLabel`. A new GLOBAL
  MULTIPLIER also needs a cap in `SE.BALANCE.works` and a `Math.min` wrapper
  beside `SE.worksRingMult` — every star can carry a station, so an uncapped
  multiplier grows exponentially in systems developed. The neutral value MUST
  be a true no-op or every baseline table moves. **Add no RNG draw**:
  js/works.js is draw-free by design, which is what keeps a station-free game
  bit-identical. Rerun `node tools/headless.js` and `diff` the whole output.
- **New way to see further** (a station, a module, a tech): add its radius to
  `SE.BALANCE.survey`, then emit a vantage point for it from
  `SE.observatories` (galaxy.js) — that is the ONLY place the horizon is
  defined, and everything else (render, panels, designer, directives,
  self-expansion) follows automatically because they all ask
  `SE.starKnown`. Keep the addition pure geometry: `SE.updateStarKnowledge`
  runs inside `SE.tick`, so an RNG draw there moves every harness table.
  Rerun `node tools/headless.js survey`. NEVER add anything that reports a
  world's habitability without a survey.
- **New balance knob**: add to `SE.BALANCE`, read it where needed, add/extend
  a harness scenario proving its effect, note it here if it changes the
  reference table.
- **Population effects**: never multiply a population by a factor directly —
  go through `SE.demo` so the age structure stays consistent.

## Testing checklist before finishing any change

1. `node --check js/*.js tools/headless.js` (or loop over files) — parses.
2. `node tools/headless.js` — pacing tables still match intent; paste the
   relevant table into your summary to the user.
3. If state shape changed: bumped `SE.SAVE_VERSION` in data.js. No migration.
4. Open `index.html` mentally (or in a browser if available): script order in
   index.html includes any new file BEFORE its first user.
5. If the Sol inset or a Sol site was touched: `node tools/insetcheck.js`.
5b. If anything under js/comms.js was touched: capture `node tools/headless.js`
   BEFORE the change and `diff` after. Reports `earth` … `stations` must be
   byte-for-byte identical — light lag changes what the Director SEES, never
   what the simulation does. And check no panel reads a live colony/ship:
   `grep -n 'colony\.\|ship\.' js/ui.js` around colonyBlock/shipPanel should
   only ever turn up ids, trajectories and Earth-side facts.
6. To actually LOOK at a change, headless Chrome will screenshot the game
   (Windows): copy `index.html` to a scratch `_shot.html` in the project root
   (relative script paths must still resolve) with a line that clicks
   `#intro-new` after ~400ms, then
   `chrome --headless=new --disable-gpu --window-size=1600,900
   --virtual-time-budget=4000 --screenshot=out.png file:///…/_shot.html`,
   and delete `_shot.html` afterwards. The same trick MEASURES layout: have
   the injected script write `getBoundingClientRect()` / `scrollWidth`
   numbers into a `<div>` and read them back with `--dump-dom` instead of
   `--screenshot`. Both were used to fit the top bar and the Sol inset —
   prefer them to eyeballing a CSS change.

## The top bar degrades in a fixed order (css/style.css)

The bar wants ~1490px: brand 174 + clock 388 + research 150 + menu 289, plus
486 for the five resource tiles (all measured with the recipe above). Below
that it sheds detail in order of how little it costs the player, and the
media queries at the end of the top-bar section are the whole mechanism:

| Below | What goes |
|---|---|
| 1500px | the speed readout text (the slider still shows the pace), padding |
| 1360px | the menu buttons' words — icons and tooltips remain |
| 1200px | the SPACEEXPANDER wordmark |
| 1050px | the `+x/yr` rates (still in Earth's panel), tighter tiles |
| 1000px | one more step down in every font and width |
| 900px | the Earth-population tile (Earth's own panel always has it) |

`.res-tile` is `flex: 0 0 auto` so tiles can never shrink into each other:
if the ladder is ever outrun, `#res-display` clips the last tile cleanly
instead of five tiles overprinting. Adding a tile, a menu button or a wider
number means re-measuring and re-tuning the thresholds — they are numbers,
not guesses. Tiles carry a `res-<label>` class so a query can drop a
specific one.
