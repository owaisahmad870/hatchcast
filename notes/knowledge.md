# Knowledge: measured facts, budget, storage

**Summary (read first):**
- 1 credit per 200 call. `new_pools` has no page cap (400 pages served). Trades are cursor-paged, newest first.
- 4 Dec: ~38 pools/min; 87% of pools are on launchpad dexes; p=10 sample ≈ 4.8k tokens/day at ~1.45 calls/token.
- Another workload on the same key burned ~410 credits/min on 4 Dec (owner's NumerAI archiver, CAP 150k). Budget from our own call log.
- Compact trades: 68 B/trade → ~65 MB/day in the private repo.

## API facts (measured 4 Dec 01:30–02:00 UTC)
- `/key` → `current_total_monthly_calls` 39,194 at 01:32 UTC; 49,587 at 01:56.
- Idle drain with none of our calls: 409 credits/60 s, 146/20 s (02:00 UTC). Local process `D:\NumerAI\numerai_research\v21_cg_archive.py` reads `../coingecko.txt`, `CAP = 150_000`.
- `new_pools?page=N&include=base_token`: 20 rows/page, pages overlap slightly (page 2 had 15 new), `included` carries token name/symbol/image.
- 400 pages = 7,746 pools spanning 22:11–01:34 UTC (3.4 h): pump-fun 6,361, pumpswap 473, meteora-damm-v2 409, meteora-dbc 249, raydium-launchlab 84, stonkfun 75, bags-fm 31, meteora-dlmm-pro 18, meteora 11, raydium 10, fluxbeam 9, raydium-clmm 7, letsbonk-fun 7, moonshot 2.
- Megafilter without `dexes` works (all Solana dexes), `include=base_token` works.
- Capture–recapture, window 00:45–01:40 UTC: new_pools 1,987, megafilter 1,977, both 1,975.
- `trades/range`: `meta.next_cursor`, pass it back as `cursor`. Trade id = `solana_<block>_<txhash>_<idx>_<unix>`. 113 KB for 108 trades (≈1 KB/trade raw).
- T-window trades, 400 sampled tokens: 79,974 trades (mean 200), 1.455 pages/token, none incomplete at a 40-page cap; min 1 trade (no zero-trade launchpad tokens in 150).
- Wheels for Python 3.13 exist on Linux and Windows: pyarrow 26.0.1, solders 0.29.0, lightgbm 4.7.0.

## Credit budget (revise when the other workload's total is known)
| Job | Measured/day |
|---|---|
| enumerate new_pools | ~2.7k (38 pools/min ÷ 20) |
| megafilter recapture sweep (hourly, full window) | ~2.7k |
| T-window trades (p=10) | ~7k (4.8k tokens × 1.455) |
| labels, snapshots, metas | not built yet |

## Storage
- Public `data` branch: `launches/<date>/<HHMMSS>.parquet`, `trades_index/`, `receipts/`, `credits.csv`, `coverage.csv`, `state.json`. Small files per run; needs a daily compaction job (not built).
- Private raw repo: `trades_T/<date>/<HHMMSS>.parquet` (tx hash truncated to 16 chars; `block_number` + `tx16` identify the tx).

## Snapshots and compaction (4 Dec)
- `private/snap_T`: mint, pool, snap_utc, age_s, attrs (JSON of the pools/multi attributes: 19 keys incl. transactions m5/m15/m30/h1/h6/h24 and launchpad_details). Never fed to model v1. Never use `reserve_in_usd` for curves.
- `private/info_T`: same shape from `tokens/{mint}/info` (28 keys incl. `developer_address`, holders, authorities, socials, gt_score) for `sha256(mint) % 100 < 2`.
- Tokens missed when the chain gaps more than 25 min have no snapshot: missingness tracks pipeline delay.
- Compaction: day folders older than today become `part-NNN.parquet`. Git history still holds the small files (repo size is roughly 2x the data).

## To do / unverified
- CoinGecko API ToS not read yet.
- Launchpad dex list (`LAUNCHPADS` in `lt/capture.py`) is from dex ids, not verified per dex.
- Base token is assumed to be the launched token for launchpad pools (one megafilter row had a `…pump` quote token).
