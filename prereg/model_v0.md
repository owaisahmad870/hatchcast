# Pre-registration: model v0, an early freeze

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 4 Dec 2026.
It adds to the earlier files and changes nothing in them.

## Why v0 exists
The model protocol (`model_protocol_v1.md`) chooses model v1 once, on a dataset built from 2026-12-06T14:00Z, when every
label it needs has matured. Waiting for that left the site publishing only test forecasts. v0 is the protocol's starting
point (its champion) frozen today, so that real, graded forecasts start now. v1 still follows the protocol unchanged.
v0 and v1 are scored separately and never pooled.

## What v0 is
- The champion of `model_protocol_v1.md`, unchanged: LightGBM, parameters and seeds as in `kaggle/train.py` at the commit
  named in the memo, 74 features (`weekday` removed by rule), Platt calibration on the last 20% of the training window,
  rows with fewer than 24 hours of wallet history left out. No candidate from the protocol's list was tried.
- Fitted on every non-vault LIVE@T sample row with a label, t0 from 2026-12-02T01:37Z to 2026-12-04T08:27Z.
- Y5 (still trading at 1 to 2 hours): fitted on 1,615 rows with 114 positives.
- Y6 (still trading at 4 to 6 hours): the published forecast is the recency baseline B1r, not the tree model. On the
  evidence so far the tree model did not beat B1r for Y6, and the protocol's floor rule says such a target is served as
  B1r. It is labelled "not yet validated" on the site.
- Dataset SHA-256 `4b0e19b8682ccab7c2067f51e458777553877965e9ed26779445183a7549e681`; model file SHA-256
  `4c86878c653e772407e4a66edb35e98cba0ae200877464f8246105f8b523b49c`; both under `models/v0/`.
- Batches are memo'd with the prefix `LT1`. The rules of `labels_v1.md` to `labels_v1_3.md` apply unchanged, including
  the 45-minute memo deadline.

## Evidence behind it, and how thin it is
One look under the protocol's rules (the regression guard, 4 Dec 08:20Z): Y5 validation 443 rows, 35 positives, four
6-hour blocks; ROC-AUC 0.876 against 0.785 for B1r; Brier skill against B0 +0.232 (95% CI 0.150 to 0.370); log-loss gain
against B1r +0.043 (0.014 to 0.073); calibration slope 1.07. Four blocks are too few for those intervals to be trusted.
No further evaluation was run to justify v0.

## Live prediction and kill rule, written before the first v0 forecast
- After 300 graded Y5 forecasts: ROC-AUC between 0.78 and 0.92; Brier skill against B0 above 0; calibration slope between
  0.7 and 1.4.
- Kill rule: if after 300 graded Y5 forecasts the 95% CI of Brier skill against B0 lies entirely below 0, v0's Y5
  forecast is replaced by B0 on the site, by a new memo, and the scorecard says so.
- Whatever happens, v0's record stays on the scorecard under its own name.
