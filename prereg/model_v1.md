# Pre-registration: model v1, the frozen model

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 6 Dec 2026, 22:30 to 23:00 UTC.
It follows `model_protocol_v1.md` and changes nothing in it or in any earlier file. v0 (`model_v0.md`) and v1 are
scored separately and never pooled.

## What v1 is
- Decision dataset: built 6 Dec 2026 at 22:04 UTC by `python tasks.py dataset` (data branch `beb8d7ecfe`, private repo
  `b11d679e08`), 28,427 rows, SHA-256 `ff8082fac43310fd8d95fbc73c47f5966ee9873f4e33d783bd64d91d3ff1a24f`.
  The feature checks ran at 22:06 UTC; the decision run, once, from 22:07:22 to 22:11:15 UTC; the final fit after it, on the same snapshot.
- Model file `models/v1/model.json`, SHA-256 `b497861b260d5405b75e076c5352b364451be7ea95425772f438c76b0ddd3ca7`
  (summary in `models/v1/info.json`). Not a sample. The feature list is inside the file.
- 64 features: the champion's 74 (the builder's 75 minus `weekday`, by rule) minus the 10 wallet-history columns (`wh_*`),
  removed by the warm-up rule (below). Rows with under 24 hours of wallet history stay out of training, as before.
- Fitted on every non-vault LIVE@T sample row with a label, t0 2026-12-02T01:37Z to 2026-12-06T05:59Z: 2,941 rows per
  target. Trees on the first 80% by time, Platt calibration on the last 20%, five seeds averaged.

| Target | Served by | Positives in training | Out-of-fold result (pooled, 6-hour blocks) | Bar |
|---|---|---|---|---|
| Y5 alive_2h | champion LightGBM | 181 | n 1,574, 81 pos, 10 blocks: ROC-AUC 0.930 (B1r 0.856); Brier skill vs B0 +0.306 [0.227, 0.391]; log-loss gain vs B1r +0.032 [0.020, 0.045]; slope 1.196 | pass |
| Y6 alive_6h | LightGBM with candidate 4 tuning (num_leaves 7, min_data_in_leaf 80, n_estimators 120, lambda_l2 10) | 85 | n 1,136, 24 pos, 9 blocks: ROC-AUC 0.905 (B1r 0.829); Brier skill vs B0 +0.124 [−0.024, 0.353]; log-loss gain vs B1r +0.012 [0.003, 0.024]; slope 0.844 | **fail; and 85 < 150 positives: "not yet validated"** |
| R1 halves_2h | champion LightGBM | 573 | n 1,105, 191 pos, 9 blocks: ROC-AUC 0.976 (B1r 0.936); Brier skill vs B0 +0.509 [0.423, 0.602]; gain vs B1p CI [0.057, 0.094]; slope 1.04 | pass |
| R1b collapse_2h | champion LightGBM | 310 | n 1,105, 96 pos, 9 blocks: ROC-AUC 0.978 (B1r 0.945); Brier skill vs B0 +0.582 [0.481, 0.672]; gain vs B1p CI [0.053, 0.087]; slope 1.12 | pass |
| R2 doubles_2h | not forecast | 171 | fails the bar: gain vs B1p CI [−0.008, 0.008] | fail |
| R3 pump_dump_6h | not forecast | 106 | fewer than 150 positives: gate | — |

Neither Y5 nor Y6 fell to the B1r floor (both beat B1r on pooled log loss). Y6 fails the bar and also has fewer than 150
positives in its training rows, so by `labels_v1_1.md` and `labels_v1_2.md` it is not validated and leaves the headline:
Y5 carries it. Y6 is still forecast and scored live, labelled "not yet validated" (`not_validated` in the model file,
in every batch sidecar and on the scorecard).

