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
| Research was six columns of five and nothing you did affected it | All game long | Phase 7 ✅ |
| The Archive has a shape but no readout — a card never says what it gives you | All game long | Phase 8 ✅ |
| Communications was compulsory for four unrelated reasons, so it was never a choice | All game long | Phase 8 · A2 ✅ |
| One research programme at a time, re-aimed by hand every time one landed | All game long | Phase 8 backlog ✅ |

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

## Phase 7 — The Research Archive ✅ shipped

**Goal:** research was the last system in the game that was not emergent. Six
columns of five, linear within each column, one active at a time, flat
MAX-aggregated scalars. You researched everything eventually, in a near-obvious
order, and nothing you *did* in the galaxy affected what you could *learn*.

Shipped as a rewrite of `js/tech.js` plus a new `js/discoveries.js`. **70 techs
instead of 30**, and four pillars:

- **FIELD DATA — theory is cheap, evidence is not.** Research points come from
  labs whether or not anything is happening. Three kinds of evidence do not:
  🧭 survey (probes landing, systems charted), 🧪 voyage (ship-years in the
  dark, +0.45 per light-year actually flown), 🌱 settlement (colony-years,
  weighted so **marginal worlds teach more**). From tier 3 up every programme
  is COMMISSIONED with it — the exact Sol/Works pattern, no new machinery:
  pay the evidence up front, pay the theory over the years that follow. Two
  Directors with identical research income over 250 years: the one who never
  launched anything finishes 36 techs with **9 permanently blocked**; the one
  with five surveys, a colony and two ships finishes 44.
- **A TREE WITH A SHAPE.** Each branch keeps its five-node spine — same ids,
  same fx, same costs, so every downstream `techReq` still resolves — and
  gains side techs hanging off it, several of them cross-branch. Their fx live
  on a **new MULT aggregation class**, so a 70-point tier-1 tech is still in
  the product at tier 5. MAX is what made early picks worthless; the spine
  keeps it, the side techs do not.
- **SIX DOCTRINES — permanent forks.** Committing to one road forecloses the
  others for the run, and it binds at *commission* so the evidence you spend
  is never stranded. The shape to imitate is 📡 The Great Antenna: **The Long
  Eye** (survey horizon ×6.5) vs **The Short Wire** (signal 3.60c) — each
  beats the entire tier-5 spine in its own axis and leaves the other capped at
  what com5 gives. See further than you will ever go, or hear sooner.
- **DISCOVERIES.** Surveys, landfalls, long crossings and a slow ambient roll
  turn up named findings that pay in evidence — and five of them unlock a
  **hidden tech**, a node not on the tree at all until it is found, whose
  numbers are the only ones in the game that beat the tier-5 spine. Precursor
  Alloys out of ruins nobody built. Cryptobiotic Spores off a world that was
  already alive. The invariant that made it safe: `SE.tickDiscoveries` takes
  **no RNG draw at all** until something has been surveyed or settled, so the
  opening of the game is the opening it always was.

Save v15; new file `js/discoveries.js`; harness report `tech`. Pacing moved
deliberately — endgame ships are ~23% faster (Propulsion had *zero* passive fx
before this and now has an identity), and the reference table in CLAUDE.md was
rebaselined. The core tensions were re-verified and hold: no focus policy
reaches self-sufficiency on a good world without Biotech (industry 87%), a
marginal world is still hopeless, and a 200-year crossing at comfort 25 still
lands 222 of 1,000.

**Backlog:** research programmes running in parallel (allocate output across
several fronts instead of picking one); doctrine-scoped decision events; a
discovery *chain* — one finding that opens the next.

---

## Phase 8 — The Archive, legible ✅ shipped (all four parts)

> **Shipped:** Part B (structured effects & unlocks), Part C (the two-surface
> screen), Part A1 (the survivability road) at save v16 — and then **A2 plus
> the whole Phase 8 backlog** at save v17 (see *Phase 8 backlog* below). What
> follows is the plan as written; the numbers in the diagnosis are the
> measured "before".

**Goal:** Phase 7 gave research a shape. It did not give it a *readout*. Three
things are wrong and they are all the same thing: **the card does not tell you
what the tech does.**

### The diagnosis

Measured on a fresh game at 1900×1100 (headless-Chrome screenshot recipe,
CLAUDE.md §6):

