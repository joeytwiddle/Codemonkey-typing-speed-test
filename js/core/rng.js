/* ============================================================
   rng.js — seeded PRNG (mulberry32) + string-to-seed hashing.
   UMD: browser global `TSTRng` or Node export.
   ============================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TSTRng = factory();
})(typeof self !== "undefined" ? self : this, function () {
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // FNV-1a: lets a user type a memorable seed word like "dvorak-test"
  function seedFromString(str) {
    let h = 2166136261;
    let s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // deterministic uniform integer in [0, n)
  function intOf(rand, n) { return Math.floor(rand() * n); }

  return { mulberry32: mulberry32, seedFromString: seedFromString, intOf: intOf };
});