## The decision run, every candidate (paired log-loss gain over the champion of the moment, 95% block-bootstrap CI)
| Candidate | Y5 | Y6 |
|---|---|---|
| 1 chained Y6 | (Y6 only) | +0.0045 [−0.0066, 0.0128], not adopted |
| 2 end-of-window features | +0.0001 [−0.0014, 0.0015], not adopted | +0.0008 [−0.0011, 0.0043], not adopted |
| 3 blend with B1r | −0.0068 [−0.0139, −0.0004], not adopted | +0.0031 [−0.0033, 0.0103], not adopted |
| 4 tuning (best of 8) | (15, 40, 120, 1): +0.0013 [−0.0008, 0.0033], not adopted | (7, 80, 120, 10): +0.0051 [0.0015, 0.0089], **adopted** |
| 5 isotonic calibration | −0.0043 [−0.0116, 0.0022], not adopted | −0.0516 [−0.1400, −0.0046], not adopted |

Price targets (R1, R1b, R2, R3): the starting champion only, as `labels_v1_3.md` says; no candidate was tried.

## The two feature checks, on the decision dataset (no outcomes read)
- Warm-up: wallet-history columns tell rows with under 24 h of history from the rest with ROC-AUC 0.993 (those rows stay
  out of training); rows with 24 to 48 h from the rest with ROC-AUC **0.757 > 0.75**, so by the frozen rule the
  wallet-history columns leave v1. (On the 4 Dec reference dataset the same check gave 0.653.)
- Live versus backfill: ROC-AUC 0.472 on 577 rows (120 backfilled) in a 2.4-hour overlap; largest drop from removing one
  feature 0.020 (`dev_buys`), below 0.05, so nothing removed.

## Disclosed: what changed in the tooling since the protocol was frozen
- `kaggle/train.py` at the protocol's commit (`14a33b69d1`) had no candidate code. Added after it: the five candidates,
  the warm-up row rule, the price targets (`labels_v1_3.md`), review fixes, and on 6 Dec, before the final fit:
  `--fit-final` now carries adopted tuning and the floor into the model file (before, it silently refitted default
  parameters and ignored the floor) and writes `not_validated`. Regression guard: the champion on the 4 Dec reference
  dataset `5f27158b…` reproduces the 4 Dec 08:20 result exactly (n 443, ROC-AUC 0.8758, gain vs B1r 0.0429).
- `tasks.py dataset` did not export `labels_r`; fixed before the decision dataset was built, so the R targets are in it.
- Candidate 2's end-of-window features were recomputed from the same first-15-minute trades for all 28,427 tokens
  (the 4 Dec file covered 16,469); every LIVE@T row is covered.
- Looks at real labels before this file: the two looks at the champion listed in `model_protocol_v1.md`; the regression
  guard of 4 Dec 08:20 that `model_v0.md` reports; the same guard re-run on 6 Dec on the 4 Dec dataset (identical result);
  and this one decision run. No other run touched the decision dataset's labels.

## Live use
- v1 replaces v0 as the published forecast once this file's memo is on chain. Batches keep the `LT1` prefix and carry the
  model's SHA-256 prefix `b497861b`; the scorecard keeps each model's record under its own hash.
- Forecasts cover Y5, Y6, R1 and R1b. R2 and R3 are shown as rates only.
- Predictions after 300 graded v1 Y5 forecasts: ROC-AUC 0.80 to 0.94; Brier skill vs B0 above 0; calibration slope 0.7 to 1.4.
- Kill rule (adds to the earlier files, in the same form as `model_v0.md`): if after 300 graded v1 Y5 forecasts the 95% CI of Brier skill vs B0 lies entirely below 0, v1's Y5 forecast
  is replaced by B0 on the site, by a new memo. The same rule applies to R1 and R1b after 300 graded forecasts each.

## The vault
Rows with t0 from 2026-12-06T06:00:00Z up to 2026-12-07T05:30:00Z. Opened once, after this memo and after the last
6-hour vault label has arrived (not before 2026-12-07T12:30Z), scored by v1 exactly as frozen here with
`kaggle/train.py` metrics, and published whatever the result. Predictions: Y5 ROC-AUC 0.85 to 0.95 and log-loss gain vs
B1r above 0; Y6 ROC-AUC 0.75 to 0.92 with a CI on Brier skill that likely includes 0; R1 and R1b ROC-AUC 0.93 to 0.99.
