# Pre-registration: forecast only launches still trading at minute 15, version 1.2

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It amends `labels_v1.md` and
`labels_v1_1.md`, which stay unedited. Where they differ, this file applies from its memo time on.
Written 4 Dec 2026.

## Why this amendment exists
With every 2-hour label measured so far (1,793 sample tokens, t0 from 2026-12-01T01:36Z to 19:12Z):
- Y5 (still trading at 1 to 2 h): 16 of 1,793 = 0.89%. Y6 (4 to 6 h): 12 of 1,592 = 0.75%.
- Tokens with a trade in the last 5 minutes before T: 246 (13.7%). Of those, 13 were Y5 = 1 (5.3%).
- All other tokens: 3 of 1,547 were Y5 = 1 (0.19%).
At a 6% sample that is about 24 Y5 positives a day, below the 150 needed by the freeze (the kill rule of v1.1).
Almost all the uncertainty sits in the tokens still trading at minute 15, so the label budget moves there.

## What changes
1. **Sample**: `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 12` (was 6; every token in the old sample is in the new one).
   First-15-minute trades are fetched for every sample token, as before. The 72-hour backfill is extended to this sample
   under the same acceptance rule.
2. **LIVE@T**: a token is LIVE@T iff the trades fetched for its forecast (fetched no earlier than T + 2 min) contain at
   least one non-anomalous trade with `T - 300 s <= block_timestamp <= T`.
3. **Forecasts are made only for LIVE@T sample tokens.** Y5, Y6 and Y1 are measured and graded only for them.
   LIVE@T is the headline population for every metric and for the pass bar. ACTIVE@T is reported within it.
4. **Tokens that are not LIVE@T get no model forecast.** The site states their measured survival rate instead.
   To keep that rate current, the monitor sub-sample `% 100 < 1` is measured for Y5 and Y6 whether or not it is LIVE@T.
5. **One population for every history.** The baselines B0, B1 and B1r, and the wallet-history outcome rates, use labels
   of LIVE@T tokens only. Wallet activity counts use all sample tokens.
6. **Descriptive outcomes** Y2 (24 h), Y3 (7 d) and Y4 (pump-and-dump) are measured on LIVE@T tokens of the sub-sample `% 100 < 2`.
7. Unchanged: the definitions of Y5, Y6 and Y1, the pass bar including B1r, the deadline D = t0 + 45 min, the live
   scoring rule, the wind-down from 2026-12-23 and the budget fallback.

## What had been seen before this was frozen
- The gate in item 2 was chosen **after** reading 2-hour and 6-hour outcomes by group on the labels above (the three
  figures in "Why"), and after comparing it with trade-count thresholds on the same labels. It is therefore a
  data-driven choice of population, not a forecast; no model had been fitted to any label.
- A snapshot-based screen was tried and dropped: the pool snapshot's trade counters lagged the trade data for busy tokens.
- Gate stability: the first-15-minute trades of 200 tokens captured live were fetched again 2 to 4 hours later.
  The gate flipped for 0 of 200 and no feature value changed.
- The LIVE@T share by capture delay: 13.6% (fetched within 10 minutes of T, n = 412) to 16.5% (n = 570); 14.0% in the backfill (n = 7,600).

## Predictions written before measuring on new data
- LIVE@T share of sample tokens: 14% (plausible 11 to 17%).
- Among LIVE@T: Y5 = 5% (3 to 8%); Y6 = 4% (2.5 to 7%). About 40 Y5 positives a day.
- Kill rules stand as in v1.1: a target with fewer than 150 positives in the training rows at the freeze is not validated
  and leaves the headline; if both fail, forecasts are published as unvalidated and the scorecard says so.