| Symptom | Number |
|---|---|
| Cards rendered on the Archive at game start | 65 |
| …of those, clickable | **6** |
| Techs carrying more than one unrelated payload | **31 of 70** |
| Techs whose real payload is a part the card only NAMES | 24 |
| Techs that open a Sol site or a Works station and never say so | 14 |
| fx keys with a rendering function (`siteFxLabel`, `stationFxLabel`, `projectFxLabel`) | Sol ✅ Works ✅ Projects ✅ **Tech ❌** |

That last row is the root cause. Every other construction system in the game
renders its effects from data through a label function. **The Archive is the
only one that renders them from an English sentence a human typed by hand** —
so the numbers are inconsistent, sometimes absent, and always mixed into
flavour prose. `com2` says *"Research ×1.45, mishaps −12%, colony science
×1.5, horizon ×1.9, signal 0.85c"* in one comma-soup line; `prop1` says
*"Sustained fusion burns hot enough to matter between stars"* and never
mentions that it is the only reason you can fly anywhere.

And the unlock line is the worst of it. `struct1` renders:

```
🔓 Corner Truss · Whipple Armor · Engineering Bay
```

Three names, no slot, no size, no numbers, no cost. The player learns what
they are by researching the tech and then hunting the designer palette. The
data to fix this is **already on the parts** (`type`, `shape`, `costMat`,
`fx`, `icon`) — nothing new has to be authored.

---

### Part A — one tech, one promise

**The rule:** a tech may carry **one theme**. Several fx keys are fine when
they are one idea said in the sim's own terms — `bio3` giving growth ×1.9 +
needs −35% + habitability +10% is *"crops that work"*, and splitting it would
make the tree worse. `com2` giving labs + ship safety + colony science +
telescope horizon + signal speed is **five unrelated systems** wearing one
name, and that is why the card cannot be read.

**Doctrines are exempt.** A fork must be a *build*, not a number — `prop_cold`
handing you speed, mishap resistance, the Steady-State Torch and the Flux
Damper together is the payoff for foreclosing the other road. Leave all six.

#### A1 — part splits (blast radius: **LOW**)

Every tech id survives, every fx value is untouched, only `techReq` strings on
parts move. Nothing in `SE.BALANCE` changes; no reference table moves except
the harness `ships` part-availability-by-era listing.

| Tech | Carries today | Proposed |
|---|---|---|
| `struct1` Orbital Assembly Yards | yardMax 3 · buildSpeed ×1.2 · **Corner Truss · Whipple Armor · Engineering Bay** | Keeps the yard, and only the yard. |
| — new T1 side | | **Debris Shielding** → Whipple Armor, Micro Plating |
| — new T1 side | | **Damage Control Doctrine** → Engineering Bay, Corner Truss |
| `struct3` Orbital Drydocks | yard 5 · buildSpeed · slipway · **Ark hull · Aegis Field Plating** | Keeps the yard and the hull (a drydock builds big hulls — one idea). |
| — new T3 side | | **Active Deflection** → Aegis Field Plating |
| `struct4` Nanofactory Yards | yard 6 · buildSpeed · slipway · **Grand Ark · Deflection Matrix** | Keeps yard + hull. |
| — new T4 side | | **Field Emitters** (req Active Deflection) → Deflection Matrix |
| `com2` Laser Relay Chains | 5 fx · **Command Hub · Deep Relay Array** | Command Hub moves to `com1`, which already carries the Astrogation Suite — one navigation-and-sensors kit. Deep Relay Array stays (it IS the relay chain). |

Left alone deliberately: `prop1` (Fusion Torch + Torch Booster — one drive
kit), `hab1` (Micro Pod + Rotational Habitat — one habitat kit), `ind1`
(production + Bulk Freight Hold — the hold is what mining pays for).

**Why this is worth doing beyond tidying:** Structures today means *hulls and
yards*, and survivability is homeless — armor parts are scattered across
`struct1`/`3`/`4` as riders on yard upgrades. A1 gives it a road of its own:
Debris Shielding → Active Deflection → Field Emitters. That is tree *shape*,
not housekeeping.

#### A2 — the Communications spine (blast radius: **HIGH** — needs a decision)

`com1`…`com5` each carry four or five keys across four unrelated systems:
Earth labs, colony labs, ship mishap rates, survey horizon, signal speed. The
consequence is that Communications is **never a decision** — it is mandatory
for four separate reasons at every tier, so every run researches all five.

