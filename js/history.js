/* SpaceExpander — history.js
   Long-horizon memory: yearly statistical samples (for the Chronicle tab's
   graphs and, later, the Phase-5 legacy screen) and the persistent
   chronicle of milestones/perils/launches (the rolling 400-entry log
   forgets; the chronicle doesn't).

   Sampling is adaptive: one sample per game-year until `maxSamples`, then
   the series is decimated 2× and the interval doubles — so a thousand-year
   (or ten-thousand-year) game keeps a bounded, evenly-spaced record.
   All arrays are parallel, indexed together, and saved with the game. */
'use strict';
(function (SE) {

  const BH = () => SE.BALANCE.history;

  SE.initHistory = function (state) {
    state.history = {
      interval: BH().sampleYears,
      nextYear: state.year,
      years: [], earth: [], off: [], cols: [], res: [],
    };
  };

  // Which log kinds are worth remembering for a thousand years.
  SE.CHRONICLE_KINDS = ['milestone', 'danger', 'launch'];

  // Called by SE.log — keeps the permanent record alongside the rolling log.
  SE.chronicleCapture = function (state, entry) {
    if (!state.chronicle) return;
    if (!SE.CHRONICLE_KINDS.includes(entry.kind)) return;
    state.chronicle.push(entry);
    const max = BH().chronicleMax;
    if (state.chronicle.length > max) state.chronicle.splice(0, state.chronicle.length - max);
  };

  SE.tickHistory = function (state) {
    const H = state.history;
    if (!H) return;
    while (state.year >= H.nextYear - 1e-9) {
      const rates = SE.earthRates(state);
      H.years.push(Math.round(H.nextYear * 10) / 10);
      H.earth.push(state.earthPop);
      H.off.push(SE.totalOffworldPop(state));
      H.cols.push(state.colonies.length);
      H.res.push(rates.research);
      H.nextYear += H.interval;
      if (H.years.length > BH().maxSamples) decimate(H);
    }
  };

  function decimate(H) {
    const keep = (arr) => arr.filter((_, i) => i % 2 === 0);
    H.years = keep(H.years); H.earth = keep(H.earth); H.off = keep(H.off);
    H.cols = keep(H.cols); H.res = keep(H.res);
    H.interval *= 2;
    H.nextYear = H.years[H.years.length - 1] + H.interval;
  }

})(window.SE);
