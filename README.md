# ERGOSCOPE — Frontier AI Labour Index

*From the Greek ergon, work, and skopein, to observe. An instrument for observing work.*

A measure of open engineering, research and commercial roles across
frontier AI organisations, and what the composition reveals.

## Files

| File | Role |
|---|---|
| `ergoscope.html` | The index. Fetches `role_snapshot` from Postgres and computes every figure at load. |
| `classify.cjs` | Single source of truth: function, seniority, location, salary. Pure functions of the posting's own text. |
| `audit_rules.js` | Independent recompute. Diffs page state and rendered DOM. Blocks publish on mismatch. |

## The one rule

No number on the dashboard may be typed by hand. Two audits of an earlier build
found 27 errors and every one was hand-derived. Nothing here embeds a figure:
the page reads rows and derives, and `audit_rules.js` re-derives independently.

## Run it

```bash
python3 -m http.server 8080     # then open http://localhost:8080/ergoscope.html
```

In the browser console, with the page open, after loading `audit_rules.js` (the page does not load it):

```js
await ErgoAudit.run()           // throws on any verification failure
```

## Data

Supabase project `ergoscope`. The collector calls write functions with the key in `SUPABASE_PUBLISHABLE_KEY`; restrict those functions to a non-public role before using this in production.

Tables: `role_snapshot` (one row per role per run), `run_log` (per source per
run), `wayback_history` (volume only), `role_flow` (derived run-over-run).

## State

Collected twice weekly from Aug to Sep 2026. The included snapshot is the 7 Sep 2026 run (4,091 roles, 29 organisations). On this snapshot the audit reports 1 failure (Anthropic +45.8% against the baseline, flagged as 'suspect the parser'), so it is shown as a past run, not a published result.

## The two-agent workflow

**Fetch agent** collects, normalises and validates. It writes no interpretation.
Everything it produces lands in `role_snapshot` and `run_log`.

**Analyst agent** is spawned separately, receives only the aggregates, and cannot
fetch. It writes one reading per chart plus standalone observations, and stores
each with the raw figures the sentence depends on.

**The analyst is audited, not trusted.** `audit_rules.js` rebuilds every cited
figure from `role_snapshot` and drops any claim that does not reconcile. Tested
by inserting a deliberately false finding: it was caught and dropped, naming the
exact discrepancy, while the 13 real findings passed.

Findings are bound to the run they were drawn from, so a reading can never be
shown against numbers it was not computed on.

## About this public copy (December 2026)

- **Live page:** [gagangujral.com/ergoscope](https://gagangujral.com/ergoscope)
- **Run it locally:** `python3 -m http.server 8080` in this folder, then open `http://localhost:8080/ergoscope.html`. The page reads the included `snapshot.json` (public job postings collected from official career pages, September 2026).
- **Live database mode** (`?live`): set `window.ERGO_CONFIG = { supabaseUrl: "…", supabaseKey: "<publishable key>" }` before the page script. For the collector, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the environment. Never put a service-role key in the browser or in this repo.
- **Tests:** `node classify.test.cjs` (122 checks), `node collect_discover.test.cjs` (36), `node audit_saturation.test.cjs` (4). They run on every push.
- Built with a team of AI agents (a fetch agent, an analyst agent and an independent audit), directed and reviewed by me.
- The project's own scheduler notes, scripts and keys were removed from this copy; the history starts fresh here.