Proposal: keep the spine as the ID-bearing line so every `techReq: 'com3'` in
Sol, Works and the parts list still resolves, and split the other axes off it.

| Axis | Today | Proposed home |
|---|---|---|
| `research` + `colonyResearch` | spine | **stays on the spine** — the Archive is Communications' own identity |
| `telescope` | spine | a dedicated **Observation** line, ending where it already ends (`com_eye`, The Long Eye) |
| `signal` | spine | a dedicated **Signal** line, ending at `com_wire` (The Short Wire) |
| `warning` (ship mishaps) | spine | moves to the new Structures survivability line from A1, where it belongs |

Communications becomes three parallel roads instead of one mandatory column,
and 📡 The Great Antenna stops being a fork bolted onto the top of a spine
that already did both jobs — it becomes the moment two roads you have been
running in parallel demand you pick one.

**The cost, stated plainly.** This moves four reference tables in CLAUDE.md
(the signal-speed table, the command-window table, the chart-at-Comms-I/III/V
table, the mishap figures) and re-baselines the harness `comms`, `survey`,
`tech` and `decisions` reports. It is a balance change wearing a legibility
change's clothes, and it should be its own commit with a full before/after
`diff` — never bundled with Part B or C.

**Decision needed:** do A2, defer A2, or drop it. Parts B and C stand alone
and are worth shipping either way — with structured effect rendering, even an
unsplit `com2` reads as five clean labelled chips instead of one sentence.

---

### Part B — say what you get

This is the part that answers the actual complaint, and it is mostly
mechanical.

**B1 · `SE.techFxLabel(key, val)`** — new in `js/tech.js`, the fourth member
of a family that already exists (`SE.siteFxLabel`, `SE.stationFxLabel`,
`SE.projectFxLabel`). One table, one line per fx key, in the player's
language — and **carrying its own aggregation semantics**, because that IS the
mechanic and today it is explained in prose on three of seventy cards:

```
yardMax: 3      → 🏗️ Shipyard upgradable to level 3
slipway: 1      → 🛠️ +1 building berth              (adds — never replaced)
shipSpeed: 1.06 → ⚡ Every ship ×1.06 cruise speed    (stacks with the others)
research: 1.45  → 🔬 Earth research ×1.45            (replaces lower tiers)
consumption: 0.8→ 📦 Supply needs −20%               (best value wins)
telescope: 1.9  → 🔭 Survey horizon ×1.9             (replaces lower tiers)
signal: 0.85    → 📡 News travels at 0.85c           (replaces lower tiers)
comfort: 5      → 🛋️ +5 comfort on every ship        (adds)
```

The parenthetical is generated from the key's membership in
`MAX_KEYS`/`MIN_KEYS`/`SUM_KEYS`/`MULT_KEYS` — the list that already IS the
semantics. A player currently has no way to learn that a tier-1 side tech
still pays at tier 5 except by reading a sentence that happens to say so.

**B2 · `SE.techUnlockDetails(techId)`** — replaces the name-only
`SE.techUnlocks`. Returns structured entries the UI renders as real chips:

```
🔧 Corner Truss      util · 3 cells · ⛏️120 · 🛡️+20 · ⚠️−5% mishaps
🛡️ Whipple Armor     armor · 1×3 · ⛏️90 · 🛡️+25
🔧 Engineering Bay   util · 2×2 · ⛏️140 · 🔧2 hull/yr · ⚠️−8% mishaps
```

`modFxLabel` (currently private inside the designer, ui.js:1835) gets promoted
to `SE.modFxLabel` in ship.js so the designer and the Archive read from one
function and can never disagree.

**B3 · the invisible unlocks.** 14 techs open a Sol site stage or a Deep Space
Works station stage and the card says nothing. `com3` alone opens four. Add
them to `techUnlockDetails` by walking `SE.BALANCE.sol.sites` and
`SE.BALANCE.works.types` for matching `techReq`:

```
🌙 Also opens: ❄️ Kuiper Frontier II · 🔭 Watchtower II · 📡 Comm Array I · 🔬 Research Station I
```

**B4 · `desc` becomes flavour only.** Every number currently written by hand
into a tech description gets deleted and rendered from `fx` or from the
unlock's own stats instead. ~45 descriptions edited; no logic changes.

**New invariant for CLAUDE.md:** *never write a number in a tech `desc`. If it
is not rendered from `fx` or from an unlock's own data, it is not real.* That
is the guard against this rotting again, and the `tech` harness report will
enforce it (see Part D).

