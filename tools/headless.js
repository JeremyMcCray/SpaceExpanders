#!/usr/bin/env node
/* SpaceExpander — tools/headless.js
   Headless balance harness. Runs the real game simulation in Node (no
   browser, no rendering) and prints pacing reports, so balance changes in
   js/data.js (SE.BALANCE) can be verified NUMERICALLY instead of by feel.

   Usage:
     node tools/headless.js            # run every report
     node tools/headless.js earth     # Earth economy & research pacing
     node tools/headless.js ships     # component ship designs per tech era
     node tools/headless.js colony    # colony lifecycle scenarios
     node tools/headless.js voyage    # generation-ship voyage scenarios
     node tools/headless.js speed     # real-time pacing at each speed
     node tools/headless.js decisions # force-fire every decision × option
     node tools/headless.js directives # offer generation, progress, rewards
     node tools/headless.js focus     # colony scenarios × focus policies
     node tools/headless.js projects  # colony projects: cost, labour, payoff
     node tools/headless.js demography # ASCII age pyramids (colony & ship)
     node tools/headless.js survey    # fog of war: horizon, priors, probe chain
     node tools/headless.js autodirectives # directive standing orders vs the clock
     node tools/headless.js sol       # Sol system development: sites, strategies
     node tools/headless.js stations  # Deep Space Works: megaprojects at other stars
     node tools/headless.js comms     # light lag: news age, relays, command window
     node tools/headless.js archive   # what every tech CARD says, rendered from data
     node tools/headless.js --seed 42 # deterministic RNG (default 1234)

   How it works: a tiny `window` shim is created, the sim-side game files are
   loaded in the same order as index.html (minus render/ui/save/main which
   need a DOM), and scenarios drive SE.tick() directly. Math.random is
   replaced with a seeded RNG so runs are reproducible. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ---------- environment shim ----------
const sandbox = {};
sandbox.window = sandbox;            // window.SE === SE
sandbox.performance = { now: () => Date.now() };
sandbox.console = console;
sandbox.Math = Object.create(Math);  // patchable Math for seeded runs
vm.createContext(sandbox);

const ROOT = path.join(__dirname, '..');
// Simulation-side files only, same order as index.html
const FILES = ['js/util.js', 'js/data.js', 'js/demography.js', 'js/galaxy.js',
  'js/tech.js', 'js/discoveries.js', 'js/sol.js', 'js/works.js', 'js/comms.js', 'js/decisions.js',
  'js/history.js', 'js/directives.js', 'js/ship.js', 'js/colony.js', 'js/sim.js'];
for (const f of FILES) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
}
const SE = sandbox.SE;

// ---------- seeded, reproducible randomness ----------
const argv = process.argv.slice(2);
function argVal(flag, dflt) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const SEED = parseInt(argVal('--seed', '1234'), 10);
sandbox.Math.random = SE.makeRng(SEED);

// ---------- tiny report helpers ----------
const fmt = (n, d = 1) => (typeof n === 'number' && isFinite(n)) ? n.toFixed(d) : String(n);
function header(title) { console.log('\n' + '═'.repeat(64) + '\n  ' + title + '\n' + '═'.repeat(64)); }
function table(rows, cols) {
  const widths = cols.map(c => Math.max(c.label.length,
    ...rows.map(r => String(r[c.key]).length)));
  console.log(cols.map((c, i) => c.label.padEnd(widths[i])).join('  '));
  console.log(cols.map((_, i) => '─'.repeat(widths[i])).join('  '));
  for (const r of rows) console.log(cols.map((c, i) => String(r[c.key]).padEnd(widths[i])).join('  '));
}

function runYears(state, years, step = 0.1, perYear = null) {
  let t = 0;
  let nextReport = 1;
  while (t < years - 1e-9) {
    const dt = Math.min(step, years - t);
    SE.tick(state, dt);
    t += dt;
    if (perYear && t >= nextReport - 1e-9) { perYear(t); nextReport += 1; }
  }
}

// A controlled test world appended to a fresh game state.
function makeTestState(hab, res) {
  const state = SE.newGame(SEED);
  state.stars.push({
    id: state.stars.length, name: 'Testworld', cls: 'G',
    x: 10 * SE.CONST.LY_SCALE, y: 0, distLy: 10,
    hab, res, haz: 1, world: 'rocky', surveyed: true,
  });
  return state;
}

// ---------- REPORT: Earth economy & research ----------
function reportEarth() {
  header('EARTH ECONOMY (fresh game, no player actions)');
  const state = SE.newGame(SEED);
  const r = SE.earthRates(state);
  console.log(`Start stock:  ${fmt(state.materials, 0)} materials, ${fmt(state.supplies, 0)} supplies`);
  console.log(`Income:       ${fmt(r.materials)} mat/yr · ${fmt(r.supplies)} sup/yr · ${fmt(r.research)} research/yr`);
  // Preset designs at the START (shipyard lv1 = probes only; a colony
  // mission needs yard investments first — that ramp is intentional).
  const probe = SE.designStats(state, SE.presetDesign(state, 'probe'));
  const yard3 = SE.newGame(SEED); yard3.shipyard = 3; // clipper+hauler? (hauler also needs struct2)
  const yard2 = SE.newGame(SEED); yard2.shipyard = 2;
  const freighter = SE.designStats(yard2, SE.presetDesign(yard2, 'freighter'));
  const pioneer = SE.designStats(yard2, SE.presetDesign(yard2, 'colony'));
  console.log(`Ship costs:   probe ${probe.costMat} · clipper freighter ${freighter.costMat} (yard 2) · clipper pioneer ship ${pioneer.costMat}, ${pioneer.capacity} colonists (yard 2)`);
  console.log(`Years of income per ship (from zero): probe ${fmt(probe.costMat / r.materials)} · freighter ${fmt(freighter.costMat / r.materials)} · pioneer ${fmt(pioneer.costMat / r.materials)}`);
  const open = SE.SOL_SITES.filter(s => SE.siteStatus(state, s.id).status === 'available');
  console.log(`Sol program:  ${fmt(SE.solBuildOutput(state))} work/yr · openings: `
    + open.map(s => `${s.name} ${SE.siteStages(s.id)[0].mat} mat/${SE.siteStages(s.id)[0].work} work`).join(' · ')
    + ` (see the "sol" report)`);
  console.log(`Shipyard:     lv${state.shipyard} (max ${state.effects.yardMax} pre-tech) · upgrade to lv2 costs ${SE.shipyardUpgradeCost(state)} mat · slipways ${SE.maxSlipways(state)}`);

  header('RESEARCH PACING (no colonies, base labs, uninterrupted)');
  const tiers = [1, 2, 3, 4, 5].map(tier => {
    const t = SE.TECHS.find(x => x.branch === 'Propulsion' && x.spine && x.tier === tier);
    return { tier, name: t.name, cost: t.cost, years: fmt(t.cost / r.research) };
  });
  table(tiers, [
    { key: 'tier', label: 'Tier' }, { key: 'name', label: 'Tech (Propulsion)' },
    { key: 'cost', label: 'Cost' }, { key: 'years', label: 'Years @ base labs' },
  ]);
  console.log('(Later tiers assume colony research joins in — see colony report.)');
}

// ---------- REPORT: colony lifecycle ----------
function colonyScenario(label, hab, res, settlers, supplied, years, researched) {
  const state = makeTestState(hab, res);
  if (researched && researched.length) {
    state.researched = researched.slice();
    state.effects = SE.computeEffects(state.researched);
  }
  const star = state.stars[state.stars.length - 1];
  const colony = SE.foundColony(state, null, star, SE.demo.settlers(settlers));
  // "Perfect supply line" = the stock is topped back up once a year to a
  // ~20-year buffer of the CURRENT population's needs (Earth sends whatever
  // it takes); what it took to top up is that year's import bill.
  const bufferFor = (pop) => pop * SE.BALANCE.colony.usePerColonistYr * 20;
  colony.supplies = supplied ? bufferFor(settlers) : bufferFor(settlers) * 0.1;
  const rows = [];
  const checkpoints = new Set([5, 10, 25, 50, 75, 100, 150, 200, 300, 400, 500].filter(y => y <= years));
  let selfSuffYear = null, imported0 = 0;

  runYears(state, years, 0.1, (t) => {
    const c = state.colonies.find(x => x.starId === star.id);
    if (!c) { if (!rows.dead) { rows.push({ yr: Math.round(t), pop: 'DEAD', ss: '—', tfr: '—', net: '—', imp: '—' }); rows.dead = true; } return; }
    // import bill = what local production could NOT cover this year
    let imported = 0;
    if (supplied) {
      imported = Math.max(0, SE.colonyFoodNeed(state, c) - SE.colonyFoodProduction(state, c));
      c.supplies = Math.max(c.supplies, bufferFor(c.population)); // Earth keeps the depots full
    }
    imported0 += imported;
    if (selfSuffYear === null && c.selfSufficient) selfSuffYear = Math.round(t);
    if (checkpoints.has(Math.round(t)) && Math.abs(t - Math.round(t)) < 0.05) {
      const r = c.lastRates || { tfr: 0, birthsPerYr: 0, deathsPerYr: 0 };
      const net = c.population > 0 ? (r.birthsPerYr - r.deathsPerYr) / c.population * 100 : 0;
      rows.push({
        yr: Math.round(t), pop: SE.fmtNum(c.population),
        ss: Math.round(SE.selfSufficiency(state, c) * 100) + '%',
        tfr: fmt(r.tfr), net: (net >= 0 ? '+' : '') + fmt(net, 2) + '%',
        imp: fmt(imported, 1) + '/yr',
      });
    }
  });

  header(`COLONY: ${label} — ${settlers} settlers, hab ${hab}, ${supplied ? 'PERFECT supply line' : 'NO supply line'}`);
  table(rows, [
    { key: 'yr', label: 'Year' }, { key: 'pop', label: 'Pop' },
    { key: 'ss', label: 'SelfSuff' }, { key: 'tfr', label: 'Kids/fam' },
    { key: 'net', label: 'Net growth' }, { key: 'imp', label: 'Imports' },
  ]);
  console.log(selfSuffYear !== null
    ? `→ Fully self-sufficient after ${selfSuffYear} years.`
    : `→ NOT fully self-sufficient after ${years} years (emergent: growth vs infrastructure).`);
  if (supplied) {
    const fs = makeTestState(0.5, 1); fs.shipyard = 2;
    const cargo = SE.designStats(fs, SE.presetDesign(fs, 'freighter')).cargoMax;
    console.log(`→ Total supplies imported: ${SE.fmtNum(imported0)} (an early clipper freighter carries ${cargo}/run).`);
  }
}

function reportColony() {
  colonyScenario('good world', 0.62, 1.1, 1000, true, 300);
  colonyScenario('good world + Biotech II', 0.62, 1.1, 1000, true, 300, ['bio1', 'bio2']);
  colonyScenario('good world, abandoned', 0.62, 1.1, 1000, false, 100);
  colonyScenario('marginal world', 0.30, 1.0, 1000, true, 300);
  colonyScenario('marginal world + Biotech IV', 0.30, 1.0, 1000, true, 300, ['bio1', 'bio2', 'bio3', 'bio4']);
}

// ---------- REPORT: generation-ship voyage ----------
function voyageScenario(label, colonists, comfort, years, supplyYears) {
  const state = makeTestState(0.6, 1);
  const ship = {
    id: 'test', name: 'Testship', cls: 'colony', label: 'Generation Ship',
    fromX: 0, fromY: 0, destId: state.stars.length - 1,
    departYear: state.year, arriveYear: state.year + years + 1e6, // never arrives during run
    speedC: 0.02, hull: 100, hullMax: 100, comfort,
    demo: SE.demo.settlers(colonists), colonists,
    capacity: colonists, // loaded full: births only replace deaths
    supplies: colonists * SE.BALANCE.ship.usePerColonistYr * supplyYears,
    routeId: null, returning: false, log: [],
  };
  state.ships.push(ship);
  const rows = [];
  runYears(state, years, 0.1, (t) => {
    const yr = Math.round(t);
    if ([10, 25, 50, 100, 150, 200].includes(yr) && Math.abs(t - yr) < 0.05 && state.ships.includes(ship)) {
      const r = ship.lastRates || { tfr: 0 };
      rows.push({
        yr, pop: SE.fmtNum(ship.colonists), tfr: fmt(r.tfr),
        sup: SE.fmtNum(ship.supplies),
      });
    }
  });
  header(`VOYAGE: ${label} — ${colonists} aboard, comfort ${comfort}, supplies for ${supplyYears}yr of a ${years}yr run`);
  table(rows, [
    { key: 'yr', label: 'Year' }, { key: 'pop', label: 'Aboard' },
    { key: 'tfr', label: 'Kids/fam' }, { key: 'sup', label: 'Supplies' },
  ]);
  console.log(state.ships.includes(ship)
    ? `→ ${SE.fmtNum(ship.colonists)} arrive alive.`
    : '→ Lost with all hands.');
}

function reportVoyage() {
  voyageScenario('well-provisioned, spartan hull', 1000, 25, 200, 300);
  voyageScenario('under-provisioned', 1000, 25, 200, 120);
  voyageScenario('comfortable ark', 1000, 70, 200, 300);
}

// ---------- REPORT: component ship designs across tech eras ----------
// Renders a design's frame grid with one letter per placed module.
function layoutAscii(design) {
  const hull = SE.hullById[design.hullId];
  const G = SE.hullGrid(hull);
  const grid = [];
  for (let y = 0; y < G.h; y++) {
    grid.push([]);
    for (let x = 0; x < G.w; x++) grid[y].push(G.mask[y * G.w + x] ? '·' : ' ');
  }
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const legend = [];
  (design.layout || []).forEach((p, i) => {
    const ch = letters[i % letters.length];
    for (const [cx, cy] of SE.moduleCells(SE.moduleById[p.id], p.rot)) grid[p.y + cy][p.x + cx] = ch;
    legend.push(ch + '=' + p.id);
  });
  return grid.map(r => '    ' + r.join('')).join('\n') + '\n    ' + legend.join(' ');
}

function reportShips() {
  header('SHIP DESIGNS (auto-fitted presets per tech era & shipyard level)');
  // "All tech up to tier N" now means ONE ROAD through the doctrines and no
  // hidden techs — there is no game state holding both halves of a fork.
  const tier = n => SE.techPath(n);
  const eras = [
    { label: 'start (yard 1)', yard: 1, researched: [] },
    { label: 'start (yard 2)', yard: 2, researched: [] },
    { label: 'tier 1-2 (yard 4)', yard: 4, researched: tier(2) },
    { label: 'tier 1-3 (yard 5)', yard: 5, researched: tier(3) },
    { label: 'everything (yard 6)', yard: 6, researched: tier(5) },
  ];
  const rows = [];
  const packs = [];
  for (const era of eras) {
    const state = SE.newGame(SEED);
    state.researched = era.researched;
    state.effects = SE.computeEffects(state.researched);
    state.shipyard = era.yard;
    for (const role of ['probe', 'freighter', 'colony']) {
      const p = SE.presetDesign(state, role);
      if (!p) continue;
      const s = SE.designStats(state, p);
      if (!s.ok) console.log(`⚠️ PRESET INVALID (${era.label} ${role}): ${s.problems.join(' / ')}`);
      rows.push({
        era: era.label, role: s.label,
        hull: SE.hullById[s.hullId].name, drive: SE.driveById[s.driveId].name,
        cells: `${s.cellsUsed}/${s.cells}`,
        spd: fmt(s.speedC * 100, 1) + '%c',
        cap: s.capacity || '—', cargo: s.cargoMax || '—',
        comfort: s.capacity ? Math.round(s.comfort) : '—',
        cost: Math.round(s.costMat), build: fmt(s.buildYears) + 'yr',
        alpha: fmt(4.4 / s.speedC, 0) + 'yr',
      });
      if (role === 'colony') packs.push({ label: era.label, design: p });
    }
  }
  table(rows, [
    { key: 'era', label: 'Era' }, { key: 'role', label: 'Preset' },
    { key: 'hull', label: 'Hull' }, { key: 'drive', label: 'Drive' },
    { key: 'cells', label: 'Cells' }, { key: 'spd', label: 'Speed' },
    { key: 'cap', label: 'Colonists' }, { key: 'cargo', label: 'Cargo' },
    { key: 'comfort', label: 'Comf' }, { key: 'cost', label: 'Mat' },
    { key: 'build', label: 'Build' }, { key: 'alpha', label: 'α Cen' },
  ]);
  console.log('Hull gates: ' + SE.HULLS.map(h =>
    `${h.name} = yard ${h.yardReq}${h.techReq ? ' + ' + SE.techById[h.techReq].name : ''}`).join(' · '));

  header('FRAME PACKING (colony preset per era — the grid IS the chassis)');
  for (const { label, design } of packs) {
    console.log(`  ${label} — ${SE.hullById[design.hullId].name}:`);
    console.log(layoutAscii(design) + '\n');
  }

  header('AUX / UTIL MODULES (fx wiring check on a yard-2 clipper)');
  const s2 = SE.newGame(SEED);
  s2.researched = tier(2);
  s2.effects = SE.computeEffects(s2.researched);
  s2.shipyard = 2;
  const base = { hullId: 'clipper', driveId: 'fusion', modules: { cargo_pod: 1 } };
  const baseStats = SE.designStats(s2, base);
  const auxRows = [['(bare)', baseStats]];
  for (const id of ['sail_foil', 'booster', 'astro_nav', 'eng_bay', 'relay_arr', 'whipple']) {
    const d = { hullId: 'clipper', driveId: 'fusion', modules: { cargo_pod: 1 } };
    d.modules[id] = 1;
    auxRows.push([id, SE.designStats(s2, d)]);
  }
  table(auxRows.map(([id, s]) => ({
    mod: id, fit: s.ok ? 'fits' : 'NO FIT',
    spd: fmt(s.speedC * 100, 2) + '%c',
    guard: fmt(s.eventGuard * 100, 0) + '%',
    repair: s.repairPerYr ? fmt(s.repairPerYr, 1) + '/yr' : '—',
    res: s.researchPerYr ? fmt(s.researchPerYr, 1) + '/yr' : '—',
    hull: Math.round(s.hull), cost: Math.round(s.costMat),
  })), [
    { key: 'mod', label: '+Module' }, { key: 'fit', label: 'Fit' },
    { key: 'spd', label: 'Speed' }, { key: 'guard', label: 'Guard' },
    { key: 'repair', label: 'Repair' }, { key: 'res', label: 'Research' },
    { key: 'hull', label: 'Hull' }, { key: 'cost', label: 'Mat' },
  ]);
  console.log('(speedBoost sums, capped at +' + Math.round(SE.BALANCE.ship.speedBoostMax * 100) + '%; relay research flows through earthRates → tickResearch.)');
}

// ---------- REPORT: real-time pacing ----------
function reportSpeed() {
  header('REAL-TIME PACING');
  const B = SE.BALANCE.time;
  // The dial is continuous, so sample the whole rail — not just the detents —
  // and check that no stretch of it is dead or unreachably coarse.
  const detents = B.speedNotches.map(v => SE.posFromSpeed(v));
  const rows = [];
  for (let i = 0; i <= 20; i++) {
    const pos = i / 20;
    const s = SE.speedFromPos(pos);
    const snapped = detents.some(d => Math.abs(d - pos) <= B.speedSnap);
    rows.push({
      pos: fmt(pos, 2) + (snapped ? ' ◆' : ''),
      label: SE.fmtSpeed(s),
      perSec: fmt(s, 3) + ' yr',
      perMin: fmt(s * 60, 1) + ' yr',
      century: fmt(100 / s / 60, 1) + ' min',
    });
  }
  table(rows, [
    { key: 'pos', label: 'Slider pos' }, { key: 'label', label: 'Readout' },
    { key: 'perSec', label: 'Game-time / real sec' },
    { key: 'perMin', label: '/ real min' }, { key: 'century', label: 'Real time per century' },
  ]);
  console.log('(◆ = detent: keys 1–5 and the snap points. Position maps log-wise onto '
    + fmt(B.speedMin, 3) + '–' + B.speedMax + ' yr/s.)');

  // Round-trip guard: every detent must land exactly back on itself, or the
  // snap tolerance would drift off the marks drawn on the rail.
  const bad = B.speedNotches.filter(v => Math.abs(SE.speedFromPos(SE.posFromSpeed(v)) - v) > 1e-9);
  console.log(bad.length ? '!! detent round-trip FAILED for: ' + bad.join(', ')
    : 'detent round-trip: OK (' + B.speedNotches.length + ' notches)');
}

// ---------- REPORT: decision events ----------
// Force-applies every decision × option to a fresh test state and prints
// what changed. Options marked (default) must reproduce the original
// non-interactive event behavior — eyeball them against SE.BALANCE.events.
function reportDecisions() {
  header('DECISION EVENTS (each option applied to a fresh test state)');
  const mk = () => {
    const state = makeTestState(0.6, 1);
    const star = state.stars[state.stars.length - 1];
    const colony = SE.foundColony(state, null, star, SE.demo.settlers(1000));
    colony.supplies = 500; colony.morale = 0.6;
    const ship = {
      id: 'tship', name: 'Testship', cls: 'colony', label: 'Generation Ship',
      fromX: 0, fromY: 0, destId: star.id, departYear: state.year,
      arriveYear: state.year + 100, speedC: 0.02, hull: 40, hullMax: 40,
      comfort: 30, demo: SE.demo.settlers(1000), colonists: 1000,
      capacity: 1200, supplies: 400, routeId: null, returning: false, log: [],
    };
    state.ships.push(ship);
    return { state, colony, ship };
  };
  const snap = (state, colony, ship) => ({
    mat: state.materials, sup: state.supplies,
    prodMod: state.year < state.prodModifierUntil ? state.prodModifier : 1,
    modYrs: Math.max(0, state.prodModifierUntil - state.year),
    eta: state.ships.includes(ship) ? ship.arriveYear - state.year : null,
    comfort: ship.comfort, shipSup: ship.supplies, hull: ship.hull,
    pop: colony.population, morale: colony.morale,
  });
  const rows = [];
  for (const def of SE.DECISIONS) {
    // Sol-scoped decisions get their own zero-draw table below: mk() founds
    // a colony, which consumes an SE.uid() draw, and every report after this
    // one shares this RNG stream. Adding rows here would move all of them.
    if (def.scope === 'sol') continue;
    for (const opt of def.options) {
      const { state, colony, ship } = mk();
      const b = snap(state, colony, ship);
      const data = def.scope === 'ship'
        ? { shipId: ship.id, name: ship.name, slow: 0.075, delayFrac: 0.1 }
        : def.scope === 'colony'
          ? { colonyId: colony.id, name: colony.name, frac: 0.05 }
          : { name: 'Earth' };
      const pd = { id: 'pd', defId: def.id, year: state.year, expireYear: state.year + 5, data };
      SE.applyDecisionOption(state, pd, opt.id);
      const a = snap(state, colony, ship);
      const fx = [];
      if (a.mat !== b.mat) fx.push(`mat ${fmt(a.mat - b.mat, 0)}`);
      if (a.sup !== b.sup) fx.push(`sup ${fmt(a.sup - b.sup, 0)}`);
      if (a.prodMod !== b.prodMod) fx.push(`prod ×${fmt(a.prodMod, 2)}/${fmt(a.modYrs, 0)}yr`);
      if (a.eta === null) fx.push('SHIP DESTROYED');
      else if (Math.abs(a.eta - b.eta) > 1e-9) fx.push(`eta +${fmt(a.eta - b.eta)}yr`);
      if (a.comfort !== b.comfort) fx.push(`comfort ${a.comfort > b.comfort ? '+' : ''}${fmt(a.comfort - b.comfort, 0)}`);
      if (a.shipSup !== b.shipSup) fx.push(`shipSup ${fmt(a.shipSup - b.shipSup, 0)}`);
      if (a.eta !== null && a.hull !== b.hull) fx.push(`hull ${fmt(a.hull - b.hull, 0)}`);
      if (a.pop !== b.pop) fx.push(`pop ${fmt(a.pop - b.pop, 0)}`);
      if (Math.abs(a.morale - b.morale) > 1e-9) fx.push(`morale ${a.morale > b.morale ? '+' : ''}${fmt(a.morale - b.morale, 2)}`);
      rows.push({
        decision: def.title,
        option: opt.label + (opt.default ? ' (default)' : ''),
        effect: fx.join(' · ') || '(no change)',
      });
    }
  }
  table(rows, [
    { key: 'decision', label: 'Decision' },
    { key: 'option', label: 'Option' },
    { key: 'effect', label: 'Effect on test state' },
  ]);
  console.log('(ship rows use slow 0.075 / delayFrac 0.1 / disease frac 0.05 as fixed severity rolls)');

  // ---- Sol-scoped decisions (Phase 4) ----
  // Built on a state that consumes NO RNG draws (a fresh game with one site
  // commissioned by hand), so this table can live inside the decisions
  // report without shifting a single number in the reports that follow it.
  header('SOL SITE DECISIONS (a stage under construction at Luna)');
  const solRows = [];
  for (const def of SE.DECISIONS) {
    if (def.scope !== 'sol') continue;
    for (const opt of def.options) {
      const st = SE.newGame(SEED);
      st.materials = 2000; st.supplies = 2000;
      SE.commissionSite(st, 'luna');
      const job = st.sol.queue[0];
      job.progress = job.work * 0.6;
      const before = { mat: st.materials, sup: st.supplies, prog: job.progress, rate: SE.solBuildOutput(st) };
      const pd = { id: 'pd', defId: def.id, year: st.year, expireYear: st.year + 5,
        data: { siteId: 'luna', name: 'Luna', icon: '🌙',
          loss: job.work * 0.3, matLoss: 0, bail: 150, supCost: 60 } };
      SE.applyDecisionOption(st, pd, opt.id);
      const fx = [];
      if (st.materials !== before.mat) fx.push(`mat ${fmt(st.materials - before.mat, 0)}`);
      if (st.supplies !== before.sup) fx.push(`sup ${fmt(st.supplies - before.sup, 0)}`);
      if (st.sol.queue[0].progress !== before.prog) fx.push(`work ${fmt(st.sol.queue[0].progress - before.prog, 2)}`);
      const after = SE.solBuildOutput(st);
      if (Math.abs(after - before.rate) > 1e-9) {
        fx.push(`Sol build ×${fmt(after / before.rate, 2)} for ${fmt(Math.max(0, st.sol.strikeUntil - st.year), 0)}yr`);
      }
      solRows.push({
        decision: def.title,
        option: opt.label + (opt.default ? ' (default)' : ''),
        effect: fx.join(' · ') || '(no change)',
      });
    }
  }
  table(solRows, [
    { key: 'decision', label: 'Decision' },
    { key: 'option', label: 'Option' },
    { key: 'effect', label: 'Effect on a 60%-built Luna stage' },
  ]);
  console.log('(loss 30% of the stage / bail 150 mat / charter 60 sup as fixed severity rolls, rolled at queue time in js/sol.js)');
}

// ---------- REPORT: directives ----------
// 1) Offer generation for every type on a representative mid-game state
//    (targets/deadlines must look reachable-but-stretchy).
// 2) A completion + a lapse walked through tickDirectives, verifying the
//    reward lands and the bookkeeping counts.
function reportDirectives() {
  header('DIRECTIVE OFFERS (mid-game state: 1 colony, 2 launched, tier-1 tech)');
  const mkMid = () => {
    const state = makeTestState(0.5, 1);
    const star = state.stars[state.stars.length - 1];
    const colony = SE.foundColony(state, null, star, SE.demo.settlers(3000));
    colony.supplies = 500;
    state.researched = ['prop1']; state.effects = SE.computeEffects(state.researched);
    state.stats.launched = 2;
    state.year += 30;
    return { state, colony };
  };
  const rows = [];
  for (const typeId of ['survey', 'offworld', 'selfsuff', 'deliver', 'techtier']) {
    const { state } = mkMid();
    const o = SE.directiveOfferFor(state, typeId);
    rows.push(o ? {
      type: typeId, text: o.text,
      window: (o.deadlineYear - Math.floor(state.year)) + ' yrs',
      reward: SE.rewardText(o.reward),
    } : { type: typeId, text: '(not applicable)', window: '—', reward: '—' });
  }
  table(rows, [
    { key: 'type', label: 'Type' }, { key: 'text', label: 'Objective' },
    { key: 'window', label: 'Window' }, { key: 'reward', label: 'Reward' },
  ]);

  // completion path: accept a survey directive, survey stars, tick
  {
    const { state } = mkMid();
    const offer = SE.directiveOfferFor(state, 'survey');
    SE.acceptDirective(state, offer);
    const before = state.materials;
    let surveyed = 0;
    for (const s of state.stars) {
      if (!s.isSol && !s.surveyed && surveyed < offer.target) { s.surveyed = true; surveyed++; }
    }
    state.directives.nextCheckYear = 0; state.directives.nextOfferYear = 1e9;
    SE.tickDirectives(state);
    const D = state.directives;
    console.log(`\nCompletion: surveyed ${surveyed}/${offer.target} → done=${D.done}, active=${D.active.length}, `
      + `reward kind=${offer.reward.kind}, materials ${fmt(before, 0)} → ${fmt(state.materials, 0)}`);
  }
  // lapse path: accept, let the deadline pass
  {
    const { state } = mkMid();
    const offer = SE.directiveOfferFor(state, 'selfsuff');
    SE.acceptDirective(state, offer);
    state.year = offer.deadlineYear + 1;
    state.directives.nextCheckYear = 0; state.directives.nextOfferYear = 1e9;
    SE.tickDirectives(state);
    const D = state.directives;
    console.log(`Lapse:      deadline passed → failed=${D.failed}, active=${D.active.length} (no penalty applied)`);
  }
  console.log('(In headless runs, scheduled offers auto-DECLINE — rewards never touch harness pacing.)');
}

// ---------- REPORT: colony focus policies ----------
// Phase 3a. Each policy is a set of multipliers folded into the existing
// emergent formulas, so the only honest way to compare them is to run the
// same colony five times. What the table should show:
//   • agriculture buys self-sufficiency EARLY (yield multiplies instantly)
//     but loses to industry late (build compounds through the infra stock);
//   • science trades food and infra for a big research contribution;
//   • expansion grows people faster than farms, so self-sufficiency FALLS;
//   • balanced reproduces the pre-Phase-3a colony report exactly.
function focusRun(hab, res, settlers, focusId, years, researched) {
  const state = makeTestState(hab, res);
  if (researched && researched.length) {
    state.researched = researched.slice();
    state.effects = SE.computeEffects(state.researched);
  }
  const star = state.stars[state.stars.length - 1];
  const colony = SE.foundColony(state, null, star, SE.demo.settlers(settlers));
  SE.setColonyFocus(state, colony, focusId); // crews retrain from balanced
  const bufferFor = (pop) => pop * SE.BALANCE.colony.usePerColonistYr * 20;
  colony.supplies = bufferFor(settlers);

  const ss = {}, out = { imports: 0, research: 0, selfSuffYear: null, pop: 0, resRate: 0 };
  runYears(state, years, 0.1, (t) => {
    const c = state.colonies.find(x => x.starId === star.id);
    if (!c) return;
    out.imports += Math.max(0, SE.colonyFoodNeed(state, c) - SE.colonyFoodProduction(state, c));
    out.research += c.researchOut || 0;
    c.supplies = Math.max(c.supplies, bufferFor(c.population)); // perfect supply line
    if (out.selfSuffYear === null && c.selfSufficient) out.selfSuffYear = Math.round(t);
    const yr = Math.round(t);
    if (Math.abs(t - yr) < 0.05) ss[yr] = SE.selfSufficiency(state, c);
    out.pop = c.population; out.resRate = c.researchOut || 0;
  });
  return { ss, out };
}

function focusTable(label, hab, res, settlers, years, researched, marks) {
  header(`COLONY FOCUS: ${label} — ${settlers} settlers, hab ${hab}, perfect supply line, ${years} yrs`);
  const rows = [];
  for (const f of SE.COLONY_FOCUSES) {
    const { ss, out } = focusRun(hab, res, settlers, f.id, years, researched);
    const row = { focus: f.icon + ' ' + f.name };
    for (const m of marks) row['y' + m] = Math.round((ss[m] || 0) * 100) + '%';
    row.pop = SE.fmtNum(out.pop);
    row.res = fmt(out.resRate, 2) + '/yr';
    row.imp = SE.fmtNum(out.imports);
    row.ssy = out.selfSuffYear === null ? '—' : 'yr ' + out.selfSuffYear;
    rows.push(row);
  }
  table(rows, [
    { key: 'focus', label: 'Policy' },
    ...marks.map(m => ({ key: 'y' + m, label: 'SS@' + m })),
    { key: 'pop', label: 'Pop end' }, { key: 'res', label: 'Research' },
    { key: 'imp', label: 'Total imports' }, { key: 'ssy', label: 'Self-suff.' },
  ]);
}

// The player's actual situation: a colony that has been running for decades
// gets new orders. A harvest multiplier lands immediately; a construction
// multiplier has to accumulate into the infra stock first. This is the table
// that shows Agriculture as emergency relief and Industry as the long game.
function focusSwitchTable(label, hab, res, settlers, settleYears, marks) {
  header(`FOCUS SWITCH: ${label} — orders change at year ${settleYears} of a mature colony`);
  const rows = [];
  const horizon = marks[marks.length - 1];
  for (const f of SE.COLONY_FOCUSES) {
    const state = makeTestState(hab, res);
    const star = state.stars[state.stars.length - 1];
    const colony = SE.foundColony(state, null, star, SE.demo.settlers(settlers));
    const bufferFor = (pop) => pop * SE.BALANCE.colony.usePerColonistYr * 20;
    colony.supplies = bufferFor(settlers);
    const keepFed = () => { colony.supplies = Math.max(colony.supplies, bufferFor(colony.population)); };
    runYears(state, settleYears, 0.1, keepFed);
    const before = SE.selfSufficiency(state, colony);
    SE.setColonyFocus(state, colony, f.id);
    const row = { focus: f.icon + ' ' + f.name, before: Math.round(before * 100) + '%' };
    let t = 0;
    for (const m of marks) {
      runYears(state, m - t, 0.1, keepFed); t = m;
      row['d' + m] = Math.round(SE.selfSufficiency(state, colony) * 100) + '%';
    }
    row.pop = SE.fmtNum(colony.population);
    rows.push(row);
  }
  table(rows, [
    { key: 'focus', label: 'New orders' }, { key: 'before', label: 'SS at switch' },
    ...marks.map(m => ({ key: 'd' + m, label: '+' + m + 'yr' })),
    { key: 'pop', label: `Pop @+${horizon}yr` },
  ]);
}

// ---------- REPORT: colony projects ----------
// Phase 3b. A project is bought with the colony's own construction labour
// (BALANCE.colony.projects.laborShare of the build output while it is under
// way), so the honest comparison is the same colony with and without one.
// What the tables should show:
//   • a visible DIP in self-sufficiency while the crews are on the project,
//     then a permanent gain (or, for family support, a permanent trade);
//   • geothermal is transformative on a marginal world and worthless on a
//     good one — the habitability floor only bites where the world is cold;
//   • the depot pays off in freighter runs saved, not in self-sufficiency.
function projectRun(hab, res, settlers, projectId, commissionYear, years, marks) {
  const state = makeTestState(hab, res);
  const star = state.stars[state.stars.length - 1];
  const colony = SE.foundColony(state, null, star, SE.demo.settlers(settlers));
  const bufferFor = (pop) => pop * SE.BALANCE.colony.usePerColonistYr * 20;
  colony.supplies = bufferFor(settlers);

  const ss = {}, out = { imports: 0, builtYear: null, cost: null, pop: 0, resRate: 0, events: 0 };
  let commissioned = false;
  runYears(state, years, 0.1, (t) => {
    const c = state.colonies.find(x => x.starId === star.id);
    if (!c) return;
    if (projectId && !commissioned && t >= commissionYear) {
      commissioned = true;
      out.cost = SE.projectCost(c, projectId);
      state.materials += out.cost.mat;          // Earth's wallet is not what this table measures
      SE.commissionProject(state, c, projectId);
    }
    if (out.builtYear === null && commissioned && SE.projectStatus(c, projectId) === 'done') {
      out.builtYear = Math.round(t);
    }
    out.imports += Math.max(0, SE.colonyFoodNeed(state, c) - SE.colonyFoodProduction(state, c));
    c.supplies = Math.max(c.supplies, bufferFor(c.population)); // perfect supply line
    const yr = Math.round(t);
    if (Math.abs(t - yr) < 0.05 && marks.includes(yr)) ss[yr] = SE.selfSufficiency(state, c);
    out.pop = c.population; out.resRate = c.researchOut || 0;
  });
  return { ss, out };
}

function projectTable(label, hab, res, settlers, commissionYear, years, marks) {
  header(`COLONY PROJECTS: ${label} — commissioned in year ${commissionYear} of a ${years}-yr run, hab ${hab}`);
  const rows = [];
  let baseImports = 0;
  const runs = [{ id: null, name: '— none (baseline)' },
    ...SE.PROJECTS.map(p => ({ id: p.id, name: p.icon + ' ' + p.name }))];
  for (const r of runs) {
    const { ss, out } = projectRun(hab, res, settlers, r.id, commissionYear, years, marks);
    if (!r.id) baseImports = out.imports;
    const row = { proj: r.name };
    for (const m of marks) row['y' + m] = Math.round((ss[m] || 0) * 100) + '%';
    row.built = out.builtYear === null ? (r.id ? 'never' : '—') : 'yr ' + out.builtYear;
    row.cost = out.cost ? `${SE.fmtNum(out.cost.mat)} mat / ${fmt(out.cost.work, 1)} work` : '—';
    row.pop = SE.fmtNum(out.pop);
    row.res = fmt(out.resRate, 2) + '/yr';
    row.imp = SE.fmtNum(out.imports);
    rows.push(row);
  }
  table(rows, [
    { key: 'proj', label: 'Project' },
    ...marks.map(m => ({ key: 'y' + m, label: 'SS@' + m })),
    { key: 'built', label: 'Finished' }, { key: 'cost', label: 'Cost at commission' },
    { key: 'pop', label: 'Pop end' }, { key: 'res', label: 'Research' },
    { key: 'imp', label: 'Total imports' },
  ]);
  return baseImports;
}

function reportProjects() {
  header('PROJECT CATALOGUE (costs scale with the colony they serve)');
  const P = SE.BALANCE.colony.projects;
  const scales = [1000, 20000, 200000];
  const rows = [];
  for (const p of SE.PROJECTS) {
    const row = { proj: p.icon + ' ' + p.name, fx: SE.projectEffectText(p.id) };
    for (const pop of scales) {
      const c = SE.projectCost({ population: pop }, p.id);
      row['s' + pop] = `${SE.fmtNum(c.mat)} mat · ${fmt(c.work, 1)} work`;
    }
    rows.push(row);
  }
  table(rows, [
    { key: 'proj', label: 'Project' },
    ...scales.map(s => ({ key: 's' + s, label: 'Cost @ pop ' + SE.fmtNum(s) })),
    { key: 'fx', label: 'Effect (permanent)' },
  ]);
  console.log(`(Labour share while building: ${Math.round(P.laborShare * 100)}% of the colony's construction output,`);
  console.log(` so infrastructure grows that much slower until it is finished. Queue cap ${P.queueMax}.)`);

  const goodImports = projectTable('good world', 0.62, 1.1, 1000, 40, 300, [45, 60, 100, 200, 300]);
  projectTable('marginal world', 0.30, 1.0, 1000, 40, 300, [45, 60, 100, 200, 300]);

  header('DEPOT: what +20% on every freighter is worth (good world, 300 yrs)');
  const fsState = makeTestState(0.5, 1); fsState.shipyard = 2;
  const cargo = SE.designStats(fsState, SE.presetDesign(fsState, 'freighter')).cargoMax;
  const dmult = SE.BALANCE.colony.projects.defs.depot.fx.delivery;
  const saved = goodImports * (1 - 1 / dmult);
  console.log(`Import bill without a depot: ${SE.fmtNum(goodImports)} supplies `
    + `= ${fmt(goodImports / cargo, 0)} clipper runs (${cargo}/run).`);
  console.log(`With the depot the same deliveries cover ${SE.fmtNum(saved)} more `
    + `= ${fmt(saved / cargo, 0)} runs Earth never has to fly.`);
  console.log('(The depot is the one project whose payoff is in freighters, not in the self-sufficiency column.)');

  header('EVENT GUARD & THE LABOUR PRICE');
  console.log(`Deep Shelters avert ${Math.round(P.defs.shelters.fx.guard * 100)}% of BAD colony events `
    + `(storms, epidemics, breakdowns, unrest); good events are never touched.`);
  console.log('A colony with no project queued draws no extra RNG and is bit-identical to pre-Phase-3b —');
  console.log('the baseline colony/focus tables above must not move when this system is added.');
}

function reportFocus() {
  focusTable('good world', 0.62, 1.1, 1000, 300, null, [25, 50, 100, 200, 300]);
  focusTable('good world + Biotech II', 0.62, 1.1, 1000, 150, ['bio1', 'bio2'], [25, 50, 75, 100, 150]);
  focusTable('marginal world', 0.30, 1.0, 1000, 300, null, [25, 50, 100, 200, 300]);
  focusSwitchTable('good world', 0.62, 1.1, 1000, 60, [5, 10, 20, 50, 100, 200]);

  header('FOCUS WEIGHTS (SE.BALANCE.colony.focus) & OUTBOUND ARKS');
  const F = SE.BALANCE.colony.focus;
  const C = SE.BALANCE.colony;
  const rows = SE.COLONY_FOCUSES.map(f => {
    const w = F.weights[f.id];
    return {
      focus: f.icon + ' ' + f.name,
      food: '×' + fmt(w.food, 2), build: '×' + fmt(w.build, 2),
      research: '×' + fmt(w.research, 2), well: '×' + fmt(w.wellbeing, 2),
      cadence: fmt(C.selfExpandCheckYrs / w.expand, 0) + ' yrs',
      ark: SE.fmtNum(Math.min(C.selfExpandSettlerMax, Math.floor(1e6 * C.selfExpandSettlerFrac * w.expand))),
    };
  });
  table(rows, [
    { key: 'focus', label: 'Policy' }, { key: 'food', label: 'Harvest' },
    { key: 'build', label: 'Build' }, { key: 'research', label: 'Research' },
    { key: 'well', label: 'Wellbeing' },
    { key: 'cadence', label: 'Ark interval' }, { key: 'ark', label: 'Settlers/ark @1M pop' },
  ]);
  console.log(`(Crews retrain at ${F.shiftRate}/yr — a policy takes ~${fmt(3 / F.shiftRate, 0)} years to take full effect,`);
  console.log(' which is why the year-25 column understates every policy. Balanced is all ×1.00 by design:');
  console.log(' its rows must match the plain colony report exactly.)');
}

// ---------- REPORT: age structure ----------
// Phase 3c draws this pyramid in the colony and ship panels; this report is
// the same data in ASCII, so the shape can be checked without a browser.
// Runs LAST on purpose: every scenario consumes RNG draws, and appending
// them here leaves every earlier report's stream untouched.
function asciiPyramid(demo, label) {
  const D = SE.BALANCE.demography, C = SE.BALANCE.colony;
  const total = SE.demo.total(demo);
  let max = 0;
  for (const v of demo) max = Math.max(max, v);
  console.log(`\n  ${label} — ${SE.fmtNum(total)} people` +
    ` · working age ${SE.fmtNum(SE.demo.count(demo, C.workFromCohort, C.workToCohort))}` +
    ` · fertile women ${SE.fmtNum(SE.demo.count(demo, D.fertileFromCohort, D.fertileToCohort) * D.femaleFrac)}`);
  const W = 30;
  for (let c = demo.length - 1; c >= 0; c--) {
    const age = c * D.cohortYears;
    const n = max > 0 ? Math.round(demo[c] / max * W) : 0;
    const fertile = c >= D.fertileFromCohort && c <= D.fertileToCohort;
    const worker = c >= C.workFromCohort && c <= C.workToCohort;
    const ch = fertile ? '#' : worker ? '=' : '·';
    console.log(`  ${String(age).padStart(2)}-${String(age + D.cohortYears - 1).padStart(2)} |`
      + ch.repeat(n).padEnd(W) + `| ${SE.fmtNum(demo[c]).padStart(8)}`);
  }
}

function reportDemography() {
  header('AGE STRUCTURE (# = fertile band, = working age, · children/elders)');
  const state = makeTestState(0.62, 1.1);
  const star = state.stars[state.stars.length - 1];
  const colony = SE.foundColony(state, null, star, SE.demo.settlers(1000));
  const bufferFor = (pop) => pop * SE.BALANCE.colony.usePerColonistYr * 20;
  colony.supplies = bufferFor(1000);
  asciiPyramid(colony.demo, 'good world, year 0 (settlers straight off the ship)');
  const keepFed = () => { colony.supplies = Math.max(colony.supplies, bufferFor(colony.population)); };
  runYears(state, 25, 0.1, keepFed);
  asciiPyramid(colony.demo, 'good world, year 25 (the founding cohort bulge, first frontier babies)');
  runYears(state, 175, 0.1, keepFed);
  asciiPyramid(colony.demo, 'good world, year 200 (a settled pyramid at ~1.7%/yr growth)');

  const vs = makeTestState(0.6, 1);
  const ship = {
    id: 'demoship', name: 'Testship', cls: 'colony', label: 'Generation Ship',
    fromX: 0, fromY: 0, destId: vs.stars.length - 1,
    departYear: vs.year, arriveYear: vs.year + 1e6,
    speedC: 0.02, hull: 100, hullMax: 100, comfort: 25,
    demo: SE.demo.settlers(1000), colonists: 1000, capacity: 1000,
    supplies: 1000 * SE.BALANCE.ship.usePerColonistYr * 300,
    routeId: null, returning: false, log: [],
  };
  vs.ships.push(ship);
  runYears(vs, 200, 0.1);
  asciiPyramid(ship.demo, 'generation ship after a 200-yr crossing at comfort 25 (below-replacement)');
  console.log('\n(The colony and ship panels draw exactly these arrays: women left, men right,');
  console.log(' every band coloured by the role it plays — the fertile bands make the births,');
  console.log(' the working-age bands build the infrastructure and the projects.)');
}

// ---------- REPORT: fog of war ----------
// The map is not given: Sol resolves a bubble of BALANCE.survey.telescopeLy,
// and only probes, colonies and Communications tech push it outward. What
// this report has to prove:
//   • the opening chart is a small neighbourhood, not the galaxy;
//   • a telescope reports POSITION and CLASS and never habitability, so the
//     only way to evaluate a world is to spend a probe on it;
//   • probing compounds — each surveyed system is a new vantage point, so a
//     chain of probes opens far more sky than the same probes flown blind.
// Appended LAST (after demography) so every earlier report's RNG stream is
// untouched — this one is RNG-free anyway, but the rule is the rule.
function reportSurvey() {
  const B = SE.BALANCE.survey;
  header('FOG OF WAR — what is on the chart');
  const fresh = SE.newGame(SEED);
  const total = fresh.stars.length - 1;
  const chartedNow = (st) => st.stars.filter(s => !s.isSol && SE.starKnown(s)).length;
  console.log(`Galaxy:        ${total} systems out to ${fmt(Math.max(...fresh.stars.map(s => s.distLy)), 0)} ly`);
  console.log(`Sol horizon:   ${fmt(SE.telescopeRange(fresh))} ly (BALANCE.survey.telescopeLy × fx.telescope)`);
  console.log(`Vantage radii: surveyed system ${B.probeDetectLy} ly · colony ${B.colonyTelescopeLy} ly (both × fx.telescope)`);
  console.log(`At game start: ${chartedNow(fresh)}/${total} charted · 0 surveyed — the other ${total - chartedNow(fresh)} are not on the map at all.`);

  header('WHAT A TELESCOPE WILL SAY (no probe flown)');
  // Same spectral class, wildly different worlds → identical readout. If
  // these two lines ever differ, habitability has leaked into the prior and
  // probes are decorative again.
  const known = fresh.stars.filter(s => !s.isSol && SE.starKnown(s));
  const byHab = [...known].sort((a, b) => b.hab - a.hab);
  const rows = [byHab[0], byHab[Math.floor(byHab.length / 2)], byHab[byHab.length - 1]].map(s => ({
    star: s.name, dist: fmt(s.distLy) + ' ly', cls: s.cls,
    truth: SE.fmtPct(s.hab) + ' hab',
    said: SE.starPrior(s),
  }));
  table(rows, [
    { key: 'star', label: 'System' }, { key: 'dist', label: 'Distance' },
    { key: 'cls', label: 'Class' }, { key: 'said', label: 'Telescope reports' },
    { key: 'truth', label: '(hidden truth)' },
  ]);
  console.log('(The "hidden truth" column is NOT shown to the player anywhere until a probe lands.)');

  header('HORIZON BY COMMUNICATIONS TIER (no probes flown)');
  const comRows = [{ tier: '—', tech: 'none', mult: '×1.0', horizon: fmt(B.telescopeLy) + ' ly', charted: chartedNow(fresh) }];
  // The OBSERVATION ROAD, derived rather than listed: the Communications
  // techs that actually carry `telescope`, in tier order. After the Phase-8
  // spine split the spine grants no horizon at all — walking it here would
  // print five rows of ×1.0 and quietly claim the chart never widens.
  const comTechs = SE.TECHS.filter(t => t.branch === 'Communications' && !t.hidden
    && !t.doctrine && t.fx && t.fx.telescope).sort((a, b) => a.tier - b.tier);
  for (let i = 0; i < comTechs.length; i++) {
    const st = SE.newGame(SEED);
    st.researched = comTechs.slice(0, i + 1).map(t => t.id);
    st.effects = SE.computeEffects(st.researched);
    SE.updateStarKnowledge(st, true);
    comRows.push({
      tier: comTechs[i].tier, tech: comTechs[i].name,
      mult: '×' + fmt(st.effects.telescope, 1),
      horizon: fmt(SE.telescopeRange(st)) + ' ly',
      charted: chartedNow(st),
    });
  }
  table(comRows, [
    { key: 'tier', label: 'Tier' }, { key: 'tech', label: 'Communications tech' },
    { key: 'mult', label: 'fx.telescope' }, { key: 'horizon', label: 'Sol horizon' },
    { key: 'charted', label: 'Charted' },
  ]);

  // A probe's detection bubble only buys new sky where it pokes OUT of the
  // bubble Earth already has. Probing the doorstep is worth doing — it is
  // the only way to learn a world's habitability — but it does not move the
  // horizon. Probing the FRONTIER does both. Same 8 probes, both ways.
  const probeMat = SE.designStats(fresh, SE.presetDesign(fresh, 'probe')).costMat;
  const speed = SE.bestDriveSpeed(fresh) * SE.hullById.skiff.speedMult;
  function probeChain(pickFurthest, count) {
    const st = SE.newGame(SEED);
    const out = [];
    for (let n = 1; n <= count; n++) {
      const targets = st.stars
        .filter(s => !s.isSol && SE.starKnown(s) && !s.surveyed)
        .sort((a, b) => (pickFurthest ? b.distLy - a.distLy : a.distLy - b.distLy));
      if (!targets.length) break;
      const t = targets[0];
      t.surveyed = true;                      // exactly what SE.handleArrival does
      const gained = SE.updateStarKnowledge(st, true);
      out.push({
        n, target: t.name, dist: fmt(t.distLy) + ' ly',
        voyage: SE.fmtDur(t.distLy / speed),
        gained, charted: chartedNow(st),
      });
    }
    return out;
  }
  const chainCols = [
    { key: 'n', label: '#' }, { key: 'target', label: 'Probed' }, { key: 'dist', label: 'Distance' },
    { key: 'voyage', label: 'One-way' }, { key: 'gained', label: 'New systems' },
    { key: 'charted', label: 'Charted' },
  ];
  header('PROBE CHAIN A — always probe the NEAREST unsurveyed star');
  const near = probeChain(false, 8);
  table(near, chainCols);
  const lastNear = near[near.length - 1];
  const frontierOf = (chain) => fmt(Math.max(...chain.map(r => parseFloat(r.dist))));
  console.log(`Chart ${chartedNow(fresh)} → ${lastNear.charted}, frontier ${frontierOf(near)} ly. Cheap, quick, and every one returns`);
  console.log('real habitability data — but they sit inside the bubble Earth already had, so the sky barely widens.');

  header('PROBE CHAIN B — always probe the FARTHEST charted unsurveyed star');
  const far = probeChain(true, 8);
  table(far, chainCols);
  const lastFar = far[far.length - 1];
  console.log(`Chart ${chartedNow(fresh)} → ${lastFar.charted}, frontier ${frontierOf(far)} ly — the same eight hulls, far more sky.`);
  console.log(`Either way 8 probes ≈ ${fmt(8 * probeMat, 0)} materials`
    + ` (${fmt(8 * probeMat / SE.earthRates(fresh).materials, 0)} yrs of starting income) — the difference is`
    + ` centuries of flight time.`);
  console.log('Each frontier survey becomes the vantage point for the next, so probing compounds; nothing');
  console.log('else in the game reveals a star except Communications tech. That is the exploration loop.');
}

// ---------- REPORT: standing orders on directives ----------
// state.autoDirectives is the Chronicle tab's "auto-accept" toggle. The
// thing worth proving is what it does to the CLOCK: with a UI hook installed
// (the browser case) an offer normally sets pauseRequested and parks itself
// in pendingDecisions. Under standing orders it must resolve inline —
// no modal, no pending item, no pause — and default to OFF so headless
// pacing is untouched. Appended last; adds no RNG draws of its own.
function reportAutoDirectives() {
  header('ASSEMBLY DIRECTIVES — standing orders (state.autoDirectives)');
  const rows = [];
  for (const auto of [false, true]) {
    const state = SE.newGame(SEED);
    state.autoDirectives = auto;
    let hookCalls = 0;
    SE.onDecisionQueued = (st) => { hookCalls++; st.pauseRequested = true; }; // pretend ui.js is loaded
    const offer = SE.directiveOfferFor(state, 'survey');
    SE.queueDecision(state, 'directive_offer', { name: 'Earth', offer, title: 'x', prompt: 'x' });
    rows.push({
      mode: auto ? 'auto-accept ON' : 'ask (default)',
      modal: hookCalls ? 'opens' : 'never opens',
      paused: state.pauseRequested ? 'YES — clock stops' : 'no — clock runs',
      pending: state.pendingDecisions.length,
      tracked: state.directives.active.length,
    });
    SE.onDecisionQueued = null;
  }
  table(rows, [
    { key: 'mode', label: 'Mode' }, { key: 'modal', label: 'Decision modal' },
    { key: 'paused', label: 'Simulation' }, { key: 'pending', label: 'Pending' },
    { key: 'tracked', label: 'Directives tracked' },
  ]);
  console.log('Default is OFF, and with no UI hook at all the default option (DECLINE) still applies —');
  console.log('which is why every pacing table above is unaffected by this feature.');
}

// ---------- REPORT: Sol system development ----------
// Phase 4. Earth's own output is FLAT now; every increase comes from a place
// that was built. What these tables have to prove:
//   • the first thirty years have decisions in them — three sites are open
//     on turn one and they pull in different directions;
//   • Luna COMPOUNDS (its lean is Sol's construction speed), so building it
//     first is slower for ~20 years and ahead of everything afterwards;
//   • a game that develops nothing has exactly the pre-Phase-4 economy;
//   • the fully-developed system is a real endgame payoff, not a rounding
//     error, and still leaves generation ships expensive.
// Appended LAST so every earlier report's RNG stream is untouched.
function solStrategyRun(priority, years, marks) {
  const state = SE.newGame(SEED);
  const out = { rows: {}, stages: 0, spent: 0 };
  // The research BACKDROP. Its only job is to be identical across all four
  // strategies so the table compares BUILD ORDERS and nothing else — which
  // means it must also be stable against the tree growing sideways. A plain
  // "cheapest available" player is not: every side tech added anywhere in the
  // game undercuts the spine and pushes the tech that gates a Sol stage
  // further out, and in Phase 8 nine new Communications side techs collapsed
  // all four strategies onto the same row. So: cheapest SPINE tech first
  // (the backbone is what gates places), cheapest anything otherwise.
  const cheapestResearchable = () => {
    const open = SE.TECHS.filter(t => SE.canResearch(state, t)).sort((a, b) => a.cost - b.cost);
    return open.find(t => t.spine) || open[0];
  };
  runYears(state, years, 0.1, (t) => {
    // a plain, deterministic "generic player": always researching something,
    // always developing the next thing on its list that it can pay for
    if (!state.research.active.length) {
      const t2 = cheapestResearchable();
      if (t2) SE.startResearch(state, t2.id);
    }
    // A FOCUSED programme: one thing at a time, strictly down the priority
    // list, taking the next stage of a site until it is finished or locked.
    // (Queueing everything affordable would make every strategy converge —
    // the interesting question is what you build FIRST, not eventually.)
    if (!state.sol.queue.length) {
      for (const id of priority) {
        const st = SE.siteStatus(state, id);
        if (st.status !== 'available' || state.materials < st.stage.mat) continue;
        const mat = st.stage.mat;
        if (SE.commissionSite(state, id).ok) { out.spent += mat; break; }
      }
    }
    const yr = Math.round(t);
    if (marks.includes(yr) && Math.abs(t - yr) < 0.05) {
      const r = SE.earthRates(state);
      let built = 0;
      for (const s of SE.SOL_SITES) built += SE.siteLevel(state, s.id);
      out.rows[yr] = {
        mat: r.materials, sup: r.supplies, res: r.research,
        pop: SE.solPopulation(state), built,
        work: SE.solBuildOutput(state), tech: state.researched.length,
      };
    }
  });
  for (const s of SE.SOL_SITES) out.stages += SE.siteLevel(state, s.id);
  return out;
}

function reportSol() {
  header('SOL DEVELOPMENT — the catalogue (SE.BALANCE.sol.sites)');
  const fresh = SE.newGame(SEED);
  const rows = [];
  for (const s of SE.SOL_SITES) {
    const stages = SE.siteStages(s.id);
    rows.push({
      site: s.icon + ' ' + s.name,
      lean: s.lean,
      n: stages.length,
      mat: SE.fmtNum(stages.reduce((a, b) => a + b.mat, 0)),
      work: fmt(stages.reduce((a, b) => a + b.work, 0), 0),
      gate: stages[0].techReq ? (SE.techById[stages[0].techReq] || {}).name : '— open at start',
      max: SE.siteStageEffectText(s.id, stages.length),
    });
  }
  table(rows, [
    { key: 'site', label: 'Site' }, { key: 'lean', label: 'Lean' },
    { key: 'n', label: 'Stages' }, { key: 'mat', label: 'Total mat' },
    { key: 'work', label: 'Total work' }, { key: 'gate', label: 'First stage needs' },
    { key: 'max', label: 'Contribution when finished' },
  ]);
  console.log(`Sol construction output at game start: ${fmt(SE.solBuildOutput(fresh))} work/yr`);
  console.log("(= BALANCE.sol.buildBase × fx.buildSpeed × the sites' own 'build' fx — Luna is the only lever on it,");
  console.log(' which is why building Luna first makes everything built afterwards, anywhere, faster.)');

  header('THE OPENING — what is on the table in 2075');
  const openRows = [];
  for (const s of SE.SOL_SITES) {
    const st = SE.siteStatus(fresh, s.id);
    if (st.status !== 'available') continue;
    openRows.push({
      site: s.icon + ' ' + s.name,
      stage: SE.siteStageName(s.id, 1),
      mat: st.stage.mat, yrsIncome: fmt(st.stage.mat / SE.earthRates(fresh).materials),
      build: fmt(st.stage.work / SE.solBuildOutput(fresh)) + ' yrs',
      gain: SE.siteStageEffectText(s.id, 1),
    });
  }
  table(openRows, [
    { key: 'site', label: 'Site' }, { key: 'stage', label: 'First stage' },
    { key: 'mat', label: 'Mat' }, { key: 'yrsIncome', label: 'Yrs of income' },
    { key: 'build', label: 'Build time' }, { key: 'gain', label: 'What it buys' },
  ]);

  // ---- the Luna question, with the RNG taken out of it ----
  // Luna's lean is Sol's CONSTRUCTION output, so its value is not in its own
  // column — it is in how much sooner everything else stands. Run the exact
  // same programme of 34 stages in three orders, on the construction term
  // alone (SE.solBuildOutput on a synthetic state: no events, no tech, no
  // draws), and read off when the Nth stage is finished.
  function solPlanRun(order, years) {
    const st = { sol: { sites: {}, queue: [], strikeUntil: 0 }, effects: SE.computeEffects([]), year: 0 };
    const step = 0.05;
    let idx = 0, progress = 0, t = 0;
    const done = [];
    while (t < years && idx < order.length) {
      const id = order[idx];
      const stage = SE.siteStages(id)[SE.siteLevel(st, id)];
      if (!stage) { idx++; continue; }
      st.year = t;
      progress += SE.solBuildOutput(st) * step;
      t += step;
      if (progress >= stage.work) {
        progress -= stage.work;
        st.sol.sites[id] = SE.siteLevel(st, id) + 1;
        done.push(t);
        idx++;
      }
    }
    return done;
  }
  const flat = (ids) => {
    const out = [];
    for (const id of ids) for (let i = 0; i < SE.siteMaxLevel(id); i++) out.push(id);
    return out;
  };
  const ORBIT = ['luna', 'leo', 'mars', 'venus', 'belt', 'mercury', 'jovian', 'saturn', 'kuiper', 'dyson'];
  const noLuna = ORBIT.filter(i => i !== 'luna');
  const plans = [
    { label: '🌙 Luna finished FIRST', order: flat(['luna'].concat(noLuna)) },
    { label: '🪐 sunward order (Luna 1st site anyway)', order: flat(ORBIT) },
    { label: '🌙 Luna finished LAST', order: flat(noLuna.concat(['luna'])) },
  ];
  header('THE LUNA QUESTION — the same 34 stages, three orders, construction only');
  table(plans.map(p => {
    const d = solPlanRun(p.order, 3000);
    const row = { plan: p.label };
    for (const n of [5, 10, 20, 34]) row['s' + n] = d[n - 1] ? 'yr ' + fmt(d[n - 1], 0) : '—';
    return row;
  }), [
    { key: 'plan', label: 'Build order' },
    ...[5, 10, 20, 34].map(n => ({ key: 's' + n, label: `${n}th stage done` })),
  ]);
  console.log('Luna produces almost nothing itself; it is worth building first because everything after it');
  console.log('goes up faster. Structures tech (fx.buildSpeed) is the other multiplier on the same term.');

  const marks = [8, 15, 25, 40, 80];
  const ALL_ORBIT = ['luna', 'leo', 'mars', 'belt', 'venus', 'mercury', 'jovian', 'saturn', 'kuiper', 'dyson'];
  const strategies = [
    { label: '— nothing (pre-Phase-4 economy)', order: [] },
    { label: '🌙 Luna first, then income', order: ['luna', 'belt', 'leo', 'mars', 'mercury', 'saturn', 'jovian', 'venus', 'kuiper', 'dyson'] },
    { label: '⛏️ Income first (Belt & Mars)', order: ['belt', 'mars', 'leo', 'luna', 'saturn', 'mercury', 'jovian', 'venus', 'kuiper', 'dyson'] },
    { label: '🔬 Science first (LEO & Kuiper)', order: ['leo', 'kuiper', 'venus', 'mars', 'luna', 'jovian', 'belt', 'mercury', 'saturn', 'dyson'] },
    { label: '🪐 Everything, sunward out', order: ALL_ORBIT },
  ];
  const runs = strategies.map(s => ({ s, out: solStrategyRun(s.order, 160, marks) }));

  for (const key of [['mat', 'materials/yr'], ['res', 'research/yr'], ['pop', 'souls in Sol']]) {
    header(`SOL STRATEGIES — ${key[1]} (same seed, same auto-research, 160 yrs)`);
    table(runs.map(({ s, out }) => {
      const row = { strat: s.label };
      for (const m of marks) row['y' + m] = out.rows[m] ? SE.fmtNum(out.rows[m][key[0]]) : '—';
      row.stages = out.out ? '' : out.stages;
      row.spent = SE.fmtNum(out.spent);
      return row;
    }), [
      { key: 'strat', label: 'Priority' },
      ...marks.map(m => ({ key: 'y' + m, label: 'yr ' + m })),
      { key: 'stages', label: 'Stages built' }, { key: 'spent', label: 'Mat invested' },
    ]);
  }
  const nothing = runs[0].out, sci = runs[3].out;
  console.log(`Doing nothing is a decision too: ${SE.fmtNum(nothing.rows[40].mat)} mat/yr and`
    + ` ${SE.fmtNum(nothing.rows[40].res)} research/yr at year 40, against ${SE.fmtNum(sci.rows[40].mat)}`
    + ` and ${SE.fmtNum(sci.rows[40].res)} for a system being developed.`);
  console.log('Only three sites are open in 2075 and a focused programme finishes all three inside a decade,');
  console.log('so the opening choice is WHICH FIRST: the first ten years are research, or materials, or people.');
  console.log('After that it is tech gates that decide what is even available, and Sol\'s construction output —');
  console.log('not Earth\'s materials — that decides how much of it gets built this century.');
  console.log('(The runs share one RNG stream but not one history: Earth events land on different years, so');
  console.log(' single cells can differ by a funding modifier. Read the columns, not the last digit.)');

  header('A FULLY DEVELOPED SOL (every stage built)');
  const maxRows = [];
  for (const era of [{ label: 'no tech at all', techs: [] },
    { label: 'tier 1–3', techs: SE.techPath(3) },
    { label: 'everything researched', techs: SE.techPath(5) }]) {
    for (const dev of [false, true]) {
      const st = SE.newGame(SEED);
      st.researched = era.techs.slice();
      st.effects = SE.computeEffects(st.researched);
      if (dev) for (const s of SE.SOL_SITES) st.sol.sites[s.id] = SE.siteMaxLevel(s.id);
      const r = SE.earthRates(st);
      const ark = SE.newGame(SEED);
      ark.researched = era.techs.slice(); ark.effects = st.effects; ark.shipyard = 6;
      if (dev) ark.sol.sites = Object.assign({}, st.sol.sites);
      const gs = SE.presetDesign(ark, 'colony');
      const arkStats = gs ? SE.designStats(ark, gs) : null;
      maxRows.push({
        era: era.label, sol: dev ? 'FULLY DEVELOPED' : 'Earth only',
        mat: SE.fmtNum(r.materials) + '/yr', sup: SE.fmtNum(r.supplies) + '/yr',
        res: SE.fmtNum(r.research) + '/yr',
        pop: SE.fmtNum(SE.solPopulation(st)),
        horizon: fmt(SE.telescopeRange(st)) + ' ly',
        ship: arkStats ? `${SE.fmtNum(arkStats.costMat)} mat = ${fmt(arkStats.costMat / r.materials, 0)} yrs` : '—',
      });
    }
  }
  table(maxRows, [
    { key: 'era', label: 'Tech' }, { key: 'sol', label: 'Sol' },
    { key: 'mat', label: 'Materials' }, { key: 'sup', label: 'Supplies' },
    { key: 'res', label: 'Research' }, { key: 'pop', label: 'Sol pop' },
    { key: 'horizon', label: 'Sol horizon' }, { key: 'ship', label: 'Best colony ship (yard 6)' },
  ]);
  console.log('(The "Earth only" rows are the pre-Phase-4 economy exactly: developing nothing changes nothing.)');
  console.log('The endgame payoff is real, and a Grand Ark is still years of the whole system\'s output.');
}

// ---------- REPORT: the Deep Space Works (Phase 5) ----------
// Megaprojects at other stars. This whole report is DRAW-FREE: js/works.js
// takes no RNG at all, SE.newGame with an explicit seed takes none, and every
// scenario below advances construction with SE.tickWorks instead of SE.tick.
// So it cannot shift the stream for anything that follows it — but it is
// appended last anyway, per the harness rule.

// A state with everything researched and Sol fully developed — the era where
// megaprojects are actually the game. `rings` pre-plants Orbital Rings at
// nearby systems so the compounding term can be shown honestly.
// `techs` defaults to everything; `reveal` un-fogs the chart so construction
// economics can be measured without a probe programme in the way (the sky
// tables below deliberately leave it OFF — fog is the thing they measure).
function worksState(rings, techs, reveal) {
  const st = SE.newGame(SEED);
  st.researched = techs || SE.techPath(5);
  st.effects = SE.computeEffects(st.researched);
  if (!techs) for (const s of SE.SOL_SITES) st.sol.sites[s.id] = SE.siteMaxLevel(s.id);
  st.shipyard = 6;
  st.materials = 1e9;
  if (reveal !== false) for (const star of st.stars) star.known = true;
  for (let i = 0; i < (rings || 0); i++) {
    const near = st.stars.filter(s => !s.isSol).sort((a, b) => a.distLy - b.distLy)[i];
    SE.worksState(st).built[near.id] = { ring: 3 };
  }
  return st;
}

// Commission one stage and run ONLY the works clock until it stands.
// Returns the materials it cost and the years it took. No other system ticks,
// so nothing here can be blamed on an Earth event.
function buildStage(state, star, typeId) {
  const before = state.materials;
  const res = SE.commissionStation(state, star.id, typeId);
  if (!res.ok) return { ok: false, msg: res.msg, mat: 0, years: 0 };
  const y0 = state.year;
  let guard = 0;
  while (SE.worksState(state).queue.length && guard++ < 400000) {
    SE.tickWorks(state, 0.25);
    state.year += 0.25;
  }
  return { ok: true, mat: before - state.materials, years: state.year - y0 };
}

// The star nearest a given distance from Sol (never Sol itself).
function starNear(state, ly) {
  return state.stars.filter(s => !s.isSol)
    .reduce((a, b) => (Math.abs(b.distLy - ly) < Math.abs(a.distLy - ly) ? b : a));
}

// Median remoteness of everything past 60 ly — "how far away is the frontier
// as a whole", the control for any claim about one direction.
function medianAll(state) {
  const r = state.stars.filter(s => !s.isSol && s.distLy >= 60)
    .map(s => SE.worksRemoteness(state, s).ly).sort((a, b) => a - b);
  return r[Math.floor(r.length / 2)];
}

function reportStations() {
  header('DEEP SPACE WORKS — the catalogue (base cost, before haul)');
  const cat = [];
  for (const d of SE.STATIONS) {
    SE.stationStages(d.id).forEach((stage, i) => {
      cat.push({
        station: i === 0 ? `${d.icon} ${d.name}` : '',
        stage: `${i + 1}. ${SE.stationStageName(d.id, i + 1)}`,
        tech: (SE.techById[stage.techReq] || { name: stage.techReq }).name,
        mat: stage.mat, work: stage.work,
        fx: SE.stationStageDelta(d.id, i + 1).join(' · '),
      });
    });
  }
  table(cat, [
    { key: 'station', label: 'Station' }, { key: 'stage', label: 'Stage' },
    { key: 'tech', label: 'Needs' }, { key: 'mat', label: 'Materials' },
    { key: 'work', label: 'Work' }, { key: 'fx', label: 'Total effect at that stage' },
  ]);
  const totalMat = SE.STATIONS.reduce((s, d) => s + SE.stationStages(d.id).reduce((a, x) => a + x.mat, 0), 0);
  const totalWork = SE.STATIONS.reduce((s, d) => s + SE.stationStages(d.id).reduce((a, x) => a + x.work, 0), 0);
  console.log(`One of everything, everywhere at once: ${SE.fmtNum(totalMat)} materials and ${totalWork} work — at haul ×1.`);
  console.log('Nothing here is available before Industry/Structures/Communications tier 2. Megaprojects are');
  console.log('what the Industry branch now ENABLES; they are not a second copy of the Sol programme.');

  header('DISTANCE IS THE COST (remoteness → price and pace)');
  const mid = SE.newGame(SEED);
  mid.researched = SE.techPath(2);
  mid.effects = SE.computeEffects(mid.researched);
  for (const s of SE.SOL_SITES) mid.sol.sites[s.id] = 2;
  const late = worksState(0), rung = worksState(2);
  const B = SE.BALANCE.works;
  const rate = (st) => SE.worksOutput(st);
  console.log(`Works output at an established system: ${fmt(rate(mid), 2)} work/yr mid-game (tier-2 tech, half a Sol)`);
  console.log(`                                       ${fmt(rate(late), 2)} work/yr endgame (all tech, whole Sol)`);
  console.log(`                                       ${fmt(rate(rung), 2)} work/yr endgame + two Orbital Rings`);
  const distRows = [0, 5, 10, 20, 40, 80, 160].map(ly => {
    const reach = 1 / (1 + ly / B.reachHalfLy);
    const haul = 1 + ly / B.haulRefLy;
    return {
      ly: ly + ' ly', haul: '×' + haul.toFixed(2), reach: Math.round(reach * 100) + '%',
      mid: isFinite(40 / (rate(mid) * reach)) ? SE.fmtDur(40 / (rate(mid) * reach)) : '—',
      late: SE.fmtDur(40 / (rate(late) * reach)),
      rung: SE.fmtDur(40 / (rate(rung) * reach)),
    };
  });
  table(distRows, [
    { key: 'ly', label: 'Beyond the nearest anchor' }, { key: 'haul', label: 'Materials' },
    { key: 'reach', label: 'Crews at' }, { key: 'mid', label: '40 work · mid-game' },
    { key: 'late', label: '· endgame' }, { key: 'rung', label: '· +2 Rings' },
  ]);
  console.log('Remoteness is measured to the NEAREST ANCHOR — Sol, any colony, any system already carrying a');
  console.log('station — after that anchor\'s own pull is subtracted. It is therefore a number the player moves.');

  header('THE CHAIN — a relay plan vs. a straight shot at a distant system');
  // The planner a competent player runs in their head: hop to whichever
  // charted system both is cheap to reach FROM WHERE THE PROGRAMME ALREADY IS
  // and gets meaningfully closer to the target. A relay that is not ON THE WAY
  // is just a building — this greedy score (my remoteness + what's left after
  // me) is what rejects those.
  function nextRelay(state, far) {
    const rem = SE.worksRemoteness(state, far).ly;
    let best = null, bestScore = rem;   // must beat going direct from here
    for (const s of state.stars) {
      if (s.isSol || s.id === far.id || SE.starHasStation(state, s.id)) continue;
      const mine = SE.worksRemoteness(state, s).ly;
      const left = Math.max(0, SE.dist(s, far) / SE.CONST.LY_SCALE - SE.BALANCE.works.anchorStationLy
        - SE.BALANCE.works.types.array.stages[0].fx.link);
      const score = mine + left;
      if (score < bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  const probe = worksState(0);
  const far = starNear(probe, 65);
  console.log(`Target: a Field Laboratory at ${far.name}, ${SE.fmtLy(far.distLy)} out.`);

  const direct = worksState(0);
  const d1 = buildStage(direct, direct.stars[far.id], 'lab');
  const chain = worksState(0);
  const rows = [{ plan: 'Straight to the target', mat: SE.fmtNum(d1.mat), yrs: SE.fmtDur(d1.years),
    what: `Field Laboratory at ${far.name}` }];
  let cMat = 0, cYrs = 0, hops = 0;
  for (let i = 0; i < 4; i++) {
    const hop = nextRelay(chain, chain.stars[far.id]);
    if (!hop) break;
    const r = buildStage(chain, hop, 'array');
    if (!r.ok) break;
    cMat += r.mat; cYrs += r.years; hops++;
    rows.push({ plan: `Relay ${hops}`, mat: SE.fmtNum(r.mat), yrs: SE.fmtDur(r.years),
      what: `Relay Throat at ${hop.name} (${SE.fmtLy(hop.distLy)})` });
  }
  const cLab = buildStage(chain, chain.stars[far.id], 'lab');
  cMat += cLab.mat; cYrs += cLab.years;
  rows.push({ plan: '  …then the target', mat: SE.fmtNum(cLab.mat), yrs: SE.fmtDur(cLab.years),
    what: `Field Laboratory at ${far.name}` });
  rows.push({ plan: '  = relay plan TOTAL', mat: SE.fmtNum(cMat), yrs: SE.fmtDur(cYrs),
    what: `and ${hops} permanent anchor${hops === 1 ? '' : 's'} you keep` });
  table(rows, [{ key: 'plan', label: 'Plan' }, { key: 'mat', label: 'Materials' },
    { key: 'yrs', label: 'Years' }, { key: 'what', label: 'What you get' }]);
  console.log(`The relay plan reaches the target in ${fmt(cLab.years / Math.max(0.01, d1.years) * 100, 0)}% of the direct build's TIME`
    + ` and ${fmt(cLab.mat / Math.max(1, d1.mat) * 100, 0)}% of its MATERIALS —`);
  console.log(`once the relays stand. Getting them there first costs ${SE.fmtNum(cMat - cLab.mat)} materials and ${SE.fmtDur(cYrs - cLab.years)} up front,`);
  console.log(`so the whole plan runs ${cMat > d1.mat ? fmt(cMat / d1.mat, 2) + '× the materials' : fmt(d1.mat / cMat, 2) + '× cheaper'}`
    + ` and ${cYrs > d1.years ? fmt(cYrs / d1.years, 2) + '× the years' : fmt(d1.years / cYrs, 2) + '× faster'} for ONE building.`);
  console.log('That is the intended shape: a relay is an investment in EVERY later project past it, never a');
  console.log('shortcut for the first one. A programme that builds exactly one distant thing should go direct.');
  // What the relays actually bought — measured over the NEIGHBOURHOOD the
  // chain was driven through, not the whole sky. A relay pays along its own
  // bearing and nowhere else, and the numbers should say so plainly.
  const hood = probe.stars.filter(s => !s.isSol && s.id !== far.id
    && SE.dist(s, far) / SE.CONST.LY_SCALE <= 60);
  const median = (st) => {
    const r = hood.map(s => SE.worksRemoteness(st, st.stars[s.id]).ly).sort((a, b) => a - b);
    return r[Math.floor(r.length / 2)];
  };
  console.log(`Across the ${hood.length} systems within 60 ly of ${far.name}, the relay plan leaves the programme a median`);
  console.log(`${fmt(median(chain))} ly short of each, against ${fmt(median(direct))} ly for the direct build. Every project out there is`);
  console.log('priced off that number — but only in this direction. Relays pay along their own bearing and');
  console.log(`nowhere else: the median over ALL ${probe.stars.filter(s => s.distLy >= 60).length} systems past 60 ly barely moves`
    + ` (${fmt(medianAll(chain))} ly vs ${fmt(medianAll(direct))} ly).`);

  header('A BUILT GALAXY — what stations are worth');
  const gRows = [];
  for (const n of [0, 1, 3, 6]) {
    const st = worksState(0);
    const picks = st.stars.filter(s => !s.isSol).sort((a, b) => a.distLy - b.distLy).slice(0, n);
    for (const s of picks) {
      const at = {};
      for (const d of SE.STATIONS) at[d.id] = SE.stationMaxLevel(d.id);
      SE.worksState(st).built[s.id] = at;
    }
    const r = SE.earthRates(st);
    const shipSt = worksState(0);
    shipSt.works.built = JSON.parse(JSON.stringify(st.works.built));
    const gs = SE.presetDesign(shipSt, 'colony');
    const stats = gs ? SE.designStats(shipSt, gs) : null;
    gRows.push({
      n: n === 0 ? 'nothing built' : `${n} system${n === 1 ? '' : 's'} fully built`,
      mat: SE.fmtNum(r.materials) + '/yr', sup: SE.fmtNum(r.supplies) + '/yr',
      res: SE.fmtNum(r.research) + '/yr',
      pop: SE.fmtNum(SE.worksPopulation(st)),
      slip: SE.maxSlipways(st),
      ark: stats ? SE.fmtDur(stats.buildYears) : '—',
      works: fmt(SE.worksOutput(st), 1) + ' work/yr',
    });
  }
  table(gRows, [
    { key: 'n', label: 'Stations' }, { key: 'mat', label: 'Materials' },
    { key: 'sup', label: 'Supplies' }, { key: 'res', label: 'Research' },
    { key: 'pop', label: 'Souls out there' }, { key: 'slip', label: 'Slipways' },
    { key: 'ark', label: 'Grand Ark build' }, { key: 'works', label: 'Works output' },
  ]);
  console.log('(The "nothing built" row is the pre-Phase-5 endgame exactly — every fx is a true no-op until');
  console.log(' something stands out there, which is why every earlier harness table is byte-for-byte unchanged.)');

  header('DRIVER LANES — what a corridor does to a crossing');
  // A driver only touches a voyage it is genuinely NEAR, so the honest test
  // needs a station actually on the line. The corridor system is planted at
  // the midpoint (real galaxies rarely oblige) and then walked sideways, so
  // the falloff at the edge of BALANCE.works.laneLy is measured, not assumed.
  const laneBase = worksState(0);
  const target = starNear(laneBase, 90);
  const stats = SE.designStats(laneBase, SE.presetDesign(laneBase, 'colony'));
  const LY = SE.CONST.LY_SCALE;
  // `posts` = [{lvl, type, alongFrac, offsetLy}] planted relative to the line.
  function corridorState(posts) {
    const st = worksState(0);
    const t = st.stars[target.id];
    const len = Math.hypot(t.x, t.y);
    const nx = -t.y / len, ny = t.x / len;     // unit normal to Sol→target
    posts.forEach((p, i) => {
      const post = {
        id: st.stars.length, name: 'Waypost ' + (i + 1), cls: 'M',
        x: t.x * p.along + nx * (p.off || 0) * LY,
        y: t.y * p.along + ny * (p.off || 0) * LY,
        distLy: 0, hab: 0.1, res: 1, haz: 1, world: 'barren', surveyed: false, known: true,
      };
      post.distLy = Math.hypot(post.x, post.y) / LY;
      st.stars.push(post);
      SE.worksState(st).built[post.id] = { [p.type || 'driver']: p.lvl };
    });
    return st;
  }
  const laneRows = [];
  const plain = target.distLy / stats.speedC;
  const laneRow = (label, where, posts) => {
    const st = corridorState(posts);
    const L = SE.worksLane(st, { x: 0, y: 0 }, st.stars[target.id]);
    const speed = stats.speedC * L.lane;
    laneRows.push({
      lvl: label, off: where,
      boost: '×' + L.lane.toFixed(2) + (L.lane >= SE.BALANCE.works.laneMax - 1e-9 ? ' (cap)' : ''),
      c: (speed * 100).toFixed(1) + '% c', yrs: SE.fmtDur(target.distLy / speed),
      saved: L.lane > 1 ? SE.fmtDur(plain - target.distLy / speed) : '—',
    });
  };
  laneRow('no driver', '—', []);
  for (const lvl of [1, 2, 3]) laneRow(SE.stationStageName('driver', lvl), 'one, on the line', [{ lvl, along: 0.5 }]);
  for (const off of [8, 11, 14]) laneRow(SE.stationStageName('driver', 3), `one, ${off} ly off the line`, [{ lvl: 3, along: 0.5, off }]);
  // a corridor: drivers compound, so a built highway is worth more than a
  // single better facility anywhere on it
  for (const n of [2, 3, 5]) {
    laneRow(`${n} × ${SE.stationStageName('driver', 3)}`, 'a corridor',
      Array.from({ length: n }, (_, i) => ({ lvl: 3, along: (i + 1) / (n + 1) })));
  }
  console.log(`A Grand Ark to ${target.name} (${SE.fmtLy(target.distLy)}), best drive and hull of the endgame — ${SE.fmtDur(plain)} unaided:`);
  table(laneRows, [
    { key: 'lvl', label: 'Corridor stations' }, { key: 'off', label: 'Where' },
    { key: 'boost', label: 'Lane' }, { key: 'c', label: 'Cruise' },
    { key: 'yrs', label: 'Crossing' }, { key: 'saved', label: 'Saved' },
  ]);
  const patRows = [1, 2, 3].map(n => {
    const st = corridorState(Array.from({ length: n }, (_, i) => ({ lvl: 3, type: 'patrol', along: (i + 1) / (n + 1) })));
    const L = SE.worksLane(st, { x: 0, y: 0 }, st.stars[target.id]);
    return { n: `${n} × Standing Patrol`, guard: '−' + Math.round(L.guard * 100) + '%',
      eff: '−' + Math.round(SE.clamp(L.guard, 0, 0.7) * 100) + '% after the ship\'s 70% clamp' };
  });
  table(patRows, [{ key: 'n', label: 'Patrols on the line' }, { key: 'guard', label: 'Raw guard' }, { key: 'eff', label: 'Applied at launch' }]);
  console.log(`Both terms COMPOUND along the route: every station within ${SE.BALANCE.works.laneLy} ly of the path counts, so a`);
  console.log(`built corridor beats one excellent facility. Drivers are capped at ×${SE.BALANCE.works.laneMax} — the only thing in the`);
  console.log('game that raises cruise speed after a hull is finished, and gated on Propulsion tier 2.');
  console.log('The lane is resolved ONCE, at launch: a driver finished mid-crossing does not reach back and');
  console.log('rescue a ship that has already gone.');

  header('WATCHTOWERS — the only instrument that can chart the far half of the map');
  // Real fog here (reveal:false), and each row carries exactly the tech that
  // unlocks the tower it builds — comparing a Far Horizon Array against a
  // chart that Tachyon Beacons had already handed over would prove nothing.
  const chartOf = (st) => { SE.updateStarKnowledge(st, true); return st.stars.filter(s => SE.starKnown(s)).length; };
  const skyRows = [];
  // Read the gate off the station's own stages, so re-pointing a techReq in
  // data.js can never leave this table comparing the wrong things.
  const TOWER_TECH = SE.BALANCE.works.types.watchpost.stages.map(st => st.techReq);
  const upTo = (id) => SE.techPath(5).filter(tid => SE.techById[tid].branch !== 'Communications'
    || SE.techById[tid].tier <= SE.techById[id].tier);
  for (let lvl = 1; lvl <= 3; lvl++) {
    const techs = upTo(TOWER_TECH[lvl - 1]);
    const before = worksState(0, techs, false);
    const nBefore = chartOf(before);
    const st = worksState(0, techs, false);
    chartOf(st);
    // the play: put the tower at the farthest thing Sol can already see
    const edge = st.stars.filter(s => SE.starKnown(s) && !s.isSol).sort((a, b) => b.distLy - a.distLy)[0];
    SE.worksState(st).built[edge.id] = { watchpost: lvl };
    skyRows.push({
      what: `${SE.techById[TOWER_TECH[lvl - 1]].name} alone`,
      charted: nBefore + ' / ' + st.stars.length,
      reach: fmt(SE.telescopeRange(before)) + ' ly from Sol',
    });
    skyRows.push({
      what: `  + ${SE.stationStageName('watchpost', lvl)} at ${edge.name} (${SE.fmtLy(edge.distLy)})`,
      charted: chartOf(st) + ' / ' + st.stars.length,
      reach: fmt(SE.stationStages('watchpost')[lvl - 1].fx.watch * st.effects.telescope) + ' ly from THERE',
    });
  }
  // towers walked outward, each planted at the edge the last one revealed
  const walk = worksState(0, upTo('com4'), false);
  let planted = 0;
  for (let i = 0; i < 4; i++) {
    chartOf(walk);
    const edge = walk.stars.filter(s => SE.starKnown(s) && !s.isSol && !SE.starHasStation(walk, s.id))
      .sort((a, b) => b.distLy - a.distLy)[0];
    if (!edge) break;
    SE.worksState(walk).built[edge.id] = { watchpost: 3 };
    planted++;
  }
  skyRows.push({ what: `  ${planted} Far Horizon Arrays, each at the last one's edge`,
    charted: chartOf(walk) + ' / ' + walk.stars.length, reach: 'walked outward' });
  table(skyRows, [{ key: 'what', label: 'Instruments' }, { key: 'charted', label: 'Systems charted' }, { key: 'reach', label: 'Reach' }]);
  console.log('A tower can stand at an UNSURVEYED system — you do not have to have been somewhere to put an eye');
  console.log('there — but it still cannot say a word about anybody\'s worlds. Habitability is a probe, always.');
}

// ---------- REPORT: light lag (Phase 6, js/comms.js) ----------
// APPENDED LAST, per the harness rule. It also happens to be draw-free: every
// table below is arithmetic on SE.commsLink / SE.commsLagAt, or a colony run
// with SE.tick that is created after every other report has finished with the
// shared stream. Nothing here can move a number above it.
function reportComms() {
  const B = SE.BALANCE.comms;
  // The SIGNAL ROAD — derived from the fx, not listed. `signal` left the
  // Communications spine in Phase 8: it is its own line now, and this table
  // is the one that would silently flatline if anything moved it again.
  const COM = SE.TECHS.filter(t => t.branch === 'Communications' && !t.hidden
    && !t.doctrine && t.fx && t.fx.signal).sort((a, b) => a.tier - b.tier).map(t => t.id);

  header('LIGHT LAG — how old the news is');
  console.log('lag = distance / (fx.signal × relay boost on the path). Signal speed starts BELOW c: an');
  console.log('unaided store-and-forward link does not travel as the crow flies. The buoys are the first');
  console.log('true lightspeed link; only the last two tiers pass c at all. The floor never goes away.');
  const DISTS = [4, 8, 15, 30, 60, 120];
  const tiers = [{ id: null, name: '— no Communications tech' }]
    .concat(COM.map(id => ({ id, name: SE.techById[id].name })));
  const lagRows = tiers.map(t => {
    const st = SE.newGame(SEED);
    st.researched = t.id ? COM.slice(0, COM.indexOf(t.id) + 1) : [];
    st.effects = SE.computeEffects(st.researched);
    const row = { tech: t.name, c: SE.signalSpeedC(st).toFixed(2) + 'c' };
    for (const ly of DISTS) {
      row['d' + ly] = SE.fmtDur(SE.commsLagAt(st, ly * SE.CONST.LY_SCALE, 0, 1));
    }
    return row;
  });
  table(lagRows, [{ key: 'tech', label: 'Communications' }, { key: 'c', label: 'Signal' }]
    .concat(DISTS.map(ly => ({ key: 'd' + ly, label: ly + ' ly' }))));
  console.log('Those are ONE-WAY. An order-and-answer costs double, which is what the command window measures.');

  header('COMMUNICATION ARRAYS — a corridor, not a monument');
  console.log(`Every array within ${SE.fmtLy(B.relayLy)} of a message's path COMPOUNDS, capped at ×${B.relayMax}`);
  console.log('— the same rule that governs mass drivers along a voyage, and for the same reason.');
  const TARGET_LY = 60;
  const relayRows = [];
  for (let n = 0; n <= 4; n++) {
    const st = SE.newGame(SEED);
    st.researched = SE.techPath(5);
    st.effects = SE.computeEffects(st.researched);
    // n arrays strung along the bearing to the target, each inside relayLy
    // of the straight line, all at the top stage.
    for (let i = 1; i <= n; i++) {
      const at = TARGET_LY * i / (n + 1);
      st.stars.push({ id: st.stars.length, name: 'Relay ' + i, cls: 'K',
        x: at * SE.CONST.LY_SCALE, y: 0, distLy: at, hab: 0.1, res: 1, haz: 1,
        world: 'rocky', surveyed: true, known: true });
      SE.worksState(st).built[st.stars.length - 1] = { array: 3 };
    }
    const link = SE.commsLink(st, TARGET_LY * SE.CONST.LY_SCALE, 0, 1);
    relayRows.push({
      arrays: n === 0 ? 'none (com5 alone)' : `${n} × The Long Conversation`,
      speed: link.speedC.toFixed(2) + 'c',
      lag: SE.fmtDur(link.lag),
      trip: SE.fmtDur(link.roundTrip),
      capped: link.relayMult >= B.relayMax - 1e-9 ? 'at the cap' : '',
    });
  }
  // and what a colony's own Relay Array project adds on top
  const own = SE.newGame(SEED);
  own.researched = SE.techPath(5);
  own.effects = SE.computeEffects(own.researched);
  const ownLink = SE.commsLink(own, TARGET_LY * SE.CONST.LY_SCALE, 0,
    SE.BALANCE.colony.projects.defs.relay_array.fx.signal);
  relayRows.push({ arrays: '📡 the colony\'s own Relay Array', speed: ownLink.speedC.toFixed(2) + 'c',
    lag: SE.fmtDur(ownLink.lag), trip: SE.fmtDur(ownLink.roundTrip), capped: 'stacks with the corridor' });
  table(relayRows, [{ key: 'arrays', label: `On the path to a ${TARGET_LY} ly colony` },
    { key: 'speed', label: 'Signal' }, { key: 'lag', label: 'One way' },
    { key: 'trip', label: 'Round trip' }, { key: 'capped', label: '' }]);

  header('THE COMMAND WINDOW — who actually decides');
  console.log('A crisis waits `window` years for Earth. If the round trip does not fit, the people on the');
  console.log('ground take the default and Earth reads about it later. Shortening the loop buys AGENCY.');
  const crises = SE.DECISIONS.filter(d => d.scope === 'colony' || d.scope === 'ship');
  const winRows = [];
  for (const d of crises) {
    const w = SE.decisionWindow(d);
    const row = { crisis: `${d.icon} ${d.title}`, window: w + ' yrs' };
    for (const t of tiers) {
      const st = SE.newGame(SEED);
      st.researched = t.id ? COM.slice(0, COM.indexOf(t.id) + 1) : [];
      st.effects = SE.computeEffects(st.researched);
      // furthest distance whose ROUND TRIP still fits inside the window
      const reach = SE.signalSpeedC(st) * w / 2;
      row[t.id || 'none'] = reach < 1 ? '—' : SE.fmtLy(reach);
    }
    winRows.push(row);
  }
  table(winRows, [{ key: 'crisis', label: 'Crisis' }, { key: 'window', label: 'Can wait' }]
    .concat(tiers.map(t => ({ key: t.id || 'none', label: t.id ? t.id : 'no tech' }))));
  console.log('Read that as: "the Director is consulted out to HERE, and no further." A relay corridor');
  console.log('multiplies each of these along its own bearing; a colony Relay Array multiplies its own.');

  header("EARTH'S PICTURE vs THE TRUTH — one colony, 200 years");
  const st = makeTestState(0.62, 1.0);
  const star = st.stars[st.stars.length - 1];      // Testworld, 10 ly out
  st.researched = ['bio1'];
  st.effects = SE.computeEffects(st.researched);
  const colony = SE.foundColony(st, null, star, 1000);
  colony.supplies = 1e9;                            // supplied, as in `colony`
  const link0 = SE.commsLinkToColony(st, colony);
  console.log(`Testworld: ${SE.fmtLy(link0.distLy)} out, signal ${link0.speedC.toFixed(2)}c, ${SE.fmtDur(link0.lag)} each way.`);
  const rows = [];
  let t = 0;
  while (t < 200 - 1e-9) {
    colony.supplies = 1e9;
    SE.tick(st, 0.1);
    t += 0.1;
    if (Math.abs(t % 25) < 0.05 || Math.abs(t % 25 - 25) < 0.05) {
      const rep = SE.colonyReport(st, colony);
      rows.push({
        yr: 'yr ' + Math.round(t),
        truePop: SE.fmtNum(colony.population),
        trueSS: SE.fmtPct(SE.selfSufficiency(st, colony)),
        asOf: rep ? SE.fmtYear(rep.atYear) : '—',
        age: rep ? SE.fmtDur(SE.reportAge(st, rep)) : 'no word',
        seenPop: rep ? SE.fmtNum(rep.population) : '—',
        seenSS: rep ? SE.fmtPct(rep.selfSuff) : '—',
        off: rep ? Math.round((colony.population / Math.max(1, rep.population) - 1) * 100) + '%' : '—',
      });
    }
  }
  table(rows, [
    { key: 'yr', label: 'Elapsed' },
    { key: 'truePop', label: 'TRUE pop' }, { key: 'trueSS', label: 'TRUE s-s' },
    { key: 'asOf', label: 'Report of' }, { key: 'age', label: 'Age' },
    { key: 'seenPop', label: 'Earth sees' }, { key: 'seenSS', label: 'Earth sees' },
    { key: 'off', label: 'Understated by' },
  ]);
  console.log('Earth is never wrong — it is always LATE, and a growing colony is always bigger than the');
  console.log('last dispatch says. Every decision the Director makes about this place is made about a');
  console.log('settlement that no longer exists. That is the phase.');
}

// ---------- REPORT: the Research Archive (Phase 7) ----------
// Appended LAST so every earlier report's RNG stream is untouched.
//
// Four things this report exists to prove:
//   1. THE WALL IS REAL. A Director who never leaves Sol cannot commission
//      the frontier tiers in any reasonable time; one who is out there can.
//   2. THE FORKS ARE PERMANENT AND NEITHER IS A TRAP. Both roads of every
//      doctrine are shown side by side against the tier-5 spine value of
//      the same key, so a superseded doctrine shows up as an obvious "—".
//   3. SIDE TECHS NEVER STOP PAYING. Their keys are MULT/SUM class, so the
//      stack column has to keep climbing.
//   4. DISCOVERIES ARE THE ONLY DOOR TO THE FOUND TECHS.
function reportTech() {
  header('THE RESEARCH ARCHIVE — the shape of the tree');
  const maxTier = SE.techMaxTier();
  const shapeRows = SE.TECH_BRANCHES.map(b => {
    const row = { branch: `${SE.BRANCH_ICONS[b]} ${b}` };
    let spine = 0, side = 0, doc = 0, hid = 0, cost = 0;
    for (const t of SE.TECHS) {
      if (t.branch !== b) continue;
      if (t.hidden) { hid++; continue; }
      cost += t.cost;
      if (t.spine) spine++; else side++;
      if (t.doctrine) doc++;
    }
    row.spine = spine; row.side = side; row.doc = doc; row.hid = hid;
    row.cost = SE.fmtNum(cost);
    return row;
  });
  table(shapeRows, [
    { key: 'branch', label: 'Branch' }, { key: 'spine', label: 'Spine' },
    { key: 'side', label: 'Side' }, { key: 'doc', label: '…of which forks' },
    { key: 'hid', label: 'Hidden' }, { key: 'cost', label: 'Total 🔬 on the tree' },
  ]);
  const nAll = SE.TECHS.length, nHid = SE.hiddenTechCount();
  const nData = SE.TECHS.filter(t => t.data).length;
  console.log(`${nAll} techs · ${nAll - nHid} on the tree from the start · ${nHid} found only by DISCOVERY`);
  console.log(`${nData} of them are commissioned with FIELD DATA as well as research (tier 3 and up).`);
  console.log(`One road through the ${SE.DOCTRINES.length} doctrines reaches ${SE.techPath(maxTier).length} of them; the other halves are gone for the run.`);

  // ---- 1. the wall ----
  header('FIELD DATA — what each half of the game produces per year');
  function fieldState(label, build) {
    const st = SE.newGame(SEED);
    st.researched = []; st.effects = SE.computeEffects([]);
    build(st);
    const r = SE.fieldRates(st);
    return { label, survey: fmt(r.survey, 2), voyage: fmt(r.voyage, 2),
      settle: fmt(r.settle, 2), charted: r.charted, surveyed: r.surveyed };
  }
  const fieldRows = [
    fieldState('fresh game — nothing done', () => {}),
    fieldState('Sol developed, nothing flown', (st) => {
      for (const s of SE.SOL_SITES) st.sol.sites[s.id] = SE.BALANCE.sol.sites[s.id].stages.length;
    }),
    fieldState('6 systems surveyed', (st) => {
      let n = 0;
      for (const s of st.stars) { if (SE.starKnown(s) && s.id !== 0 && n < 6) { s.surveyed = true; n++; } }
      SE.updateStarKnowledge(st, true);
    }),
    fieldState('3 ships under way', (st) => {
      for (let i = 0; i < 3; i++) st.ships.push({ id: 'x' + i, speedC: 0.05, cls: 'colony' });
    }),
    fieldState('2 colonies (hab .62 / .30)', (st) => {
      const mk = (hab, pop) => {
        st.stars.push({ id: st.stars.length, name: 'T', cls: 'G', x: 100, y: 0,
          distLy: 8, hab, res: 1, haz: 1, world: 'rocky', surveyed: true });
        SE.foundColony(st, null, st.stars[st.stars.length - 1], pop);
      };
      mk(0.62, 4000); mk(0.30, 4000);
    }),
    fieldState('a going concern (6 surveys, 3 ships, 2 colonies, Sol)', (st) => {
      for (const s of SE.SOL_SITES) st.sol.sites[s.id] = SE.BALANCE.sol.sites[s.id].stages.length;
      let n = 0;
      for (const s of st.stars) { if (SE.starKnown(s) && s.id !== 0 && n < 6) { s.surveyed = true; n++; } }
      SE.updateStarKnowledge(st, true);
      for (let i = 0; i < 3; i++) st.ships.push({ id: 'x' + i, speedC: 0.05, cls: 'colony' });
      const mk = (hab, pop) => {
        st.stars.push({ id: st.stars.length, name: 'T', cls: 'G', x: 100, y: 0,
          distLy: 8, hab, res: 1, haz: 1, world: 'rocky', surveyed: true });
        SE.foundColony(st, null, st.stars[st.stars.length - 1], pop);
      };
      mk(0.62, 4000); mk(0.30, 4000);
    }),
  ];
  table(fieldRows, [
    { key: 'label', label: 'State of the programme' },
    { key: 'survey', label: '🧭 survey/yr' }, { key: 'voyage', label: '🧪 voyage/yr' },
    { key: 'settle', label: '🌱 settle/yr' },
  ]);

  header('THE WALL — years of evidence a frontier tier is commissioned with');
  const wallStates = [
    ['Sol only, nothing flown', fieldRows[1]],
    ['a going concern', fieldRows[5]],
  ];
  const wallRows = [];
  for (const t of SE.TECHS) {
    if (!t.data || t.hidden) continue;
    const kind = Object.keys(t.data)[0];
    const amount = t.data[kind];
    const row = { tech: `T${t.tier} ${t.name}`, kind: SE.fieldById[kind].icon, need: amount };
    for (const [label, fr] of wallStates) {
      const rate = parseFloat(fr[kind]);
      row[label] = rate > 0 ? fmt(amount / rate, 0) + 'y' : '—';
    }
    wallRows.push(row);
  }
  table(wallRows.filter(r => r.tech.startsWith('T3') || r.tech.startsWith('T5')), [
    { key: 'tech', label: 'Programme' }, { key: 'kind', label: 'Kind' },
    { key: 'need', label: 'Needs' },
    { key: 'Sol only, nothing flown', label: 'Sol only' },
    { key: 'a going concern', label: 'Out there' },
  ]);
  console.log('(Tier 3 and tier 5 shown. Research points are unchanged by any of this — these are the');
  console.log(' years spent WAITING FOR EVIDENCE before the programme can even be commissioned. The one-off');
  console.log(` grants are the real accelerant: ${SE.BALANCE.knowledge.survey.onSurvey} per survey, ${SE.BALANCE.knowledge.settle.onLandfall} per landfall,`);
  console.log(` ${SE.BALANCE.knowledge.voyage.perLyCrossed}/ly on every crossing that lands.)`);

  // ---- 2 & 3. the forks, and whether the spine erases them ----
  header('THE DOCTRINES — six permanent forks, and what ordinary research would have given anyway');
  const full = SE.computeEffects(SE.techPath(5));
  // THE YARDSTICK a fork and a found tech have to beat: everything ORDINARY
  // research reaches — every non-fork, non-hidden tech in the game at once.
  // It used to be the spine alone, which stopped meaning anything the moment
  // Phase 8 moved telescope/signal/warning OFF the Communications spine onto
  // parallel roads: a doctrine would have earned a ✓ for beating a number the
  // spine no longer carried at all. "Beats the spine" was always shorthand
  // for "beats what you could have had anyway" — this is that, literally.
  const openRoad = SE.computeEffects(SE.TECHS.filter(t => !t.doctrine && !t.hidden).map(t => t.id));
  const docRows = [];
  for (const d of SE.DOCTRINES) {
    for (const t of SE.doctrineTechs[d.id]) {
      const keys = Object.keys(t.fx || {});
      const gains = keys.map(k => {
        // SUM/MULT keys STACK — they are never "beaten" by the spine, they
        // are added to whatever else you hold. Only the MAX/MIN keys, where
        // a later tier erases an earlier one, are worth comparing.
        if (SE.TECH_FX_CLASS.sum.includes(k)) return `${k} +${t.fx[k]} (stacks)`;
        if (SE.TECH_FX_CLASS.mult.includes(k)) return `${k} ×${t.fx[k]} (stacks)`;
        const mine = t.fx[k];
        const sp = openRoad[k];
        const beaten = (k === 'consumption') ? mine < sp : mine > sp;
        return `${k} ${mine}${beaten ? ' ✓' : ' (open road ' + fmt(sp, 2) + ')'}`;
      }).join(', ');
      const parts = SE.techUnlocks(t.id);
      docRows.push({
        fork: t === SE.doctrineTechs[d.id][0] ? `${d.icon} ${d.name}` : '',
        road: t.name,
        cost: SE.fmtNum(t.cost) + '🔬 ' + Object.entries(t.data || {}).map(([k, v]) => SE.fieldById[k].icon + v).join(''),
        gains: gains || '—',
        unlocks: parts.length ? parts.join(', ') : '—',
      });
    }
    docRows.push({ fork: '', road: '', cost: '', gains: '', unlocks: '' });
  }
  docRows.pop();
  table(docRows, [
    { key: 'fork', label: 'Fork' }, { key: 'road', label: 'Road' },
    { key: 'cost', label: 'Cost' }, { key: 'gains', label: 'fx (✓ = beats every non-fork tech in the game)' },
    { key: 'unlocks', label: 'Unlocks' },
  ]);
  console.log('Every ✓ is a number no amount of ordinary research reaches. Every road with an unlock is a');
  console.log('PART the other road never gets to build. That is what makes a fork a build and not a tax.');

  header('SIDE TECHS NEVER STOP PAYING — the MULT/SUM keys, stacked along one road');
  const stackRows = [];
  for (const key of ['shipSpeed', 'hullIntegrity', 'colonyBuild', 'dataSurvey', 'dataVoyage', 'dataSettle', 'comfort']) {
    const holders = SE.TECHS.filter(t => t.fx && t.fx[key] !== undefined);
    const onRoad = holders.filter(t => !t.hidden && (!t.doctrine || SE.DOCTRINE_DEFAULT[t.doctrine] === t.id));
    const isSum = key === 'comfort';
    stackRows.push({
      key, klass: isSum ? 'SUM' : 'MULT',
      n: `${onRoad.length} of ${holders.length}`,
      stack: isSum ? '+' + fmt(full[key], 0) : '×' + fmt(full[key], 3),
      cap: key === 'shipSpeed' ? '×' + SE.BALANCE.ship.techSpeedMax
        : isSum ? '+' + SE.BALANCE.ship.techComfortMax : '—',
      tiers: onRoad.map(t => 'T' + t.tier).join(' '),
    });
  }
  table(stackRows, [
    { key: 'key', label: 'fx key' }, { key: 'klass', label: 'Class' },
    { key: 'n', label: 'Techs on one road' }, { key: 'stack', label: 'Full stack' },
    { key: 'cap', label: 'Capped at' }, { key: 'tiers', label: 'Tiers granting it' },
  ]);
  console.log('A tier-1 side tech is still in this product at tier 5. That is the whole reason the side');
  console.log('techs are not on the MAX list the spine uses — MAX is what makes an early pick worthless.');

  // ---- 4. what only the galaxy can teach ----
  header('DISCOVERIES — the only door to the found techs');
  const B = SE.BALANCE.discoveries;
  const discRows = SE.DISCOVERIES.map(d => ({
    trig: d.trigger, name: `${d.icon} ${d.name}`, w: d.w,
    once: d.once ? 'once' : `every ${B.repeatCooldownYrs}y`,
    need: d.need || '—',
    pays: [Object.entries(d.data || {}).map(([k, v]) => SE.fieldById[k].icon + v).join(' '),
      d.research ? '🔬' + d.research : ''].filter(Boolean).join(' '),
    unlock: d.unlock ? SE.techById[d.unlock].name : '—',
  }));
  table(discRows, [
    { key: 'trig', label: 'Trigger' }, { key: 'name', label: 'Finding' },
    { key: 'w', label: 'Weight' }, { key: 'once', label: 'Repeats' },
    { key: 'need', label: 'Needs' }, { key: 'pays', label: 'Pays' },
    { key: 'unlock', label: 'Puts on the tree' },
  ]);
  console.log(`Chances: ${SE.fmtPct(B.chanceSurvey)} per survey · ${SE.fmtPct(B.chanceLandfall)} per landfall · `
    + `${SE.fmtPct(B.chanceCrossing)} per crossing over ${B.crossingMinLy} ly · `
    + `ambient ${B.ambientPerYr}/yr × sources (cap ${B.ambientSourceCap}).`);

  header('THE FOUND TECHS — what they beat, and what nothing else reaches');
  const foundRows = SE.TECHS.filter(t => t.hidden).map(t => {
    const keys = Object.keys(t.fx || {});
    return {
      name: `${t.name} (${t.branch} T${t.tier})`,
      cost: SE.fmtNum(t.cost) + '🔬 ' + Object.entries(t.data || {}).map(([k, v]) => SE.fieldById[k].icon + v).join(''),
      fx: keys.map(k => {
        if (SE.TECH_FX_CLASS.sum.includes(k) || SE.TECH_FX_CLASS.mult.includes(k)) return `${k} ${t.fx[k]} (stacks)`;
        const beaten = (k === 'consumption') ? t.fx[k] < openRoad[k] : t.fx[k] > openRoad[k];
        return `${k} ${t.fx[k]}${beaten ? ' ✓' : ''}`;
      }).join(', '),
      from: SE.DISCOVERIES.filter(d => d.unlock === t.id).map(d => d.icon + ' ' + d.name).join(', ') || '—',
    };
  });
  table(foundRows, [
    { key: 'name', label: 'Found tech' }, { key: 'cost', label: 'Cost' },
    { key: 'fx', label: 'fx (✓ = beats every non-fork tech)' }, { key: 'from', label: 'Turned up by' },
  ]);

  // ---- the long run: does an active programme actually out-research a passive one? ----
  header('TWO DIRECTORS, 250 YEARS — the same research income, different lives');
  function livedRun(label, active) {
    const st = SE.newGame(SEED);
    // BOTH Directors get a fully developed Sol, so both have the same
    // (large) research income and the theory side of the tree is never the
    // binding constraint. The ONLY difference is whether anybody went
    // anywhere — which is exactly what this table is about.
    for (const s of SE.SOL_SITES) st.sol.sites[s.id] = SE.siteMaxLevel(s.id);
    if (active) {
      let n = 0;
      for (const s of st.stars) { if (SE.starKnown(s) && s.id !== 0 && n < 5) { s.surveyed = true; n++; } }
      SE.updateStarKnowledge(st, true);
      st.stars.push({ id: st.stars.length, name: 'T', cls: 'G', x: 120, y: 0,
        distLy: 9, hab: 0.55, res: 1, haz: 1, world: 'rocky', surveyed: true });
      SE.foundColony(st, null, st.stars[st.stars.length - 1], 2000);
      // Two probes permanently under way — enough shape for tickShips and
      // tickComms to treat them as real, without any events firing.
      for (let i = 0; i < 2; i++) {
        st.ships.push({ id: 'v' + i, name: 'Probe ' + i, cls: 'probe', label: 'Survey Probe',
          speedC: 0.05, destId: 1, fromX: 0, fromY: 0, colonists: 0, supplies: 0,
          hull: 15, hullMax: 15, eventGuard: 0, consumptionMult: 1,
          departYear: st.year, arriveYear: st.year + 5000 });
      }
    }
    const marks = {};
    runYears(st, 250, 0.5, (t) => {
      // a plain generic Director: always commission the cheapest thing it CAN
      if (!st.research.active.length) {
        const next = SE.TECHS.filter(x => SE.canResearch(st, x)).sort((a, b) => a.cost - b.cost)[0];
        if (next) SE.startResearch(st, next.id);
      }
      const r = Math.round(t);
      if ([50, 100, 150, 200, 250].includes(r) && Math.abs(t - r) < 0.3) {
        const f = SE.fieldPools(st);
        marks[r] = {
          done: st.researched.length,
          blocked: SE.TECHS.filter(x => SE.techBlockedByData(st, x)).length,
          pools: `${Math.round(f.survey)}/${Math.round(f.voyage)}/${Math.round(f.settle)}`,
        };
      }
    });
    return { label, marks, found: SE.discoveriesFound(st), hidden: (st.techFound || []).length };
  }
  const passive = livedRun('never left Sol', false);
  const activeR = livedRun('5 surveys, 1 colony, 2 ships', true);
  const runRows = [];
  for (const yr of [50, 100, 150, 200, 250]) {
    runRows.push({
      yr: 'yr ' + yr,
      pDone: passive.marks[yr] ? passive.marks[yr].done : '—',
      pBlock: passive.marks[yr] ? passive.marks[yr].blocked : '—',
      pPool: passive.marks[yr] ? passive.marks[yr].pools : '—',
      aDone: activeR.marks[yr] ? activeR.marks[yr].done : '—',
      aBlock: activeR.marks[yr] ? activeR.marks[yr].blocked : '—',
      aPool: activeR.marks[yr] ? activeR.marks[yr].pools : '—',
    });
  }
  table(runRows, [
    { key: 'yr', label: '' },
    { key: 'pDone', label: 'Sol: done' }, { key: 'pBlock', label: 'Sol: BLOCKED' }, { key: 'pPool', label: 'Sol: 🧭/🧪/🌱' },
    { key: 'aDone', label: 'Out: done' }, { key: 'aBlock', label: 'Out: BLOCKED' }, { key: 'aPool', label: 'Out: 🧭/🧪/🌱' },
  ]);
  console.log(`Discoveries: ${passive.found} at home vs ${activeR.found} out there · found techs ${passive.hidden} vs ${activeR.hidden}.`);
  console.log('"BLOCKED" is techs whose PREREQUISITES ARE MET and which still cannot be commissioned,');
  console.log('because the evidence does not exist. That column is the whole phase: research points buy');
  console.log('theory, and there has never been a way to buy having been somewhere.');
}

// ---------- REPORT: what a tech CARD actually says ----------
// The Archive was the only construction system in the game rendering its
// effects from an English sentence a human typed by hand, which is why its
// cards could not be read. This report is the guard against that coming
// back: it prints, for every tech, exactly the lines the player is shown —
// rendered from `fx` (SE.techEffects) and from unlock data
// (SE.techUnlockDetails) and from NOWHERE else — and fails loudly on a tech
// whose entire payload is invisible.
//
// It takes NO RNG draw and runs no simulation: it is a catalogue of static
// data, so it can sit anywhere in the file without shifting the shared
// stream. It is last by convention (CLAUDE.md golden rule 2).
function reportArchive() {
  header('WHAT THE CARD SAYS — every tech, as the player is shown it');

  const rows = [];
  const silent = [], missing = [], numeric = [];
  for (const t of SE.TECHS) {
    const fxLines = SE.techEffects(t);
    const unlocks = SE.techUnlockDetails(t.id);
    for (const e of fxLines) if (e.icon === '❓') missing.push(`${t.id}: ${e.text}`);
    // THE INVARIANT (CLAUDE.md): a tech desc carries flavour, never a number.
    // If a value is not rendered from fx or from an unlock's own data, it is
    // not real — and a hand-typed one WILL drift out of sync with the data.
    if (/[0-9]|×|%/.test(t.desc)) numeric.push(`${t.id}: ${t.desc}`);
    if (!fxLines.length && !unlocks.length) silent.push(t.id);
    rows.push({
      tech: `${t.spine ? '▌' : t.hidden ? '✨' : t.doctrine ? '⚖' : '·'} ${t.name}`,
      br: `${t.branch.slice(0, 4)}${t.tier}`,
      gives: fxLines.length ? fxLines.map(e => `${e.icon} ${e.text}`).join(' · ') : '—',
      opens: unlocks.length ? `${unlocks.length}` : '—',
    });
  }
  table(rows, [
    { key: 'tech', label: '▌spine ·side ⚖fork ✨found' },
    { key: 'br', label: 'Br/T' },
    { key: 'gives', label: 'GIVES YOU (rendered from fx — never from the prose)' },
    { key: 'opens', label: '🔓' },
  ]);

  header('WHAT IT OPENS — the payload a card used to render as a bare NAME');
  const uRows = [];
  for (const t of SE.TECHS) {
    const unlocks = SE.techUnlockDetails(t.id);
    unlocks.forEach((u, i) => uRows.push({
      tech: i === 0 ? t.name : '',
      what: `${u.icon} ${u.name}`,
      slot: u.slot,
      meta: u.meta,
      effect: u.effect || '—',
    }));
  }
  table(uRows, [
    { key: 'tech', label: 'Tech' }, { key: 'what', label: 'Unlocks' },
    { key: 'slot', label: 'Slot' }, { key: 'meta', label: 'Fit / cost' },
    { key: 'effect', label: 'What it does' },
  ]);
  console.log('Every one of these lines is generated from the PART\'s own data (SE.modFxLabel, ship.js)');
  console.log('or the STAGE\'s own fx. Nothing here was typed by hand, so nothing here can drift.');
  const sites = uRows.filter(r => /stage \d/.test(r.meta)).length;
  console.log(`\n${sites} of these are Sol site / Deep Space Works stages — payload the card used to hide entirely.`);

  header('THE GUARD — a tech whose payload the player cannot see is a BUG');
  const checks = [
    { name: 'fx keys with no label in SE.techFxLabel', list: missing },
    { name: 'descriptions carrying a hand-typed number', list: numeric },
    { name: 'techs with NO fx and NO unlock (nothing to show at all)', list: silent },
  ];
  for (const c of checks) {
    console.log(`${c.list.length === 0 ? '✓' : '✗'} ${c.name}: ${c.list.length}`);
    for (const s of c.list) console.log(`    ${s}`);
  }
  const oneLiner = SE.TECHS.filter(t =>
    SE.techEffects(t).length + SE.techUnlockDetails(t.id).length === 1).length;
  console.log(`\nOne tech, one promise: ${oneLiner} of ${SE.TECHS.length} techs carry exactly one payload line.`);
  console.log('Doctrines are deliberately exempt — a fork must be a BUILD, not a number, so the six');
  console.log('forked techs carry a package. Everything else should be readable in one breath.');
}


// ============================================================
// PARALLEL PROGRAMMES & THE ROAD  (Phase 8 backlog)
// ============================================================
// Two additions to the Archive that share one piece of state:
//
//   FRONTS  research used to be one programme at a time. It still is until
//           the capacity is BUILT — `programmes` is a SUM fx neutral at 0,
//           so slotsBase 1 is what every table above was measured at. Extra
//           fronts are TAXED: each costs `parallelTax` of the TOTAL output
//           and the remainder is split evenly, so two roads at once always
//           land later than two roads in a row. Breadth buys you not having
//           to guess the order — never speed.
//
//   THE ROAD  a queue. SE.techRoadTo returns the prerequisite chain; the
//           queue feeds free fronts as they open. It will NOT commit a
//           doctrine: a fork is the one research decision the game asks for
//           out loud, so the road parks there and waits to be asked.
//
// Everything here is RNG-free (SE.tickResearch, SE.startResearch and the
// queue take no draw), and it is appended LAST regardless.
function reportProgrammes() {
  const B = SE.BALANCE.research;

  header('THE TAX — what a second front actually costs');
  console.log('Total output at n fronts = 1 − parallelTax × (n−1), split evenly. n=1 is ×1.00 EXACTLY,');
  console.log('which is the whole reason every pacing table above is byte-identical to pre-Phase-8.');
  const taxRows = [];
  for (let n = 1; n <= B.slotsMax; n++) {
    const eff = SE.researchParallelEff(n);
    taxRows.push({
      n: n + (n === 1 ? ' front' : ' fronts'),
      eff: '×' + fmt(eff, 2),
      each: fmt(100 * eff / n, 1) + '%',
      lost: fmt(100 * (1 - eff), 1) + '%',
    });
  }
  table(taxRows, [
    { key: 'n', label: 'Under way' }, { key: 'eff', label: 'Total output' },
    { key: 'each', label: 'Each front gets' }, { key: 'lost', label: 'Burned on overhead' },
  ]);

  header('SERIAL vs PARALLEL — the same two programmes, the same income');
  console.log('200 research/yr, two ~5,000-point programmes. Serial lands the first in half the time;');
  console.log('parallel lands BOTH later than serial lands both. That is the trade, stated plainly.');
  const twoRun = (fronts) => {
    const st = SE.newGame(SEED);
    const ids = ['struct4', 'prop4'];
    // Drive tickResearch directly: no SE.tick, so no RNG draw and no economy.
    st.research.active = fronts === 1 ? [ids[0]] : ids.slice();
    const done = {};
    for (let y = 1; y <= 400; y++) {
      SE.tickResearch(st, 200);
      for (const id of ids) if (!done[id] && st.researched.includes(id)) done[id] = y;
      if (fronts === 1 && done[ids[0]] && !done[ids[1]] && !st.research.active.length) {
        st.research.active = [ids[1]];
      }
      if (done[ids[0]] && done[ids[1]]) break;
    }
    return { first: done[ids[0]], both: Math.max(done[ids[0]] || 0, done[ids[1]] || 0) };
  };
  const ser = twoRun(1), par = twoRun(2);
  table([
    { how: 'Serial — one front, then the other', first: ser.first + ' yrs', both: ser.both + ' yrs' },
    { how: 'Parallel — both fronts at once', first: par.first + ' yrs', both: par.both + ' yrs' },
  ], [
    { key: 'how', label: 'How it was run' },
    { key: 'first', label: 'First programme lands' },
    { key: 'both', label: 'Both landed' },
  ]);
  console.log('Nanofactory Yards costs ' + SE.fmtNum(SE.techById.struct4.cost) + '🔬 and Beamed-Core Engines '
    + SE.fmtNum(SE.techById.prop4.cost) + '🔬. Parallel is ' + (par.both - ser.both) + ' years later on BOTH, and '
    + (par.first - ser.first) + ' years later on the first.');

  header('WHERE THE FRONTS COME FROM — capacity is a thing you BUILT');
  const slotRows = [{ src: '— a fresh game', fronts: B.slotsBase, how: 'BALANCE.research.slotsBase' }];
  for (const t of SE.TECHS) {
    if (!t.fx || !t.fx.programmes) continue;
    slotRows.push({ src: '🔬 ' + t.name + ' (' + t.branch + ' T' + t.tier + ')',
      fronts: '+' + t.fx.programmes, how: 'tech fx, SUM' });
  }
  for (const stn of SE.STATIONS) {
    const stages = (SE.BALANCE.works.types[stn.id] || {}).stages || [];
    stages.forEach((sg, i) => {
      if (!sg.fx || !sg.fx.programmes) return;
      slotRows.push({ src: stn.icon + ' ' + stn.name + ' — ' + stn.stages[i],
        fronts: '+' + sg.fx.programmes, how: 'station fx, SUM per station built' });
    });
  }
  table(slotRows, [
    { key: 'src', label: 'Source' }, { key: 'fronts', label: 'Fronts' }, { key: 'how', label: 'Aggregation' },
  ]);
  console.log('Capped at ' + B.slotsMax + ' — every star could carry a Research Station, so the sum needs a ceiling.');
  const allTech = SE.computeEffects(SE.techPath(5));
  console.log('One road through all tech reaches +' + allTech.programmes + ' from research alone.');

  header('THE ROAD — SE.techRoadTo, and where it refuses to go');
  const road = SE.newGame(SEED);
  const targets = ['struct5', 'com5', 'obs5', 'sig5', 'com_eye', 'prop5', 'hab5'];
  const roadRows = targets.map(id => {
    const chain = SE.techRoadTo(road, id);
    const forks = chain.filter(x => SE.techById[x].doctrine);
    return {
      target: SE.techById[id].name,
      n: chain.length,
      cost: SE.fmtNum(chain.reduce((a, x) => a + SE.techById[x].cost, 0)) + '🔬',
      data: SE.FIELDS.map(f => {
        const tot = chain.reduce((a, x) => a + ((SE.techById[x].data || {})[f.id] || 0), 0);
        return tot ? f.icon + SE.fmtNum(tot) : '';
      }).filter(Boolean).join(' ') || '—',
      forks: forks.length ? forks.map(x => SE.techById[x].name).join(', ') : '—',
    };
  });
  table(roadRows, [
    { key: 'target', label: 'Queue the road to…' }, { key: 'n', label: 'Steps' },
    { key: 'cost', label: 'Theory' }, { key: 'data', label: 'Evidence' },
    { key: 'forks', label: 'Forks crossed (the road STOPS here)' },
  ]);

  header('THE ROAD, WALKED — 300 research/yr, no player input after the button');
  const walk = SE.newGame(SEED);
  walk.field = { survey: 9999, voyage: 9999, settle: 9999 };  // evidence is not what is under test
  const chain = SE.techRoadTo(walk, 'com_eye');              // crosses The Great Antenna
  SE.queueResearch(walk, chain);
  const log = [];
  let stalledAt = null;
  for (let y = 1; y <= 300; y++) {
    const before = walk.researched.length;
    SE.tickResearch(walk, 300);
    for (const id of walk.researched.slice(before)) log.push({ yr: y, what: SE.techById[id].name });
    if (walk.research.queueStalled && !stalledAt) stalledAt = y;
    if (!walk.research.queue.length && !walk.research.active.length) break;
  }
  table(log.map(l => ({ yr: 'yr ' + l.yr, what: l.what })), [
    { key: 'yr', label: 'Landed' }, { key: 'what', label: 'Programme' },
  ]);
  const stall = walk.research.queueStalled;
  console.log('Queued ' + chain.length + ' programmes with one click; ' + walk.researched.length + ' landed unattended.');
  console.log(stall
    ? 'The road then STOPPED at ' + SE.techById[stall].name + ' (year ' + stalledAt + ') — a doctrine, and an\n'
      + 'autopilot never answers a fork. It waits there, in plain sight, until the Director says so.'
    : '✗ THE ROAD COMMITTED A DOCTRINE UNASKED — that is a bug.');

  header('THE GUARD — one front must be arithmetically the old game');
  const neutral = SE.computeEffects([]);
  const solo = SE.newGame(SEED);
  const guards = [
    { name: '`programmes` is neutral at 0 with nothing researched', ok: neutral.programmes === 0 },
    { name: 'a fresh game has exactly one front', ok: SE.researchSlots(solo) === 1 },
    { name: 'the one-front tax is exactly ×1', ok: SE.researchParallelEff(1) === 1 },
    { name: 'a fresh game has an empty road', ok: (solo.research.queue || []).length === 0 },
    { name: 'no tech grants a front before tier 3', ok: !SE.TECHS.some(t => t.fx && t.fx.programmes && t.tier < 3) },
    { name: 'the road never contains an already-researched programme',
      ok: SE.techRoadTo(solo, 'com5').every(id => !solo.researched.includes(id)) },
  ];
  for (const g of guards) console.log((g.ok ? '✓ ' : '✗ ') + g.name);
}

// ---------- main ----------
const which = argv.find(a => !a.startsWith('--') && !/^\d+$/.test(a)) || 'all';
console.log(`SpaceExpander headless harness — seed ${SEED}`);
if (which === 'all' || which === 'earth') reportEarth();
if (which === 'all' || which === 'ships') reportShips();
if (which === 'all' || which === 'colony') reportColony();
if (which === 'all' || which === 'voyage') reportVoyage();
if (which === 'all' || which === 'speed') reportSpeed();
if (which === 'all' || which === 'decisions') reportDecisions();
if (which === 'all' || which === 'directives') reportDirectives();
if (which === 'all' || which === 'focus') reportFocus();
if (which === 'all' || which === 'projects') reportProjects();
if (which === 'all' || which === 'demography') reportDemography();
if (which === 'all' || which === 'survey') reportSurvey();
if (which === 'all' || which === 'autodirectives') reportAutoDirectives();
if (which === 'all' || which === 'sol') reportSol();
if (which === 'all' || which === 'stations') reportStations();
if (which === 'all' || which === 'comms') reportComms();
if (which === 'all' || which === 'tech') reportTech();
if (which === 'all' || which === 'archive') reportArchive();
if (which === 'all' || which === 'programmes') reportProgrammes();
console.log('');
