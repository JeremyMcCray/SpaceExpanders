/* SpaceExpander — util.js
   Global namespace + helpers. Loaded first. */
'use strict';
window.SE = window.SE || {};

(function (SE) {

  // ---- Seeded RNG (mulberry32) ----
  SE.makeRng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  SE.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  SE.lerp = (a, b, t) => a + (b - a) * t;
  SE.dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  SE.pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

  SE.weightedPick = function (rng, items) {
    // items: [{w: weight, ...}]
    let total = 0;
    for (const it of items) total += it.w;
    let r = rng() * total;
    for (const it of items) { r -= it.w; if (r <= 0) return it; }
    return items[items.length - 1];
  };

  // ---- Formatting ----
  SE.fmtNum = function (n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e9) return (n / 1e9).toFixed(abs >= 1e10 ? 1 : 2) + 'B';
    if (abs >= 1e6) return (n / 1e6).toFixed(abs >= 1e7 ? 1 : 2) + 'M';
    if (abs >= 1e4) return (n / 1e3).toFixed(1) + 'k';
    if (abs >= 100) return Math.round(n).toLocaleString();
    if (abs >= 10) return (Math.round(n * 10) / 10).toString();
    return (Math.round(n * 100) / 100).toString();
  };

  SE.fmtYear = function (y) {
    return Math.floor(y).toString();
  };

  SE.fmtDate = function (y) {
    const yr = Math.floor(y);
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const m = Math.floor((y - yr) * 12);
    return months[SE.clamp(m,0,11)] + ' ' + yr;
  };

  SE.fmtDur = function (years) {
    if (years >= 1000) return (years / 1000).toFixed(1) + ' millennia';
    if (years >= 2) return Math.round(years) + ' yrs';
    if (years >= 1) return years.toFixed(1) + ' yrs';
    return Math.max(1, Math.round(years * 12)) + ' months';
  };

  // Game-years per real second → a compact pace label. The slider is
  // continuous, so this has to read well at any value, not just the detents.
  SE.fmtSpeed = function (yrsPerSec) {
    if (yrsPerSec <= 0) return 'paused';
    if (yrsPerSec >= 10) return Math.round(yrsPerSec) + 'yr/s';
    if (yrsPerSec >= 1) return (Math.round(yrsPerSec * 10) / 10) + 'yr/s';
    const months = yrsPerSec * 12;
    if (months >= 1) return (months >= 10 ? Math.round(months) : Math.round(months * 10) / 10) + 'mo/s';
    const weeks = yrsPerSec * 52;
    return (weeks >= 10 ? Math.round(weeks) : Math.round(weeks * 10) / 10) + 'wk/s';
  };

  SE.fmtLy = function (ly) {
    return (ly < 10 ? ly.toFixed(1) : Math.round(ly)) + ' ly';
  };

  SE.fmtPct = (v) => Math.round(v * 100) + '%';

  SE.escapeHtml = function (s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  };

  SE.uid = (function () { let n = 1; return () => 'id' + (n++) + '_' + Math.floor(Math.random() * 1e6); })();

})(window.SE);
