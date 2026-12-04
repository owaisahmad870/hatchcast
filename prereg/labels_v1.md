# Pre-registration: cohort, sample and labels, version 1

Status: DRAFT until its SHA-256 is posted in a Solana mainnet memo. After that this file is never edited;
changes go in a new file with a new memo. Written 4 Dec 2026, before this project fetched any outcome.

## 1. Unit and clocks
- Unit: a token (Solana mint). The token of a pool is its `base_token` as returned by the CoinGecko onchain API.
- `t0`: `pool_created_at` of the token's earliest pool known to us.
- `T = t0 + 900 s`. Forecasts use only trades with `t0 <= block_timestamp <= T`.

## 2. Cohort
A token is in the cohort iff all hold:
1. Its earliest known pool is on one of these dexes, each verified on 4 Dec 2026 to return `launchpad_details`:
   `pump-fun`, `meteora-dbc`, `stonkfun`, `letsbonk-fun`, `raydium-launchlab`, `bags-fm`, `moonshot`, `moonit`.
2. That pool was either first seen by forward capture (started 2026-12-04T01:35:22Z), or was created at or after
   2026-12-01T01:35:22Z (72 hours earlier) inside a backfill clock hour accepted by the rule in section 7.
   Pools are enumerated back to 120 hours only to find each token's earliest pool and to count launches.
3. Tokens whose earliest known pool is on any other dex are left-censored and excluded. They are counted.

## 3. Sample
A cohort token is in the sample iff `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 10`.
The training set, the wallet registry and the live forecasts all use this one rule. p = 10 changes only by a new memo.

## 4. Definitions used by the labels
- Trades come from `GET /onchain/networks/solana/tokens/{mint}/trades/range` (token level, all pools,
  `per_page=300`, `include_anomalous=true`). Labels use only trades with `is_anomalous == false`.
- Developer proxy: the `tx_from_address` of the token's earliest trade, ordered by `(block_number, tx hash, index in tx)`.
  It is a proxy: we do not read the creation transaction.
- Label fetches happen no earlier than 30 minutes after the end of the label's window.

## 5. Forecast targets (graded live)

### Y1 `graduated_24h`
- Source: `launchpad_details` of the token's launch pool from `/onchain/networks/solana/pools/multi`.
- Y1 = 1 iff `completed == true` and `completed_at <= t0 + 24 h`. Otherwise 0.
- Population: sample tokens with `completed_at` missing or `> T`. Tokens graduated at or before T are excluded and counted.
- If `completed == true` and `completed_at` is null, the label is undetermined: excluded and counted.
- Audit: 100 labels are checked against the launchpad account read over Solana RPC (pump.fun: `complete` flag at byte 48).
  The disagreement count is published.

### Y2 `alive_24h`
- Window: `t0 + 20 h <= block_timestamp <= t0 + 24 h`.
- A wallet qualifies iff it is not the developer proxy and its trades in the window span at least 2 distinct blocks.
- Y2 = 1 iff qualifying wallets >= 5 **and** total buy + sell `volume_in_usd` in the window >= 500 USD.
- Sensitivity variants, published beside the headline: (3 wallets, 100 USD) and (10 wallets, 2,000 USD).
- Early stop: the window is paged newest-first until the strictest variant (10, 2,000) is met or the window is exhausted.
  If 20 pages (6,000 trades) are read without exhausting the window and a variant is still unmet, that variant is
  undetermined for the token: excluded and counted.

## 6. Descriptive outcomes (shown, not forecast in v1)
Measured on the sub-sample `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 2` only, to stay inside the API credit budget.
- Y3 `alive_7d`: the Y2 rule on the window `t0 + 6 d` to `t0 + 7 d`.
- Y4 `pump_and_dump_72h`: token USD price per trade is `price_from_in_usd` when the token is sold and
  `price_to_in_usd` when it is bought. `price_T` is the price of the last non-anomalous trade at or before T.
  Y4 = 1 iff max price in `(T, T + 72 h]` >= 10 x `price_T` and the last price at or before `T + 72 h` <= 10% of that max.
  Undefined if there is no trade at or before T.
- Y4 becomes a forecast target only through its own memo, posted by 9 Dec 2026.

## 7. Backfill acceptance
Backfilled pools are bucketed by the UTC clock hour of `pool_created_at`. An hour is accepted unless its pool count is
below 60% of the median count of the same clock hour on the other backfilled days. The first and last (partial) hours
are dropped. Rejected hours are listed publicly.

## 8. Populations reported for every metric
- ALL: every sample token in the target's population.
- ACTIVE@T: at least one non-anomalous buy in `[t0, T]` by a wallet other than the developer proxy. This is the headline.

## 9. Pass bar per target (ACTIVE@T, on the vault and on the live scorecard)
- Brier skill vs B0 (per-launchpad base rate from labels matured before T) > 0, with the 95% CI lower bound > 0.
- Log loss lower than B1 (logistic regression on unique buyers, buy/sell imbalance, net quote inflow), CI excluding 0.
- Calibration slope within 0.8 to 1.2.
- CIs: block bootstrap over 6-hour blocks of t0.
- A target that misses the bar leaves the headlines and stays on the scorecard as "not yet skilful".

## 10. Live scoring rule
A forecast counts only if the `blockTime` of its batch memo is earlier than the outcome's event time:
`completed_at` for a positive Y1, `t0 + 24 h` for a negative Y1, and `t0 + 20 h` for Y2.
Forecasts that fail this are excluded and counted.

## 11. What had been seen before this was written
- A research session on 3 to 4 Dec checked 774 pools at about 1 to 1.5 hours of age: 10 of 625 pump.fun launch pools
  had graduated; 46% had a trade in the last hour. These are not 24-hour outcomes.
- On 4 Dec 03:07 UTC one `pools/multi` call on 19 pools (one per dex) was made to see which dexes return
  `launchpad_details`; only the field names were read.
- No 24-hour outcome, base rate or label had been computed when this file was hashed.
