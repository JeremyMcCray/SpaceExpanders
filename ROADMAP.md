# SpaceExpander — Expansion Roadmap

The core simulation is deep, but the *player's hands* are idle for long
stretches. This roadmap fills those gaps phase by phase, ordered so each
phase attacks the biggest remaining dead-air problem with the least risk to
the sim's emergent-systems philosophy (see CLAUDE.md — no scripted timers,
all tuning in `SE.BALANCE`, verify with `tools/headless.js`).

## The gaps being filled

| Gap | When it hurts | Fixed by |
|---|---|---|
| Events happen *to* you, never *through* you | All game long | Phase 1 |
| No short-term goals between launches | All game long | Phase 2 |
| Colonies are fire-and-forget once a route exists | Mid game | Phase 3 ✅ |
| The whole map was visible and telescopes near-enough told you where to go | All game long | Fog of war ✅ |
| Early game is probe + tech + wait ~25 yrs | 2075–2110 | Phase 4 ✅ |
| The endgame is a screensaver — nothing asks anything of you | Late game | Phase 5 ✅ |
| You watched every colony live, in real time, from Earth | All game long | Phase 6 ✅ |

## Fog of war ✅ shipped

The galaxy is no longer handed to the player. Sol's telescopes chart ~20 ly
(22 of 174 systems) and report a star's class and nothing about its worlds;
everything beyond is not on the map at all. Probes are the only eyes: each
surveyed system becomes a permanent forward vantage point (20 ly), each
colony an observatory (30 ly), and Communications tech multiplies every
radius ×1.4 → ×5. `SE.habEstimate` — the old ±15% habitability band — is
deleted; `SE.starPrior` gives a spectral-class sentence and never reads
`star.hab`. Save v11; harness reports `survey` and `autodirectives`.
Details and invariants in CLAUDE.md. This is also the substrate the Phase 5
**spotting stations** will plug into — they only need a radius in
`SE.BALANCE.survey` and a vantage point in `SE.observatories`.

Also shipped alongside: **⚡ Auto-accept** for Assembly directives
(`state.autoDirectives`) — offers are accepted where they are generated and
never pause the simulation. Directives are penalty-free invitations, so
delegating them costs nothing; genuine crises still stop the clock.

---

## Phase 1 — Decision events ✅ shipped

**Goal:** every timescale gets moments where the sim pauses and asks the
Director to choose, with real tradeoffs. Cheapest possible agency-per-line-of-code.

- Decision framework (`js/decisions.js`): events can queue a *pending
  decision* instead of auto-resolving. In the browser the game auto-pauses
  and a modal offers 2–3 responses; headless/ignored decisions fall back to
  the **default option, which is always the exact pre-Phase-1 behavior** (so
  the harness baseline stays comparable).
- First slate of interactive events:
  - **Earth · Political turmoil** — weather it (production ×0.7, 10 yrs) vs
    buy political peace (spend a slice of stockpiled materials, milder cut).
  - **Ship · Unrest aboard** — crackdown (voyage lengthens) vs concede
    reforms (comfort rises for the rest of the crossing, supplies dip).
  - **Ship · Drive malfunction** — safe repair (ETA slips) vs hot restart
    (chance of no delay at all… or hull damage and a worse delay).
  - **Colony · Epidemic** — let it burn through (full deaths) vs quarantine
    (far fewer deaths, deeper morale hit).
  - **Colony · Unrest** — wait it out (morale drops) vs airlift comforts
    (spend Earth supplies to turn the mood around).
- All magnitudes in `SE.BALANCE.decisions`. Save version → 4.
- Harness: new `decisions` report force-fires every decision/option pair.

**Later slates (backlog):** distress calls from rival/lost ships, probe
anomaly findings (investigate vs press on), colony first-contact-with-ruins
flavor chains, Earth referendum on program direction.

## Phase 2 — Directives & the Chronicle ✅ shipped

Shipped as designed (five directive types: survey / offworld souls /
self-sufficiency / supply deliveries / tech tier; rewards in materials,
research and funding boosts; Chronicle tab with three hover-readout graphs
and a filterable permanent timeline; save v5). Original spec follows.

