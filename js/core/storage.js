/* ============================================================
   storage.js — the results store. Keeps full run records
   (including the raw keystroke log) so views can be recomputed.
   Backend is any object with getItem/setItem (localStorage or a
   test double). UMD: browser global `TSTStorage` or Node export.
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TSTStorage = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var DEFAULT_KEY = "tst-results";

  function create(backend, key) {
    key = key || DEFAULT_KEY;

    function load() {
      try {
        var arr = JSON.parse(backend.getItem(key));
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    }
    function save(runs) {
      try { backend.setItem(key, JSON.stringify(runs)); } catch (e) {}
    }

    function list() { return load(); } // newest first (unshift on add)

    function add(run) {
      var runs = load();
      run.id = run.id || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
      runs.unshift(run);
      save(runs);
      return run;
    }

    function remove(id) {
      var runs = load();
      var next = runs.filter(function (r) { return r.id !== id; });
      save(next);
      return next.length !== runs.length;
    }

    function removeByName(name) {
      var runs = load();
      var next = runs.filter(function (r) { return r.testName !== name; });
      save(next);
      return runs.length - next.length;
    }

    function names() {
      var seen = {}, out = [];
      load().forEach(function (r) {
        var n = r.testName || "";
        if (!(n in seen)) { seen[n] = true; out.push(n); }
      });
      return out;
    }

    function exportJSON() { return JSON.stringify({ version: 1, results: load() }, null, 2); }

    // merge=true keeps existing runs and skips duplicates by id; false replaces
    function importJSON(text, merge) {
      var data = JSON.parse(text);
      var incoming = data && Array.isArray(data.results) ? data.results : [];
      var existing = merge ? load() : [];
      var byId = {};
      existing.forEach(function (r) { byId[r.id] = true; });
      var added = 0;
      incoming.forEach(function (r) {
        if (r && typeof r === "object" && !byId[r.id]) { existing.unshift(r); byId[r.id] = true; added++; }
      });
      existing.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
      save(existing);
      return { added: added, total: existing.length };
    }

    function exportCSV() {
      var rows = ["id,date,test_name,corpus_mode,corpus_seed,duration_s,elapsed_s,wpm,raw_wpm,cpm,top_wpm,top_cpm,accuracy,consistency"];
      load().forEach(function (r) {
        var d = r.derived || {};
        rows.push([
          r.id, new Date(r.date || 0).toISOString(), csvField(r.testName),
          r.corpus && r.corpus.mode || "", r.corpus && r.corpus.seed != null ? r.corpus.seed : "",
          r.duration || "", round(r.elapsed || 0),
          round(d.netWpm), round(d.rawWpm), round(d.cpm), round(d.topWpm), round(d.topCpm),
          round(d.acc), round(d.consistency)
        ].join(","));
      });
      return rows.join("\n");

      function csvField(s) {
        s = String(s == null ? "" : s);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }
      function round(v) { return typeof v === "number" && isFinite(v) ? Math.round(v * 100) / 100 : ""; }
    }

    return {
      list: list, add: add, remove: remove, removeByName: removeByName, names: names,
      exportJSON: exportJSON, importJSON: importJSON, exportCSV: exportCSV
    };
  }

  return { create: create, DEFAULT_KEY: DEFAULT_KEY };
});
