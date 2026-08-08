/* SpaceExpander — galaxy.js
   Procedural galaxy generation from a seed. */
'use strict';
(function (SE) {

  SE.generateGalaxy = function (seed) {
    const rng = SE.makeRng(seed);
    const stars = [];
    const usedNames = new Set();
    const S = SE.CONST.LY_SCALE;

    // Sol
    stars.push({
      id: 0, name: 'Sol', cls: 'G', x: 0, y: 0, distLy: 0,
      hab: 1, res: 1, haz: 0.2, world: 'rocky',
      surveyed: true, known: true, isSol: true,
    });

    // Real nearby stars at their true distances, random bearing
    for (const rs of SE.REAL_STARS) {
      const ang = rng() * Math.PI * 2;
      stars.push({
        id: stars.length,
        name: rs.name,
        cls: rs.cls,
        x: Math.cos(ang) * rs.dist * S,
        y: Math.sin(ang) * rs.dist * S,
        distLy: rs.dist,
        hab: rs.hab, res: rs.res, haz: rs.haz, world: rs.world,
        surveyed: false, known: false, real: true,
      });
      usedNames.add(rs.name);
    }

    // Procedural stars from ~14 ly out to 260 ly
    const classItems = Object.entries(SE.STAR_CLASSES).map(([k, v]) => ({ key: k, w: v.w }));
    const worldKeys = Object.keys(SE.WORLD_TYPES);
    const N = 150;
    for (let i = 0; i < N; i++) {
      // bias density outward (area grows with r) but keep some near
      const t = rng();
      const dist = 14 + Math.pow(t, 0.7) * 246; // 14..260 ly
      const ang = rng() * Math.PI * 2;
      const cls = SE.weightedPick(rng, classItems).key;

      let name;
      do {
        if (rng() < 0.55) {
          name = SE.pick(rng, SE.NAME_PREFIX) + SE.pick(rng, SE.NAME_SUFFIX);
        } else {
          name = SE.pick(rng, SE.CAT_PREFIX) + '-' + (1000 + Math.floor(rng() * 9000));
        }
      } while (usedNames.has(name));
      usedNames.add(name);

      // habitability influenced by class
      const clsHabBase = { G: 0.45, K: 0.4, F: 0.28, M: 0.24, A: 0.1, B: 0.06, O: 0.03, D: 0.04 }[cls] || 0.2;
      const hab = SE.clamp(clsHabBase + (rng() - 0.35) * 0.6, 0.01, 0.92);
      const world = hab > 0.5 ? SE.pick(rng, ['ocean', 'rocky', 'rocky']) :
                    hab > 0.25 ? SE.pick(rng, ['rocky', 'desert', 'ice']) :
                    SE.pick(rng, ['barren', 'ice', 'desert', 'barren']);

      stars.push({
        id: stars.length,
        name, cls,
        x: Math.cos(ang) * dist * S,
        y: Math.sin(ang) * dist * S,
        distLy: dist,
        hab,
        res: 0.6 + rng() * 1.3,
        haz: 0.5 + rng() * 1.4,
        world,
        surveyed: false, known: false,
      });
    }

    // De-overlap pass (simple relaxation so labels don't stack)
    for (let iter = 0; iter < 3; iter++) {
      for (let a = 1; a < stars.length; a++) {
        for (let b = a + 1; b < stars.length; b++) {
          const sa = stars[a], sb = stars[b];
          const dx = sb.x - sa.x, dy = sb.y - sa.y;
          const d = Math.hypot(dx, dy);
          const minD = 20;
          if (d > 0 && d < minD) {
            const push = (minD - d) / 2;
            const ux = dx / d, uy = dy / d;
            sa.x -= ux * push; sa.y -= uy * push;
            sb.x += ux * push; sb.y += uy * push;
          }
        }
      }
    }
    // recompute distances after relaxation (keep Sol exact at 0,0)
    for (const s of stars) {
      if (!s.isSol) s.distLy = Math.hypot(s.x, s.y) / S;
    }

    return stars;
  };

  // =================================================================
  // FOG OF WAR — what is on the chart, and what the chart can say
  // =================================================================
  // Three states, and only two of them are visible to the player:
  //   unknown   — not on the chart at all. Cannot be selected or targeted.
  //   known     — catalogued: name, class, distance. NOTHING about its worlds.
  //   surveyed  — a probe (or a landfall) has been there: hab, res, world type.
  // Knowledge is MONOTONIC — a system never falls back off the chart — which
  // is what lets the per-tick update walk only the shrinking unknown set.

  SE.starKnown = function (star) { return !!(star.known || star.surveyed || star.isSol); };

  // Everywhere humanity can look FROM, and how far each vantage point sees.
  // Every radius scales with Communications tech (fx.telescope), so the
  // horizon grows both by exploring and by researching.
  SE.observatories = function (state) {
    const B = SE.BALANCE.survey;
    const m = (state.effects && state.effects.telescope) || 1;
    // Sol's own bubble also carries whatever instruments the SOLAR SYSTEM
    // has been given — the Kuiper arrays sit at the far edge of Sol with no
    // sun to squint through (js/sol.js, site fx `telescope`). It widens Sol's
    // horizon only: a probe's flyby out at Ross 128 is unaffected.
    const obs = [{ x: 0, y: 0, ly: SE.telescopeRange(state) }];
    const colonies = state.colonies || [];
    for (const s of state.stars) {
      if (s.isSol || !s.surveyed) continue;
      // A colony builds real observatories; a probe's flyby leaves a deep
      // field and a much better parallax baseline than Earth ever had.
      const settled = colonies.some(c => c.starId === s.id);
      obs.push({ x: s.x, y: s.y, ly: (settled ? B.colonyTelescopeLy : B.probeDetectLy) * m });
    }
    // Watchtowers (js/works.js, station fx `watch`): purpose-built eyes at
    // another star. Unlike the three radii above, theirs is not a constant —
    // it is whatever was CONSTRUCTED there, which is why a Far Horizon Array
    // is the only instrument that can put the far half of the galaxy on the
    // chart. Note a tower can stand at an UNSURVEYED system, so this is a
    // separate pass, not a bigger number in the loop above.
    if (SE.worksWatchers) {
      for (const wch of SE.worksWatchers(state)) obs.push({ x: wch.x, y: wch.y, ly: wch.ly * m });
    }
    return obs;
  };

  // Sol's own horizon, in light-years — drawn on the map, quoted in the panel.
  // Communications tech multiplies every vantage point; Sol's deep-space
  // arrays (SE.solFx().telescope) multiply this one.
  SE.telescopeRange = function (state) {
    const tech = (state.effects && state.effects.telescope) || 1;
    const solar = SE.solFx ? SE.solFx(state).telescope : 1;
    return SE.BALANCE.survey.telescopeLy * tech * solar;
  };

  // Adds newly-visible systems to the chart. RNG-free (pure geometry), so it
  // is safe to call every tick and adds no draws to the harness stream.
  SE.updateStarKnowledge = function (state, silent) {
    const unknown = state.stars.filter(s => !SE.starKnown(s));
    if (!unknown.length) return 0;
    const S = SE.CONST.LY_SCALE;
    const obs = SE.observatories(state);
    const found = [];
    for (const star of unknown) {
      for (const o of obs) {
        if (Math.hypot(star.x - o.x, star.y - o.y) <= o.ly * S) {
          star.known = true;
          found.push(star);
          break;
        }
      }
    }
    if (found.length && !silent) {
      const names = found.slice(0, 3).map(s => s.name).join(', ');
      const more = found.length > 3 ? ` and ${found.length - 3} more` : '';
      SE.log(state, 'good', `📡 The chart grows: ${found.length} new system${found.length > 1 ? 's' : ''} catalogued — ${names}${more}.`);
      SE.notify(state, `${found.length} new system${found.length > 1 ? 's' : ''} charted`, 'good');
    }
    return found.length;
  };

  // The ONLY thing a telescope can honestly say about an unvisited system:
  // its spectral class, and what that class usually implies. `star.hab` is
  // deliberately not read here — guessing a number would make probes
  // optional, and probing is the game.
  const CLASS_PRIOR = {
    G: 'sunlike — temperate worlds are plausible here',
    K: 'orange dwarf — patient, long-lived light',
    F: 'hot and bright — a narrow comfortable band',
    M: 'red dwarf — dim and flare-prone; anyone\'s guess',
    A: 'brilliant and short-lived — worlds unlikely to have settled',
    B: 'blue giant — a hard radiation environment',
    O: 'a furnace; nothing endures close in',
    D: 'white dwarf — the ashes of a dead star',
  };
  SE.starPrior = function (star) { return CLASS_PRIOR[star.cls] || 'poorly resolved at this range'; };

})(window.SE);