**Goal:** a pull *toward* something at every moment, and a record of the
thousand years behind you.

- **Directives:** Earth's government periodically issues optional, time-boxed
  objectives — "survey 3 systems by 2120", "land 5,000 colonists by 2200",
  "achieve a self-sufficient colony before Earth's next budget crisis".
  Rewards: materials/research grants, temporary funding modifiers (reuse
  `prodModifier`), shipyard subsidies. Failing is safe (smaller morale-of-
  program flavor), declining is allowed — they're invitations, not chores.
- Directive generator reads sim state so goals are always *reachable but
  stretchy* (e.g. distance targets scale with best researched drive).
- **Chronicle tab:** a filterable timeline built from the existing log
  (milestones, landfalls, launches, disasters) plus simple history graphs
  (population, colonies, research rate over time — sampled yearly into a
  ring buffer). This is also the foundation for the Phase 5 legacy screen.
- New state: `state.directives`, `state.history`. Save version bump.

## Phase 3 — Colony policies & projects (mid-game hands) ✅ shipped

**Goal:** a reason to visit each colony between freighter arrivals.

- **Focus policy** per colony ✅ **shipped (3a)**: Balanced / Agriculture /
  Industry / Science / Expansion. Reweights how working-age cohorts split
  between infra-building, food production and research (multipliers in
  `SE.BALANCE.colony.focus`, applied inside the existing emergent formulas —
  no timers). Switching is free but the crews retrain over ~14 years, so the
  *effective* weights (`colony.focusW`) lag the order — that lag is the cost.
  The emergent shape: agriculture is instant relief (yield multiplies now),
  industry is the century play (build compounds through the infra stock and
  overtakes agriculture around +50 years), science trades food for research,
  expansion trades self-sufficiency for people and outbound arks. No policy
  reaches self-sufficiency on a good world without Biotech — the freighter
  loop survives. Save v6; harness report `focus` (scenario × policy tables
  plus a mid-life switch table). Details in CLAUDE.md.
- **Colony projects** ✅ **shipped (3b)**: five permanent installations per
  colony — Orbital Depot (+20% of every freighter load actually lands),
  Geothermal Grid (a habitability *floor*, so food, morale and carrying
  capacity all lift on cold worlds), University (×1.8 research home),
  Family Support Programs (×1.12 wellbeing → bigger families → more mouths
  first), Deep Shelters (40% of bad colony events averted). Earth pays
  materials at commission; the colony pays in **its own construction
  labour** — 35% of the build output goes to the project instead of the
  farms until it is done (~20 yrs at any scale, because both costs scale
  with population and are snapshotted at commission). No timers, no project
  workforce, no new resource; a colony that builds nothing is bit-identical
  to pre-3b. Every project is a trade, not an upgrade (Family Support: 2.5×
  the people and 2.7× the import bill). Save v10; harness report `projects`.
- **Colony detail panel** ✅ **shipped (3b/3c)**: the project list with
  costs, local-labour ETA, live progress and abandon; and the **age-pyramid
  mini-chart** — 20 five-year bands, women left / men right, coloured by the
  role each band plays (fertile bands make the births, working-age bands
  build). It is on generation ships too, where a below-replacement crossing
  visibly inverts the pyramid. `node tools/headless.js demography` prints
  the same arrays in ASCII.
- Harness: colony scenarios × focus policies ✅; projects × world quality
  with the labour dip, the depot's payoff in freighter runs, and the cost
  catalogue at three population scales ✅.

## Phase 4 — Sol system development ✅ shipped

**Goal:** the first 30 years become a game about *building the launch
capacity*, not waiting for it.

The flat Industry/Agri/Labs invest buttons are gone. Earth now contributes
three fixed numbers — exactly the old starting rates — and **every increase
after that is a place you built**. Ten sites (Earth Orbit, Luna, Mars, the
Belt, Venus, Mercury, the Jovian system, the Saturnian reach, the Kuiper
frontier and the Dyson Swarm), 3–4 named stages each, every one announcing
itself as a milestone when it comes online.

