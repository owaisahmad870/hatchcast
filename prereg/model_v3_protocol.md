# Pre-registration: one re-decision on 13 December, model v3 or v2 stays

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 7 Dec 2026, between 01:40 and 01:50 UTC,
before any outcome after v2's freeze was looked at. It adds to the earlier files and changes nothing in them.
Rule: "still trading" at $1,000 (`labels_v1_4.md`). v2 (`model_v2.md`) stays live unless this decision replaces it.

## 1. When, and only once
- The dataset is built by `python tasks.py dataset <dir> "" 1000` at or after **2026-12-13T12:00:00Z**, and the decision
  below is run once on it, the same day. Its hash, build time and the decision log are published whatever the result.
- No model is fitted or scored on $1,000 labels between this memo and that run, except what the live scorecard and the
  one vault opening (`model_v1.md`, `model_v2.md`) already do.

## 2. Data
- The same pipeline and the same 64 features as v2 (its feature list, unchanged). Rows: every LIVE@T sample row with a
  matured label at $1,000 and at least 24 h of wallet history, t0 from 2026-12-02T01:37Z up to the last t0 whose label
  has matured at build time. The v1/v2 vault rows are included (the vault will have been opened).
- **Gate**: the re-decision runs only if Y5k has at least **250** positives in those rows. Otherwise v2 stays live and
  that is logged and published. Y6k is judged only if it has at least 150 positives; otherwise it stays "not yet validated".

## 3. The candidate and what it is compared with
- One candidate per target: v2's settings, unchanged (Y5k champion LightGBM; Y6k num_leaves 7, min_data_in_leaf 80,
  n_estimators 120, lambda_l2 10; Platt on the last 20%; five seeds), refit on the larger data. No new tuning, no new
  feature, no other candidate.
- Evaluation: `kaggle/train.py` walk-forward as frozen (cuts at 40, 60, 80% of the labelled time span, label-lag embargo,
  6-hour block bootstrap, 1,000 draws). **Held-out rows**: the pooled out-of-fold rows with t0 at or after
  2026-12-06T06:00:00Z, which v2 never trained on.
- v2 itself, exactly as frozen (file `dfbe03d8…`, no refit), scores the same held-out rows. The comparison is paired, on the
  same rows and the same bootstrap draws.

## 4. Pass bar (per target, on the held-out LIVE@T rows)
1. The bar of `model_protocol_v1.md` and `model_v2.md`: Brier skill vs B0 with a 95% CI lower bound above 0; log loss lower
   than B1 and lower than B1r, each CI excluding 0; calibration slope 0.8 to 1.2.
2. **Not worse than v2**: the paired log-loss gain of the candidate over v2 has a point estimate of at least 0 and a 95% CI
   whose upper bound is above 0 (the CI does not lie entirely below zero).
- **v3 replaces v2 only if Y5k passes both.** Y6k passes only on its own bar (and its 150 positives); if it fails it is
  still forecast and labelled "not yet validated". R1 and R1b are refit the same way and forecast only if they pass the
  bar of `labels_v1_3.md` (B1p included); otherwise v3 does not forecast them.

## 5. Outcome
- Pass: `prereg/model_v3.md` (files, hashes, dataset hash, every number above) and its memo, with the owner's approval,
  then `models/ACTIVE` = v3. v3 is graded at $1,000 and scored separately from v2; records are never pooled.
- Fail: v2 stays live. The result is published either way, in the ledger, the scorecard notes and `prereg/memos.md`.
- Tooling for this run (a decision script like `kaggle/decide_v2.py`) may be added before 13 Dec; it reads no label
  before the run and is disclosed in `model_v3.md` or the published result.

## 6. What had been seen before this was frozen
- Everything listed in `labels_v1_4.md` and `model_v2.md`: v2's decision run on rows with t0 before 2026-12-06T06:00Z,
  the $1,000 counts in `labels_v1_4.md` section 6, an in-sample dry run of the vault tooling on v2's own training window,
  and the live scorecard's running totals at the $1,000 rule (LIVE@T Y5 rate 5.0% over all stored labels).
- No v2 forecast had yet been graded (the first v2 batch is 2026-12-07T01:37Z). The v1/v2 vault was still closed.

## 7. Predictions written before the run
- Y5k training positives at the build: 330 to 450 (about 35 a day at the rate seen in v2's rows); the gate passes.
- Y6k training positives: 140 to 220; judged with probability about 60%.
- Y5k on the held-out rows: ROC-AUC 0.87 to 0.94; Brier skill vs B0 +0.12 to +0.35; passes the bar (75%).
- Candidate vs v2: point gain at least 0 (60%); CI excluding 0 on the positive side (20%). So: v3 replaces v2 about half the time.
