# Pre-registration: cohort, sample and labels, version 1

This file is frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It is never edited
after that; changes go in a new file with a new memo. Written 4 Dec 2026, before this project fetched any label.

## 1. Unit and clocks
- Unit: a token (Solana mint). The token of a pool is its `base_token` as returned by the CoinGecko onchain API.
- `t0`: `pool_created_at` of the token's earliest pool known to us.
- `T = t0 + 900 s`. Forecasts use only trades with `t0 <= block_timestamp <= T`.
- `D = t0 + 2700 s` (45 minutes): the deadline by which a forecast must be on Solana (section 10).

## 2. Cohort
A token is in the cohort iff all hold:
1. Its earliest known pool is on one of these dexes, each verified on 4 Dec 2026 to return `launchpad_details`:
   `pump-fun`, `meteora-dbc`, `stonkfun`, `letsbonk-fun`, `raydium-launchlab`, `bags-fm`, `moonshot`, `moonit`.
2. That pool was either first seen by forward capture (started 2026-12-04T01:35:22Z), or was created at or after
   2026-12-01T01:35:22Z (72 hours earlier) inside a backfill clock hour accepted by the rule in section 7.
   Pools are enumerated back to 120 hours only to find each token's earliest pool and to count launches.
3. Tokens whose earliest known pool is on any other dex are left-censored and excluded. They are counted.

## 3. Sample
A cohort token is in the sample iff `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 8`.
The training set, the wallet registry and the live forecasts all use this one rule. p = 8 changes only by a new memo.
(p = 8 is what the API credit budget allows with a reserve; measured costs are in `notes/knowledge.md`.)

## 4. Definitions used by the labels
- Trades come from `GET /onchain/networks/solana/tokens/{mint}/trades/range` (token level, all pools,
  `per_page=300`, `include_anomalous=true`). Labels use only trades with `is_anomalous == false`.
- Launch-block wallets: every `tx_from_address` with a non-anomalous trade in the block of the token's earliest trade.
  They stand in for the creator and its bundle. (We tested "sender of the earliest trade" as a developer proxy against
  the API's `developer_address` on 23 tokens: it matched 14 times; the developer was among the launch-block wallets 19 times.)
- Label fetches happen no earlier than 30 minutes after the end of the label's window.

## 5. Forecast targets (graded live)

### Y1 `graduated_24h`
- Source: `launchpad_details` of the token's launch pool from `/onchain/networks/solana/pools/multi`.
- Population: sample tokens not graduated at D, that is `completed_at` missing or `> D`. Tokens graduated at or
  before D are excluded and counted.
- Y1 = 1 iff `completed == true` and `D < completed_at <= t0 + 24 h`. Otherwise 0.
- If `completed == true` and `completed_at` is null, the label is undetermined: excluded and counted.
- Audit: 100 labels are checked against the launchpad account read over Solana RPC (pump.fun: `complete` flag at byte 48).
  The disagreement count is published.

### Y2 `alive_24h`
- Window: `t0 + 20 h <= block_timestamp <= t0 + 24 h`.
- A wallet qualifies iff it is not a launch-block wallet.
- Y2 = 1 iff qualifying wallets >= 5 **and** total buy + sell `volume_in_usd` in the window >= 500 USD.
- Sensitivity variants, published beside the headline: (3 wallets, 100 USD); (10 wallets, 2,000 USD); and the headline
  thresholds counting only qualifying wallets whose trades in the window span at least 2 distinct blocks.
- Early stop: the window is paged newest-first until the strictest variant (10, 2,000) is met or the window is exhausted.
  If 20 pages (6,000 trades) are read without exhausting the window and a variant is still unmet, that variant is
  undetermined for the token: excluded and counted.

## 6. Descriptive outcome (shown, not forecast in v1)
- Y3 `alive_7d`: the Y2 rule on the window `t0 + 6 d` to `t0 + 7 d`, measured on the sub-sample
  `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 2` only, to stay inside the API credit budget.
- A pump-and-dump outcome is not part of version 1. If added, it gets its own file and memo first.

## 7. Backfill acceptance
Backfilled pools are bucketed by the UTC clock hour of `pool_created_at`. An hour is accepted unless its pool count is
below 60% of the median count of the same clock hour on the other backfilled days. The first and last (partial) hours
are dropped. Rejected hours are listed publicly.

## 8. Populations reported for every metric
- ALL: every sample token in the target's population.
- ACTIVE@T: at least one non-anomalous buy in `[t0, T]` by a wallet that is not a launch-block wallet. This is the headline.

## 9. Pass bar per target (ACTIVE@T, on the vault and on the live scorecard)
- Brier skill vs B0 (per-launchpad base rate from labels matured before T) > 0, with the 95% CI lower bound > 0.
- Log loss lower than B1 (logistic regression on unique buyers, buy/sell imbalance, net quote inflow), CI excluding 0.
- Calibration slope within 0.8 to 1.2.
- CIs: block bootstrap over 6-hour blocks of t0.
- A target that misses the bar leaves the headlines and stays on the scorecard as "not yet skilful".

## 10. Live scoring rule
A forecast counts on the live scorecard only if the `blockTime` of its batch memo is at or before D, whatever the
outcome turns out to be. Forecasts whose memo lands after D are excluded and counted, for Y1 and Y2 alike.
(D precedes every Y1 outcome in the population and the start of the Y2 window.)

## 11. What had been seen before this was frozen
- A research session on 3 to 4 Dec checked 774 pools at about 1 to 1.5 hours of age: 10 of 625 pump.fun launch pools
  had graduated; 46% had a trade in the last hour. These are not 24-hour outcomes.
- First-15-minute trades of about 1,300 sample tokens, and summaries of features built from them (for example the
  share with a buy from a non-launch wallet, median trade counts).
- Snapshots taken 10 to 25 minutes after t0 for 107 tokens; 2 showed `completed == true` at snapshot time.
  Token-info snapshots for 25 tokens, used for the developer-proxy test in section 4.
- 5% of 1,330 sample tokens had a trade on a non-launch pool (pumpswap, meteora-damm-v2, raydium) within 15 minutes.
- No outcome at 24 hours, no base rate at 24 hours and no label had been fetched or computed.
