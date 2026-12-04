/* ============================================================
   metrics.js — derives every score from the raw keystroke log,
   so any view (percentile, window size) can be recomputed later.
   keyLog entry: { t: ms since first keystroke, expected: string,
   produced: string, correct: bool } or { t, type: "backspace" }.
   UMD: browser global `TSTMetrics` or Node export.
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TSTMetrics = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var DEFAULTS = { window: 2, step: 0.5, percentile: 0.3 };

  // rolling-window samples; window clipped at the end of the run
  function windowSamples(keyLog, elapsedSec, opts) {
    opts = opts || {};
    var W = Math.max(0.25, opts.window || DEFAULTS.window);
    var step = Math.max(0.05, opts.step || DEFAULTS.step);
    var chars = keyLog.filter(function (k) { return !k.type; });
    var samples = [];
    if (elapsedSec <= 0) return samples;
    // run shorter than one window: a single clipped window
    if (elapsedSec < W) {
      if (elapsedSec < 0.25) return samples;
      return [oneSample(chars, 0, elapsedSec)];
    }
    // full windows only
    for (var t0 = 0; t0 <= elapsedSec - 1e-9; t0 += step) {
      var dur = Math.min(W, elapsedSec - t0);
      if (dur < W - 1e-9) break;
      if (dur < 0.25) break;
      samples.push(oneSample(chars, t0, dur));
    }
    return samples;
  }

  function oneSample(chars, t0, dur) {
    var tEnd = (t0 + dur) * 1000;
    var correct = 0, total = 0;
    for (var i = 0; i < chars.length; i++) {
      var k = chars[i];
      if (k.t >= t0 * 1000 && k.t < tEnd) {
        total++;
        if (k.correct) correct++;
      }
    }
    return {
      t: t0,
      wpm: correct * 12 / dur,
      cpm: correct * 60 / dur,
      raw: total * 12 / dur,
      correct: correct,
      total: total
    };
  }

  // average of the top `percentile` fraction of samples, sorted desc by field
  function topAverage(samples, field, percentile) {
    if (!samples.length) return 0;
    var p = Math.min(1, Math.max(0.01, percentile || DEFAULTS.percentile));
    var n = Math.max(1, Math.ceil(samples.length * p));
    var sorted = samples.map(function (s) { return s[field]; }).sort(function (a, b) { return b - a; });
    var sum = 0;
    for (var i = 0; i < n; i++) sum += sorted[i];
    return sum / n;
  }

  function consistencyOf(samples) {
    var vals = samples.map(function (s) { return s.raw; }).filter(function (v) { return v > 0; });
    if (vals.length < 2) return 100;
    var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    if (mean === 0) return 0;
    var variance = vals.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / vals.length;
    var cv = Math.sqrt(variance) / mean;
    return Math.max(0, Math.min(100, (1 - cv) * 100));
  }

  function perKeyErrors(keyLog) {
    var map = {};
    keyLog.forEach(function (k) {
      if (k.type || k.expected === undefined) return;
      var e = map[k.expected] || (map[k.expected] = { correct: 0, incorrect: 0 });
      if (k.correct) e.correct++; else e.incorrect++;
    });
    return map;
  }

  // full analysis of one run; every number recomputable from keyLog + opts
  function analyze(keyLog, elapsedSec, opts) {
    opts = opts || {};
    var chars = keyLog.filter(function (k) { return !k.type; });
    var correct = chars.filter(function (k) { return k.correct; }).length;
    var total = chars.length;
    var samples = windowSamples(keyLog, elapsedSec, opts);
    var m = elapsedSec / 60;
    return {
      elapsed: elapsedSec,
      netWpm: m > 0 ? (correct / 5) / m : 0,
      rawWpm: m > 0 ? (total / 5) / m : 0,
      cpm: m > 0 ? correct / m : 0,
      acc: total > 0 ? (correct / total) * 100 : 100,
      consistency: consistencyOf(samples),
      samples: samples,
      topWpm: topAverage(samples, "wpm", opts.percentile),
      topCpm: topAverage(samples, "cpm", opts.percentile),
      correct: correct,
      total: total,
      perKey: perKeyErrors(keyLog)
    };
  }

  return {
    analyze: analyze,
    windowSamples: windowSamples,
    topAverage: topAverage,
    consistencyOf: consistencyOf,
    perKeyErrors: perKeyErrors,
    DEFAULTS: DEFAULTS
  };
});
