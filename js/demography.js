/* SpaceExpander — demography.js
   Cohort-based population model shared by colonies and generation ships.

   A population is a plain array of SE.BALANCE.demography.cohorts numbers:
   people in 5-year age bands (0-4, 5-9, … 95-99). Everything demographic is
   EMERGENT from three processes each tick:

     • Births  — fertile women × TFR / fertileSpanYears.
                 TFR ("kids per family") ranges tfrMin..tfrMax with wellbeing:
                 happy, healthy, well-fed frontiers boom; miserable ones don't.
     • Deaths  — age-specific annual mortality (infants slightly fragile,
                 exponential senescence in old age), multiplied by famine.
     • Aging   — 1/cohortYears of each band flows to the next per year.

   Balance knobs live in SE.BALANCE.demography. Arrays are JSON-safe, so
   saves need no special handling. */
'use strict';
(function (SE) {

  const demo = {};
  SE.demo = demo;

  const D = () => SE.BALANCE.demography;

  demo.blank = function () {
    return new Array(D().cohorts).fill(0);
  };

  demo.total = function (d) {
    let t = 0;
    for (let i = 0; i < d.length; i++) t += d[i];
    return t;
  };

  demo.count = function (d, fromCohort, toCohort) {
    let t = 0;
    for (let i = fromCohort; i <= toCohort && i < d.length; i++) t += d[i];
    return t;
  };

  // Volunteer settlers boarding a ship: young-adult heavy, some children.
  demo.settlers = function (n) {
    const B = D();
    const d = demo.blank();
    const [kids, young, adult] = B.settlerAgeMix;
    // children spread over 0-14 (cohorts 0-2)
    for (let c = 0; c <= 2; c++) d[c] += n * kids / 3;
    // young adults 15-34 (cohorts 3-6)
    for (let c = 3; c <= 6; c++) d[c] += n * young / 4;
    // adults 35-49 (cohorts 7-9)
    for (let c = 7; c <= 9; c++) d[c] += n * adult / 3;
    return d;
  };

  // A rough settled-population pyramid (used for merges where no ship demo
  // exists, e.g. legacy saves or debug spawns).
  demo.settled = function (n) {
    const d = demo.blank();
    let weight = 0;
    const w = [];
    for (let c = 0; c < d.length; c++) {
      const wc = Math.exp(-c * 0.16);
      w.push(wc); weight += wc;
    }
    for (let c = 0; c < d.length; c++) d[c] = n * w[c] / weight;
    return d;
  };

  // Total fertility rate (kids per family) from wellbeing 0..1.
  demo.tfr = function (wellbeing) {
    const B = D();
    const w = SE.clamp(wellbeing, 0, 1);
    return B.tfrMin + (B.tfrMax - B.tfrMin) * Math.pow(w, B.tfrCurve);
  };

  // Instantaneous per-year rates — used by tick() and by the UI.
  // opts: { wellbeing 0..1, hunger 0..1, mortalityMult (default 1) }
  demo.rates = function (d, opts) {
    const B = D();
    const hunger = SE.clamp(opts.hunger || 0, 0, 1);
    const tfr = demo.tfr(opts.wellbeing) * (1 - B.starvationFertilityLoss * hunger);
    const fertileWomen = demo.count(d, B.fertileFromCohort, B.fertileToCohort) * B.femaleFrac;
    const birthsPerYr = fertileWomen * tfr / B.fertileSpanYears;
    const mMult = opts.mortalityMult || 1;
    const mAdd = B.starvationMortalityAdd * hunger; // famine kills all ages
    let deathsPerYr = 0;
    for (let c = 0; c < d.length; c++) {
      deathsPerYr += d[c] * (B.baseMortality[c] * mMult + mAdd);
    }
    // the oldest cohort aging out counts as deaths of old age
    deathsPerYr += d[d.length - 1] / B.cohortYears;
    return { birthsPerYr, deathsPerYr, tfr, mMult, mAdd };
  };

  // Advance the population dt years in place. Returns {births, deaths}.
  // opts as demo.rates, plus optional birthCap: hard ceiling on total pop
  // (ship hulls). Births beyond the cap simply don't happen.
  demo.tick = function (d, dt, opts) {
    const B = D();
    const r = demo.rates(d, opts);

    // deaths (per cohort, from the pre-tick snapshot)
    let deaths = 0;
    const snapshot = d.slice();
    for (let c = 0; c < d.length; c++) {
      const dying = Math.min(snapshot[c] * (B.baseMortality[c] * r.mMult + r.mAdd) * dt, d[c]);
      d[c] -= dying;
      deaths += dying;
    }

    // aging: flow between cohorts, oldest cohort ages out (dies)
    const flowFrac = Math.min(1, dt / B.cohortYears);
    let carry = 0;
    for (let c = 0; c < d.length; c++) {
      const out = d[c] * flowFrac;
      d[c] += carry - out;
      carry = out;
    }
    deaths += carry; // >99s

    // births
    let births = r.birthsPerYr * dt;
    if (opts.birthCap !== undefined) {
      births = Math.max(0, Math.min(births, opts.birthCap - demo.total(d)));
    }
    d[0] += births;

    return { births, deaths };
  };

  // Proportional catastrophe deaths (plagues, disasters). Returns lives lost.
  demo.kill = function (d, frac) {
    frac = SE.clamp(frac, 0, 1);
    let lost = 0;
    for (let c = 0; c < d.length; c++) {
      const dying = d[c] * frac;
      d[c] -= dying;
      lost += dying;
    }
    return lost;
  };

  demo.addBirths = function (d, n) {
    d[0] += Math.max(0, n);
  };

  demo.merge = function (dst, src) {
    for (let c = 0; c < dst.length && c < src.length; c++) dst[c] += src[c];
    return dst;
  };

  // Remove n people proportionally; returns the removed group as a new demo.
  demo.split = function (d, n) {
    const total = demo.total(d);
    const out = demo.blank();
    if (total <= 0 || n <= 0) return out;
    const frac = Math.min(1, n / total);
    for (let c = 0; c < d.length; c++) {
      out[c] = d[c] * frac;
      d[c] -= out[c];
    }
    return out;
  };

  // Repair/migrate: ensure a demo array exists on an object that has a
  // numeric population/colonists count (legacy saves).
  demo.ensure = function (obj, countKey, kind) {
    const n = obj[countKey] || 0;
    if (!Array.isArray(obj.demo) || obj.demo.length !== D().cohorts) {
      obj.demo = (kind === 'settlers') ? demo.settlers(n) : demo.settled(n);
    }
    return obj.demo;
  };

})(window.SE);