- A stage costs **materials at commission** and then **work**, paid out of
  Sol's own construction output over the years that follow — the colony-
  project pattern, one queue, only the head is worked on. No timers.
- Each site has a distinct lean: Belt → materials, Mars → supplies and
  people, Earth Orbit → research and slipway speed, Mercury and the Dyson
  Swarm → an energy multiplier on everything Sol produces, the Kuiper
  frontier → research and **Sol's own survey horizon**, and Luna → Sol's
  **construction speed**, which is why building Luna first is slower for two
  decades and ahead of every other order thereafter (the harness `sol`
  report proves it: the same 34 stages finish in ~340 years Luna-first and
  ~560 years Luna-last).
- Later stages are gated by **tech**, so Industry/Structures/Biotech tiers
  now *enable places* instead of only being a passive multiplier — and by
  each other (the Dyson Swarm needs Mercury's mass drivers first).
- Sol's settlements are real people: `pop` counts into offworld population,
  the history graphs and the Assembly's directives (2.05M live in a fully
  developed system).
- Two site-specific **decision events**: a construction accident (absorb the
  loss vs. fly out emergency hardware) and a settlement petition (hold the
  line and watch construction crawl vs. grant a charter).
- **Map: Sol gets a zoomed-in inset** when Sol or a site is selected — the
  Sun, the orbits, one body per site drawn at its development level with a
  progress arc while it is building. Clicking a body opens its panel.
- Save v12; harness report `sol`; new file `js/sol.js`. The invariant that
  made it safe: a game that develops nothing in Sol takes no extra RNG draw
  and every pre-existing pacing table is byte-for-byte unchanged.

## Phase 5 — The Deep Space Works (megaprojects) ✅ shipped

**Goal:** the endgame stops being a screensaver. Once the ships fly
themselves there is a second map-wide construction programme to run, and
**where** you build it is the whole decision.

Shipped as `js/works.js` — the Sol machinery (a named place, staged, gated by
tech, paid in materials at commission and then in *work* over the years,
absolute-per-stage fx aggregated across everything built) moved out of the
solar system. **No third construction system was invented.** Eight stations ×
three stages, standing at any *charted* star (never at Sol, which keeps its
own track):

| Station | What it does |
|---|---|
| 🔭 Watchtower | the only instrument that can chart the far half of the galaxy (com4 + one Far Horizon Array: 48 → **102** of 175 systems) |
| 🏬 Waystation | +15/30/50% of every freighter load actually landed, for colonies within 15 ly |
| 🛡️ Patrol Station | mishap guard for any voyage passing within 12 ly — and they stack |
| ⛰️ Mass Driver Array | cruise speed for passing ships. A 90 ly crossing: 703 yrs → 532 with one, → 351 with a three-driver corridor |
| 📡 Communication Array | `link`: extends an anchor's logistics pull. The machine for making the next system closer |
| 🔬 Research Station | up to +70 research/yr home to Earth |
| 🔨 Frontier Shipyard | ×ship build speed and +slipways, in three tiers |
| 🛞 Orbital Ring | the compounding pick — ×works construction, and 2.5M people |

**What makes it a different game from Sol is DISTANCE.** Every job is priced
and paced by its remoteness — light-years to the nearest **anchor** (Sol, any
colony, any system already carrying a station), after that anchor's own pull.
Materials are hauled (×1 → ×4.2 at 80 ly), the crews out there work slowly
(100% → 13%). So the programme creeps outward in a **chain**, and the relay
you put at 20 ly is what makes the institute at 68 ly affordable — the harness
proves the far build drops to ~35% of the materials and ~24% of the time once
the relays stand, and that relays pay **along their own bearing and nowhere
else**. One stage in the whole galaxy is worked on at a time.

- **Visible on the map**: each system carrying anything wears a crown of
  station glyphs, brightening with the stage reached, with a progress arc on
  whatever is under construction; selecting it draws the lane / delivery /
  survey radii it projects.
- Save v13; new file `js/works.js`; harness report `stations`. The invariant
  that made it safe, as in Phase 4: **js/works.js takes no RNG draw at all**
  (there are no station events), so a game that builds nothing out there is
  not merely balanced the same — it is the same run, byte for byte.
