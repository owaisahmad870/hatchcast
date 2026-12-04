# Pre-registration: short-horizon targets and sample, version 1.1

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It amends `prereg/labels_v1.md`
(memo 2026-12-04T03:42:32Z), which stays unedited. Where the two differ, this file applies from its memo time on.
Written 4 Dec 2026, after the first 24-hour labels and before any 2-hour or 6-hour label was computed.

## Why this amendment exists
Every label measured so far, as of 2026-12-04T04:16Z: 800 sample tokens, all launched in one 7-hour stretch
(t0 from 2026-12-01T01:36Z to 08:46Z). They gave:
- Y1 (graduates after D, within 24 h): 4 of 766 = 0.52%.
- Graduated at or before D (outside the Y1 population): 34 of 800 = 4.25%. Of 38 graduations, 34 happened within 45 minutes.
- Y2 (still trading at 20 to 24 h): 2 of 800 = 0.25%.
At these rates the sample yields roughly 19 and 9 positives a day. That is too few to validate a model before the
freeze, so the kill rule we wrote beforehand applies: neither target can carry the headline.

## What changes
1. **Sample**: `int(sha256(mint_utf8).hexdigest(), 16) % 100 < 6` (was 8). Every token in the new sample was in the old one.
   Training, wallet history and live forecasts use only this sample.
2. **New forecast targets**, forecast at T = t0 + 15 min and graded live:
   - **Y5 `alive_2h`**: window `t0 + 1 h <= block_timestamp <= t0 + 2 h`.
   - **Y6 `alive_6h`**: window `t0 + 4 h <= block_timestamp <= t0 + 6 h`.
   - Both use the Y2 rule of `labels_v1.md` section 5 unchanged: label 1 iff at least 5 wallets that are not launch-block
     wallets traded in the window **and** total non-anomalous buy + sell volume in the window is at least 500 USD.
   - Same sensitivity variants, same early stop and same 20-page limit as Y2. Fetched no earlier than 30 minutes after
     the window ends.
3. **Y2 `alive_24h`** is measured from now on only for the sub-sample `% 100 < 2` and is descriptive. Y2 labels already
   measured are kept and published.
4. **Y1 `graduated_24h`** is unchanged and stays graded on the 6% sample. It is reported with its numbers and, while its
   positives are too few, labelled "too rare to validate".
5. **Headline targets** are Y5 and Y6. The populations (ALL, ACTIVE@T), the pass bar (section 9), the deadline
   D = t0 + 45 min and the live scoring rule (section 10) of `labels_v1.md` apply to them unchanged. D precedes both windows.
6. **A harder baseline for Y5 and Y6.** A token that has already gone quiet at minute 15 is unlikely to trade later,
   so a model could look skilful by knowing only that. Baseline **B1r** is a logistic regression on five inputs known
   at T: unique buyers, buy/sell imbalance, net USD flow (buy minus sell volume), seconds since the last trade, and
   trades per minute in minutes 5 to 15. To pass, a headline target must beat B1 **and** B1r on log loss, each with a
   CI excluding 0. In B1, "net quote inflow" means this same net USD flow.
7. **Label availability**: a Y5 label may be used in a feature or baseline of another token only if its
   t0 + 2 h 30 min is at or before that token's T; for Y6, t0 + 6 h 30 min.
8. **Wind-down, announced now.** Results are published on 2026-12-22. From 2026-12-23T00:00Z the sample for new
   forecasts and labels steps down to `% 100 < 1`. Forecasting stops when the API key's remaining credits reach the
   30,000 reserve or the key expires (2026-12-31), whichever is first. The scorecard then shows the time of the last batch.

## Budget fallback
If, before 2026-12-23, the API key's remaining credits fall below the projected need plus a 30,000 reserve, the
sample is lowered by a new memo. It is never cut silently.

## What had been seen before this was frozen
- The 800 Y1 and 800 Y2 labels above, and 70 pump-and-dump (Y4) measurements whose results were not read.
- For 6 graduated tokens, trade counts per 4-hour bucket over their first 72 hours (5 of 6 had at least 99% of
  their trades in hours 0 to 4).
- A research check on 3 to 4 Dec: of 774 pools about 1 to 1.5 hours old, 46% had a trade in the last hour.
- First-15-minute features of about 3,300 sample tokens, and wallet-history summaries built from them.
- No Y5 or Y6 label, and no base rate for either, had been computed.

## Prediction written before measuring
Y5 base rate 8% (plausible 3 to 20%); Y6 base rate 2% (0.5 to 6%). If Y6 yields fewer than 150 positives in the
training rows available at the freeze, Y6 leaves the headline and Y5 carries it alone. If Y5 also yields fewer than
150, no target is validated: the product then publishes its forecasts as unvalidated and says so on the scorecard.
