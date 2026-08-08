/* SpaceExpander — ship.js
   Component-based ship design, construction, journeys, arrival handling.

   A DESIGN is { hullId, driveId, modules: {moduleId: count} } plus mission
   fields (name, destId, colonists, supplyLoad, routeId) and an optional
   `layout` — [{id, x, y, rot}] placements of every module instance in the
   hull's FRAME GRID (hull.grid). SE.designStats derives every stat from
   the chosen parts and verifies the modules physically FIT the frame
   (player layout if valid, else SE.packDesign auto-fits — deterministic
   backtracking, no RNG draws). The ship's ROLE is emergent: habitats
   aboard → colony ship, survey core → probe, otherwise freighter.
   Hull size is gated by Earth's shipyard level (hull.yardReq). */
'use strict';
(function (SE) {

  const C = SE.CONST;
  const BS = () => SE.BALANCE.ship;
  const BY = () => SE.BALANCE.shipyard;

  // ---- frame grids & module shapes ----
  // Hull grids and module shapes are 'X' masks in data.js. Parsed forms are
  // cached on the static part objects (never serialized into game state).
  SE.hullGrid = function (hull) {
    if (hull._grid) return hull._grid;
    const rows = hull.grid;
    const h = rows.length, w = rows[0].length;
    const mask = new Array(w * h).fill(false);
    let count = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (rows[y][x] === 'X') { mask[y * w + x] = true; count++; }
    }
    return (hull._grid = { w, h, mask, count });
  };

  const normCells = (cells) => {
    let minX = Infinity, minY = Infinity;
    for (const [x, y] of cells) { if (x < minX) minX = x; if (y < minY) minY = y; }
    return cells.map(([x, y]) => [x - minX, y - minY])
      .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  };

  // Footprint cells for a module at rotation 0-3 (normalized to origin).
  SE.moduleCells = function (m, rot) {
    if (!m._cells) {
      m._cells = [];
      let cur = [];
      m.shape.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] === 'X') cur.push([x, y]);
      });
      cur = normCells(cur);
      for (let r = 0; r < 4; r++) {
        m._cells.push(cur);
        cur = normCells(cur.map(([x, y]) => [-y, x]));
      }
    }
    return m._cells[(rot || 0) & 3];
  };
  SE.moduleArea = function (m) { return SE.moduleCells(m, 0).length; };
  SE.moduleSize = function (m) { // bounding box at rot 0, for UI labels
    const cells = SE.moduleCells(m, 0);
    let w = 0, h = 0;
    for (const [x, y] of cells) { if (x + 1 > w) w = x + 1; if (y + 1 > h) h = y + 1; }
    return { w, h };
  };
  // What a module DOES, in one line, rendered from its fx and nowhere else.
  // The designer palette and the Research Archive both read this, so a part's
  // description can never disagree with itself in two panels. Adding an fx key
  // to a module means adding a line here (CLAUDE.md, "New ship part").
  SE.modFxLabel = function (m) {
    const f = m.fx || {}, out = [];
    if (f.capacity) out.push(`👥 ${SE.fmtNum(f.capacity)} @ 🛋️${f.comfort}`);
    else if (f.comfort) out.push(`🛋️ +${f.comfort}`);
    if (f.cargo) out.push(`📦 ${SE.fmtNum(f.cargo)}`);
    if (f.hullHp) out.push(`🛡️ +${f.hullHp} hull`);
    if (f.shipConsumption) out.push(`♻️ −${Math.round((1 - f.shipConsumption) * 100)}% use`);
    if (f.eventGuard) out.push(`⚠️ −${Math.round(f.eventGuard * 100)}% mishaps`);
    if (f.speedBoost) out.push(`⚡ +${Math.round(f.speedBoost * 100)}% speed`);
    if (f.repair) out.push(`🔧 ${f.repair} hull/yr`);
    if (f.researchPerYr) out.push(`🔬 +${f.researchPerYr}/yr`);
    if (f.survey) out.push('🛰️ surveys on arrival');
    return out.join(' · ');
  };

  // Rotations that produce distinct footprints (squares list only rot 0).
  SE.moduleRots = function (m) {
    if (m._rots) return m._rots;
    const seen = new Set(), rots = [];
    for (let r = 0; r < 4; r++) {
      const key = SE.moduleCells(m, r).map(c => c.join(',')).join(';');
      if (!seen.has(key)) { seen.add(key); rots.push(r); }
    }
    return (m._rots = rots);
  };

  // Does a player-authored layout legally realize design.modules?
  SE.layoutValid = function (design) {
    const hull = SE.hullById[design.hullId];
    if (!hull || !Array.isArray(design.layout)) return false;
    const G = SE.hullGrid(hull);
    const occ = new Array(G.w * G.h).fill(false);
    const counts = {};
    for (const p of design.layout) {
      const m = SE.moduleById[p.id];
      if (!m) return false;
      for (const [cx, cy] of SE.moduleCells(m, p.rot)) {
        const px = p.x + cx, py = p.y + cy;
        if (px < 0 || px >= G.w || py < 0 || py >= G.h) return false;
        const i = py * G.w + px;
        if (!G.mask[i] || occ[i]) return false;
        occ[i] = true;
      }
      counts[p.id] = (counts[p.id] || 0) + 1;
    }
    const mods = design.modules || {};
    for (const id in mods) if ((mods[id] || 0) !== (counts[id] || 0)) return false;
    for (const id in counts) if (!(mods[id] > 0)) return false;
    return true;
  };

  // Deterministic backtracking packer: fit every module instance into the
  // hull frame (rotations allowed). Returns a layout array or null. The
  // search is cell-driven (exact cover with a hole budget): recurse on the
  // first uncovered frame cell and either cover it with some remaining
  // module or spend one of the `holes` (frame cells that will stay empty).
  // Infeasible loadouts die fast because an early cell runs out of options.
  // Order is fixed everywhere, so the same design always packs the same
  // way — and it draws NO RNG, so headless streams stay identical.
  SE.packDesign = function (design) {
    const hull = SE.hullById[design.hullId];
    if (!hull) return null;
    const G = SE.hullGrid(hull);
    // distinct module types with remaining counts, big-first for tight packs
    const types = [];
    for (const id in (design.modules || {})) {
      const m = SE.moduleById[id];
      if (!m) return null;
      if (design.modules[id] > 0) types.push({ m, left: design.modules[id] });
    }
    if (!types.length) return [];
    types.sort((a, b) => SE.moduleArea(b.m) - SE.moduleArea(a.m)
      || (a.m.id < b.m.id ? -1 : a.m.id > b.m.id ? 1 : 0));
    const need = types.reduce((s, t) => s + SE.moduleArea(t.m) * t.left, 0);
    let holes = G.count - need;
    if (holes < 0) return null;

    const occ = new Array(G.w * G.h).fill(false); // true = filled or dead hole
    const layout = [];
    let nodes = 0, itemsLeft = types.reduce((s, t) => s + t.left, 0);
    const budget = SE.BALANCE.ship.packNodeBudget;

    const solve = (from) => {
      // next frame cell not yet covered
      let pos = from;
      while (pos < G.w * G.h && (!G.mask[pos] || occ[pos])) pos++;
      if (pos >= G.w * G.h) return itemsLeft === 0;
      if (itemsLeft === 0) return true; // everything placed; rest are holes
      if (++nodes > budget) return false;
      const px = pos % G.w, py = (pos / G.w) | 0;

      for (const t of types) {
        if (!t.left) continue;
        for (const r of SE.moduleRots(t.m)) {
          const cells = SE.moduleCells(t.m, r);
          // try every way this shape can cover the target cell
          for (const [ox, oy] of cells) {
            const ax = px - ox, ay = py - oy;
            if (ax < 0 || ay < 0) continue;
            let ok = true;
            for (const [cx, cy] of cells) {
              const qx = ax + cx, qy = ay + cy;
              if (qx >= G.w || qy >= G.h) { ok = false; break; }
              const i = qy * G.w + qx;
              if (!G.mask[i] || occ[i]) { ok = false; break; }
            }
            if (!ok) continue;
            for (const [cx, cy] of cells) occ[(ay + cy) * G.w + (ax + cx)] = true;
            layout.push({ id: t.m.id, x: ax, y: ay, rot: r });
            t.left--; itemsLeft--;
            if (solve(pos + 1)) return true;
            t.left++; itemsLeft++;
            layout.pop();
            for (const [cx, cy] of cells) occ[(ay + cy) * G.w + (ax + cx)] = false;
            if (nodes > budget) return false;
          }
        }
      }
      // or leave this cell permanently empty
      if (holes > 0) {
        holes--; occ[pos] = true;
        if (solve(pos + 1)) return true;
        holes++; occ[pos] = false;
      }
      return false;
    };
    return solve(0) ? layout : null;
  };

  // Append ONE more instance of a module to an existing valid layout
  // without moving anything (first fit, row-major, rotations in order).
  // Returns the placement (already pushed onto design.layout) or null.
  SE.layoutPlaceOne = function (design, moduleId) {
    const hull = SE.hullById[design.hullId];
    const m = SE.moduleById[moduleId];
    if (!hull || !m || !Array.isArray(design.layout)) return null;
    const G = SE.hullGrid(hull);
    const occ = new Array(G.w * G.h).fill(false);
    for (const p of design.layout) {
      const pm = SE.moduleById[p.id];
      for (const [cx, cy] of SE.moduleCells(pm, p.rot)) occ[(p.y + cy) * G.w + (p.x + cx)] = true;
    }
    for (let pos = 0; pos < G.w * G.h; pos++) {
      const x = pos % G.w, y = (pos / G.w) | 0;
      for (const r of SE.moduleRots(m)) {
        let ok = true;
        for (const [cx, cy] of SE.moduleCells(m, r)) {
          const qx = x + cx, qy = y + cy;
          if (qx >= G.w || qy >= G.h || !G.mask[qy * G.w + qx] || occ[qy * G.w + qx]) { ok = false; break; }
        }
        if (ok) {
          const p = { id: m.id, x, y, rot: r };
          design.layout.push(p);
          return p;
        }
      }
    }
    return null;
  };

  // ---- derived stats from a parts list ----
  SE.designStats = function (state, design) {
    const fx = state.effects;
    const hull = SE.hullById[design.hullId];
    const drive = SE.driveById[design.driveId];
    const problems = [];
    if (!hull) problems.push('No hull selected.');
    if (!drive) problems.push('No drive selected.');
    if (hull && !SE.partResearched(state, hull)) problems.push(`${hull.name} hull requires research.`);
    if (hull && hull.yardReq > state.shipyard) problems.push(`${hull.name} hull needs shipyard level ${hull.yardReq} (yours: ${state.shipyard}).`);
    if (drive && !SE.partResearched(state, drive)) problems.push(`${drive.name} requires research.`);

    let cellsUsed = 0, costMat = 0, buildYrs = 0;
    let capacity = 0, comfortWeighted = 0, comfortBonus = 0, cargoMax = 0;
    let hullHp = 0, consumptionMult = 1, eventGuard = 0, survey = false;
    let speedBoost = 0, repairPerYr = 0, researchPerYr = 0;

    for (const id in (design.modules || {})) {
      const count = design.modules[id];
      if (!count) continue;
      const m = SE.moduleById[id];
      if (!m) { problems.push(`Unknown module "${id}".`); continue; }
      if (!SE.partResearched(state, m)) problems.push(`${m.name} requires research.`);
      cellsUsed += SE.moduleArea(m) * count;
      costMat += m.costMat * count;
      buildYrs += m.buildYrs * count;
      const f = m.fx;
      if (f.capacity) { capacity += f.capacity * count; comfortWeighted += f.capacity * (f.comfort || 0) * count; }
      else if (f.comfort) comfortBonus += f.comfort * count;
      if (f.cargo) cargoMax += f.cargo * count;
      if (f.hullHp) hullHp += f.hullHp * count;
      if (f.shipConsumption) consumptionMult *= Math.pow(f.shipConsumption, count);
      if (f.eventGuard) eventGuard += f.eventGuard * count;
      if (f.speedBoost) speedBoost += f.speedBoost * count;
      if (f.repair) repairPerYr += f.repair * count;
      if (f.researchPerYr) researchPerYr += f.researchPerYr * count;
      if (f.survey) survey = true;
    }
    if (cellsUsed === 0) problems.push('Ship has no modules.');

    // physical fit: honor a valid hand-made layout, else auto-pack. The
    // solved layout is cached on the design so the packer only reruns when
    // the parts list actually changes.
    let layout = null;
    if (hull && cellsUsed > 0) {
      const G = SE.hullGrid(hull);
      if (design.layout && SE.layoutValid(design)) layout = design.layout;
      else {
        layout = SE.packDesign(design);
        if (layout) design.layout = layout;
        else delete design.layout;
      }
      if (!layout) {
        problems.push(cellsUsed > G.count
          ? `Modules need ${cellsUsed} cells but the ${hull.name} frame has ${G.count}.`
          : `These modules can't be arranged to fit the ${hull.name} frame — rearrange or remove parts.`);
      }
    }

    const cls = capacity > 0 ? 'colony' : survey ? 'probe' : 'freighter';
    const label = cls === 'colony' ? (capacity >= 1000 ? 'Generation Ship' : 'Pioneer Ship')
      : cls === 'probe' ? 'Survey Probe' : 'Freighter';
    // Tech-side ship fx (js/tech.js). These STACK across side techs and are
    // capped at BALANCE.ship.techSpeedMax / techComfortMax, so a fully
    // committed Propulsion or Habitation game shifts the crossing without
    // rewriting it. Neutral (×1 / +0) with nothing researched.
    const techSpeed = SE.techShipSpeedMult(state);
    const techComfort = capacity > 0 ? SE.techComfortBonus(state) : 0;
    const comfort = capacity > 0 ? comfortWeighted / capacity + comfortBonus + techComfort : 0;
    const boost = Math.min(speedBoost, BS().speedBoostMax);

    costMat += (hull ? hull.costMat : 0) + (drive ? drive.costMat : 0);
    buildYrs += (hull ? hull.buildYrs : 0) + (drive ? drive.buildYrs : 0);

    return {
      ok: problems.length === 0, problems,
      cls, label,
      hullId: design.hullId, driveId: design.driveId,
      modules: Object.assign({}, design.modules),
      layout: layout ? layout.map(p => Object.assign({}, p)) : null,
      cells: hull ? SE.hullGrid(hull).count : 0, cellsUsed,
      speedC: hull && drive ? drive.speedC * hull.speedMult * (1 + boost) * techSpeed : 0,
      speedBoost: boost, techSpeed, techComfort,
      capacity, comfort, cargoMax,
      hull: ((hull ? hull.hullHp : 0) + hullHp) * (state.effects.hullIntegrity || 1),
      consumptionMult, eventGuard: SE.clamp(eventGuard, 0, 0.5), survey,
      repairPerYr, researchPerYr,
      costMat,
      // Sol's orbital works (site fx `yard`, js/sol.js) and the frontier
      // shipyards out among the stars (station fx `yard`, js/works.js) both
      // cut slipway time the same way Structures tech does — ×1 until built.
      buildYears: Math.max(BS().minBuildYears,
        buildYrs / (state.effects.buildSpeed * SE.solFx(state).yard * SE.worksYardMult(state))),
    };
  };

  // Parts currently buildable (researched; hulls also yard-gated).
  SE.availableHulls = function (state) {
    return SE.HULLS.filter(h => SE.partResearched(state, h) && h.yardReq <= state.shipyard);
  };
  SE.availableDrives = function (state) {
    return SE.DRIVES.filter(d => SE.partResearched(state, d));
  };
  SE.availableModules = function (state) {
    return SE.MODULES.filter(m => SE.partResearched(state, m));
  };
  SE.bestDriveSpeed = function (state) {
    const ds = SE.availableDrives(state);
    return ds.length ? Math.max(...ds.map(d => d.speedC)) : 0;
  };

  // A sensible auto-fitted design for a role — the designer's starting point
  // and what colonies/harness use when no human is choosing parts. Fully
  // grid-aware: a module is added only if the packer can still fit the
  // whole loadout, and hab/cargo fills cascade down to smaller parts once
  // the big ones stop fitting (so leftover frame corners still get used).
  SE.presetDesign = function (state, role) {
    const hulls = SE.availableHulls(state);
    const drives = SE.availableDrives(state);
    const mods = SE.availableModules(state);
    if (!hulls.length || !drives.length) return null;
    const drive = drives.reduce((a, b) => (b.speedC > a.speedC ? b : a));

    const design = { hullId: null, driveId: drive.id, modules: {}, layout: [] };
    let lastLayout = [];
    const tryAdd = (m) => {
      if (!m) return false;
      // fast path: slot the new part into the existing arrangement; only
      // fall back to a full repack when append fails
      if (SE.layoutPlaceOne(design, m.id)) {
        design.modules[m.id] = (design.modules[m.id] || 0) + 1;
        lastLayout = design.layout;
        return true;
      }
      design.modules[m.id] = (design.modules[m.id] || 0) + 1;
      delete design.layout;
      const lay = SE.packDesign(design);
      if (lay) { design.layout = lay; lastLayout = lay; return true; }
      design.modules[m.id]--;
      if (!design.modules[m.id]) delete design.modules[m.id];
      design.layout = lastLayout;
      return false;
    };
    // add from a preference-ordered list, falling to smaller parts until
    // nothing fits; `max` bounds the total added
    const fill = (list, max) => {
      let added = 0;
      for (const m of list) {
        while (added < max && tryAdd(m)) added++;
        if (added >= max) break;
      }
      return added;
    };
    const byFx = (type, key) => mods
      .filter(m => m.type === type && m.fx[key])
      .sort((a, b) => b.fx[key] - a.fx[key]);

    if (role === 'probe') {
      design.hullId = hulls[0].id; // smallest
      tryAdd(SE.moduleById.probe_core);
      return design;
    }
    design.hullId = hulls[hulls.length - 1].id; // largest
    const cargoList = byFx('cargo', 'cargo');
    if (role === 'freighter') {
      fill(cargoList, Infinity);
      return design;
    }
    // colony ship: one cargo hold, one life-support if known, then habitats
    // (biggest researched first) until the frame is full
    const habs = byFx('hab', 'capacity');
    const life = mods.find(m => m.id === 'eco_loop') || mods.find(m => m.id === 'medbay') || null;
    fill(cargoList, 1);
    if (life) tryAdd(life);
    if (fill(habs, Infinity) === 0) {
      // frame too tight for cargo AND people (tiny hulls) — people win
      design.modules = {}; design.layout = lastLayout = [];
      fill(habs, Infinity);
      fill(cargoList, 1);
      if (life) tryAdd(life);
    }
    return design;
  };

  SE.maxSlipways = function (state) {
    const B = BY();
    // Frontier shipyards (station fx `slipway`) add berths Earth's own
    // orbit could never fit — +0 until one is built.
    return B.slipwaysBase + Math.floor(state.shipyard / B.slipwaysPerLevels)
      + state.effects.slipway + SE.worksFx(state).slipway;
  };

  SE.shipyardUpgradeCost = function (state) {
    const B = BY();
    return Math.round(B.investBase * Math.pow(state.shipyard, B.investExp));
  };

  SE.upgradeShipyard = function (state) {
    if (state.shipyard >= state.effects.yardMax) return { ok: false, msg: 'Structures research needed to expand the shipyard further.' };
    const cost = SE.shipyardUpgradeCost(state);
    if (state.materials < cost) return { ok: false, msg: 'Not enough materials.' };
    state.materials -= cost;
    state.shipyard += 1;
    SE.log(state, 'build', `🏗️ Earth's orbital shipyard expanded to level ${state.shipyard} — larger hulls can now be laid down.`);
    return { ok: true };
  };

  // Queue a ship for construction at Earth. `design` is the stats object
  // from SE.designStats plus name/destId/colonists/supplyLoad/routeId.
  SE.orderShip = function (state, design) {
    if (design.problems && design.problems.length) return { ok: false, msg: design.problems[0] };
    if (state.buildQueue.length >= BY().buildQueueMax) return { ok: false, msg: 'Build queue is full.' };
    if (state.materials < design.costMat) return { ok: false, msg: 'Not enough materials.' };
    if (design.supplyLoad > state.supplies) return { ok: false, msg: 'Not enough supplies to load.' };
    state.materials -= design.costMat;
    if (design.supplyLoad) state.supplies -= design.supplyLoad;
    const order = {
      id: SE.uid(),
      design: JSON.parse(JSON.stringify(design)),
      progress: 0,
      totalYears: design.buildYears,
    };
    state.buildQueue.push(order);
    SE.log(state, 'build', `🔨 Construction begins: ${design.name} (${design.label}) — ready in ~${SE.fmtDur(design.buildYears)}.`);
    return { ok: true };
  };

  SE.tickConstruction = function (state, dt) {
    const n = Math.min(SE.maxSlipways(state), state.buildQueue.length);
    const done = [];
    for (let i = 0; i < n; i++) {
      const o = state.buildQueue[i];
      o.progress += dt;
      if (o.progress >= o.totalYears) done.push(o);
    }
    for (const o of done) {
      const idx = state.buildQueue.indexOf(o);
      if (idx >= 0) state.buildQueue.splice(idx, 1);
      SE.launchShip(state, o.design);
    }
  };

  SE.launchShip = function (state, design) {
    const origin = { x: 0, y: 0 }; // Earth
    const dest = state.stars[design.destId];
    const distLy = SE.dist(origin, dest) / C.LY_SCALE;
    // Infrastructure ALONG THE ROUTE (js/works.js): mass drivers throw the
    // ship down its lane, patrol stations put someone on the emergency band.
    // Resolved once, here — a station finished mid-crossing does not reach
    // back and rescue a ship that already left. Neutral (×1, +0) until one
    // stands within BALANCE.works.laneLy of the path.
    const lane = SE.worksLane(state, origin, dest);
    const speedC = design.speedC * lane.lane;
    const years = distLy / speedC;
    let colonists = 0, shipDemo = null;
    if (design.cls === 'colony') {
      colonists = Math.min(design.colonists || design.capacity, design.capacity);
      shipDemo = SE.demo.settlers(colonists); // volunteers skew young-adult
    }
    const ship = {
      id: SE.uid(),
      name: design.name,
      cls: design.cls, label: design.label,
      fromX: origin.x, fromY: origin.y,
      destId: design.destId,
      departYear: state.year,
      arriveYear: state.year + years,
      speedC,
      laneBoost: lane.lane,
      hull: design.hull, hullMax: design.hull,
      comfort: design.comfort,
      colonists,
      demo: shipDemo,
      capacity: design.capacity || 0,
      cargoMax: design.cargoMax || 0,
      consumptionMult: design.consumptionMult || 1,
      eventGuard: SE.clamp((design.eventGuard || 0) + lane.guard, 0, 0.7),
      repairPerYr: design.repairPerYr || 0,
      researchPerYr: design.researchPerYr || 0,
      supplies: design.supplyLoad || 0,
      routeId: design.routeId || null,
      returning: false,
      log: [],
    };
    state.ships.push(ship);
    if (design.cls === 'colony') state.earthPop -= colonists;
    SE.log(state, 'launch', `🚀 ${ship.name} launched for ${dest.name} — ${SE.fmtLy(distLy)}, ETA ${SE.fmtYear(ship.arriveYear)} (${SE.fmtDur(years)}).`
      + (lane.lane > 1 ? ` The drivers along the lane throw her ×${lane.lane.toFixed(2)}.` : ''));
    SE.notify(state, `${ship.name} launched for ${dest.name}`, 'good');
    return ship;
  };

  SE.shipPos = function (state, ship) {
    if (ship.waiting) return { x: ship.fromX, y: ship.fromY, t: 0 };
    const dest = state.stars[ship.destId];
    const tx = ship.returning ? ship.fromX : dest.x;
    const ty = ship.returning ? ship.fromY : dest.y;
    const sx = ship.returning ? dest.x : ship.fromX;
    const sy = ship.returning ? dest.y : ship.fromY;
    const total = ship.arriveYear - ship.departYear;
    const t = total <= 0 ? 1 : SE.clamp((state.year - ship.departYear) / total, 0, 1);
    return { x: SE.lerp(sx, tx, t), y: SE.lerp(sy, ty, t), t };
  };

  SE.tickShips = function (state, dt) {
    const fx = state.effects;
    for (let i = state.ships.length - 1; i >= 0; i--) {
      const ship = state.ships[i];

      // en-route life support & shipboard demographics for generation ships.
      // Whole generations are born, age and die aboard: the cohort model runs
      // exactly as it does on a colony, with wellbeing set by comfort and food
      // and the hull capacity acting as a hard birth ceiling.
      if (ship.cls === 'colony' && ship.colonists > 0) {
        SE.demo.ensure(ship, 'colonists', 'settlers'); // legacy-save repair
        const B = BS();
        const use = ship.colonists * B.usePerColonistYr * fx.consumption * (ship.consumptionMult || 1) * dt;
        let hunger = 0;
        if (ship.supplies >= use) {
          ship.supplies -= use;
        } else {
          hunger = use > 0 ? 1 - ship.supplies / use : 0;
          ship.supplies = 0;
          if (!ship.starveWarned) {
            ship.starveWarned = true;
            SE.logFrom(state, ship, 'danger', `⚠️ ${ship.name} has exhausted its supplies — colonists are dying.`,
              { msg: `${ship.name} is out of supplies!`, kind: 'bad' });
          }
        }
        // cramped hulls depress fertility and raise mortality; comfortable
        // ships approach frontier-boom conditions (within hull capacity)
        const wellbeing = (1 - hunger) * SE.clamp(B.wellbeingBase + ship.comfort / 100 * B.wellbeingComfortScale, 0.05, 1);
        const crampedMortality = 1 + Math.max(0, (B.comfortNeutral - ship.comfort)) / 100 * 3;
        ship.lastRates = SE.demo.rates(ship.demo, { wellbeing, hunger, mortalityMult: crampedMortality });
        SE.demo.tick(ship.demo, dt, { wellbeing, hunger, mortalityMult: crampedMortality, birthCap: ship.capacity });
        ship.colonists = SE.demo.total(ship.demo);
        if (ship.colonists < 1) {
          SE.logFrom(state, ship, 'danger', `💀 ${ship.name} has gone silent. All hands lost between the stars.`,
            { msg: `${ship.name} lost with all hands`, kind: 'bad' });
          state.ships.splice(i, 1);
          continue;
        }
      }

      // engineering bays patch the hull back up between mishaps
      if (ship.repairPerYr && ship.hull < ship.hullMax) {
        ship.hull = Math.min(ship.hullMax, ship.hull + ship.repairPerYr * dt);
      }

      // random events (not for probes; freighters get fewer; armor helps)
      const evChance = (ship.cls === 'probe' ? 0
        : ship.cls === 'freighter' ? BS().eventChanceFreighter : BS().eventChanceColony);
      if (evChance > 0) {
        const chance = evChance * Math.max(0, 1 - fx.warning - (ship.eventGuard || 0)) * dt;
        if (Math.random() < chance) SE.shipEvent(state, ship);
      }

      // arrival
      if (state.year >= ship.arriveYear) {
        SE.handleArrival(state, ship, i);
      }
    }
  };

  SE.shipEvent = function (state, ship) {
    const E = SE.BALANCE.events;
    const ev = SE.weightedPick(Math.random, SE.SHIP_EVENTS);
    const yr = SE.fmtYear(state.year);
    switch (ev.id) {
      case 'meteor': {
        const dmg = E.shipMeteorDmg[0] + Math.random() * E.shipMeteorDmg[1];
        ship.hull -= dmg;
        if (ship.hull <= 0) {
          SE.logFrom(state, ship, 'danger', `💥 ${ship.name} destroyed by ${ev.name.toLowerCase()} (${yr}).`,
            { msg: `${ship.name} destroyed!`, kind: 'bad' });
          state.ships.splice(state.ships.indexOf(ship), 1);
          return;
        }
        SE.logFrom(state, ship, 'event', `☄️ ${ship.name}: ${ev.name} — hull down to ${Math.round(ship.hull)}/${Math.round(ship.hullMax)}.`);
        break;
      }
      case 'plague': case 'rays': {
        if (ship.colonists > 0 && ship.demo) {
          const loss = SE.demo.kill(ship.demo, E.shipPlagueFrac[0] + Math.random() * E.shipPlagueFrac[1]);
          ship.colonists = SE.demo.total(ship.demo);
          SE.logFrom(state, ship, 'event', `🦠 ${ship.name}: ${ev.name} — ${SE.fmtNum(loss)} lives lost.`);
        }
        break;
      }
      case 'mutiny': {
        if (ship.colonists > 0 && ship.comfort < 60) {
          // Interactive: severity is rolled NOW (keeps RNG stream identical
          // to the old inline code); the response is the player's call.
          const slow = E.shipMutinySlow[0] + Math.random() * E.shipMutinySlow[1];
          SE.queueDecision(state, 'ship_mutiny', { shipId: ship.id, name: ship.name, slow });
        }
        break;
      }
      case 'drive': {
        const delayFrac = E.shipDriveDelay[0] + Math.random() * E.shipDriveDelay[1];
        SE.queueDecision(state, 'ship_drive', { shipId: ship.id, name: ship.name, delayFrac });
        break;
      }
      case 'boom': {
        if (ship.colonists > 0 && ship.demo) {
          const room = Math.max(0, ship.capacity - ship.colonists);
          const gain = Math.min(room, ship.colonists * (E.shipBoomBirthFrac[0] + Math.random() * E.shipBoomBirthFrac[1]));
          if (gain > 0) {
            SE.demo.addBirths(ship.demo, gain);
            ship.colonists = SE.demo.total(ship.demo);
            SE.logFrom(state, ship, 'good', `👶 ${ship.name}: ${ev.name} — population up ${SE.fmtNum(gain)}.`);
          }
        }
        break;
      }
      case 'insight': {
        const B = SE.BALANCE.ship;
        const pts = B.insightMin + Math.random() * (B.insightMax - B.insightMin);
        state.research.stockpile = (state.research.stockpile || 0) + pts;
        SE.logFrom(state, ship, 'good', `💡 ${ship.name}: ${ev.name} — +${Math.round(pts)} research.`);
        break;
      }
      case 'salvage': {
        const B = SE.BALANCE.ship;
        const mat = B.salvageMin + Math.random() * (B.salvageMax - B.salvageMin);
        state.materials += mat;
        SE.logFrom(state, ship, 'good', `🛠️ ${ship.name}: ${ev.name} — +${Math.round(mat)} materials.`);
        break;
      }
    }
  };

  SE.handleArrival = function (state, ship, idx) {
    const dest = state.stars[ship.destId];

    // A completed crossing is the one experiment no laboratory reproduces:
    // a drive that ran for decades, a hull that took what the medium does to
    // a hull. Paid per light-year ACTUALLY FLOWN, on the outbound leg only
    // (js/tech.js SE.fieldRates documents the running term; this is the
    // one-off). Freighters on a route pay it again every run — traffic
    // teaches, which is why a supply line is worth more than its cargo.
    if (!ship.returning) {
      const K = SE.BALANCE.knowledge;
      const flownLy = SE.dist({ x: ship.fromX, y: ship.fromY }, dest) / SE.CONST.LY_SCALE;
      SE.grantField(state, 'voyage', flownLy * K.voyage.perLyCrossed);
      if (flownLy >= SE.BALANCE.discoveries.crossingMinLy) {
        SE.rollDiscovery(state, 'crossing', { star: dest, src: ship, where: ship.name, ly: flownLy });
      }
    }

    if (ship.returning) {
      // freighter home at Earth: reload if on route
      if (ship.routeId) {
        const route = state.routes.find(r => r.id === ship.routeId);
        if (route && !route.paused) {
          SE.dispatchRouteRun(state, ship, route);
          return;
        }
      }
      state.ships.splice(idx, 1);
      SE.log(state, 'info', `⚓ ${ship.name} returned home and was decommissioned.`);
      return;
    }

    if (ship.cls === 'probe') {
      if (!dest.surveyed) {
        dest.surveyed = true;
        // The system becomes a forward vantage point: everything within the
        // probe's detection radius of it joins the chart (js/galaxy.js).
        // Silent, so the discovery rides on the survey line below.
        const charted = SE.updateStarKnowledge(state, true);
        const wt = SE.WORLD_TYPES[dest.world];
        SE.log(state, 'good', `🛰️ ${ship.name} surveyed ${dest.name}: ${wt.label}, habitability ${SE.fmtPct(dest.hab)}, resources ×${dest.res.toFixed(1)}.`
          + (charted ? ` Its deep field puts ${charted} further system${charted > 1 ? 's' : ''} on the chart.` : ''));
        SE.notify(state, `${dest.name} surveyed: ${SE.fmtPct(dest.hab)} habitable`, dest.hab > 0.4 ? 'good' : 'info');
        // The survey itself is evidence, and sometimes it is more than that
        // (js/discoveries.js). Both are why probing is still the game.
        SE.grantField(state, 'survey', SE.BALANCE.knowledge.survey.onSurvey);
        SE.rollDiscovery(state, 'survey', { star: dest, src: dest, where: dest.name });
      }
      state.ships.splice(idx, 1);
      return;
    }

    if (ship.cls === 'freighter') {
      const colony = state.colonies.find(c => c.starId === ship.destId);
      if (colony) {
        // Two independent pieces of logistics stack here: the colony's own
        // Orbital Depot (project, in orbit) and any Waystation within
        // BALANCE.works.depotLy (station, out in the lane). Both are ×1
        // until built, so an unimproved run lands exactly its hold.
        const mult = SE.colonyProjectFx(colony).delivery * SE.worksDeliveryAt(state, dest);
        const landed = ship.supplies * mult;
        colony.supplies += landed;
        state.stats.delivered = (state.stats.delivered || 0) + landed; // directive metric
        SE.logFrom(state, dest, 'good', `📦 ${ship.name} delivered ${SE.fmtNum(landed)} supplies to ${colony.name}.`
          + (mult > 1 ? ` Depots and waystations squeezed +${Math.round((mult - 1) * 100)}% out of the run.` : ''));
        ship.supplies = 0;
      } else {
        SE.logFrom(state, dest, 'info', `📦 ${ship.name} arrived at ${dest.name}, but found no colony to supply.`);
      }
      // head home
      ship.returning = true;
      ship.departYear = state.year;
      const distLy = SE.dist({ x: dest.x, y: dest.y }, { x: ship.fromX, y: ship.fromY }) / SE.CONST.LY_SCALE;
      ship.arriveYear = state.year + distLy / ship.speedC;
      return;
    }

    // colony ship arrival — the shipboard population (with its whole age
    // structure, shaped by the voyage) becomes or joins the colony
    state.ships.splice(idx, 1);
    const existing = state.colonies.find(c => c.starId === ship.destId);
    const survivors = Math.floor(ship.colonists);
    if (survivors < 1) return;
    const arrivingDemo = ship.demo || SE.demo.settlers(survivors);
    if (existing) {
      SE.demo.ensure(existing, 'population', 'settlers');
      SE.demo.merge(existing.demo, arrivingDemo);
      existing.population = SE.demo.total(existing.demo);
      existing.supplies += ship.supplies;
      SE.logFrom(state, dest, 'good', `🏙️ ${ship.name} reached ${existing.name}: +${SE.fmtNum(survivors)} settlers.`,
        { msg: `${ship.name} reinforced ${existing.name}`, kind: 'good' });
    } else {
      dest.surveyed = true;
      const colony = SE.foundColony(state, ship, dest, arrivingDemo);
      SE.updateStarKnowledge(state, true); // a settled system observes for us
      SE.logFrom(state, dest, 'milestone', `🏁 LANDFALL — ${ship.name} founded ${colony.name} at ${dest.name} with ${SE.fmtNum(survivors)} souls, ${SE.fmtDur(state.year - ship.departYear)} after leaving Earth.`,
        { msg: `Landfall! ${colony.name} founded at ${dest.name}`, kind: 'milestone' });
      // Standing on a world for the first time is the single richest piece
      // of evidence the programme ever gets (js/tech.js, js/discoveries.js).
      SE.grantField(state, 'settle', SE.BALANCE.knowledge.settle.onLandfall);
      SE.rollDiscovery(state, 'landfall', { star: dest, src: dest, where: colony.name });
    }
  };

  // ---- Supply routes ----
  SE.createRoute = function (state, colonyId, loadSize) {
    const colony = state.colonies.find(c => c.id === colonyId);
    if (!colony) return null;
    const route = {
      id: SE.uid(),
      colonyId,
      starId: colony.starId,
      load: loadSize,
      paused: false,
    };
    state.routes.push(route);
    return route;
  };

  SE.dispatchRouteRun = function (state, ship, route) {
    // load supplies at Earth and depart for the colony
    const load = Math.min(route.load, state.supplies, ship.cargoMax || route.load);
    if (load <= 0.01) {
      // wait in port: try again in a year (cheap approach: small hold pattern)
      ship.returning = true;
      ship.departYear = state.year;
      ship.arriveYear = state.year + 1;
      ship.waiting = true;
      return;
    }
    ship.waiting = false;
    state.supplies -= load;
    ship.supplies = load;
    ship.returning = false;
    ship.departYear = state.year;
    const dest = state.stars[ship.destId];
    const distLy = SE.dist({ x: ship.fromX, y: ship.fromY }, dest) / SE.CONST.LY_SCALE;
    ship.arriveYear = state.year + distLy / ship.speedC;
  };

})(window.SE);