---

### Part C — the screen

Today: six columns × five tiers, ~65 permanently-expanded cards each running
8–12 lines, `min-width: 1480px` forcing a horizontal scrollbar, a vertical
scrollbar on top of that, and an SVG edge layer at 22% opacity that crosses
the whole grid and reads as noise. Six of those cards are clickable.

**C1 · Card → tile.** The tile keeps: name, side/found tag, state chip (cost +
ETA, or ✓, or the evidence shortfall). Plus **at most two** effect chips and a
`🔓 3` unlock count. Four lines instead of twelve — roughly triples the tiers
on screen without touching the grid geometry.

**C2 · Detail pane.** Clicking a tile opens a pane (right-hand rail, ~340px)
holding everything the tile dropped: flavour, the full B1 effect list, the B2
unlock chips with part stats and a shape preview, the prerequisite chain, the
field-data cost with its ETA, the doctrine warning — and the **Begin /
Commission** button. Moving the button out of the tile makes the grid pure
navigation and the commitment deliberate, which also gives the doctrine fork a
real confirmation surface instead of a browser `confirm()`.

**C3 · Progressive disclosure.** A view filter in the header:
**Available** (default: researched + can-commission + evidence-short) ·
**Branch** · **All**. At game start that is six tiles, not sixty-five
paragraphs. The full tree stays one click away for planning.

**C4 · Edges on demand.** Draw only the edges touching the hovered or selected
tech, plus the completed spine. The all-edges spaghetti is unreadable and
costs a full `getBoundingClientRect()` sweep per render.

**C5 · Branch focus** (optional, judge after C1–C3). Clicking a branch header
expands that column to full width with side techs laid out beside the spine;
the other five collapse to narrow strips.

---

### Part D — verification

1. `node --check js/*.js tools/headless.js`.
2. Capture `node tools/headless.js` **before**, `diff` after. With Part A1 +
   B + C only, movement is expected in the `tech` report (tech count 70 → ~75,
   the doctrine ✓ table unchanged) and in `ships` (part availability by era).
   **Every other report must be byte-for-byte identical** — no fx value
   changes, and `js/tech.js` stays RNG-free. If A2 lands, `comms`, `survey`
   and `decisions` move too, in a separate commit with its own before/after.
3. **New harness table: "what the card says."** For every tech, print its
   rendered B1 effect lines and B2 unlock lines. A tech whose entire payload
   is invisible to the player then fails the report instead of shipping —
   which is the regression test this whole phase exists to create, and it is
   about thirty lines.
4. `SE.techPath` picks up new non-hidden, non-doctrine techs automatically, so
   "all tech" needs no edit.
5. Bump `SE.SAVE_VERSION` (new tech ids change what `state.researched` may
   contain). No migration — saves are disposable.
6. Re-screenshot the Archive with the CLAUDE.md headless-Chrome recipe and
   re-count: tiles on screen, tiles clickable, lines per tile.

### Sequencing

**B → C → A1 → A2.** B is pure gain with no layout risk and makes the clutter
measurably worse-looking before C fixes it, which is the right order: the
structured data has to exist before the pane can show it. A1 lands after the
screen can display an unlock properly — otherwise the new side techs are just
three more paragraphs. A2 is a separate, re-baselining commit and only if the
Communications restructure is wanted at all.

---

## Phase 8 backlog ✅ shipped — and A2 with it

Four items, one commit each in spirit, all at **save v17**. Three of them turn
out to be the same feature seen from different angles: the Archive knew things
the player could not ask it, and could not be told a plan.

### A2 — the Communications spine, split

Shipped as specced. `com1…com5` keep their ids (so every `techReq` in Sol,
Works and the parts list still resolves) and keep **only** the Archive's own
identity — `research`, `colonyResearch`, and the new `programmes`. The other
three axes became their own roads off the same trunk:

| Road | Carries | Ends at |
|---|---|---|
| **Observation** `obs1 · com_interf · com_dopp · obs4 · obs5` | `telescope`, `dataSurvey` | ⚖️ The Long Eye |
| **Signal** `sig1 … sig5` | `signal` | ⚖️ The Short Wire |
| **Structures survivability** (from A1) | `warning` | Standing Screens (new T5) |

