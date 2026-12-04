# Pre-registration: how model version 1 is chosen and frozen

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 4 Dec 2026.
It fixes the rules for improving the model between now and the freeze. The frozen model itself gets its own
file (`prereg/model_v1.md`) and memo, by 2026-12-07T12:00Z.

## Fixed for every experiment
- Data: the training table built by `lt/dataset.py` from the published tables. Rows: sample tokens that are LIVE@T
  (`labels_v1_2.md`). Targets: Y5 (still trading at 1 to 2 h) and Y6 (4 to 6 h).
- Vault: rows with t0 from 2026-12-06T06:00:00Z up to 2026-12-07T05:30:00Z (the last t0 whose 6-hour label exists at
  the freeze). Labels at or after the vault start are withheld by the builder. The vault is opened once, after the
  freeze, and its result is published whatever it is.
- Decision dataset: one snapshot of the training table, built at or after 2026-12-06T14:00:00Z, when every non-vault
  label has matured. Champion and candidates are compared once, on that snapshot, and its hash is published. Before
  it exists, candidates are run only on synthetic data or with labels shuffled; they decide nothing.
- Evaluation harness: `kaggle/train.py` as committed with this file. Expanding-window walk-forward by t0 with cuts at
  40, 60 and 80% of the labelled time span; each validation slice starts one label lag after its cut (2 h 30 min for
  Y5, 6 h 30 min for Y6). Out-of-fold predictions from the three slices are pooled.
- Baselines: B0, B1, B1r as frozen in `labels_v1.md` and `labels_v1_1.md`, fitted on each training window.
- Metric for decisions: mean log loss on the pooled out-of-fold rows. Confidence intervals: block bootstrap over
  6-hour blocks of t0, 1,000 draws, paired (the same draws for both models being compared). The number of blocks is
  published beside every interval.
- No class weights or resampling. Nothing is ever fitted, tuned or selected on vault rows.

## Starting point (the champion)
LightGBM on 74 features, parameters and seeds as in `kaggle/train.py` at this commit, Platt calibration on the
last 20% of each training window. One separate model per target.
`weekday` is removed by rule: the non-vault rows span fewer than seven days, so it would act as a day label and live
forecasting would begin on a value the model never saw. The two earlier looks listed below used 75 features.

## Candidates: a closed list
Each is compared with the current champion for its target, in this order. No other candidate is tried before the freeze.
1. **Chained Y6**: the Y6 forecast is the Y5 model's score passed through a two-parameter logistic map,
   P(Y6) = sigmoid(a + b x log-odds of the Y5 score), with a and b fitted to the Y6 label on the calibration slice
   (the last 20% of the training window). A strict product P(Y5) x P(Y6 given Y5 = 1) is not used: on the labels so
   far 12 of 56 Y6 = 1 tokens had Y5 = 0, and a product could never forecast those.
2. **End-of-window features** (feature version 2): from the same first-15-minute trades, restricted to minutes 10 to 15:
   trades, unique buyers, unique sellers, buy and sell USD, buyers not seen earlier in the token's window, price return,
   and the share of all trades that fall in minutes 10 to 15.
3. **Blend**: the average, in log-odds, of the champion and B1r.
4. **Light tuning**: exactly these 8 settings of (`num_leaves`, `min_data_in_leaf`, `n_estimators`, `lambda_l2`), all else
   unchanged: (7, 40, 250, 1), (15, 20, 250, 1), (15, 80, 250, 1), (31, 40, 250, 1), (15, 40, 120, 1), (15, 40, 500, 1),
   (15, 40, 250, 10), (7, 80, 120, 10). The one with the lowest pooled log loss is the candidate.
5. **Calibration**: isotonic regression in place of Platt.

## Adoption rule
A candidate replaces the champion for a target only if its paired log-loss improvement over the champion on the pooled
out-of-fold rows is positive with a 95% CI that excludes 0. Otherwise the champion stays; ties go to the simpler model.
Every candidate's result is published, adopted or not.

**Floor.** After the candidates, if a target's champion does not have lower pooled log loss than B1r, the model frozen
for that target is B1r itself.

## Two checks that can remove features
- **Warm-up**: a classifier using only the wallet-history columns tries to tell rows with fewer than 24 hours of
  history behind them from the rest. If its ROC-AUC exceeds 0.75, rows with fewer than 24 hours of history are removed
  from training; if it still exceeds 0.75 between rows with 24 to 48 hours and the rest, the wallet-history columns leave version 1.
- **Live versus backfill**: a classifier on all features tries to tell rows captured live from backfilled rows of the
  same days. Its ROC-AUC is published; any single feature whose removal lowers that AUC by more than 0.05 is examined
  and, if it encodes capture timing, removed.

## The frozen model
After the last candidate: one model per target is fitted on all non-vault LIVE@T rows with labels (trees on the first
80% by time, calibration on the last 20%), five seeds averaged. Its files, their SHA-256, the feature list and the
dataset hash go into `prereg/model_v1.md` and a memo. A target whose out-of-fold result fails the pass bar at that
point is still forecast and scored live, and is labelled "not yet validated".

## What had been seen before this was frozen
Two looks at the champion on out-of-fold rows, with no tuning between them:
- Y5: ROC-AUC 0.925 then 0.917 (B1r 0.851, 0.842); Brier skill vs B0 +0.315 then +0.256; calibration slope 1.16 then 0.97;
  pass both times (validation 528 rows / 35 positives, then 792 / 58).
- Y6: ROC-AUC 0.839 then 0.594 (B1r 0.768, 0.830); fails both times (11, then 17 validation positives).
- Ablations on the first look: without wallet history ROC-AUC 0.921; order-flow features only 0.907.
- A shuffled-label run: ROC-AUC 0.496.
- That every Y6 = 1 token in the first 319 labels was also Y5 = 1 (3 of 3), which motivated candidate 1; and, on
  1,644 rows with both labels, that 12 of 56 Y6 = 1 tokens had Y5 = 0.
The candidate list was written after these looks. No candidate had been run.
