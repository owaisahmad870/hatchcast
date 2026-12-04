# Launch forecast (name TBD) — win "Long Tail: Analytics, Data & Media" (CoinGecko × Superteam Earn)

Goal: 1st place. Deadline 2026-12-15 23:59 UTC (internal: 15 Dec 20:00 UTC). Full brief: `D:\Coingecko\MASTER_PROMPT.md`.
Product: calibrated probabilities for every Solana token launch 15 min after birth, memo'd on Solana before the outcome, graded in public.

## done_when (not ours to grade)
- Scorecard shows ≥5 days of live, memo-anchored forecasts; pass bars judged by the pre-registered rules.
- Fresh clone reproduces `predict-once` and `reproduce-vault`; gitleaks clean on full history of both repos.
- Independent judge-simulation reviewer findings closed. Submitted by 15 Dec 20:00 UTC.

## Working rules
- Truth over polish: every shipped number traces to a receipt (path, params, UTC, SHA-256) + deterministic code.
- Pre-register in `notes/ledger.md` before each experiment; never edit a past prediction.
- Never print, log or commit a secret. Never Read `.env`, `..\coingecko.txt`, `..\secrets\`.
- No outcomes/labels fetched before `prereg/labels_v1.md` is memo'd on mainnet.
- Use `.venv` (never the global Python: other projects pin pyarrow there).
- Concise replies: result, numbers vs prediction, what was logged, 3–4 options.

## Now (update every step)
- **Day 0 (4 Dec)**: capture job built and measured locally; see ledger E1–E7.
- **Running**: `capture.yml` every 5 min (public repo Actions) → `data` branch + private raw repo.
- **Next**: backfill enumeration ≤120 h; burner wallet + memo; 5 Dec: `prereg/labels_v1.md` + mainnet memo.
- **Blocker for owner**: another workload on the same key (see `notes/knowledge.md`).

## Notes map (read the summary first)
| File | What's inside | Read when |
|---|---|---|
| `notes/ledger.md` | Pre-registered experiments, learning log | Before/after any experiment or decision |
| `notes/knowledge.md` | Measured API facts, budget, storage, repo layout | Choosing data, budgeting calls |
| `notes/security.md` | Secret custody map | Touching any secret or workflow |
| `notes/audits.md` | Advisor / reviewer findings and their status | Planning; before freeze and submit |

## Layout
- `lt/cg.py` HTTP wrapper (throttle, receipts) · `lt/capture.py` enumerate + as-live T-window trades · `tasks.py` task runner
- `data/` = checkout of the public `data` branch · `private/` = checkout of the private raw repo (both gitignored on main)

## Rejected (don't retry)
| Date | Idea | Why |
|---|---|---|
| 4 Dec | Megafilter "last 2 h to exhaustion" every run | ~50k credits/day; stop-at-known-page costs ~2.4k |
| 4 Dec | Full `trade_id` + `tx_hash` per trade row | 194 B/trade → ~180 MB/day; compact schema is 68 B/trade |
| 4 Dec | Capture cron in the private repo | Private Actions minutes run out in days |
| 4 Dec | Storing bulk raw JSON responses | ~750 MB/day; receipts (SHA-256) + compact parquet instead |
