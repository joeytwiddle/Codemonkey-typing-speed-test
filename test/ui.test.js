"use strict";
// DOM-level integration tests: load the real page in jsdom, drive the real
// engine with keyboard events, and verify the run record + results page.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function makeCtxStub() {
  // canvas 2d stub: every method a no-op
  return new Proxy({}, { get: () => () => {} });
}

function bootPage() {
  const dom = new JSDOM(html.replace(/<script src="https:.*?<\/script>/gs, ""), {
    runScripts: "outside-only",
    url: "http://localhost/",
    pretendToBeVisual: true
  });
  const w = dom.window;
  w.HTMLCanvasElement.prototype.getContext = () => makeCtxStub();
  // load scripts in dependency order
  const scripts = ["js/themes.js", "js/snippets.js",
    "js/snippets/javascript.js", "js/snippets/python.js", "js/snippets/typescript.js",
    "js/snippets/java.js", "js/snippets/cpp.js", "js/snippets/go.js", "js/snippets/rust.js",
    "js/snippets/sql.js", "js/snippets/bash.js", "js/snippets/quotes.js", "js/snippets/sprout.js",
    "js/core/english-words.js", "js/core/rng.js",
    "js/core/corpus.js", "js/core/metrics.js", "js/core/storage.js", "js/app.js"];
  for (const s of scripts) {
    const src = fs.readFileSync(path.join(ROOT, s), "utf8");
    w.eval(src);
  }
  w.document.dispatchEvent(new w.Event("DOMContentLoaded", { bubbles: true }));
  return dom;
}

function key(w, opts) {
  w.document.dispatchEvent(new w.KeyboardEvent("keydown", Object.assign({ bubbles: true }, opts)));
}

test("page boots: config bar built, display rendered with target text", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  assert.strictEqual(d.getElementById("value-group").children.length, 4); // 15/30/60/120
  const corpusSelect = d.getElementById("corpus-select");
  assert.ok(corpusSelect.textContent.includes("english 1k"));
  assert.ok(corpusSelect.textContent.includes("code: javascript"), "code snippet pool available");
  // switching corpus re-renders the display
  corpusSelect.value = "javascript";
  corpusSelect.dispatchEvent(new w.Event("change", { bubbles: true }));
  const codeText = d.getElementById("code-display").textContent;
  assert.ok(codeText.trim().length > 0, "code snippet rendered");
  w.close();
});

test("timer starts on first keystroke only", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  assert.strictEqual(d.querySelector(".live-bar").className.includes("dim"), true);
  key(w, { key: "h", code: "KeyH" });
  assert.strictEqual(d.querySelector(".live-bar").className.includes("dim"), false,
    "live bar activates on first keystroke");
  // modifier keys alone must not start the test
  const dom2 = bootPage();
  key(dom2.window, { key: "Shift", code: "ShiftLeft" });
  assert.strictEqual(dom2.window.document.querySelector(".live-bar").className.includes("dim"), true);
  dom.window.close();
  dom2.window.close();
});

// wraps performance.now so tests can advance virtual time between keystrokes
function virtualTime(w) {
  let offset = 0;
  const orig = w.performance.now.bind(w.performance);
  w.performance.now = () => orig() + offset;
  return {
    advance(ms) { offset += ms; },
    restore() { w.performance.now = orig; }
  };
}

test("typing a short custom text finishes the run and stores a full record", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  const vt = virtualTime(w);

  // create a tiny custom corpus through the real dialog
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "abc";
  d.getElementById("text-save").click();

  key(w, { key: "a", code: "KeyA" });
  vt.advance(400);
  key(w, { key: "b", code: "KeyB" });
  vt.advance(400);
  key(w, { key: "c", code: "KeyC" });
  vt.restore();

  assert.strictEqual(d.getElementById("results").hidden, false, "results shown");
  const runs = JSON.parse(w.localStorage.getItem("tst-results"));
  assert.strictEqual(runs.length, 1);
  const run = runs[0];
  assert.strictEqual(run.testName, "unnamed");
  assert.strictEqual(run.corpus.mode, "text");
  assert.strictEqual(run.keyLog.length, 3);
  assert.strictEqual(run.keyLog.filter((k) => k.correct).length, 3);
  assert.ok(run.elapsed >= 0 && run.elapsed < 30, "run anchored to first keystroke, not page load");
  assert.ok(run.derived.topWpm > 0, "top wpm derived: " + run.derived.topWpm);
  w.close();
});

