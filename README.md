# typing speed test

A personal typing test for benchmarking keyboards and configurations. Based on [Codemonkey](https://github.com/fizzexual/Codemonkey) (MIT); word list from [Monkeytype](https://monkeytype.com) `english_1k`.

## What it does

- **Named tests** — label each run with a keyboard/config name in the config bar; results are stored per name so you can compare them.
- **Percentile speed metric** — the headline number is the average of the fastest N% of rolling-window speed samples (default: top 30% of 2-second windows). The percentile and window size are adjustable on the all-results screen and are recomputed from stored raw data.
- **Raw keystroke logs** — every run stores its full timestamped keystroke log, so any future view can be recomputed without re-typing.
- **WPM + CPM** — both plain (whole-run) and percentile (top-N%) variants.
- **Corpus options** — random English words (top 1000), a pinned seed for repeatable corpora, your own pasted text saved as a named corpus, or the Codemonkey code-snippet pool (10 languages).
- **Configurable duration** — 15 / 30 / 60 / 120 seconds; the timer starts on your first keystroke.
- **All-results screen** — long list of runs with per-run delete (with undo), per-name delete-all, a comparison graph color-coded by test name, and a problem-keys map.
- **Export/import** — full JSON backup (raw logs included) and CSV export; import merges by id without duplicates.

## Run it

Any static server works:

```sh
python -m http.server 8000
# then open http://localhost:8000
```

## Tests

```sh
npm install   # once (jsdom is the only dev dependency)
npm test      # node --test — core logic + DOM integration tests
```

## Layout

- `js/core/` — UMD modules loadable by both the browser and Node: seeded RNG, corpus builder, keystroke-log metrics, results storage.
- `js/app.js` — the engine + UI wiring.
- `test/` — Node test runner suite (core math and jsdom-driven UI flows).

Everything is stored locally in your browser (`localStorage`); nothing leaves your machine.
