# 🌌 SpaceExpander

A 2D deep-strategy game about humanity's thousand-year colonization of the stars.
No faster-than-light travel — only generation ships, patience, and planning.

## How to play

**Just double-click `index.html`.** It runs in any modern browser (Chrome, Edge, Firefox),
no install or server needed. The game autosaves to your browser every 30 seconds;
use **Export** to keep a save file you can move between browsers.

## The game

It's 2075. You direct Earth's colonization program across centuries, then millennia:

1. **🪐 Develop the solar system.** Earth alone produces what it produces
   and no more — every increase comes from a place you build. Luna's foundries
   (which make everything else in Sol go up faster), Mars' domes, the Belt's
   refineries, Venus' cloud cities, Mercury's solar fields, arrays out past
   the last planet, and finally a swarm around the Sun itself. Ten sites,
   three or four named stages each; Earth ships the hardware and Sol's own
   construction crews pay the rest in years. Select Earth for the zoomed-in
   system view.
2. **🛰️ Probe** nearby stars. The map starts almost empty: telescopes resolve
   the ~20 light-years around Sol and can tell you a star's name and colour,
   and nothing whatsoever about its worlds. Everything past that is not on
   the chart at all. A probe is the only thing that learns whether a world
   is habitable — and every system it surveys becomes a new vantage point,
   pushing the chart further out. Probe the frontier and the sky opens up;
   Communications research widens the horizon from home.
3. **🚀 Launch generation ships.** Voyages take decades to centuries. Load enough
   supplies for the crossing (the designer does the math for you) — whole generations
   will be born and die aboard. Comfort matters: unhappy ships suffer mutinies;
   comfortable ones grow on the way.
4. **📦 Sustain young colonies.** New colonies burn supplies until their own
   infrastructure catches up. Create automated freighter supply routes, or watch
   your first landfall starve 12 light-years from help.
5. **🏗️ Govern each colony.** Give a world **standing orders** — Agriculture,
   Industry, Science, Expansion — and its working-age hands redistribute over
   about fifteen years (agriculture is relief now, industry wins the century).
   Then **commission projects**: an Orbital Depot, a Geothermal Grid, a
   University, Family Support Programs, Deep Shelters. Earth ships the
   equipment; the colony builds it with the same crews that build the farms,
   so the harvests visibly slow for a couple of decades. Each is permanent,
   built once, and every one is a trade rather than an upgrade.
6. **🔬 Research.** Six branches — Propulsion, Habitation, Engineering,
   Communications, Biotech, Industry — five tiers each. Faster drives, bigger
   arks, tougher hulls, self-sufficient agriculture, richer industry.
7. **🌱 Watch them stand alone.** Colonies grow Outpost → Settlement → Township →
   Colony City → Metropolis → Stellar Nation, eventually needing nothing from Earth
   and feeding research back to you. The age pyramid in the colony and ship
   panels is the real population model — watch a founding cohort bulge move
   up it over a century, or a hard voyage turn it upside down.
8. **⚖️ Decide under pressure.** Crises pause the clock and put the choice in
   your hands: quarantine an epidemic or let it burn through, crack down on a
   shipboard mutiny or concede reforms, gamble on a hot drive restart. The
   safe option is always there — the interesting one costs something.
9. **📋 Answer the Assembly.** Earth's government offers optional directives —
   survey targets, settlement quotas, supply lifelines — with real rewards for
   delivery and no penalty for declining. The 📊 Chronicle tab tracks them,
   graphs your thousand years, and keeps every milestone forever. If being
   asked every fifteen years gets old, flip **⚡ Auto-accept** in that tab
   (or take the third option on any directive modal): they're then accepted
   as they arrive and never stop the clock. Real crises still stop it.
10. **💫 The wave continues.** With Colonial Shipyards researched, mature colonies
   launch *their own* arks at nearby stars. Settlement spreads outward without you —
   the true endgame is watching civilization outgrow its cradle.

## Controls

| Input | Action |
|---|---|
| Drag | Pan the map |
| Scroll | Zoom (to cursor) |
| Click | Select star / ship |
| `Space` | Pause / resume |
| Drag the time bar | Set the pace of time anywhere from 1 week to 200 years per second (scroll it to nudge) |
| `1`–`5` | Jump the time bar to its detents (1wk/s · 3mo/s · 2yr/s · 20yr/s · 200yr/s) |
| `−` / `=` | Nudge the pace down / up |
| `Shift` + drag | Ignore the detents |

## Tips for your first run

- This is a slow simulation: the bar's slow end is one game-week per second.
  Ride the fast end through the long crossings; drag back down for launches
  and landfalls.
- Probe **Alpha Centauri**, **Tau Ceti**, **Epsilon Eridani** and **Ross 128** early — good candidates hide among them, and the panel will not tell you which until a probe lands.
- Send at least one probe at the *far edge* of the chart, not just the doorstep. A survey out there becomes an observatory, and the systems it uncovers are the ones you'll actually settle in the second millennium. The dashed **survey horizon** ring on the map is the edge of what you know.
- Research **Fusion Torch Drives** first; 220-year voyages are miserable. Then **Rotational Habitats** — comfort is fertility, and a spartan ship quietly loses its people generation by generation.
- **Overpack supplies on the colony ship.** A young colony needs decades of imports before its farms catch up, and at early ship speeds a freighter takes lifetimes to arrive. The surplus you load becomes the colony's survival fund; supply routes shine later, when drives improve.
- Marginal worlds (low habitability) may *never* feed themselves without biotech — colonize them knowing they're permanent dependents, or don't. A **Geothermal Grid** is the one project that meaningfully lifts a cold world; on a temperate one it does nothing.
- Commission projects **early**, while a colony is small: the materials bill scales with the population you're building for, but the years of local labour don't.
- Build **Luna** first if you mean to build everything: it produces almost nothing itself, but Sol's whole construction output runs through it, so every stage after it goes up faster. Build **Earth Orbit** first if the 25-year wait for tier-1 research is what's killing you — it nearly halves it.
- Materials are rarely what limits the Sol programme; **construction capacity** is. That is why the order you build in matters more than the total you can afford.
- The red ring around a colony means starvation. Green means self-sufficient.

## Project structure

```
index.html          — page shell & script loading order
css/style.css       — all styling
js/util.js          — helpers, seeded RNG, formatting
js/data.js          — SE.BALANCE (ALL tuning numbers), stars, tech tree, events
js/demography.js    — age-cohort population model (births, deaths, aging)
js/sol.js           — Sol system development: sites, stages, construction
js/galaxy.js        — procedural galaxy generation + fog of war (what is charted)
js/tech.js          — research logic & tech effects
js/decisions.js     — interactive decision events (pause-and-choose crises)
js/history.js       — long-run stat sampling + permanent chronicle
js/directives.js    — Assembly directives (optional objectives & rewards)
js/ship.js          — ship blueprints, construction, voyages, supply routes
js/colony.js        — colony food economy, infrastructure, focus policies,
                      projects, self-expansion
js/sim.js           — game state + master simulation tick
js/render.js        — canvas star map renderer
js/ui.js            — panels, modals, input
js/save.js          — autosave / export / import
js/main.js          — bootstrap & main loop
CLAUDE.md           — developer guide (architecture, invariants, workflows)
tools/headless.js   — run the sim in Node & print balance/pacing reports
```

Every tuning number lives in `SE.BALANCE` at the top of `js/data.js`.
Change values there, then verify the pacing numerically:

```
node tools/headless.js
```

See `CLAUDE.md` for the full development guide.
