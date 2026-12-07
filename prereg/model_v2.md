# Pre-registration: model v2, the frozen model for "still trading" at $1,000

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 7 Dec 2026, 01:20 to 01:30 UTC.
It follows `labels_v1_4.md` (memo 2026-12-07T01:16:34Z) and changes nothing in it or in any earlier file. v0, v1 and v2
are scored separately and never pooled: v0 and v1 under the $500 rule, v2 under the $1,000 rule.

## What v2 is
- Dataset: built 7 Dec 2026 at 01:19:24 UTC by `python tasks.py dataset build/dataset_v2 "" 1000` (data branch
  `ac680d83c7`, private repo `21728c23d1`), labels at $1,000, vault closed, 29,195 rows, SHA-256
  `4db6c9957ae068f76aba8c1bdb80b02a8fee0975f64bcfb4ef9b51e935db00ea`.
- Training rows: the same 2,941 rows v1 trained on (checked mint by mint), t0 2026-12-02T01:37Z to 2026-12-06T05:59Z,
  with the same 64 feature values (checked: none differ). What changes is the Y5/Y6 label and B0, both at $1,000.
- Configuration: v1's, carried unchanged (`labels_v1_4.md` section 3). Y5k: champion LightGBM. Y6k: num_leaves 7,
  min_data_in_leaf 80, n_estimators 120, lambda_l2 10. R1, R1b: champion, refitted on the same rows (their boosters are
  byte-identical to v1's). Platt on the last 20% by time, five seeds.
- Model file `models/v2/model.json`, SHA-256 `dfbe03d88d9c70203c02bac8778d89dd034c973b1ee34469c9552c62c0016117`
  (summary in `models/v2/info.json`). It states `label_usd: 1000` and `not_validated: ["y6"]`.

## The decision, run once (01:20:04 to 01:20:22 UTC, `kaggle/decide_v2.py`, log `build/decision_v2.log`)
| Target | Positives in training | Out-of-fold result (pooled, 6-hour blocks) | Bar |
|---|---|---|---|
| Y5k alive_2h at $1,000 | 150 | n 1,574, 65 pos, 10 blocks: ROC-AUC 0.924 (B1r 0.848); Brier skill vs B0 +0.263 [0.194, 0.340]; log-loss gain vs B1 [0.017, 0.039], vs B1r +0.024 [0.013, 0.034]; slope 1.114 | **pass** |
| Y6k alive_6h at $1,000 | 70 | n 1,136, 18 pos, 9 blocks: ROC-AUC 0.908 (B1r 0.834); Brier skill vs B0 +0.099 [−0.129, 0.342]; gain vs B1r +0.011 [0.000, 0.023]; slope 0.945 | **fail; 70 < 150: "not yet validated"** |
| R1, R1b | 573, 310 | identical to `model_v1.md` (labels unchanged) | pass |

Neither target falls to the B1r floor. By `labels_v1_4.md` section 4, Y5k passes, so **v2 replaces v1** once this file's
memo is on chain. Y5k sits exactly at the 150-positive gate. Predictions written before the run (ledger and
`labels_v1_4.md` section 7) held: ROC-AUC 0.88 to 0.95, skill +0.10 to +0.35, pass; Y6k not validated.

## Checks
- Live path: 100 recent LIVE@T rows built the way `lt/predict.py` builds them (labels and B0 at $1,000) score exactly as
  the dataset rows do (max difference 0 for Y5, Y6, R1, R1b; B0 identical).
- Looks at $1,000 labels before this file: the counts in `labels_v1_4.md` section 6 and this one decision run. Nothing else.

## Live use
- Batches keep the `LT1` prefix and carry the model's SHA-256 prefix `dfbe03d8`; each batch sidecar records `label_usd: 1000`
  and the scorecard grades every batch by its own sidecar. Forecasts cover Y5k, Y6k, R1 and R1b.
- Predictions after 300 graded v2 Y5k forecasts: ROC-AUC 0.80 to 0.94; Brier skill vs B0 above 0; calibration slope 0.7 to 1.4.
- Kill rule as in `labels_v1_4.md` section 7.

## The vault
Same window and same single opening as v1's (t0 2026-12-06T06:00:00Z to 2026-12-07T05:30:00Z, not before 2026-12-07T12:30Z),
v2 scored at $1,000 exactly as frozen here, v1 at $500; both published whatever they are. Predictions for v2: Y5k ROC-AUC
0.84 to 0.95 and log-loss gain vs B1r above 0; Y6k ROC-AUC 0.75 to 0.93 with a Brier-skill CI that likely includes 0.