The evocative names went with the machinery they describe — Laser Relay
Chains, Quantum Buoy Network, Interstellar Internet and Tachyon Beacons are
Signal-road techs now, and the spine reads as institutions (Automated Data
Reduction, Standing Research Cadres, The Interstellar Academy, Continuous Peer
Networks). The Sol and Works stages follow their own road: the Kuiper Frontier
and the Watchtower gate on Observation, the Communication Array on Signal, the
Research Station on the spine.

**What moved and what did not.** Every signal value is unchanged at every tier
(0.55 → 3.00c), so the light-lag and command-window tables are numerically
identical — only the tech names in them changed. Every `warning` value is
unchanged (0.05 → 0.45). What moved is the *chart*: the Observation road uses
the side-tech values the spine used to shadow, so horizon-by-tier goes
1.4 / 2.2 / 3.0 / 3.6 / 5.0 (was 1.4 / 1.9 / 2.6 / 3.6 / 5.0) and charts
26 / 37 / 43 / 47 / 61 systems. The endgame is exactly where it was — the same
telescope 6.5, signal 3.00, warning 0.45 — because the roads reproduce the
spine's ceilings. **The balance change is that all three are now a choice.**

📡 The Great Antenna finally reads as designed: it is no longer a fork bolted
onto a spine that already did both jobs, it is the moment two roads you have
been running side by side demand that you pick one.

### Parallel programmes

`state.research.active` is an array. `SE.researchSlots` = `slotsBase` **1** +
the SUM fx `programmes` + the same key summed over the Deep Space Works, capped
at **4**. Capacity is bought (`com3`, `com5`, every Research Station III) and
it is **taxed**: each extra front costs 9% of the *total* output and the rest
splits evenly, so `n = 1` is ×1.00 exactly and every pre-existing pacing table
is byte-identical. Two 5,000-point programmes at 200/yr: serial lands the first
at yr 25 and both at yr 51; parallel lands the first at yr 55 and both at 56.
**Breadth never buys speed — it buys not having to guess the order.**

### The road ("path to here")

`SE.techRoadTo` returns the unresearched prerequisite chain; one button on the
rail queues it, and free fronts pull from the head. The chain was always
*readable* and never *actionable*. **The road will not commit a doctrine** — it
parks at the fork, says so once, and waits, because a fork is the one research
decision the game asks for out loud. It also stops at anything it cannot start
rather than skipping ahead, so a stalled road is visible instead of silently
reordered.

### Search

One box in the Archive header, matching the *same rendered strings the cards
show* — every `SE.techFxLabel` line, every `SE.techUnlockDetails` entry, the
flavour. So "speed" finds every programme touching cruise speed, "berth" finds
the slipways, "Luna" finds the tech that opens Luna's next stage. It searches
the whole tree and overrides the view filter on purpose: a question about what
*exists* must not be answered with "…among the six things you can afford".

### Verification

Save v17; new harness report `programmes` (the tax, serial vs parallel, where
fronts come from, the road walked until it refuses a fork, and a guard block
proving one front is arithmetically the old game). Everything from `earth`
through the fog-of-war tables is **byte-for-byte identical** — the split
disturbed nothing upstream of the survey report, and the parallel/road
machinery is neutral until capacity is built. Two harness yardsticks were
fixed rather than re-baselined, because A2 had quietly invalidated them:

- the doctrine/found-tech **✓ column** compared against the *spine*, which
  stopped meaning anything once `telescope`/`signal` left it. It now compares
  against every non-fork non-hidden tech in the game — which is what "beats
  what you could have had anyway" always meant.
- `solStrategyRun`'s research backdrop was **cheapest-available**, which is not
  stable against the tree growing sideways: nine new Communications side techs
  collapsed all four Sol strategies onto one row. It now takes the cheapest
  **spine** tech first. THE OPENING and THE LUNA QUESTION — the two RNG-free
  tables carrying Sol's invariants — are untouched.

**Backlog after this:** doctrine-scoped decision events and the discovery
*chain* (both still open from Phase 7); station-scoped decision events and
multi-hop Waystation routing (Phase 5); lagged survey results, standing
doctrine and the "last known transmission" memorial (Phase 6); and a legacy
screen built on the Chronicle.

---

## Working agreement (unchanged from CLAUDE.md)

Every phase: tuning in `SE.BALANCE` · emergent over scripted · harness
scenario proving the numbers · `node --check` everything · `SE.SAVE_VERSION`
bump when the state shape changes (saves are disposable — no migrations) ·
update the reference table in CLAUDE.md when pacing intentionally moves.
