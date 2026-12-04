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
- **Day 0 (4 Dec) done**: public repo `owaisahmad870/launch-forecast` (+ private `-raw`), secrets set, CI green (tests + gitleaks), capture runs green by manual dispatch (scheduled cron not yet seen firing), K5 pass on real code, memo code signs/simulates/reads back.
- **Running**: local backfill enumeration 4–120 h (`lt.backfill`, log `..\secretsackfill.log`); when done: commit in `data/`, `git pull --rebase`, push (never stash), then apply the 60% rule on clock hours of `pool_created_at`.
- **Open**: K4 real send (wallet `2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd` unfunded); ToS unread; governor logs but does not enforce; daily compaction job; names not screened vs rival list/X.
- **Budget**: owner's NumerAI archiver stops when the key's monthly total passes 150k → ~350k for us; plan ≈ 17k/day to 22 Dec. Megafilter sweep cut to a 1-h window every 6 h.
- **Next (5 Dec)**: `prereg/labels_v1.md` + mainnet memo (needs funding + approval); full §5.1 features; backfilled T-window trades; labels.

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

## Agent skills

### Issue tracker

Local markdown: issues are files under `.scratch/<feature>/` (gitignored; the repo is public). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root, created lazily. See `docs/agents/domain.md`.

## Rejected (don't retry)
| Date | Idea | Why |
|---|---|---|
| 4 Dec | Megafilter "last 2 h to exhaustion" every run | ~50k credits/day; stop-at-known-page costs ~2.4k |
| 4 Dec | Full `trade_id` + `tx_hash` per trade row | 194 B/trade → ~180 MB/day; compact schema is 68 B/trade |
| 4 Dec | Capture cron in the private repo | Private Actions minutes run out in days |
| 4 Dec | Storing bulk raw JSON responses | ~750 MB/day; receipts (SHA-256) + compact parquet instead |