- **Deliberate deviation from the original spec:** tech fx were NOT stripped
  out and moved onto projects. Removing `production` from the Industry branch
  would have re-tuned every table in the game for a cosmetic gain. Instead
  megaprojects follow the pattern Phase 4 established — **tech tiers ENABLE
  PLACES** — and the fx they grant are ones tech alone cannot reach at all:
  cruise speed after a hull is built, a survey horizon past what com5 gives,
  slipways Earth's orbit has no room for.

**Backlog:** station-scoped decision events (a Ring's tether failing, a
frontier yard's crews petitioning); explicit multi-hop freighter routing
through Waystations rather than the current in-range delivery bonus; a
"legacy screen" built on the Chronicle.

## Phase 6 — Light lag ✅ shipped

**Goal:** the game's own premise, finally applied to information. Time and
distance were real for ships and cargo and nothing else — the Director watched
a colony fifteen light-years away live, and changed its policy with a click.

Shipped as `js/comms.js`. **Nothing you know about a distant place is current.**

- **You manage a memory, not a colony.** Every colony and ship transmits a
  snapshot of itself on a cadence that scales with its own lag; the panel
  renders the last one that arrived, stamped `📡 Dispatch of 2153 — 12 yrs old`.
  Population, morale, self-sufficiency, stores, the age pyramid, births and
  deaths — all of it as it was. Earth is never wrong, only late, and a growing
  colony is permanently ~35–40% bigger than the last dispatch says.
- **Your orders are letters.** A focus policy or a colony project is
  transmitted, listed on the panel as in transit, and takes effect when it
  lands. Earth pays for the hardware the day it writes the order, sized to the
  report it has — so ordering on old information underfunds the shipment and
  the colony makes up the difference in sweat.
- **Every event out there is news.** Famines, landfalls, epidemics, project
  completions and the loss of a ship all arrive years late, filed under the
  year Earth heard them and stamped with the year they were sent. The toast
  travels with the dispatch, or the alert would outrun its own explanation.
- **The command window — comms buys AGENCY, not just information.** Every
  crisis carries how long it can wait. If the round trip fits, the Director is
  asked when the news arrives and the answer applies a further lag later; if it
  does not, the governor or the captain decides and Earth reads about it. The
  Director's writ runs to 8.3 ly with no comms tech and 45 ly at the Tachyon
  Beacons. A ship near Sol can be commanded and then passes out of reach
  mid-voyage.
- **Tech and megaprojects are the levers, and they never close the gap.**
  `fx.signal` starts at 0.55c (a store-and-forward link does not travel as the
  crow flies), reaches true lightspeed at the Quantum Buoy Network and passes
  it only at the two exotic tiers. **Communication Arrays** gained the spatial
  fx `relay`, which compounds along a message's path exactly as a mass driver
  compounds along a voyage — a corridor beats one monument, three reach the
  cap. And a sixth colony project, 📡 **Relay Array**, is a colony's own
  transmitter.
- Save v14; new file `js/comms.js`; harness report `comms`. The invariant that
  made it safe: **js/comms.js takes no RNG draw and does not touch the
  simulation** — colonies grow, starve and build exactly as before, the player
  simply cannot watch it happen. Every pre-Phase-6 number in the harness is
  byte-for-byte identical.
- **Deliberate boundary:** the CHART is not lagged. Survey knowledge is its own
  fog system with its own invariants and its own report, so a probe still
  quotes habitability the moment it lands while the colony panel beside it is
  27 years out of date. Lagging it is a separate change, not a free rider.

**Backlog:** lagged survey results (the chart itself); standing doctrine, so a
Director can pre-answer the crises they will never be consulted about; a
"last known transmission" memorial for colonies that went silent.

---

---

## Working agreement (unchanged from CLAUDE.md)

Every phase: tuning in `SE.BALANCE` · emergent over scripted · harness
scenario proving the numbers · `node --check` everything · `SE.SAVE_VERSION`
bump when the state shape changes (saves are disposable — no migrations) ·
update the reference table in CLAUDE.md when pacing intentionally moves.
