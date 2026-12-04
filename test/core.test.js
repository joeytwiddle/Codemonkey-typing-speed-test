"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const Rng = require("../js/core/rng.js");
const Corpus = require("../js/core/corpus.js");
const Metrics = require("../js/core/metrics.js");
const Storage = require("../js/core/storage.js");

// ---- helpers ---------------------------------------------------------------
// keystroke log of n correct chars typed at a steady wpm starting at t=0
function steadyLog(wpm, seconds, startSec = 0) {
  const msPerChar = 60000 / (wpm * 5);
  const log = [];
  const n = Math.floor(((seconds) * 1000) / msPerChar);
  for (let i = 0; i < n; i++) {
    log.push({ t: Math.round(startSec * 1000 + i * msPerChar), expected: "x", produced: "x", correct: true });
  }
  return log;
}

// ---- rng -------------------------------------------------------------------
test("rng: same seed gives identical sequence", () => {
  const a = Rng.mulberry32(12345), b = Rng.mulberry32(12345);
  const seqA = [a(), a(), a()], seqB = [b(), b(), b()];
  assert.deepStrictEqual(seqA, seqB);
});

test("rng: different seeds differ", () => {
  const a = Rng.mulberry32(1)(), b = Rng.mulberry32(2)();
  assert.notStrictEqual(a, b);
});

test("rng: seedFromString is deterministic", () => {
  assert.strictEqual(Rng.seedFromString("dvorak"), Rng.seedFromString("dvorak"));
  assert.notStrictEqual(Rng.seedFromString("dvorak"), Rng.seedFromString("colemak"));
});

test("rng: intOf stays in range", () => {
  const r = Rng.mulberry32(7);
  for (let i = 0; i < 1000; i++) {
    const v = Rng.intOf(r, 1000);
    assert.ok(v >= 0 && v < 1000);
  }
});

// ---- corpus ----------------------------------------------------------------
test("corpus: seeded build is repeatable", () => {
  const a = Corpus.build({ mode: "words", list: "english1k", count: 100, seed: 42 });
  const b = Corpus.build({ mode: "words", list: "english1k", count: 100, seed: 42 });
  assert.strictEqual(a.text, b.text);
  assert.strictEqual(a.seedUsed, b.seedUsed);
});

test("corpus: different seeds give different text", () => {
  const a = Corpus.build({ mode: "words", list: "english1k", count: 100, seed: 1 });
  const b = Corpus.build({ mode: "words", list: "english1k", count: 100, seed: 2 });
  assert.notStrictEqual(a.text, b.text);
});

test("corpus: seed string is hashed deterministically", () => {
  const a = Corpus.build({ mode: "words", count: 50, seed: "layout-a" });
  const b = Corpus.build({ mode: "words", count: 50, seed: "layout-a" });
  assert.strictEqual(a.text, b.text);
});

test("corpus: text mode normalizes tabs and trailing whitespace", () => {
  const r = Corpus.build({ mode: "text", text: "  hello\tworld  \n\nfoo   \n" });
  assert.strictEqual(r.text, "hello world\nfoo");
});

// ---- metrics ---------------------------------------------------------------
test("metrics: steady 60 wpm gives ~60 in every window and top-30% ≈ 60", () => {
  const log = steadyLog(60, 30);
  const r = Metrics.analyze(log, 30, { window: 2, step: 0.5, percentile: 0.3 });
  assert.ok(Math.abs(r.topWpm - 60) < 1, "topWpm was " + r.topWpm);
  assert.ok(Math.abs(r.topCpm - 300) < 5, "topCpm was " + r.topCpm);
  assert.strictEqual(r.samples.length, 57); // t0 = 0 .. 28.5 step 0.5
});

test("metrics: two-speed run puts the fast half in the top-30%", () => {
  const log = steadyLog(60, 15).concat(steadyLog(120, 15, 15));
  const r = Metrics.analyze(log, 30, { window: 2, step: 0.5, percentile: 0.3 });
  assert.ok(Math.abs(r.topWpm - 120) < 1, "topWpm was " + r.topWpm);
  // whole-run net wpm is the midpoint
  assert.ok(Math.abs(r.netWpm - 90) < 2, "netWpm was " + r.netWpm);
});

test("metrics: window size is configurable", () => {
  const log = steadyLog(60, 30);
  const r = Metrics.analyze(log, 30, { window: 5, step: 0.5, percentile: 0.3 });
  assert.strictEqual(r.samples.length, 51); // t0 = 0 .. 25
  assert.ok(Math.abs(r.topWpm - 60) < 1);
});