test("mistyped keystrokes are logged as incorrect; backspace is not a char", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  const vt = virtualTime(w);
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "abc";
  d.getElementById("text-save").click();

  key(w, { key: "a", code: "KeyA" });   // correct
  vt.advance(300);
  key(w, { key: "x", code: "KeyX" });   // wrong char at 'b'
  key(w, { key: "Backspace", code: "Backspace" }); // undo it
  key(w, { key: "b", code: "KeyB" });   // correct
  key(w, { key: "c", code: "KeyC" });   // correct
  vt.restore();

  const run = JSON.parse(w.localStorage.getItem("tst-results"))[0];
  assert.strictEqual(run.keyLog.filter((k) => k.type === "backspace").length, 1);
  assert.strictEqual(run.keyLog.filter((k) => !k.type).length, 4, "backspace is not counted as a char");
  assert.strictEqual(run.derived.acc, 75); // 3/4 correct
  dom.window.close();
});

test("results page: list, per-row delete with undo, delete-all-for-name", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;

  function runOnce() {
    d.getElementById("custom-text-btn").click();
    d.getElementById("text-name").value = "tiny";
    d.getElementById("text-body").value = "abc";
    d.getElementById("text-save").click();
    key(w, { key: "a", code: "KeyA" });
    key(w, { key: "b", code: "KeyB" });
    key(w, { key: "c", code: "KeyC" });
    d.getElementById("next-btn").click();
  }
  runOnce();
  // second run under a named test
  d.getElementById("test-name").value = "kb-a";
  d.getElementById("test-name").dispatchEvent(new w.Event("input", { bubbles: true }));
  runOnce();

  d.getElementById("tab-history").click();
  assert.strictEqual(d.getElementById("history-screen").hidden, false);
  assert.strictEqual(d.getElementById("results-list").children.length, 2);

  // delete one row, then undo it
  d.querySelector(".rr-del").click();
  assert.strictEqual(d.getElementById("results-list").children.length, 1);
  assert.strictEqual(d.getElementById("toast").hidden, false);
  d.getElementById("toast-undo").click();
  assert.strictEqual(d.getElementById("results-list").children.length, 2);

  // delete all for a name
  d.getElementById("name-filter").value = "kb-a";
  d.getElementById("name-filter").dispatchEvent(new w.Event("change", { bubbles: true }));
  d.getElementById("delete-name-btn").click();
  w.confirm = () => true;
  d.getElementById("delete-name-btn").click(); // now confirm passes
  assert.strictEqual(JSON.parse(w.localStorage.getItem("tst-results")).length, 1);
  w.close();
});

test("results page: percentile and window controls recompute from the key log", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  const vt = virtualTime(w);
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "a b c d e f g h i j";
  d.getElementById("text-save").click();
  "abcdefghij".split("").forEach((c, i) => {
    key(w, { key: c, code: "Key" + c.toUpperCase() });
    vt.advance(300);
    if (i < 9) key(w, { key: " ", code: "Space" }); // spaces between words
  });
  vt.restore();
  d.getElementById("tab-history").click();

  const topCell = () => d.querySelector(".rr-stat.rr-top").textContent;
  const before = topCell();
  d.getElementById("percentile-input").value = "100";
  d.getElementById("percentile-input").dispatchEvent(new w.Event("change", { bubbles: true }));
  const after = topCell();
  assert.notStrictEqual(before, after, "top-100% should differ from top-30% for a short burst");
  d.getElementById("percentile-input").value = "30";
  d.getElementById("percentile-input").dispatchEvent(new w.Event("change", { bubbles: true }));
  assert.strictEqual(topCell(), before);
  w.close();
});

test("tabs: switching to History and back preserves a run in progress", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "abcdef";
  d.getElementById("text-save").click();

  key(w, { key: "a", code: "KeyA" });
  key(w, { key: "b", code: "KeyB" }); // run in progress

  d.getElementById("tab-history").click();
  assert.strictEqual(d.getElementById("history-screen").hidden, false);
  assert.ok(d.getElementById("tab-history").classList.contains("active"));
  d.getElementById("tab-test").click();
  assert.strictEqual(d.getElementById("history-screen").hidden, true);
  assert.ok(d.getElementById("tab-test").classList.contains("active"));

  // the in-progress run survived the round trip: next keystroke continues it
  key(w, { key: "c", code: "KeyC" });
  key(w, { key: "d", code: "KeyD" });
  key(w, { key: "e", code: "KeyE" });
  key(w, { key: "f", code: "KeyF" });
  assert.strictEqual(d.getElementById("results").hidden, false, "run resumed and finished");
  const runs = JSON.parse(w.localStorage.getItem("tst-results"));
  assert.strictEqual(runs.length, 1);
  assert.strictEqual(runs[0].keyLog.length, 6);
  w.close();
});

