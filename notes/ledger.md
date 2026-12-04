# Ledger: experiments (pre-registered), learning log

**Summary (read first):**
- Predictions are written before the run and never edited; observed values go beside them.
- Day 0 (4 Dec): capture, backfill enumeration, memo plumbing. No outcomes or labels fetched before `prereg/labels_v1.md` is memo'd.

## Experiments (pre-registered)
| Date (UTC) | Hypothesis | Predicted | Kill rule | Observed | Kept? |
|---|---|---|---|---|---|
| 4 Dec 01:45 | E1 first capture run: `new_pools` pages back ≥400 pages without a cap | 400 pages, ~8,000 pools spanning ~4–5 h, ≥75% pump-fun | cap <100 pages → megafilter becomes primary | 400 pages served, 7,746 pools over 3.4 h (22:11–01:34 UTC), 82% pump-fun (87% on launchpad dexes). No cap. | yes |
| 4 Dec 01:45 | E2 T-window trades cost for the p=10 sample | 2.2 calls/token (spec K5), mean 390 trades/token | >4 calls/token → lower p before prereg | 1.455 calls/token, mean 200 trades/token (n=400 sampled tokens). Cheaper than predicted. | p=10 stands |
| 4 Dec 01:45 | E3 compact trade parquet size | ≤150 bytes/trade zstd → ≤100 MB/day at 3.5k tokens/day | >150 MB/day → drop `trade_id`/`tx_hash` to an 8-byte hash, or store bundles as release assets | 194 B/trade with full ids → ~180 MB/day: kill rule fired. Compact schema (tx hash cut to 16 chars, no trade id): 68 B/trade → ~65 MB/day. | compact schema |
| 4 Dec 01:45 | E4 backfill enumeration, 120 h, all Solana dexes via megafilter 1-hour windows | ~200k pools, ~10k credits, <5% of hours rejected by the 60%-of-median rule | >20k credits → restrict to launchpad dexes | running since 02:05 UTC; first hour: 123 pages, 2,436 pools → projected ~14k credits (above the 10k prediction, below the kill rule) | pending |
| 4 Dec 01:45 | E5 steady-state enumeration cost (new_pools every 5 min + hourly megafilter sweep) | ≤4.5k credits/day | >6k/day → sweep every 3 h | projected ~5.4k/day from measured rates (2.7k + 2.7k); 24 h actuals pending | pending |
| 4 Dec 01:45 | E6 K4 send: devnet memo sent and read back from logs | works if devnet airdrop succeeds from this IP; else blocked on faucet | — | Devnet `requestAirdrop` → HTTP 410. Not sent. Signed 247-byte tx simulates to `AccountNotFound` (unfunded) on mainnet; a real mainnet memo read back from logs matches; both mainnet RPCs answer. | send still open |
| 4 Dec 01:45 | E7 K5 on real code: two clean runs of features on recorded trades give identical SHA-256 | identical | any diff → fix before prereg | Identical: `93d87692…d2482d` (197,779 bytes) from two runs of `lt.features`; order-invariance and no-read-after-T unit tests pass | yes |
| 4 Dec 03:35 | E8 backfill T-window trades, 72 h, p=8 | ~11.5k tokens (72 h × ~2,000 launchpad tokens/h × 8%), ~17k calls at 1.45/token, ~6 h runtime | >30k calls → stop (hard cap in code) | | |
| 4 Dec 04:15 | E9 base rates on non-vault rows, first matured cohort (written before any label was read) | Y1 graduated in (D, 24 h]: 1.2% of the population (plausible 0.5–2.5%); graduated by D (excluded): 1.5%; Y2 alive at 20–24 h: 2% (0.5–5%); ACTIVE@T share 91% | Y1 or Y2 positives < 100 by 6 Dec → that target cannot be validated; say so and keep it off the headline | | |
| 4 Dec 04:15 | E10 wallet-history ceiling: share of a token's buyers seen on an earlier sampled token within 24 h | ≥30% of buyers (bots trade many launches even at an 8% sample) | <10% → wallet history is mostly empty; ship v1 without it and say so | | |
| 4 Dec 04:15 | E11 warm-up check: classifier telling early rows (t0 before 3 Dec 00:00) from late rows using wallet-history columns only | AUC ≤ 0.65 once rows with <24 h of history are dropped | AUC > 0.75 → wallet-history columns leave v1 (they would encode calendar time) | | |

