/* ============================================================
   corpus.js — builds the target text for a run.
   Modes: word lists (random or seeded) and pasted custom text.
   UMD: browser global `TSTCorpus` or Node export.
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./rng.js"), require("./english-words.js"));
  } else {
    root.TSTCorpus = factory(root.TSTRng, root.ENGLISH_WORDS_1K);
  }
})(typeof self !== "undefined" ? self : this, function (Rng, english1k) {
  var LISTS = { "english1k": english1k };

  function registerList(id, words) { LISTS[id] = words; }
  function listIds() { return Object.keys(LISTS); }

  function normalizeText(text) {
    return String(text)
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, " ")
      .split("\n").map(function (l) { return l.trim(); })
      .filter(function (l) { return l.length > 0; })
      .join("\n");
  }

  // words: { list, count, seed (null = random each call) }
  function wordsText(opts, rngSeed) {
    var pool = LISTS[opts.list] || LISTS["english1k"];
    var rand = Rng.mulberry32(rngSeed === null || rngSeed === undefined ? (Math.random() * 4294967296) >>> 0 : rngSeed);
    var out = [];
    for (var i = 0; i < opts.count; i++) out.push(pool[Rng.intOf(rand, pool.length)]);
    return out.join(" ");
  }

  // corpus descriptor -> target text. Returns { text, seedUsed }
  function build(corpus) {
    corpus = corpus || {};
    if (corpus.mode === "text") return { text: normalizeText(corpus.text || ""), seedUsed: null };
    var seed = corpus.seed === undefined || corpus.seed === null || corpus.seed === ""
      ? (Math.random() * 4294967296) >>> 0
      : (typeof corpus.seed === "string" ? Rng.seedFromString(corpus.seed) : corpus.seed >>> 0);
    var count = Math.max(10, corpus.count || 300);
    return { text: wordsText({ list: corpus.list, count: count }, seed), seedUsed: seed >>> 0 };
  }

  return { build: build, normalizeText: normalizeText, registerList: registerList, listIds: listIds };
});
