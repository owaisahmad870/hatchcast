# Ledger: experiments (pre-registered), learning log

**Summary (read first):**
- Predictions are written before the run and never edited; observed values go beside them.
- Day 0 (4 Dec): capture, backfill enumeration, memo plumbing. No outcomes or labels fetched before `prereg/labels_v1.md` is memo'd.

## Experiments (pre-registered)
| Date (UTC) | Hypothesis | Predicted | Kill rule | Observed | Kept? |
|---|---|---|---|---|---|
| 4 Dec 01:45 | E1 first capture run: `new_pools` pages back ≥400 pages without a cap | 400 pages, ~8,000 pools spanning ~4–5 h, ≥75% pump-fun | cap <100 pages → megafilter becomes primary | | |
| 4 Dec 01:45 | E2 T-window trades cost for the p=10 sample | 2.2 calls/token (spec K5), mean 390 trades/token | >4 calls/token → lower p before prereg | | |
| 4 Dec 01:45 | E3 compact trade parquet size | ≤150 bytes/trade zstd → ≤100 MB/day at 3.5k tokens/day | >150 MB/day → drop `trade_id`/`tx_hash` to an 8-byte hash, or store bundles as release assets | | |
| 4 Dec 01:45 | E4 backfill enumeration, 120 h, all Solana dexes via megafilter 1-hour windows | ~200k pools, ~10k credits, <5% of hours rejected by the 60%-of-median rule | >20k credits → restrict to launchpad dexes | | |
| 4 Dec 01:45 | E5 steady-state enumeration cost (new_pools every 5 min + hourly megafilter sweep) | ≤4.5k credits/day | >6k/day → sweep every 3 h | | |
| 4 Dec 01:45 | E6 K4 send: devnet memo sent and read back from logs | works if devnet airdrop succeeds from this IP; else blocked on faucet | — | | |
| 4 Dec 01:45 | E7 K5 on real code: two clean runs of features on recorded trades give identical SHA-256 | identical | any diff → fix before prereg | | |

## Learning log
| Date | Decision | Why | Result |
|---|---|---|---|
| 4 Dec | Capture runs in the public repo's Actions; private repo receives pushes via a deploy key | Private-repo Actions minutes would run out at a 5-min cron | |
| 4 Dec | Enumeration pages newest-first and stops at the first fully known page | "2 h to exhaustion" each run would cost ~50k credits/day | |
| 4 Dec | As-live T-window trade fetches start on day 0 (fetch at T+2 min, lag stored) | Live inference sees fresh, possibly lagging trades; backfilled trades are already restated | |
| 4 Dec | `new_pools` has no 10-page cap (12 pages served, 01:32 UTC probe) | measured | |
