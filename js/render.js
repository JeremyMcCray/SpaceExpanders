/* SpaceExpander — render.js
   Canvas star map: camera, starfield, stars, colonies, ships, routes. */
'use strict';
(function (SE) {

  const R = SE.render = {};
  let canvas, ctx, W, H, DPR;
  let bgStars = null;

  R.init = function (canvasEl) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    R.resize();
    window.addEventListener('resize', R.resize);
  };

  R.resize = function () {
    DPR = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  };

  // world <-> screen
  R.toScreen = function (cam, x, y) {
    return { x: (x - cam.x) * cam.zoom + W / 2, y: (y - cam.y) * cam.zoom + H / 2 };
  };
  R.toWorld = function (cam, sx, sy) {
    return { x: (sx - W / 2) / cam.zoom + cam.x, y: (sy - H / 2) / cam.zoom + cam.y };
  };

  function makeBgStars(seed) {
    const rng = SE.makeRng(seed ^ 0xBEEF);
    const arr = [];
    for (let i = 0; i < 700; i++) {
      arr.push({ x: rng() * 4000 - 2000, y: rng() * 4000 - 2000, s: rng() * 1.1 + 0.2, a: rng() * 0.5 + 0.08 });
    }
    return arr;
  }

  R.draw = function (state, hover) {
    const cam = state.camera;
    if (!bgStars) bgStars = makeBgStars(state.seed);

    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);

    // background parallax dust
    ctx.save();
    for (const b of bgStars) {
      const px = ((b.x - cam.x * 0.15 * b.s) % 2200 + 2200) % 2200 - 1100 + W / 2;
      const py = ((b.y - cam.y * 0.15 * b.s) % 2200 + 2200) % 2200 - 1100 + H / 2;
      if (px < -5 || px > W + 5 || py < -5 || py > H + 5) continue;
      ctx.globalAlpha = b.a;
      ctx.fillStyle = '#cdd6ff';
      ctx.fillRect(px, py, b.s, b.s);
    }
    ctx.restore();

    // distance rings around Sol
    const sol = R.toScreen(cam, 0, 0);
    ctx.save();
    ctx.strokeStyle = 'rgba(120,140,200,0.10)';
    ctx.fillStyle = 'rgba(140,160,220,0.35)';
    ctx.font = '10px "Segoe UI", sans-serif';
    ctx.lineWidth = 1;
    for (const ly of [10, 25, 50, 100, 200]) {
      const r = ly * SE.CONST.LY_SCALE * cam.zoom;
      if (r < 30 || r > Math.max(W, H) * 2) continue;
      ctx.beginPath();
      ctx.arc(sol.x, sol.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(ly + ' ly', sol.x + r * 0.7071 + 4, sol.y - r * 0.7071 - 4);
    }
    ctx.restore();

    // survey horizon — the edge of the chart. Everything past it is drawn
    // as nothing at all, so this ring is the player's read on how much of
    // the sky they have actually bought with probes and telescopes.
    if (SE.telescopeRange) {
      const hr = SE.telescopeRange(state) * SE.CONST.LY_SCALE * cam.zoom;
      if (hr > 20 && hr < Math.max(W, H) * 3) {
        ctx.save();
        ctx.setLineDash([3, 7]);
        ctx.strokeStyle = 'rgba(120,200,255,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(sol.x, sol.y, hr, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(120,200,255,0.30)';
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.fillText('survey horizon', sol.x - 34, sol.y - hr - 5);
        ctx.restore();
      }
    }

    // supply route lines
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    for (const route of state.routes) {
      const star = state.stars[route.starId];
      const a = R.toScreen(cam, 0, 0);
      const b = R.toScreen(cam, star.x, star.y);
      ctx.strokeStyle = route.paused ? 'rgba(150,150,150,0.15)' : 'rgba(90,200,160,0.25)';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();

    // ship trajectories + ships
    for (const ship of state.ships) {
      const dest = state.stars[ship.destId];
      const pos = SE.shipPos(state, ship);
      const p = R.toScreen(cam, pos.x, pos.y);
      const from = ship.returning ?
        R.toScreen(cam, dest.x, dest.y) :
        R.toScreen(cam, ship.fromX, ship.fromY);
      const to = ship.returning ?
        R.toScreen(cam, ship.fromX, ship.fromY) :
        R.toScreen(cam, dest.x, dest.y);

      const isSel = state.selected.type === 'ship' && state.selected.id === ship.id;
      // trajectory
      ctx.save();
      ctx.setLineDash([2, 5]);
      ctx.strokeStyle = isSel ? 'rgba(120,190,255,0.5)' :
        ship.cls === 'colony' ? 'rgba(255,200,120,0.22)' : 'rgba(120,160,255,0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(to.x, to.y); ctx.stroke();
      ctx.restore();

      // ship marker (triangle pointing at destination)
      const ang = Math.atan2(to.y - from.y, to.x - from.x);
      const size = ship.cls === 'colony' ? 6 : 4;
      const color = ship.cls === 'colony' ? '#ffc878' : ship.cls === 'probe' ? '#9ad0ff' : '#7de0b0';
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(size, 0); ctx.lineTo(-size * 0.7, size * 0.6); ctx.lineTo(-size * 0.7, -size * 0.6);
      ctx.closePath(); ctx.fill();
      if (isSel) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // stars
    ctx.textAlign = 'left';
    for (const star of state.stars) {
      if (!SE.starKnown(star)) continue;   // off the chart — literally not drawn
      const p = R.toScreen(cam, star.x, star.y);
      if (p.x < -60 || p.x > W + 60 || p.y < -60 || p.y > H + 60) continue;
      const def = SE.STAR_CLASSES[star.cls] || SE.STAR_CLASSES.M;
      const colony = SE.starColony(state, star);
      const isSel = state.selected.type === 'star' && state.selected.id === star.id;
      const isHover = hover && hover.type === 'star' && hover.id === star.id;

      let r = def.size * Math.max(0.8, Math.min(2, cam.zoom * 0.5));
      if (star.isSol) r += 1.5;

      // Catalogued but never visited: a point of light and a spectral class,
      // nothing more. Drawn faint so the surveyed sky reads as the known one.
      const unexplored = !star.surveyed;
      ctx.save();
      if (unexplored) ctx.globalAlpha = 0.5;

      // glow
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
      glow.addColorStop(0, def.color + 'cc');
      glow.addColorStop(0.4, def.color + '33');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 4, 0, Math.PI * 2); ctx.fill();

      // core
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // colony ring
      if (colony) {
        ctx.strokeStyle = colony.starving ? '#ff7070' : colony.selfSufficient ? '#7dffb0' : '#78c8ff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2); ctx.stroke();
      }

      // megaprojects standing (or going up) at this system — Phase 5
      drawStationMarks(state, star, p, r, isSel);
      if (star.isSol) {
        ctx.strokeStyle = '#8bb4ff'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2); ctx.stroke();
      }

      // selection / hover
      if (isSel || isHover) {
        ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash(isSel ? [] : [3, 3]);
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }

      // labels
      const showLabel = cam.zoom > 1.1 || star.isSol || colony || isSel || isHover || star.surveyed;
      if (showLabel) {
        ctx.font = (star.isSol || colony ? 'bold ' : '') + '11px "Segoe UI", sans-serif';
        ctx.fillStyle = colony ? '#bfe8ff' : 'rgba(200,210,235,0.75)';
        ctx.fillText(star.name, p.x + r + 6, p.y + 3);
        if (colony) {
          ctx.font = '10px "Segoe UI", sans-serif';
          ctx.fillStyle = 'rgba(160,220,190,0.8)';
          ctx.fillText(SE.colonyStage(colony).name + ' · ' + SE.fmtNum(colony.population), p.x + r + 6, p.y + 15);
        } else if (!star.isSol && cam.zoom > 1.4) {
          ctx.font = '10px "Segoe UI", sans-serif';
          if (star.surveyed) {
            ctx.fillStyle = 'rgba(180,190,215,0.55)';
            ctx.fillText(SE.fmtPct(star.hab) + ' hab', p.x + r + 6, p.y + 15);
          } else {
            ctx.fillStyle = 'rgba(150,175,215,0.45)';
            ctx.fillText('unsurveyed', p.x + r + 6, p.y + 15);
          }
        }
      }
    }

    drawSolInset(state, hover);
  };

  // =====================================================
  // DEEP SPACE WORKS (Phase 5) — megaprojects on the chart
  // =====================================================
  // A station is a PLACE, so it has to be visible as one. Each system that
  // carries anything wears a crown of glyphs — one per station type, in its
  // own colour, brightening with the stage it has reached — and the stage
  // currently under construction shows the same progress arc the Sol inset
  // uses. Nothing here is clickable: the star underneath already is, and its
  // panel lists what stands there (ui.js `stationBlock`).
  // Selecting a system also draws the reach of whatever it does at a
  // distance — a driver's or patrol's lane, a waystation's delivery range,
  // a watchtower's horizon — because those radii are the only reason to
  // prefer one system over another and they are otherwise invisible.
  const STATION_ARC = 2.1;    // radians the crown of glyphs spans, centred up

  function drawStationMarks(state, star, p, r, isSel) {
    if (!SE.starStations) return;
    const at = SE.starStations(state, star.id);
    const queue = (state.works && state.works.queue) || [];
    const jobs = queue.filter(q => q.starId === star.id);
    const types = SE.STATIONS.filter(s => (at[s.id] || 0) > 0 || jobs.some(j => j.type === s.id));
    if (!types.length) return;

    if (isSel) drawStationRanges(state, star, p);

    // Sized off the star's own radius so the crown stays readable at any
    // zoom, and spread far enough apart that eight of them never touch.
    const glyph = SE.clamp(r * 3.2, 9, 15);
    const ring = r + glyph * 0.85 + 4;
    const spread = Math.min(STATION_ARC, glyph * 0.95 * Math.max(1, types.length - 1) / ring);
    const step = types.length > 1 ? spread / (types.length - 1) : 0;
    const start = -Math.PI / 2 - (types.length > 1 ? spread / 2 : 0);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = glyph.toFixed(1) + 'px "Segoe UI", sans-serif';
    types.forEach((def, i) => {
      const a = start + step * i;
      const gx = p.x + Math.cos(a) * ring, gy = p.y + Math.sin(a) * ring;
      const lvl = at[def.id] || 0;
      const max = SE.stationMaxLevel(def.id);
      const job = jobs.find(j => j.type === def.id);
      // a dark disc so a glyph never dissolves into a neighbouring star's glow
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#070b14';
      ctx.beginPath(); ctx.arc(gx, gy, glyph * 0.62, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = lvl > 0 ? 0.6 + 0.4 * (lvl / max) : 0.4;
      ctx.fillStyle = def.color;
      ctx.fillText(def.glyph, gx, gy + 0.5);
      if (job) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = queue[0] === job ? 'rgba(255,205,120,0.9)' : 'rgba(160,170,190,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(gx, gy, glyph * 0.62, -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * SE.clamp(job.progress / job.work, 0, 1));
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    });
    ctx.restore();
  }

  // The radii a selected system projects. Drawn faint and dashed so they
  // read as reach, not as orbits.
  function drawStationRanges(state, star, p) {
    const B = SE.BALANCE.works;
    const fx = SE.stationFxAt(state, star.id);
    const cam = state.camera;
    const rings = [];
    if (fx.lane > 1 || fx.guard > 0) rings.push({ ly: B.laneLy, c: '255,200,120' });
    if (fx.deliver > 1) rings.push({ ly: B.depotLy, c: '210,185,140' });
    if (fx.watch > 0) rings.push({ ly: fx.watch * ((state.effects && state.effects.telescope) || 1), c: '160,215,235' });
    // A Communication Array's relay reach (js/comms.js): messages that pass
    // this close travel faster. Spatial keys are invisible unless drawn, and
    // this is the only one that decides how old your news is.
    if (fx.relay > 1) rings.push({ ly: SE.BALANCE.comms.relayLy, c: '127,208,255' });
    if (!rings.length) return;
    ctx.save();
    ctx.setLineDash([2, 6]);
    ctx.lineWidth = 1;
    for (const g of rings) {
      const rad = g.ly * SE.CONST.LY_SCALE * cam.zoom;
      if (rad < 6 || rad > Math.max(W, H) * 3) continue;
      ctx.strokeStyle = `rgba(${g.c},0.20)`;
      ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // =====================================================
  // SOL INSET (Phase 4) — the zoomed-in solar system
  // =====================================================
  // The star map is light-years wide; the whole early game happens inside
  // one pixel of it. So when Sol (or one of its sites) is selected, an inset
  // opens: the Sun, the orbits, and every site drawn at its development
  // level. Geometry lives in ONE place (R.solInsetLayout) so drawing and
  // hit-testing can never disagree.
  // The inset is sized to the WINDOW, not to a fixed box: it fills the free
  // strip between the selection panel and the right panel (capped, and
  // centred in whatever is left), because ten sites with names and stage
  // pips need room to be read at a glance.
  const INSET = {
    left: 340,        // clear of the 320px selection panel
    top: 70,          // clear of the 52px top bar
    gapRight: 380,    // clear of the 360px right panel
    gapBottom: 16,
    minW: 500, minH: 220,   // below this the ten labels cannot be read — hide it
    maxW: 980, maxH: 560,
    aspect: 0.60,     // h/w — a system seen from above is wider than tall
    tallMin: 260,     // …but a narrow window gets height back, not a slot
  };
  let orbitMax = 0;   // outermost site orbit, so the chart uses its full width

  // The chart covers the strip of star map it is drawn over, so it can be
  // collapsed — selecting Sol should not cost the player the view of the
  // sky. This is a VIEW preference, not sim state: it lives here, never in
  // `state`, so no save version moves and the headless harness (which never
  // loads this file) cannot see it. Default open — a fresh game shows it.
  R.solInsetHidden = false;
  R.toggleSolInset = function () { return (R.solInsetHidden = !R.solInsetHidden); };

  // Where the inset WOULD sit, whether or not it is currently open. Both the
  // chart and its collapsed chip hang off this, so the toggle never moves
  // when it is clicked. Returns null when Sol isn't selected, or when the
  // window leaves too little room for the inset at all.
  // vw/vh default to the live canvas; tools/insetcheck.js passes explicit
  // window sizes so the fit can be verified without a browser.
  function insetFrame(state, vw, vh) {
    const sel = state.selected;
    if (!((sel.type === 'star' && sel.id === 0) || sel.type === 'site')) return null;
    const vW = vw || W, vH = vh || H;
    const freeW = vW - INSET.left - INSET.gapRight;
    const freeH = vH - INSET.top - INSET.gapBottom;
    if (freeW < INSET.minW || freeH < INSET.minH) return null;
    const w = Math.round(Math.min(INSET.maxW, freeW));
    const h = Math.round(Math.min(INSET.maxH, freeH, Math.max(INSET.tallMin, w * INSET.aspect)));
    const x = Math.round(INSET.left + (freeW - w) / 2), y = INSET.top;
    const scale = SE.clamp(w / 520, 0.85, 1.6);
    return {
      x, y, w, h, scale,
      fs: Math.round(10 * scale),         // label size
      head: Math.round(24 * scale),       // header strip
    };
  }

  // Is there a Sol chart to look at right now (open or collapsed)? ui.js asks
  // so it only offers the toggle when the window can actually show one.
  R.solInsetAvailable = function (state, vw, vh) { return !!insetFrame(state, vw, vh); };

  // The one control that opens and closes the chart. It keeps the same
  // top-right corner in both states — a ✕ in the header when open, a chip
  // sitting alone on the map when collapsed — so it is never hunted for.
  const CHIP_TEXT = '🪐 Sol system';
  R.solInsetToggle = function (state, vw, vh) {
    const f = insetFrame(state, vw, vh);
    if (!f) return null;
    const s = f.scale, pad = Math.round(4 * s);
    const h = f.head - pad;
    const w = R.solInsetHidden
      ? Math.round(CHIP_TEXT.length * f.fs * 0.58 + 16 * s)
      : h;
    return { x: f.x + f.w - w - pad, y: f.y + pad, w, h, fs: f.fs, scale: s, hidden: R.solInsetHidden };
  };

  R.solInsetLayout = function (state, vw, vh) {
    if (R.solInsetHidden) return null;
    const f = insetFrame(state, vw, vh);
    if (!f) return null;
    const { x, y, w, h, scale, fs, head } = f;
    const cx = x + w / 2, cy = y + head + (h - head) / 2;

    // Every body AND both of its labels must land inside the frame: the
    // outermost orbit is bounded by the half-width minus a name, and the
    // vertical squash by whatever height that leaves. (The old layout put
    // the Sun 40px from the left edge and then drew orbits of up to
    // w-74 in EVERY direction — Saturn and the Belt landed hundreds of
    // pixels outside the panel, behind the selection panel.)
    const padX = 56 * scale, padY = 22 * scale + fs * 2;
    let maxR = Math.max(30, w / 2 - padX);
    let squash = ((h - head) / 2 - padY) / maxR;
    if (squash > 0.5) squash = 0.5;
    else if (squash < 0.18) { squash = 0.18; maxR = Math.max(30, ((h - head) / 2 - padY) / 0.18); }
    const innerR = Math.min(30 * scale, maxR * 0.15);
    if (!orbitMax) orbitMax = SE.SOL_SITES.reduce((m, s) => Math.max(m, s.orbit), 0.01);

    const bodies = SE.SOL_SITES.map(s => {
      // The raw orbit values crowd the inner system (Dyson 0.02, Mercury
      // 0.06 and Earth Orbit 0.10 would all sit inside the Sun's glow) — a
      // power curve opens that crowd out without moving the outer worlds.
      const t = Math.pow(SE.clamp(s.orbit / orbitMax, 0, 1), 0.62);
      const r = innerR + t * (maxR - innerR);
      return {
        id: s.id, site: s, r, squash,
        x: cx + Math.cos(s.ang) * r,
        y: cy + Math.sin(s.ang) * r * squash,
      };
    });
    placeLabels(bodies, fs, scale, y + head, y + h);
    return { x, y, w, h, cx, cy, scale, fs, head, maxR, hit: 15 * scale, bodies };
  };

  // Site angles are authored flavour, so two bodies can always end up close
  // enough that a name lands on a neighbour's stage pips. Rather than tune
  // the data, every label takes the first free spot around its body —
  // above, below, or set beside it — so the crowded inner system arranges
  // itself and a newly added site cannot silently overlap an old one. Text
  // width is estimated (0.55em a character, 0.72em a pip) because the
  // layout is shared with hit-testing and must not need a canvas.
  function placeLabels(bodies, fs, scale, top, bottom) {
    const rad = 7 * scale;      // the largest a body ever gets (fully built)
    const up = -(rad + 6 * scale), down = rad + fs + 4 * scale, mid = fs * 0.38;
    const box = (b, dx, dy, wid) => ({
      x0: b.x + dx - wid / 2, x1: b.x + dx + wid / 2, y0: b.y + dy - fs, y1: b.y + dy,
    });
    const hits = (a, c) => a.x0 < c.x1 && c.x0 < a.x1 && a.y0 < c.y1 && c.y0 < a.y1;
    const placed = [];
    const spots = (wid, first) => {
      const side = wid / 2 + rad + 5 * scale;
      return first === 'up'
        ? [[0, up], [0, down], [side, mid], [-side, mid]]
        : [[0, down], [0, up], [side, mid], [-side, mid]];
    };
    // outermost first: the crowded inner system does the adapting
    for (const b of [...bodies].sort((p, q) => q.r - p.r)) {
      const nameW = b.site.name.length * fs * 0.55;
      const pipW = SE.siteMaxLevel(b.id) * fs * 0.72;
      const free = (bx, own) => bx.y0 >= top && bx.y1 <= bottom &&
        !placed.some(p => hits(p, bx)) && !(own && hits(own, bx));
      const n = spots(nameW, 'up').find(s => free(box(b, s[0], s[1], nameW))) || [0, up];
      const nb = box(b, n[0], n[1], nameW);
      const p = spots(pipW, 'down').find(s => free(box(b, s[0], s[1], pipW), nb)) || [0, down];
      b.nameDx = n[0]; b.nameDy = n[1];
      b.pipDx = p[0]; b.pipDy = p[1];
      placed.push(nb, box(b, p[0], p[1], pipW));
    }
  }

  // The toggle, drawn identically in both states so the corner reads the
  // same: a framed pill, brighter under the cursor.
  function drawInsetToggle(state, hover) {
    const t = R.solInsetToggle(state);
    if (!t) return;
    const lit = hover && hover.type === 'inset-toggle';
    ctx.save();
    ctx.fillStyle = lit ? 'rgba(30, 56, 100, 0.95)' : 'rgba(10, 18, 34, 0.9)';
    ctx.strokeStyle = lit ? 'rgba(111, 183, 255, 0.75)' : 'rgba(111, 183, 255, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(t.x + 0.5, t.y + 0.5, t.w, t.h);
    ctx.fill(); ctx.stroke();
    ctx.font = t.fs + 'px "Segoe UI", sans-serif';
    ctx.fillStyle = lit ? '#dbeaff' : 'rgba(150,190,245,0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.hidden ? CHIP_TEXT : '✕', t.x + t.w / 2, t.y + t.h / 2 + 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  }

  function drawSolInset(state, hover) {
    const L = R.solInsetLayout(state);
    if (!L) { drawInsetToggle(state, hover); return; }   // collapsed: chip only
    const sel = state.selected;

    const s = L.scale;

    ctx.save();
    // panel
    // near-opaque: at this size a translucent frame lets the starfield
    // behind it read as part of the solar system
    ctx.fillStyle = 'rgba(7, 11, 22, 0.96)';
    ctx.strokeStyle = 'rgba(111, 183, 255, 0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(L.x + 0.5, L.y + 0.5, L.w, L.h);
    ctx.fill(); ctx.stroke();
    // nothing may spill out over the star map (or behind the DOM panels)
    ctx.clip();

    let built = 0, total = 0;
    for (const site of SE.SOL_SITES) { built += SE.siteLevel(state, site.id); total += SE.siteMaxLevel(site.id); }
    ctx.font = L.fs + 'px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(150,190,245,0.75)';
    ctx.fillText('SOL SYSTEM — development', L.x + 10 * s, L.y + L.head * 0.72);
    ctx.fillStyle = 'rgba(150,190,245,0.45)';
    ctx.textAlign = 'right';
    // …stopping short of the ✕ that closes the chart
    ctx.fillText(built + '/' + total + ' stages · click a body to inspect it',
      L.x + L.w - 6 * s - L.head, L.y + L.head * 0.72);
    ctx.textAlign = 'left';

    // orbits
    ctx.strokeStyle = 'rgba(120,150,210,0.13)';
    for (const b of L.bodies) {
      ctx.beginPath();
      ctx.ellipse(L.cx, L.cy, b.r, b.r * b.squash, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // the Sun
    const sunR = 22 * s;
    const g = ctx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, sunR);
    g.addColorStop(0, '#fff3c9'); g.addColorStop(0.35, 'rgba(255,200,90,0.55)');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(L.cx, L.cy, sunR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath(); ctx.arc(L.cx, L.cy, 6 * s, 0, Math.PI * 2); ctx.fill();

    const queue = (state.sol && state.sol.queue) || [];
    for (const b of L.bodies) {
      const lvl = SE.siteLevel(state, b.id);
      const max = SE.siteMaxLevel(b.id);
      const job = queue.find(q => q.siteId === b.id);
      const isSel = sel.type === 'site' && sel.id === b.id;
      const isHover = hover && hover.type === 'site' && hover.id === b.id;
      const rad = (3.5 + (lvl / Math.max(1, max)) * 3.5) * s;

      // undeveloped bodies are drawn as faint outlines — the system is a
      // list of places you have NOT built on yet, which is the whole point
      ctx.globalAlpha = lvl > 0 ? 1 : 0.45;
      ctx.fillStyle = b.site.color;
      ctx.beginPath(); ctx.arc(b.x, b.y, rad, 0, Math.PI * 2);
      if (lvl > 0) ctx.fill(); else { ctx.strokeStyle = b.site.color; ctx.stroke(); }

      if (job) { // under construction: a progress arc around the body
        ctx.globalAlpha = 1;
        ctx.strokeStyle = queue[0] === job ? 'rgba(255,205,120,0.9)' : 'rgba(160,170,190,0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rad + 4 * s, -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * SE.clamp(job.progress / job.work, 0, 1));
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      if (isSel || isHover) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isSel ? '#ffffff' : 'rgba(255,255,255,0.5)';
        ctx.beginPath(); ctx.arc(b.x, b.y, rad + 7 * s, 0, Math.PI * 2); ctx.stroke();
      }

      ctx.globalAlpha = lvl > 0 ? 0.95 : 0.55;
      ctx.font = L.fs + 'px "Segoe UI", sans-serif';
      ctx.fillStyle = lvl > 0 ? '#cfe4ff' : 'rgba(190,205,230,0.8)';
      ctx.textAlign = 'center';
      ctx.fillText(b.site.name, b.x + b.nameDx, b.y + b.nameDy);
      ctx.fillStyle = lvl >= max ? 'rgba(140,235,180,0.9)' : 'rgba(150,175,215,0.7)';
      ctx.fillText('▰'.repeat(lvl) + '▱'.repeat(max - lvl), b.x + b.pipDx, b.y + b.pipDy);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    drawInsetToggle(state, hover);
  }

  // hit-testing for clicks / hover
  R.pick = function (state, sx, sy) {
    const cam = state.camera;
    // the toggle is on top of everything, in both states
    const t = R.solInsetToggle(state);
    if (t && sx >= t.x && sx <= t.x + t.w && sy >= t.y && sy <= t.y + t.h) {
      return { type: 'inset-toggle' };
    }
    // the Sol inset sits on top of the map when it is open
    const L = R.solInsetLayout(state);
    if (L) {
      for (const b of L.bodies) {
        if (Math.hypot(b.x - sx, b.y - sy) < L.hit) return { type: 'site', id: b.id };
      }
      // clicks inside the inset frame must not fall through to the stars
      // hidden behind it
      if (sx >= L.x && sx <= L.x + L.w && sy >= L.y && sy <= L.y + L.h) return null;
    }
    // ships first (smaller targets, on top)
    let best = null, bestD = 14;
    for (const ship of state.ships) {
      const pos = SE.shipPos(state, ship);
      const p = R.toScreen(cam, pos.x, pos.y);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) { bestD = d; best = { type: 'ship', id: ship.id }; }
    }
    if (best) return best;
    bestD = 16;
    for (const star of state.stars) {
      if (!SE.starKnown(star)) continue;   // can't click what isn't charted
      const p = R.toScreen(cam, star.x, star.y);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bestD) { bestD = d; best = { type: 'star', id: star.id }; }
    }
    return best;
  };

  R.size = function () { return { w: W, h: H }; };

})(window.SE);
