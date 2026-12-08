/* ============================================================
   app.js — typing-speed-test
   Based on Codemonkey (MIT © fizzexual). Rewritten around word
   corpora, named tests, and a raw keystroke log per run, so any
   percentile/window view can be recomputed from stored data.
   Vanilla JS, no dependencies.
   ============================================================ */
(function () {
  "use strict";

  let Themes = window.CodemonkeyThemes;
  let Corpus = window.TSTCorpus;
  let Metrics = window.TSTMetrics;
  let Storage = window.TSTStorage;
  let Store; // results store (localStorage backend)

  /* ---------- config (persisted) ---------- */
  let TIME_VALUES = [15, 30, 60, 120];
  let CONFIG_KEY = "tst-config";
  let PB_KEY = "tst-pb";
  let TEXTS_KEY = "tst-texts";
  let VIEW_KEY = "tst-view";

  let config = {
    testName: "",
    corpusId: "english1k",  // "english1k" or a saved custom text name
    seed: "",               // optional; pins the random word corpus
    timeLimit: 30
  };

  let viewOpts = { percentile: 30, window: 2, step: 0.5 };

  /* ---------- runtime state ---------- */
  let st = null;
  function freshState() {
    return {
      target: "",
      chars: [],
      charState: [],
      auto: [],
      pos: 0,
      started: false,
      finished: false,
      startTime: 0,
      keyLog: [],        // { t, expected, produced, correct } | { t, type: "backspace" }
      corpusInfo: null,  // { mode, list, seedUsed, textName }
      liveWpm: 0,
      timerId: null
    };
  }

  /* ---------- element refs ---------- */
  let el = {};
  function cacheEls() {
    el.valueGroup = document.getElementById("value-group");
    el.nameInput = document.getElementById("test-name");
    el.corpusSelect = document.getElementById("corpus-select");
    el.seedInput = document.getElementById("seed-input");
    el.customTextBtn = document.getElementById("custom-text-btn");
    el.textDialog = document.getElementById("text-dialog");
    el.textName = document.getElementById("text-name");
    el.textBody = document.getElementById("text-body");
    el.textSave = document.getElementById("text-save");
    el.textDelete = document.getElementById("text-delete");
    el.textClose = document.getElementById("text-close");
    el.themeSelect = document.getElementById("theme-select");
    el.tabTest = document.getElementById("tab-test");
    el.tabHistory = document.getElementById("tab-history");
    el.nameList = document.getElementById("test-name-list");
    el.display = document.getElementById("code-display");
    el.caret = document.getElementById("caret");
    el.liveBar = document.querySelector(".live-bar");
    el.liveProgress = document.getElementById("live-progress");
    el.liveWpm = document.getElementById("live-wpm");
    el.liveAcc = document.getElementById("live-acc");
    el.liveLabel = document.getElementById("live-label");
    el.testPanel = document.getElementById("test-panel");
    el.results = document.getElementById("results");
    el.restartBtn = document.getElementById("restart-btn");
    el.nextBtn = document.getElementById("next-btn");
    el.repeatBtn = document.getElementById("repeat-btn");
    el.rWpm = document.getElementById("r-wpm");
    el.rTopWpm = document.getElementById("r-top-wpm");
    el.rCpm = document.getElementById("r-cpm");
    el.rTopCpm = document.getElementById("r-top-cpm");
    el.rAcc = document.getElementById("r-acc");
    el.rRaw = document.getElementById("r-raw");
    el.rConsistency = document.getElementById("r-consistency");
    el.rTime = document.getElementById("r-time");
    el.rTest = document.getElementById("r-test");
    el.rPb = document.getElementById("r-pb");
    el.pbFlag = document.getElementById("pb-flag");
    el.graph = document.getElementById("wpm-graph");
    el.historyScreen = document.getElementById("history-screen");
    el.resultsList = document.getElementById("results-list");
    el.nameFilter = document.getElementById("name-filter");
    el.percentileInput = document.getElementById("percentile-input");
    el.windowInput = document.getElementById("window-input");
    el.deleteNameBtn = document.getElementById("delete-name-btn");
    el.compareGraph = document.getElementById("compare-graph");
    el.chartTip = document.getElementById("chart-tip");
    el.legend = document.getElementById("legend");
    el.keymap = document.getElementById("keymap");
    el.exportJsonBtn = document.getElementById("export-json-btn");
    el.exportCsvBtn = document.getElementById("export-csv-btn");
    el.importInput = document.getElementById("import-input");
    el.importBtn = document.getElementById("import-btn");
    el.closeHistory = document.getElementById("close-history-screen");
    el.toast = document.getElementById("toast");
    el.toastMsg = document.getElementById("toast-msg");
    el.toastUndo = document.getElementById("toast-undo");
  }

  /* ---------- persistence ---------- */
  function loadConfig() {
    try {
      let saved = JSON.parse(localStorage.getItem(CONFIG_KEY));
      if (saved && typeof saved === "object") {
        if (TIME_VALUES.indexOf(saved.timeLimit) >= 0) config.timeLimit = saved.timeLimit;
        if (typeof saved.testName === "string") config.testName = saved.testName;
        if (typeof saved.corpusId === "string") config.corpusId = saved.corpusId;
        if (typeof saved.seed === "string") config.seed = saved.seed;
      }
    } catch (e) { /* ignore */ }
    try {
      let v = JSON.parse(localStorage.getItem(VIEW_KEY));
      if (v && typeof v === "object") {
        if (v.percentile > 0 && v.percentile < 100) viewOpts.percentile = v.percentile;
        if (v.window >= 0.5 && v.window <= 10) viewOpts.window = v.window;
      }
    } catch (e) { /* ignore */ }
  }
  function saveConfig() {
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); } catch (e) {}
  }
  function saveViewOpts() {
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewOpts)); } catch (e) {}
  }
  function loadTexts() {
    try {
      let t = JSON.parse(localStorage.getItem(TEXTS_KEY));
      return t && typeof t === "object" ? t : {};
    } catch (e) { return {}; }
  }
  function saveTexts(t) {
    try { localStorage.setItem(TEXTS_KEY, JSON.stringify(t)); } catch (e) {}
  }
  function loadPb() {
    try {
      let p = JSON.parse(localStorage.getItem(PB_KEY));
      return p && typeof p === "object" ? p : {};
    } catch (e) { return {}; }
  }
  function savePb(p) {
    try { localStorage.setItem(PB_KEY, JSON.stringify(p)); } catch (e) {}
  }

  /* ---------- corpus / target text ---------- */
  function buildTarget() {
    let texts = loadTexts();
    let snippets = window.CODE_SNIPPETS || {};
    if (snippets[config.corpusId]) {
      let seed = config.seed === "" ? null
        : (typeof config.seed === "string" ? TSTRng.seedFromString(config.seed) : config.seed >>> 0);
      st.snippetRng = seed === null ? null : TSTRng.mulberry32(seed);
      st.corpusInfo = { mode: "code", list: config.corpusId, seedUsed: seed, seedPinned: config.seed !== "" };
      return pickSnippet();
    }
    let corpus;
    if (config.corpusId !== "english1k" && texts[config.corpusId]) {
      corpus = { mode: "text", text: texts[config.corpusId] };
    } else {
      config.corpusId = "english1k";
      let wordsNeeded = Math.max(200, Math.ceil(config.timeLimit * 12)); // 12 words/s ≈ far beyond any human
      corpus = { mode: "words", list: "english1k", count: wordsNeeded, seed: config.seed === "" ? null : config.seed };
    }
    let built = Corpus.build(corpus);
    st.corpusInfo = {
      mode: corpus.mode,
      list: corpus.mode === "words" ? "english1k" : undefined,
      seedUsed: built.seedUsed,
      seedPinned: corpus.mode === "words" && config.seed !== "",
      textName: corpus.mode === "text" ? config.corpusId : undefined
    };
    return built.text;
  }

  let lastSnippetIndex = -1;
  function pickSnippet() {
    let pool = (window.CODE_SNIPPETS || {})[config.corpusId] || [];
    if (pool.length === 0) return "";
    let rand = st.snippetRng || Math.random;
    let idx = Math.floor(rand() * pool.length);
    if (pool.length > 1 && idx === lastSnippetIndex) idx = (idx + 1) % pool.length;
    lastSnippetIndex = idx;
    return normalize(pool[idx]);
  }

  // normalize a code snippet: spaces for tabs, trim lines, drop empty edges
  function normalize(code) {
    let lines = String(code).replace(/\t/g, "  ").split("\n");
    for (let i = 0; i < lines.length; i++) lines[i] = lines[i].replace(/\s+$/, "");
    while (lines.length && lines[0] === "") lines.shift();
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines.join("\n");
  }

  /* ---------- rendering ---------- */
  function renderCode(target) {
    el.display.innerHTML = "";
    el.display.appendChild(el.caret);
    st.chars = [];
    st.charState = [];
    st.auto = [];
    appendChars(target);
  }

  function appendChars(text) {
    let frag = document.createDocumentFragment();
    for (let i = 0; i < text.length; i++) {
      let ch = text[i];
      let span = document.createElement("span");
      span.className = "ch";
      if (ch === "\n") {
        span.classList.add("nl");
        span.textContent = "↵\n";
      } else if (ch === " ") {
        span.classList.add("space");
        span.textContent = " ";
      } else {
        span.textContent = ch;
      }
      frag.appendChild(span);
      st.chars.push(span);
      st.charState.push("pending");
      st.auto.push(false);
    }
    el.display.appendChild(frag);
  }

  function paint(i) {
    let span = st.chars[i];
    if (!span) return;
    span.classList.remove("correct", "incorrect");
    let s = st.charState[i];
    if (s === "correct") span.classList.add("correct");
    else if (s === "incorrect") span.classList.add("incorrect");
  }

  function updateCaret() {
    let idx = st.pos;
    let atEnd = idx >= st.chars.length;
    let ref = atEnd ? st.chars[st.chars.length - 1] : st.chars[idx];
    if (!ref) { el.caret.style.left = "0px"; el.caret.style.top = "0px"; return; }
    let base = el.display.getBoundingClientRect();
    let r = ref.getBoundingClientRect();
    let x = (atEnd ? r.right : r.left) - base.left + el.display.scrollLeft;
    let y = r.top - base.top + el.display.scrollTop;
    el.caret.style.left = x + "px";
    el.caret.style.top = y + "px";
    if (r.bottom > base.bottom - 8) {
      el.display.scrollTop += r.bottom - base.bottom + 40;
    } else if (r.top < base.top + 8) {
      el.display.scrollTop -= base.top - r.top + 40;
    }
  }

  /* ---------- auto-indent (custom text with newlines) ---------- */
  function skipAutoIndent() {
    while (st.pos < st.target.length) {
      let c = st.target[st.pos];
      if (c === " " || c === "\t") {
        st.charState[st.pos] = "correct";
        st.auto[st.pos] = true;
        paint(st.pos);
        st.pos++;
      } else {
        break;
      }
    }
  }

  /* ---------- test lifecycle ---------- */
  function loadTest(keepTarget) {
    if (st && st.timerId) clearInterval(st.timerId);
    let prevTarget = st && keepTarget ? st.target : null;
    let prevInfo = st && keepTarget ? st.corpusInfo : null;
    st = freshState();
    st.corpusInfo = prevInfo;
    st.target = prevTarget || buildTarget();
    renderCode(st.target);
    skipAutoIndent();
    el.results.hidden = true;
    el.testPanel.hidden = false;
    el.historyScreen.hidden = true;
    setTabs();
    el.display.classList.remove("typing");
    el.liveBar.classList.add("dim");
    updateProgress();
    el.liveWpm.textContent = "0 wpm";
    el.liveAcc.textContent = "100%";
    el.liveLabel.textContent = liveLabel();
    updateCaret();
  }

  function start() {
    st.started = true;
    st.startTime = performance.now();
    el.display.classList.add("typing");
    el.liveBar.classList.remove("dim");
    st.timerId = setInterval(tick, 200);
  }

  function tick() {
    updateLive();
    if (elapsedSec() >= config.timeLimit) finish();
  }

  /* ---------- typing handlers ---------- */
  function logKey(exp, produced, ok) {
    st.keyLog.push({ t: Math.round(elapsedSec() * 1000), expected: exp, produced: produced, correct: ok });
  }

  function typeChar(e) {
    if (st.finished) return;
    if (!st.started) start();
    let exp = st.target[st.pos];
    if (exp === undefined) return;
    if (exp === "\n") {
      // a newline is owed: typing a normal char is a miss, no advance
      st.charState[st.pos] = "incorrect";
      paint(st.pos);
      logKey(exp, e.key, false);
      updateLive();
      return;
    }
    let ok = keystrokeMatches(e, exp);
    st.charState[st.pos] = ok ? "correct" : "incorrect";
    paint(st.pos);
    logKey(exp, e.key, ok);
    st.pos++;
    afterAdvance();
  }

  function typeNewline() {
    if (st.finished) return;
    if (!st.started) start();
    let exp = st.target[st.pos];
    if (exp === undefined) return;
    if (exp === "\n") {
      st.charState[st.pos] = "correct";
      paint(st.pos);
      logKey(exp, "\n", true);
      st.pos++;
      skipAutoIndent();
      afterAdvance();
    } else {
      // enter pressed mid-line: a miss, no advance
      logKey(exp, "\n", false);
      updateLive();
    }
  }

  function doBackspace() {
    if (st.finished || st.pos <= 0) return;
    st.keyLog.push({ t: Math.round(elapsedSec() * 1000), type: "backspace" });
    st.pos--;
    if (st.auto[st.pos]) {
      // unwind the whole auto-indent run + the newline that produced it
      while (st.pos > 0 && st.auto[st.pos]) {
        st.auto[st.pos] = false;
        st.charState[st.pos] = "pending";
        paint(st.pos);
        st.pos--;
      }
      st.charState[st.pos] = "pending"; // the newline (or first char)
      paint(st.pos);
    } else {
      st.charState[st.pos] = "pending";
      paint(st.pos);
    }
    updateCaret();
    updateLive();
  }

  function afterAdvance() {
    updateCaret();
    updateLive();
    if (st.pos >= st.target.length) {
      if (st.corpusInfo.mode === "code") {
        st.target = pickSnippet(); // keep feeding snippets until the timer ends
        renderCode(st.target);
        st.pos = 0;
        skipAutoIndent();
        updateCaret();
      } else {
        finish(); // text completed early; word buffer outlasts the timer
      }
    }
  }

  /* ---------- live display ---------- */
  function elapsedSec() {
    return st.started ? (performance.now() - st.startTime) / 1000 : 0;
  }
  function liveStats() {
    let chars = st.keyLog.filter(function (k) { return !k.type; });
    let correct = 0, total = 0;
    chars.forEach(function (k) { total++; if (k.correct) correct++; });
    let m = elapsedSec() / 60;
    return {
      wpm: m > 0 ? (correct / 5) / m : 0,
      acc: total > 0 ? (correct / total) * 100 : 100
    };
  }
  function updateProgress() {
    let remaining = config.timeLimit;
    if (st.started) remaining = Math.max(0, Math.ceil(config.timeLimit - elapsedSec()));
    el.liveProgress.textContent = String(remaining);
  }
  function updateLive() {
    updateProgress();
    let s = liveStats();
    el.liveWpm.textContent = Math.round(s.wpm) + " wpm";
    el.liveAcc.textContent = Math.round(s.acc) + "%";
  }

  /* ---------- finish + run record ---------- */
  function finish() {
    if (st.finished) return;
    st.finished = true;
    if (st.timerId) clearInterval(st.timerId);
    el.display.classList.remove("typing");

    let secs = elapsedSec();
    let a = Metrics.analyze(st.keyLog, secs, { window: viewOpts.window, step: viewOpts.step, percentile: viewOpts.percentile / 100 });
    let wpm = Math.round(a.netWpm);
    let topWpm = Math.round(a.topWpm);
    let cpm = Math.round(a.cpm);
    let topCpm = Math.round(a.topCpm);
    let acc = Math.round(a.acc);
    let raw = Math.round(a.rawWpm);
    let cons = Math.round(a.consistency);

    el.rWpm.textContent = wpm;
    el.rTopWpm.textContent = topWpm;
    el.rCpm.textContent = cpm;
    el.rTopCpm.textContent = topCpm;
    el.rAcc.textContent = acc + "%";
    el.rRaw.textContent = raw;
    el.rConsistency.textContent = cons + "%";
    el.rTime.textContent = secs.toFixed(1) + "s";
    el.rTest.textContent = runLabel();

    let run = {
      date: Date.now(),
      testName: config.testName.trim() || "unnamed",
      corpus: st.corpusInfo,
      duration: config.timeLimit,
      elapsed: Math.round(secs * 1000) / 1000,
      keyLog: st.keyLog,
      derived: {
        netWpm: wpm, rawWpm: raw, cpm: cpm, topWpm: topWpm, topCpm: topCpm,
        acc: acc, consistency: cons
      }
    };
    Store.add(run);
    updateNameList(Store.names());

    let pbKey = run.testName + "|" + config.corpusId + "|" + config.timeLimit;
    let pb = loadPb();
    let isNewPb = !pb[pbKey] || topWpm > pb[pbKey].topWpm;
    if (isNewPb) pb[pbKey] = { topWpm: topWpm, date: run.date };
    savePb(pb);
    el.rPb.textContent = pb[pbKey] ? pb[pbKey].topWpm + " wpm" : "—";
    el.pbFlag.hidden = !isNewPb;

    el.testPanel.hidden = true;
    el.results.hidden = false;
    drawGraph(Metrics.windowSamples(st.keyLog, secs, { window: viewOpts.window, step: viewOpts.step }));
  }

  function liveLabel() {
    if (config.corpusId === "english1k") return "english 1k";
    let texts = loadTexts();
    if (texts[config.corpusId]) return "text: " + config.corpusId;
    return "code: " + config.corpusId;
  }
  function runLabel() {
    return (config.testName.trim() || "unnamed") + " · " + liveLabel() + " · " + config.timeLimit + "s";
  }

  /* ---------- graph (per-run window samples) ---------- */
  function drawGraph(samples, attempt) {
    let canvas = el.graph;
    let rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      attempt = attempt || 0;
      if (attempt < 20) setTimeout(function () { drawGraph(samples, attempt + 1); }, 50);
      return;
    }
    let dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    let ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);

    let padL = 36, padR = 12, padT = 14, padB = 22;
    let plotW = W - padL - padR;
    let plotH = H - padT - padB;

    let colSub = Themes.color("--sub");
    let colAccent = Themes.color("--accent");
    let colError = Themes.color("--error");
    let colGrid = Themes.color("--sub-alt");

    let pts = samples.filter(function (s) { return isFinite(s.wpm); });
    if (pts.length === 0) return;
    if (pts.length === 1) pts = [{ t: 0, wpm: pts[0].wpm, raw: pts[0].raw, errors: 0 }, pts[0]];

    let maxWpm = 10;
    let maxT = 0;
    pts.forEach(function (p) {
      maxWpm = Math.max(maxWpm, p.wpm, p.raw);
      maxT = Math.max(maxT, p.t);
    });
    maxWpm = Math.ceil(maxWpm / 20) * 20;
    if (maxT === 0) maxT = 1;

    function px(t) { return padL + (t / maxT) * plotW; }
    function py(w) { return padT + plotH - (w / maxWpm) * plotH; }

    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = colGrid;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.4;
    let steps = 4;
    for (let i = 0; i <= steps; i++) {
      let val = (maxWpm / steps) * i;
      let y = py(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = colSub;
      ctx.textAlign = "right";
      ctx.fillText(String(Math.round(val)), padL - 8, y);
      ctx.globalAlpha = 0.4;
    }
    ctx.globalAlpha = 1;

    drawLine(ctx, pts, px, py, "raw", colSub, 1.5, 0.5);
    drawLine(ctx, pts, px, py, "wpm", colAccent, 2.5, 1);

    ctx.textAlign = "left";
    ctx.fillStyle = colAccent;
    ctx.fillText("wpm", padL + 4, padT + 6);
    ctx.fillStyle = colSub;
    ctx.fillText("raw", padL + 44, padT + 6);
  }

  function drawLine(ctx, pts, px, py, field, color, width, alpha) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.beginPath();
    pts.forEach(function (p, i) {
      let x = px(p.t), y = py(p[field]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* ---------- all-results page ---------- */
  const PALETTE = ["#e2b714", "#7ad1a6", "#69b7e2", "#e2699e", "#c3a2e2",
    "#92e269", "#e2a269", "#69e2d1", "#b769e2", "#e26969", "#69aee2", "#d1e269"];
  let hiddenNames = {};

  function openHistory() {
    el.historyScreen.hidden = false;
    el.testPanel.hidden = true;
    el.results.hidden = true;
    setTabs();
    renderResultsPage();
  }
  // return to the test view exactly as it was: resume a run in progress,
  // or show the finished-run results screen
  function showTest() {
    el.historyScreen.hidden = true;
    el.testPanel.hidden = !!(st && st.finished);
    el.results.hidden = !(st && st.finished);
    setTabs();
  }
  function setTabs() {
    let historyActive = !el.historyScreen.hidden;
    el.tabTest.classList.toggle("active", !historyActive);
    el.tabHistory.classList.toggle("active", historyActive);
  }

  // headline numbers recomputed from the raw key log at the current view settings
  function rederive(run, o) {
    let a = Metrics.analyze(run.keyLog || [], run.elapsed || 0, o);
    return {
      netWpm: Math.round(a.netWpm), rawWpm: Math.round(a.rawWpm),
      cpm: Math.round(a.cpm), topWpm: Math.round(a.topWpm), topCpm: Math.round(a.topCpm),
      acc: Math.round(a.acc), consistency: Math.round(a.consistency), raw: a
    };
  }

  function renderResultsPage() {
    let o = { window: viewOpts.window, step: viewOpts.step, percentile: viewOpts.percentile / 100 };
    let runs = Store.list().map(function (r) {
      let d = rederive(r, o);
      return Object.assign({}, r, { view: d });
    });
    let filter = el.nameFilter.value || "__all";
    if (filter !== "__all") runs = runs.filter(function (r) { return r.testName === filter; });

    renderNameFilter(runs);
    renderCompareGraph(runs);
    renderKeyMap(runs);
    renderList(runs);
    el.percentileInput.value = viewOpts.percentile;
    el.windowInput.value = viewOpts.window;
  }

  function renderNameFilter(runs) {
    let names = [];
    let seen = {};
    Store.list().forEach(function (r) {
      let n = r.testName || "unnamed";
      if (!(n in seen)) { seen[n] = true; names.push(n); }
    });
    updateNameList(names);
    let cur = el.nameFilter.value;
    el.nameFilter.innerHTML = "";
    let all = document.createElement("option");
    all.value = "__all";
    all.textContent = "all names (" + Store.list().length + " runs)";
    el.nameFilter.appendChild(all);
    names.forEach(function (n) {
      let opt = document.createElement("option");
      opt.value = n;
      opt.textContent = n;
      el.nameFilter.appendChild(opt);
    });
    if (cur && (cur === "__all" || names.indexOf(cur) >= 0)) el.nameFilter.value = cur;
    el.deleteNameBtn.textContent = cur === "__all" || cur === ""
      ? "delete all for name…" : "delete all: " + cur;
  }

  // autocomplete suggestions for the test-name input (most recent first)
  function updateNameList(names) {
    el.nameList.innerHTML = "";
    (names || []).forEach(function (n) {
      if (!n) return;
      let opt = document.createElement("option");
      opt.value = n;
      el.nameList.appendChild(opt);
    });
  }

  function renderList(runs) {
    if (runs.length === 0) {
      el.resultsList.innerHTML = '<div class="results-empty">no runs yet — go type!</div>';
      return;
    }
    let html = "";
    runs.forEach(function (r) {
      let d = r.view;
      html +=
        '<div class="result-row" data-id="' + r.id + '">' +
          '<div class="rr-main">' +
            '<span class="rr-name">' + escapeHtml(r.testName) + "</span>" +
            '<span class="rr-date">' + formatDate(r.date) + "</span>" +
            '<span class="rr-sub">' + corpusLabel(r) + " · " + (r.elapsed || 0).toFixed(1) + "s</span>" +
          "</div>" +
          '<span class="rr-stat rr-top" title="top ' + viewOpts.percentile + '% wpm">' + d.topWpm + "</span>" +
          '<span class="rr-stat" title="wpm">' + d.netWpm + "</span>" +
          '<span class="rr-stat" title="top ' + viewOpts.percentile + '% cpm">' + d.topCpm + "</span>" +
          '<span class="rr-stat" title="cpm">' + d.cpm + "</span>" +
          '<span class="rr-stat" title="accuracy">' + d.acc + "%</span>" +
          '<span class="rr-stat" title="consistency">' + d.consistency + "%</span>" +
          '<button class="rr-del" title="delete this run">✕</button>' +
        "</div>";
    });
    el.resultsList.innerHTML = html;
  }

  function corpusLabel(r) {
    let c = r.corpus || {};
    if (c.mode === "text") return "text: " + (c.textName || "custom");
    if (c.mode === "code") return "code: " + (c.list || "?");
    return "english1k" + (c.seedPinned && c.seedUsed != null ? " · seed " + c.seedUsed : "");
  }

  let comparePoints = []; // hover targets: { x, y, run, runNo } in CSS px

  function renderCompareGraph(runs, attempt) {
    comparePoints = [];
    hideChartTip();
    let canvas = el.compareGraph;
    let rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      attempt = attempt || 0;
      if (attempt < 20) setTimeout(function () { renderCompareGraph(runs, attempt + 1); }, 50);
      return;
    }
    let dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    let ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let W = rect.width, H = rect.height;
    ctx.clearRect(0, 0, W, H);
    if (runs.length === 0) return;

    let padL = 36, padR = 12, padT = 14, padB = 22;
    let plotW = W - padL - padR;
    let plotH = H - padT - padB;

    let colSub = Themes.color("--sub");
    let colGrid = Themes.color("--sub-alt");

    let byName = {};
    runs.forEach(function (r) {
      (byName[r.testName] = byName[r.testName] || []).push(r);
    });
    let names = Object.keys(byName).sort();
    let nameColor = {};
    names.forEach(function (n, i) { nameColor[n] = PALETTE[i % PALETTE.length]; });

    // x-axis: the run's position in the global chronological order (1..N),
    // so idle days don't create gaps
    let chrono = runs.slice().sort(function (a, b) { return a.date - b.date; });
    let runIndex = {};
    chrono.forEach(function (r, i) { runIndex[r.id] = i + 1; });
    let maxIndex = chrono.length;

    let maxWpm = 10;
    names.forEach(function (n) {
      byName[n].forEach(function (r) {
        maxWpm = Math.max(maxWpm, r.view.topWpm);
      });
    });
    maxWpm = Math.ceil(maxWpm / 20) * 20;

    function px(i) {
      if (maxIndex === 1) return padL + plotW / 2;
      return padL + ((i - 1) / (maxIndex - 1)) * plotW;
    }
    function py(w) { return padT + plotH - (w / maxWpm) * plotH; }

    ctx.font = "11px 'JetBrains Mono', monospace";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = colGrid;
    ctx.globalAlpha = 0.4;
    let steps = 4;
    for (let i = 0; i <= steps; i++) {
      let val = (maxWpm / steps) * i;
      let y = py(val);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = colSub;
      ctx.textAlign = "right";
      ctx.fillText(String(Math.round(val)), padL - 8, y);
      ctx.globalAlpha = 0.4;
    }
    ctx.globalAlpha = 1;

    names.forEach(function (n) {
      if (hiddenNames[n]) return;
      let pts = byName[n].slice().sort(function (a, b) { return a.date - b.date; });
      ctx.globalAlpha = 0.5; // lines join the dots at half opacity
      ctx.strokeStyle = nameColor[n];
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.beginPath();
      pts.forEach(function (r, i) {
        let x = px(runIndex[r.id]), y = py(r.view.topWpm);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
      pts.forEach(function (r) {
        let x = px(runIndex[r.id]), y = py(r.view.topWpm);
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = nameColor[n];
        ctx.fill();
        comparePoints.push({ x: x, y: y, run: r, runNo: runIndex[r.id] });
      });
    });

    // sparse x labels: run numbers
    if (maxIndex > 1) {
      ctx.fillStyle = colSub;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      let labelStep = Math.max(1, Math.ceil(maxIndex / 8));
      for (let i = 1; i <= maxIndex; i += labelStep) {
        ctx.fillText(String(i), px(i), H - padB + 6);
      }
    }

    // legend chips
    el.legend.innerHTML = "";
    names.forEach(function (n) {
      let chip = document.createElement("button");
      chip.className = "legend-chip" + (hiddenNames[n] ? " off" : "");
      chip.innerHTML = '<span class="dot" style="background:' + nameColor[n] + '"></span>' + escapeHtml(n);
      chip.title = "click to show/hide";
      chip.addEventListener("click", function () {
        hiddenNames[n] = !hiddenNames[n];
        renderResultsPage();
      });
      el.legend.appendChild(chip);
    });
  }

  /* ---------- chart tooltip ---------- */
  function showChartTip(point, mouseX, mouseY) {
    let r = point.run;
    let d = r.view;
    el.chartTip.innerHTML =
      '<div class="tip-head">' + escapeHtml(r.testName) + " · run " + point.runNo + "</div>" +
      '<div class="tip-row"><span>top ' + viewOpts.percentile + "% wpm</span><b>" + d.topWpm + "</b></div>" +
      '<div class="tip-row"><span>wpm</span><b>' + d.netWpm + "</b></div>" +
      '<div class="tip-row"><span>top ' + viewOpts.percentile + "% cpm</span><b>" + d.topCpm + "</b></div>" +
      '<div class="tip-row"><span>cpm</span><b>' + d.cpm + "</b></div>" +
      '<div class="tip-row"><span>accuracy</span><b>' + d.acc + "%</b></div>" +
      '<div class="tip-row"><span>consistency</span><b>' + d.consistency + "%</b></div>" +
      '<div class="tip-row"><span>length</span><b>' + (r.elapsed || 0).toFixed(1) + "s</b></div>" +
      '<div class="tip-row"><span>corpus</span><b>' + escapeHtml(corpusLabel(r)) + "</b></div>" +
      '<div class="tip-date">' + formatDate(r.date) + "</div>";
    el.chartTip.hidden = false;
    // keep the tooltip inside the chart area
    let wrap = el.compareGraph.parentElement;
    let maxX = wrap.clientWidth - el.chartTip.offsetWidth - 4;
    let maxY = wrap.clientHeight - el.chartTip.offsetHeight - 4;
    el.chartTip.style.left = Math.min(mouseX + 14, Math.max(0, maxX)) + "px";
    el.chartTip.style.top = Math.min(mouseY + 12, Math.max(0, maxY)) + "px";
  }

  function hideChartTip() {
    if (el.chartTip) el.chartTip.hidden = true;
  }

  function onCompareHover(e) {
    if (comparePoints.length === 0) return;
    let rect = el.compareGraph.getBoundingClientRect();
    let mx = e.clientX - rect.left;
    let my = e.clientY - rect.top;
    let best = null, bestDist = 12; // hit radius in CSS px
    comparePoints.forEach(function (p) {
      let dist = Math.hypot(p.x - mx, p.y - my);
      if (dist < bestDist) { bestDist = dist; best = p; }
    });
    if (best) showChartTip(best, mx, my);
    else hideChartTip();
  }

  function renderKeyMap(runs) {
    let agg = {};
    runs.forEach(function (r) {
      let pk = (r.view.raw && r.view.raw.perKey) || {};
      Object.keys(pk).forEach(function (k) {
        let e = agg[k] || (agg[k] = { correct: 0, incorrect: 0 });
        e.correct += pk[k].correct;
        e.incorrect += pk[k].incorrect;
      });
    });
    let keys = Object.keys(agg).filter(function (k) {
      return k.trim().length === 1 && k !== "\n";
    });
    keys.sort(function (a, b) {
      let d = agg[b].incorrect - agg[a].incorrect;
      return d !== 0 ? d : agg[a].correct - agg[b].correct;
    });
    let shown = keys.slice(0, 26);
    if (shown.length === 0) {
      el.keymap.innerHTML = '<div class="results-empty">no keystroke data yet</div>';
      return;
    }
    let maxErr = Math.max(1, Math.max.apply(null, shown.map(function (k) { return agg[k].incorrect; })));
    let html = "";
    shown.forEach(function (k) {
      let e = agg[k];
      let rate = e.incorrect / Math.max(1, e.correct + e.incorrect);
      let alpha = e.incorrect === 0 ? 0 : 0.15 + 0.75 * (e.incorrect / maxErr);
      html += '<div class="key-cell" style="background:rgba(226,105,105,' + alpha.toFixed(2) + ')" ' +
        'title="' + e.correct + ' correct / ' + e.incorrect + ' incorrect">' +
        '<span class="kc-char">' + escapeHtml(k === " " ? "␣" : k) + "</span>" +
        '<span class="kc-err">' + e.incorrect + "</span></div>";
    });
    el.keymap.innerHTML = html;
  }

  /* ---------- export / import / delete / toast ---------- */
  function download(filename, text, type) {
    let blob = new Blob([text], { type: type });
    let url = URL.createObjectURL(blob);
    let a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  let lastDeleted = null;
  function showToast(msg, undoRun) {
    el.toastMsg.textContent = msg;
    el.toastUndo.hidden = !undoRun;
    lastDeleted = undoRun || null;
    el.toast.hidden = false;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () { el.toast.hidden = true; }, 6000);
  }

  /* ---------- config UI ---------- */
  function buildValueButtons() {
    el.valueGroup.innerHTML = "";
    TIME_VALUES.forEach(function (v) {
      let b = document.createElement("button");
      b.className = "config-btn" + (v === config.timeLimit ? " active" : "");
      b.textContent = String(v) + "s";
      b.dataset.value = v;
      el.valueGroup.appendChild(b);
    });
  }
  function buildCorpusOptions() {
    let texts = loadTexts();
    let snippets = window.CODE_SNIPPETS || {};
    el.corpusSelect.innerHTML = "";
    let en = document.createElement("option");
    en.value = "english1k";
    en.textContent = "english 1k";
    el.corpusSelect.appendChild(en);
    Object.keys(snippets).sort().forEach(function (id) {
      let opt = document.createElement("option");
      opt.value = id;
      opt.textContent = "code: " + id;
      el.corpusSelect.appendChild(opt);
    });
    Object.keys(texts).sort().forEach(function (name) {
      let opt = document.createElement("option");
      opt.value = name;
      opt.textContent = "text: " + name;
      el.corpusSelect.appendChild(opt);
    });
    if (el.corpusSelect.querySelector('[value="' + cssEscape(config.corpusId) + '"]')) {
      el.corpusSelect.value = config.corpusId;
    } else {
      config.corpusId = "english1k";
      el.corpusSelect.value = "english1k";
    }
    el.seedInput.value = config.seed;
  }
  function cssEscape(s) {
    return String(s).replace(/["\\\]]/g, "\\$&");
  }
  function buildThemeOptions() {
    el.themeSelect.innerHTML = "";
    Themes.list.forEach(function (t) {
      let o = document.createElement("option");
      o.value = t.id;
      o.textContent = t.name;
      el.themeSelect.appendChild(o);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function formatDate(ts) {
    try {
      let d = new Date(ts);
      return d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  /* ---------- keyboard-layout-agnostic matching (from Codemonkey) ----------
     A keystroke counts as correct if the produced character matches (the normal
     case, incl. AltGr symbols) OR if the physical key (event.code) is the
     US-QWERTY key for the expected character. */
  const US_LAYOUT = {
    KeyA: "aA", KeyB: "bB", KeyC: "cC", KeyD: "dD", KeyE: "eE", KeyF: "fF", KeyG: "gG", KeyH: "hH",
    KeyI: "iI", KeyJ: "jJ", KeyK: "kK", KeyL: "lL", KeyM: "mM", KeyN: "nN", KeyO: "oO", KeyP: "pP",
    KeyQ: "qQ", KeyR: "rR", KeyS: "sS", KeyT: "tT", KeyU: "uU", KeyV: "vV", KeyW: "wW", KeyX: "xX",
    KeyY: "yY", KeyZ: "zZ",
    Digit1: "1!", Digit2: "2@", Digit3: "3#", Digit4: "4$", Digit5: "5%",
    Digit6: "6^", Digit7: "7&", Digit8: "8*", Digit9: "9(", Digit0: "0)",
    Minus: "-_", Equal: "=+", BracketLeft: "[{", BracketRight: "]}", Backslash: "\\|",
    Semicolon: ";:", Quote: "'\"", Backquote: "`~", Comma: ",<", Period: ".>", Slash: "/?", Space: "  ",
    Numpad0: "00", Numpad1: "11", Numpad2: "22", Numpad3: "33", Numpad4: "44", Numpad5: "55",
    Numpad6: "66", Numpad7: "77", Numpad8: "88", Numpad9: "99",
    NumpadDecimal: "..", NumpadAdd: "++", NumpadSubtract: "--", NumpadMultiply: "**", NumpadDivide: "//"
  };
  function usPositionChar(e) {
    let pair = US_LAYOUT[e.code];
    if (!pair) return null;
    let lo = pair[0], hi = pair[1];
    if (lo >= "a" && lo <= "z") {
      let k = e.key;
      let upper = k && k.length === 1 && k.toLowerCase() !== k.toUpperCase() && k === k.toUpperCase();
      return upper ? hi : lo;
    }
    return e.shiftKey ? hi : lo;
  }
  function keystrokeMatches(e, exp) {
    if (e.key === exp) return true;
    let p = usPositionChar(e);
    return p !== null && p === exp;
  }

  /* ---------- key handling ---------- */
  function onKeyDown(e) {
    let tag = e.target && e.target.tagName;
    if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
    let altGraph = (e.getModifierState && e.getModifierState("AltGraph")) || (e.ctrlKey && e.altKey);
    if ((e.ctrlKey || e.metaKey || e.altKey) && !altGraph) return;

    if (!el.textDialog.hidden) {
      if (e.key === "Escape") { e.preventDefault(); closeTextDialog(); }
      return;
    }
    if (!el.historyScreen.hidden) {
      if (e.key === "Escape") { e.preventDefault(); showTest(); }
      return;
    }

    // results screen shortcuts
    if (st && st.finished) {
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); loadTest(false); }
      return;
    }

    if (e.key === "Tab") { e.preventDefault(); loadTest(false); return; }
    if (e.key === "Escape") { e.preventDefault(); loadTest(false); return; }
    if (e.key === "Backspace") { e.preventDefault(); doBackspace(); return; }
    if (e.key === "Enter") { e.preventDefault(); typeNewline(); return; }
    if (e.key.length === 1 || usPositionChar(e) !== null) { e.preventDefault(); typeChar(e); return; }
    // ignore everything else (arrows, function keys, modifiers alone)
  }

  /* ---------- text dialog ---------- */
  function openTextDialog() {
    el.textName.value = config.corpusId === "english1k" ? "" : config.corpusId;
    el.textBody.value = loadTexts()[el.textName.value] || "";
    el.textDialog.hidden = false;
    el.textName.focus();
  }
  function closeTextDialog() {
    el.textDialog.hidden = true;
    buildCorpusOptions();
  }

  /* ---------- wiring ---------- */
  function wire() {
    el.valueGroup.addEventListener("click", function (e) {
      let btn = e.target.closest("[data-value]");
      if (!btn) return;
      config.timeLimit = parseInt(btn.dataset.value, 10);
      saveConfig();
      buildValueButtons();
      loadTest(false);
      btn.blur();
    });

    el.nameInput.addEventListener("input", function () {
      config.testName = el.nameInput.value;
      saveConfig();
      el.liveLabel.textContent = liveLabel();
    });
    el.corpusSelect.addEventListener("change", function () {
      config.corpusId = el.corpusSelect.value;
      saveConfig();
      loadTest(false);
    });
    el.seedInput.addEventListener("input", function () {
      config.seed = el.seedInput.value;
      saveConfig();
    });
    el.customTextBtn.addEventListener("click", openTextDialog);

    el.textClose.addEventListener("click", closeTextDialog);
    el.textSave.addEventListener("click", function () {
      let name = el.textName.value.trim();
      let body = el.textBody.value;
      if (!name || !body.trim()) return;
      let texts = loadTexts();
      texts[name] = body;
      saveTexts(texts);
      config.corpusId = name;
      saveConfig();
      closeTextDialog();
      loadTest(false);
    });
    el.textDelete.addEventListener("click", function () {
      let name = el.textName.value.trim();
      if (!name) return;
      let texts = loadTexts();
      delete texts[name];
      saveTexts(texts);
      if (config.corpusId === name) { config.corpusId = "english1k"; saveConfig(); }
      el.textName.value = "";
      el.textBody.value = "";
      buildCorpusOptions();
    });

    el.themeSelect.addEventListener("change", function (e) {
      Themes.apply(e.target.value);
      e.target.blur();
    });

    el.restartBtn.addEventListener("click", function () { loadTest(false); el.restartBtn.blur(); });
    el.nextBtn.addEventListener("click", function () { loadTest(false); el.nextBtn.blur(); });
    el.repeatBtn.addEventListener("click", function () { loadTest(true); el.repeatBtn.blur(); });

    el.tabTest.addEventListener("click", showTest);
    el.tabHistory.addEventListener("click", function () {
      if (el.historyScreen.hidden) openHistory();
      else showTest();
    });
    el.closeHistory.addEventListener("click", showTest);

    el.nameFilter.addEventListener("change", renderResultsPage);
    el.compareGraph.addEventListener("mousemove", onCompareHover);
    el.compareGraph.addEventListener("mouseleave", hideChartTip);
    el.percentileInput.addEventListener("change", function () {
      let v = parseFloat(el.percentileInput.value);
      if (v >= 1 && v <= 100) { viewOpts.percentile = v; saveViewOpts(); }
      el.percentileInput.value = viewOpts.percentile;
      renderResultsPage();
    });
    el.windowInput.addEventListener("change", function () {
      let v = parseFloat(el.windowInput.value);
      if (v >= 0.5 && v <= 10) { viewOpts.window = v; saveViewOpts(); }
      el.windowInput.value = viewOpts.window;
      renderResultsPage();
    });

    el.resultsList.addEventListener("click", function (e) {
      let del = e.target.closest(".rr-del");
      if (!del) return;
      let row = del.closest(".result-row");
      let id = row.dataset.id;
      let run = Store.list().filter(function (r) { return r.id === id; })[0];
      if (!run) return;
      Store.remove(id);
      renderResultsPage();
      showToast("run deleted", run);
    });
    el.deleteNameBtn.addEventListener("click", function () {
      let name = el.nameFilter.value === "__all" ? "" : el.nameFilter.value;
      if (!name) { showToast("pick a name in the filter first"); return; }
      if (!window.confirm("delete ALL runs of \"" + name + "\"?")) return;
      let n = Store.removeByName(name);
      el.nameFilter.value = "__all";
      renderResultsPage();
      showToast(n + " runs deleted");
    });
    el.toastUndo.addEventListener("click", function () {
      if (lastDeleted) { Store.add(lastDeleted); lastDeleted = null; el.toast.hidden = true; renderResultsPage(); }
    });

    el.exportJsonBtn.addEventListener("click", function () {
      download("typing-results.json", Store.exportJSON(), "application/json");
    });
    el.exportCsvBtn.addEventListener("click", function () {
      download("typing-results.csv", Store.exportCSV(), "text/csv");
    });
    el.importBtn.addEventListener("click", function () { el.importInput.click(); });
    el.importInput.addEventListener("change", function () {
      let file = el.importInput.files[0];
      if (!file) return;
      let reader = new FileReader();
      reader.onload = function () {
        try {
          let res = Store.importJSON(String(reader.result), true);
          renderResultsPage();
          showToast("imported " + res.added + " runs");
        } catch (err) {
          showToast("import failed: " + err.message);
        }
      };
      reader.readAsText(file);
      el.importInput.value = "";
    });

    document.addEventListener("keydown", onKeyDown);

    window.addEventListener("resize", function () {
      if (st && st.finished) drawGraph(Metrics.windowSamples(st.keyLog, elapsedSec(), { window: viewOpts.window, step: viewOpts.step }));
      else if (st) updateCaret();
    });
  }

  /* ---------- init ---------- */
  function init() {
    Store = Storage.create(localStorage, "tst-results");
    cacheEls();
    loadConfig();
    let theme = Themes.load();
    Themes.apply(theme);
    buildThemeOptions();
    el.themeSelect.value = theme;
    el.nameInput.value = config.testName;
    buildValueButtons();
    buildCorpusOptions();
    updateNameList(Store.names());
    wire();
    loadTest(false);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { if (st && !st.finished) updateCaret(); });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