test("metrics: percentile is configurable", () => {
  const log = steadyLog(60, 15).concat(steadyLog(120, 15, 15));
  const all = Metrics.analyze(log, 30, { percentile: 1 });
  assert.ok(all.topWpm < 95, "100% top should average both halves, was " + all.topWpm);
  const ten = Metrics.analyze(log, 30, { percentile: 0.1 });
  assert.ok(Math.abs(ten.topWpm - 120) < 1);
});

test("metrics: accuracy and char counts ignore backspaces", () => {
  const log = steadyLog(60, 5);
  log.push({ t: 4500, type: "backspace" });
  log.push({ t: 4600, expected: "y", produced: "z", correct: false });
  const r = Metrics.analyze(log, 5, {});
  assert.strictEqual(r.total, log.length - 1);
  assert.ok(r.acc < 100);
  assert.strictEqual(r.perKey["y"].incorrect, 1);
  assert.strictEqual(r.perKey["x"].incorrect, 0);
});

test("metrics: empty log gives zeros without crashing", () => {
  const r = Metrics.analyze([], 0, {});
  assert.strictEqual(r.topWpm, 0);
  assert.strictEqual(r.acc, 100);
  assert.deepStrictEqual(r.samples, []);
});

test("metrics: consistency stays within 0..100", () => {
  const log = steadyLog(60, 15).concat(steadyLog(120, 15, 15));
  const r = Metrics.analyze(log, 30, {});
  assert.ok(r.consistency >= 0 && r.consistency <= 100, "was " + r.consistency);
});

test("metrics: run shorter than one window yields one clipped sample", () => {
  const log = steadyLog(60, 1); // 1s total, default window is 2s
  const r = Metrics.analyze(log, 1, {});
  assert.strictEqual(r.samples.length, 1);
  assert.ok(Math.abs(r.topWpm - 60) < 1, "topWpm was " + r.topWpm);
});

// ---- storage ---------------------------------------------------------------
function fakeBackend() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

function sampleRun(name, wpm, date) {
  return {
    id: "id-" + name + "-" + wpm,
    date: date,
    testName: name,
    corpus: { mode: "words", seed: 42 },
    duration: 30,
    elapsed: 30,
    keyLog: steadyLog(wpm, 30),
    derived: { netWpm: wpm, rawWpm: wpm, cpm: wpm * 5, topWpm: wpm, topCpm: wpm * 5, acc: 100, consistency: 95 }
  };
}

test("storage: add/list keeps newest first", () => {
  const s = Storage.create(fakeBackend());
  s.add(sampleRun("kb-a", 50, 1000));
  s.add(sampleRun("kb-a", 60, 2000));
  const runs = s.list();
  assert.strictEqual(runs.length, 2);
  assert.strictEqual(runs[0].derived.netWpm, 60);
});

test("storage: remove and removeByName", () => {
  const s = Storage.create(fakeBackend());
  s.add(sampleRun("kb-a", 50, 1000));
  s.add(sampleRun("kb-b", 60, 2000));
  s.add(sampleRun("kb-b", 70, 3000));
  assert.strictEqual(s.remove("id-kb-a-50"), true);
  assert.strictEqual(s.remove("id-kb-a-50"), false);
  assert.strictEqual(s.removeByName("kb-b"), 2);
  assert.strictEqual(s.list().length, 0);
});

test("storage: export/import round-trip with merge dedup", () => {
  const s = Storage.create(fakeBackend());
  s.add(sampleRun("kb-a", 50, 1000));
  s.add(sampleRun("kb-b", 60, 2000));
  const json = s.exportJSON();

  const s2 = Storage.create(fakeBackend());
  const r1 = s2.importJSON(json, true);
  assert.strictEqual(r1.added, 2);
  const r2 = s2.importJSON(json, true); // same ids: skipped
  assert.strictEqual(r2.added, 0);
  assert.strictEqual(s2.list().length, 2);

  const s3 = Storage.create(fakeBackend());
  s3.add(sampleRun("kb-c", 80, 3000));
  const r3 = s3.importJSON(json, false); // replace
  assert.strictEqual(r3.added, 2);
  assert.strictEqual(s3.list().length, 2);
});

test("storage: CSV export has a header and quoted name fields", () => {
  const s = Storage.create(fakeBackend());
  s.add(sampleRun("kb, \"fast\"", 50, 1000));
  const csv = s.exportCSV();
  const lines = csv.split("\n");
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[0].startsWith("id,date,test_name"));
  assert.ok(lines[1].includes('"kb, ""fast"""'));
});