## Learning log
| Date | Decision | Why | Result |
|---|---|---|---|
| 4 Dec | Capture runs in the public repo's Actions; private repo receives pushes via a deploy key | Private-repo Actions minutes would run out at a 5-min cron | |
| 4 Dec | Enumeration pages newest-first and stops at the first fully known page | "2 h to exhaustion" each run would cost ~50k credits/day | |
| 4 Dec | As-live T-window trade fetches start on day 0 (fetch at T+2 min, lag stored) | Live inference sees fresh, possibly lagging trades; backfilled trades are already restated | |
| 4 Dec | `new_pools` has no 10-page cap (12 pages served, 01:32 UTC probe) | measured | |
| 4 Dec | Shared key: owner's `D:/NumerAI/numerai_research/v21_cg_archive.py` (CAP 150k) drains ~410 credits/min | idle `/key` delta 409 per 60 s with none of our calls | owner to decide; our throttle set to ~100/min |
| 4 Dec | First Actions capture run 02:02 UTC: 420 pools, 269 sampled tokens, 43,136 trades, 385 calls, success | — | scheduled cron not yet observed firing |
| 4 Dec | Pushed a syntax-broken `capture.py` (sed mangled a string; `&&` chain did not stop at a heredoc failure) | fixed in the next commit; rule: run tests as their own gated step before `git commit` | |
| 4 Dec 02:40 | Owner: let the NumerAI archiver finish (stops when the key's monthly total passes 150k) | owner's decision | our budget ≈ 350k; megafilter sweep stays at 1 h every 6 h |
| 4 Dec 02:42 | Capture self-dispatches its next run (200 s pause) when started manually | no `schedule` run fired in the first 40 min | |
| 4 Dec 03:05 | Chain is its own `always()` job with 8 retries; trade fetches have a 10-min budget | owner: chain must not die | Cancelled a live run mid-capture: capture=cancelled, chain=success, next run started 03:04 UTC. A deliberate-failure run was superseded as a duplicate pending run (concurrency guard). |
| 4 Dec 03:08 | `prereg/labels_v1.md` drafted (cohort = 8 dexes verified to return `launchpad_details`; Y1, Y2, sensitivity, pass bars, live scoring rule) | must be memo'd before any outcome is fetched | DRAFT: waiting on wallet funding + owner approval |
| 4 Dec 03:09 | Full order-flow feature set (46 features) in `lt/features.py`, hand-computed tests | §5.1 | K5 re-run: identical `14f76bde…571ae` twice (669 tokens). 91% ACTIVE@T; median 34 trades, 6 unique buyers; median 796 s since last trade at T |
| 4 Dec 03:09 | Governor now enforces: trade fetches pause above 18k own calls/UTC day or below 30k key credits; logged as `capture-capped` | spec §4.5 | not yet triggered |
| 4 Dec 03:20 | Snapshots for a later model: `snap_T` (pools/multi, every sample token once at age 10–25 min) and `info_T` (token info, 2% of all tokens = a fifth of the sample); raw attributes as JSON in the private repo | owner request; info costs 1 credit/token so the full sample (~4.8k/day) does not fit the budget | live test: 40 snaps at age ~19 min, 521 B/row; info 2.6 KB/row. Predicted cost ≤300 + ~1k credits/day |
| 4 Dec 03:20 | Daily compaction inside the capture job: finished UTC days merged to ≤400k-row parts, row-count checked before deleting | thousands of per-run files/day | unit-tested; first real compaction after 00:00 UTC 5 Dec |
| 4 Dec 03:20 | `read_all` reads files one by one and unifies schemas | compaction test exposed a crash when one small file has an all-null column | fixed |
| 4 Dec 03:35 | Owner: backfill of trades and labels limited to 72 h (enumeration still runs to 120 h for earliest-pool lookup and launch counts) | each backfilled day ≈ 12k credits; budget has no slack | prereg draft updated |
| 4 Dec 03:35 | Y3/Y4 descriptive outcomes on the 2% sub-sample only; restatement check moved to 6 Dec | budget; check must precede the freeze | prereg draft updated |
| 4 Dec 03:35 | p stays 10 in live capture until the memo; final p is set at memo time from measured costs (p=8 likely). Backfill trades fetched at p=8, topped up if p stays 10 | measured, not assumed; mod<8 is a subset of mod<10 | |
| 4 Dec 03:36 | K4 send PASS: self-test memo on mainnet, read back from logs, idempotent re-send returns the same signature; fee 0.000005 SOL | wallet funded by owner (0.05 SOL) | sig `AedGGGy4…nbikqr` |
| 4 Dec 03:40 | Pre-freeze review changes: p=8; deadline D = t0+45 min for Y1 population and live scoring; launch-block wallets replace the developer proxy (proxy matched `developer_address` 14/23, dev in launch block 19/23); Y2 counts single-trade wallets (2-block rule kept as a sensitivity variant); pump-and-dump outcome dropped from v1 | reviewer findings + budget (p=10 ≈ 386k needed vs ~350k; p=8 ≈ 338k) | no trades precede t0 (0/20 tokens); first trade at t0 for 1,280/1,330 |
| 4 Dec 03:42 | `prereg/labels_v1.md` FROZEN: sha256 `996b7721…17cee6` at commit `e292754ded`, memo sig `5re8azay…dZcAH`, blockTime 03:42:32 UTC | labels may now be fetched | see `prereg/memos.md` |
| 4 Dec 04:00 | Owner picked the name Hatchcast; repos renamed `hatchcast` / `hatchcast-raw` | owner | |
| 4 Dec 04:00 | Label job (Y1 via pools/multi, Y2 via trades with early stop), published `features_T`, private `launch_w`, all inside the capture run; governor: only the 30k reserve stops live trades, the 18k daily cap pauses labels and info first | owner: gather all data for Kaggle now | first labels arrive once backfilled tokens older than 24.5 h have trades pushed |
| 4 Dec 04:00 | Trade backfill switched to oldest-first (was newest-first: nothing labelable for hours); local backfill data pushed every 15 min | sequencing flaw found in a sanity check | 1,600 newest tokens were already done |
| 4 Dec 04:00 | Pump-and-dump (Y4) pre-registered separately and memo'd: descriptive, 2% sub-sample, 15-minute candles | owner: do not leave it hanging; budget does not allow the full sample | see `prereg/memos.md` |
| 4 Dec 04:15 | VAULT: rows with t0 ≥ 2026-12-05T12:00:00Z. The dataset builder withholds their labels until the vault is opened once, after the freeze | pre-registered vault guard | |
| 4 Dec 04:15 | Label usable in any feature or baseline only if t0 + 24 h 30 min ≤ T of the row being built (never `fetched_utc`) | backfilled labels are all fetched today; live must match batch | |
| 4 Dec 04:15 | Out of model v1: theme ids / embedding novelty (engine not built before the freeze) and Fear & Greed (not a CoinGecko field) | scope | |
