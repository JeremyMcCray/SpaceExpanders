#!/usr/bin/env node
/* SpaceExpander — tools/insetcheck.js
   Fit check for the Sol inset (render.js R.solInsetLayout).

   The inset is the one piece of UI whose geometry is computed rather than
   laid out by CSS, so it is the one piece that can silently put a body
   outside its own panel (Saturn and the Belt used to land hundreds of
   pixels to the left of the frame, behind the selection panel, at every
   window size). This runs the REAL layout function in Node against a range
   of window sizes and asserts that the whole system — bodies, names and
   stage pips — lands inside the frame, that no two labels collide, and
   that no two bodies are closer than the click radius.

     node tools/insetcheck.js          # table + PASS/FAIL per size
     node tools/insetcheck.js -v       # also list every body

   Text widths are estimated (no canvas in Node): 0.55em per character for
   names, 0.72em per pip. Both run wide, so the check is conservative. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = {};
sandbox.window = sandbox;
sandbox.console = console;
vm.createContext(sandbox);
const ROOT = path.join(__dirname, '..');
for (const f of ['js/util.js', 'js/data.js', 'js/demography.js', 'js/galaxy.js',
  'js/tech.js', 'js/sol.js', 'js/decisions.js', 'js/history.js', 'js/directives.js',
  'js/ship.js', 'js/colony.js', 'js/sim.js', 'js/render.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
}
const SE = sandbox.SE;
const R = SE.render;
const verbose = process.argv.includes('-v');

// A fresh game and a fully developed one bracket the label sizes: pips are
// the same width either way, but body radii grow with development.
function stateWith(levels) {
  const st = { selected: { type: 'star', id: 0 }, sol: { sites: {}, queue: [] } };
  for (const s of SE.SOL_SITES) st.sol.sites[s.id] = levels === 'max' ? SE.siteMaxLevel(s.id) : 0;
  return st;
}

// The layout resolves where each label goes (b.nameDy / b.pipDy) — the
// check measures THOSE, so it verifies what will actually be drawn.
function labelBoxes(state, L) {
  const out = [];
  for (const b of L.bodies) {
    const nw = b.site.name.length * L.fs * 0.55;
    const pw = SE.siteMaxLevel(b.id) * L.fs * 0.72;
    out.push({ id: b.id, kind: 'name',
      x0: b.x + b.nameDx - nw / 2, x1: b.x + b.nameDx + nw / 2,
      y0: b.y + b.nameDy - L.fs, y1: b.y + b.nameDy });
    out.push({ id: b.id, kind: 'pips',
      x0: b.x + b.pipDx - pw / 2, x1: b.x + b.pipDx + pw / 2,
      y0: b.y + b.pipDy - L.fs, y1: b.y + b.pipDy });
  }
  return out;
}

const SIZES = [[1024, 640], [1100, 700], [1220, 700], [1280, 720], [1366, 768], [1600, 900],
               [1920, 1080], [2560, 1440], [3440, 1440], [900, 600]];
let failures = 0;

for (const [W, H] of SIZES) {
  console.log(`\n=== window ${W}×${H} ===`);
  for (const era of ['fresh', 'max']) {
    const state = stateWith(era === 'max' ? 'max' : 0);
    const L = R.solInsetLayout(state, W, H);
    if (!L) { console.log(`  ${era.padEnd(5)}  inset hidden (window too small)`); continue; }
    const boxes = labelBoxes(state, L);
    const problems = [];

    // 1. containment — body discs and both labels inside the frame
    for (const bx of boxes) {
      if (bx.x0 < L.x || bx.x1 > L.x + L.w || bx.y0 < L.y + L.head || bx.y1 > L.y + L.h) {
        problems.push(`${bx.id}.${bx.kind} outside the frame`);
      }
    }
    for (const b of L.bodies) {
      const rad = (3.5 + (SE.siteLevel(state, b.id) / SE.siteMaxLevel(b.id)) * 3.5) * L.scale;
      if (b.x - rad < L.x || b.x + rad > L.x + L.w || b.y - rad < L.y || b.y + rad > L.y + L.h) {
        problems.push(`${b.id} body outside the frame`);
      }
    }
    // 2. no label overlaps another site's label
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], c = boxes[j];
      if (a.id === c.id) continue;
      if (a.x0 < c.x1 && c.x0 < a.x1 && a.y0 < c.y1 && c.y0 < a.y1) {
        problems.push(`label ${a.id}.${a.kind} × ${c.id}.${c.kind}`);
      }
    }
    // 3. clicks must be unambiguous, and nothing may hide in the Sun
    let minSep = Infinity, pair = '';
    for (let i = 0; i < L.bodies.length; i++) for (let j = i + 1; j < L.bodies.length; j++) {
      const d = Math.hypot(L.bodies[i].x - L.bodies[j].x, L.bodies[i].y - L.bodies[j].y);
      if (d < minSep) { minSep = d; pair = L.bodies[i].id + '/' + L.bodies[j].id; }
    }
    if (minSep < L.hit) problems.push(`${pair} only ${minSep.toFixed(0)}px apart (click radius ${L.hit.toFixed(0)})`);
    const inSun = L.bodies.filter(b => b.r < 22 * L.scale + 6).map(b => b.id);
    if (inSun.length) problems.push(`inside the Sun's glow: ${inSun.join(', ')}`);

    console.log(`  ${era.padEnd(5)} panel ${L.w}×${L.h} at (${L.x},${L.y}) · scale ${L.scale.toFixed(2)} · ` +
      `font ${L.fs}px · maxR ${L.maxR.toFixed(0)} · squash ${L.bodies[0].squash.toFixed(2)} · ` +
      `closest ${pair} ${minSep.toFixed(0)}px`);
    if (verbose) {
      for (const b of [...L.bodies].sort((a, c) => a.r - c.r)) {
        console.log(`         ${b.id.padEnd(8)} r=${b.r.toFixed(0).padStart(4)}  (${b.x.toFixed(0)}, ${b.y.toFixed(0)})`);
      }
    }
    if (problems.length) { failures++; console.log('        FAIL: ' + problems.join('\n              ')); }
    else console.log('        PASS');
  }
}

console.log(failures ? `\n${failures} configuration(s) FAILED` : '\nall configurations fit');
process.exit(failures ? 1 : 0);
