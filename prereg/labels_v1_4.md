# Pre-registration: "still trading" at $1,000, and how model v2 is chosen, version 1.4

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It adds to the earlier files and
changes nothing in them: every forecast already made, by v0 and v1, keeps the rule it was made under. Written 7 Dec 2026,
about 01:10 UTC, by the owner's decision to raise the bar.

## 1. The new rule
- **Y5k `alive_2h` at $1,000** and **Y6k `alive_6h` at $1,000**: the windows of `labels_v1_1.md` item 2 (t0 + 1 h to
  t0 + 2 h; t0 + 4 h to t0 + 6 h), the same trades, wallets and anomaly filter. Label 1 iff at least 5 wallets that are
  not launch-block wallets traded in the window **and** total non-anomalous buy + sell volume in the window is at least
  **1,000 USD**. Otherwise 0 when the window was read to the end; undetermined (excluded and counted) when it was not.
- **No new measurement.** The labeller already pages each window until the strict variant (10 wallets, 2,000 USD) is met
  or the window is exhausted, and stores the raw `wallets` and `usd`. Both counts only grow while paging, so a window
  that stopped early has met $1,000 too. The $1,000 label is derived from the stored `labels_y5` and `labels_y6` rows;
  the stored `y` column ($500) is never rewritten.
- Checked before writing this (raw columns only): of 7,905 stored Y5 rows and 7,483 Y6 rows, every row was either read
  to the end of its window or stopped at the strict variant; none hit the 20-page limit. No $1,000 label is undetermined.
- The $500 rule stays defined and published beside it (sensitivity variants unchanged).

## 2. Which rule grades which forecast
- The rule is a property of the model. A model file states `label_usd`; a file without it is $500. Every batch sidecar
  records the `label_usd` of the model that made it. The scorecard grades each batch by its own sidecar, never by time.
- v0 (`4c86878c`) and v1 (`b497861b`) are graded at $500, forever. v2 is graded at $1,000. Records are never pooled.
- B0 and every label history that feeds a model (base rates, wallet outcome rates) use the rule of that model.
- Descriptive rates on the site (silent tokens, "trading at 2 h", theme and launchpad survival, the feed, Call Check)
  follow the rule of the model that is live, and say which rule they use.

## 3. Model v2: what it is trained on
- Data: a new build of the training table (`lt/dataset.py`, labels at $1,000, vault hidden as before), built after this
  memo. Rows: the same rows v1 trained on: non-vault LIVE@T sample rows with a label and at least 24 h of wallet history,
  t0 before 2026-12-06T06:00:00Z. The v1 vault stays closed until its own opening.
- Configuration: v1's, carried unchanged. No candidate is run, nothing is tuned, the feature checks are not re-run.
  64 features (v1's list). Y5: the champion LightGBM. Y6: the tuning v1 adopted (num_leaves 7, min_data_in_leaf 80,
  n_estimators 120, lambda_l2 10). Platt calibration on the last 20%, five seeds. R1 and R1b are refitted as in v1 on the
  same rows; their labels do not change.
- Harness: `kaggle/train.py` evaluation as used for v1 (walk-forward cuts at 40, 60, 80%, label-lag embargo, pooled
  out-of-fold rows, 6-hour block bootstrap, 1,000 draws).

## 4. The decision, run once
- Y5k and Y6k are each evaluated once on the pooled out-of-fold rows. A target **passes** if, on LIVE@T rows: Brier skill
  vs B0 > 0 with the 95% CI lower bound > 0; log loss lower than B1 and lower than B1r, each CI excluding 0; calibration
  slope 0.8 to 1.2; and at least 150 positives in its training rows (`labels_v1_1.md`).
- Floor: a target whose model does not beat B1r on pooled log loss is served as B1r.
- **v2 replaces v1 only if Y5k passes.** Then the switch is made by a second file, `prereg/model_v2.md`, with its own memo.
  Y6k is forecast either way and is labelled "not yet validated" if it fails.
- If Y5k fails, v1 stays live on the $500 rule, the v2 result is published, and nothing else changes.

## 5. The vault
The v1 vault (t0 2026-12-06T06:00:00Z to 2026-12-07T05:30:00Z) is opened once, not before 2026-12-07T12:30Z, as
`model_v1.md` says. If v2 has been frozen by then, the same opening also scores v2 on those rows at $1,000, exactly as
frozen, and both results are published whatever they are. v1's vault result is reported at $500 only.

## 6. What had been seen before this was frozen
- Everything listed in `model_protocol_v1.md` and `model_v1.md`, including v1's decision run on these same rows at $500.
  About four in five $500 positives are also $1,000 positives, so that run is not independent of this one.
- On 7 Dec about 01:05 UTC, counts over all stored rows (vault period included): Y5 261 positives at $500, 208 at $1,000;
  Y6 117 and 98. In v1's training rows: Y5 181 at $500, **150 at $1,000**; Y6 85 and 70. Y6k is therefore below 150
  and cannot be validated; Y5k sits exactly at the gate. No model was fitted or scored on a $1,000 label.

## 7. Predictions written before the decision run
- Y5k out-of-fold: ROC-AUC 0.88 to 0.95; Brier skill vs B0 +0.10 to +0.35; passes the bar (I give it 65%).
- Y6k: not validated (fewer than 150 positives), ROC-AUC 0.80 to 0.93.
- If v2 goes live: its share of LIVE@T tokens forecast above 50% is smaller than v1's, as the base rate falls by about a fifth.
- Kill rule as in `model_v1.md`: if after 300 graded v2 Y5k forecasts the 95% CI of Brier skill vs B0 lies entirely
  below 0, the Y5 forecast is replaced by B0 on the site, by a new memo.