test("test-name input offers previously used names as suggestions", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;

  function runOnce(name) {
    d.getElementById("test-name").value = name;
    d.getElementById("test-name").dispatchEvent(new w.Event("input", { bubbles: true }));
    d.getElementById("custom-text-btn").click();
    d.getElementById("text-name").value = "tiny";
    d.getElementById("text-body").value = "abc";
    d.getElementById("text-save").click();
    key(w, { key: "a", code: "KeyA" });
    key(w, { key: "b", code: "KeyB" });
    key(w, { key: "c", code: "KeyC" });
    d.getElementById("next-btn").click();
  }
  runOnce("kb-a");
  runOnce("kb-b");

  const suggestions = Array.from(d.getElementById("test-name-list").children).map((o) => o.value);
  assert.ok(suggestions.includes("kb-a"), "kb-a suggested");
  assert.ok(suggestions.includes("kb-b"), "kb-b suggested");

  // deleting all runs of kb-a removes it from the suggestions
  d.getElementById("tab-history").click();
  d.getElementById("name-filter").value = "kb-a";
  d.getElementById("name-filter").dispatchEvent(new w.Event("change", { bubbles: true }));
  w.confirm = () => true;
  d.getElementById("delete-name-btn").click();
  const after = Array.from(d.getElementById("test-name-list").children).map((o) => o.value);
  assert.ok(!after.includes("kb-a"), "deleted name no longer suggested");
  w.close();
});

test("history chart: hovering a dot shows a tooltip with that run's data", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  const vt = virtualTime(w);

  // give the chart a real size so dot coordinates are computable
  d.getElementById("compare-graph").getBoundingClientRect = () => ({
    left: 0, top: 0, right: 600, bottom: 240, width: 600, height: 240
  });

  d.getElementById("test-name").value = "kb-a";
  d.getElementById("test-name").dispatchEvent(new w.Event("input", { bubbles: true }));
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "abc";
  d.getElementById("text-save").click();
  key(w, { key: "a", code: "KeyA" });
  vt.advance(300);
  key(w, { key: "b", code: "KeyB" });
  vt.advance(300);
  key(w, { key: "c", code: "KeyC" }); // 3 chars over 0.6s = top wpm 60
  vt.restore();

  d.getElementById("tab-history").click();
  const tip = d.getElementById("chart-tip");

  // single run, 600px chart: the dot sits at x = 36 + (600-36-12)/2 = 312, y = 14
  d.getElementById("compare-graph").dispatchEvent(new w.MouseEvent("mousemove", {
    bubbles: true, clientX: 314, clientY: 16
  }));
  assert.strictEqual(tip.hidden, false, "tooltip shown near a dot");
  assert.ok(tip.textContent.includes("kb-a"), "test name shown");
  assert.ok(tip.textContent.includes("run 1"), "run number shown");
  assert.ok(tip.textContent.includes("60"), "top wpm shown");

  // far from any dot: tooltip hides
  d.getElementById("compare-graph").dispatchEvent(new w.MouseEvent("mousemove", {
    bubbles: true, clientX: 500, clientY: 200
  }));
  assert.strictEqual(tip.hidden, true, "tooltip hidden away from dots");
  w.close();
});

test("export produces JSON with raw logs; import merges without duplicates", () => {
  const dom = bootPage();
  const w = dom.window;
  const d = w.document;
  d.getElementById("custom-text-btn").click();
  d.getElementById("text-name").value = "tiny";
  d.getElementById("text-body").value = "abc";
  d.getElementById("text-save").click();
  key(w, { key: "a", code: "KeyA" });
  key(w, { key: "b", code: "KeyB" });
  key(w, { key: "c", code: "KeyC" });

  const exported = w.TSTStorage.create(w.localStorage).exportJSON();
  assert.ok(exported.includes('"keyLog"'));
  const parsed = JSON.parse(exported);
  assert.strictEqual(parsed.version, 1);
  assert.strictEqual(parsed.results.length, 1);

  const res = w.TSTStorage.create(w.localStorage).importJSON(exported, true);
  assert.strictEqual(res.added, 0, "same id is not duplicated");
  w.close();
});
