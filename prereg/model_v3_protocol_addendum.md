# Addendum to `model_v3_protocol.md`: one extra candidate with day of week

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). Written 7 Dec 2026, between 01:52 and
01:59 UTC, at the owner's request, before any outcome after v2's freeze was looked at. It adds to `model_v3_protocol.md`
(memo 2026-12-07T01:51:31Z) and changes nothing in it or in any earlier file.

## 1. The two inputs
- `dow_utc`: day of the week of t0 in UTC, 0 = Monday to 6 = Sunday. `is_weekend`: 1 if that day is Saturday or Sunday, else 0.
- Derived from t0 alone, so they carry no outcome. Added to the dataset builder (`lt/dataset.py`). They are kept out of
  every default feature list (as `weekday` is, by `model_protocol_v1.md`) and enter only through the candidate below.
- v2 is unaffected: its model file selects its own 64 inputs. Checked on 300 recent LIVE@T rows built from the same inputs
  by the builder before and after the change: every other value identical, v2's forecasts identical (max difference 0).

## 2. The extra candidate, decided once in the same run
- **Candidate B**: v2's settings plus `dow_utc` and `is_weekend` (66 inputs), refit on the same data as the protocol's
  plain refit (candidate A), with the same seeds, the same walk-forward folds, the same held-out rows (t0 at or after
  2026-12-06T06:00:00Z) and the same bootstrap draws. Nothing is tuned.
- **Adopted for a target only if** it passes the protocol's bar (section 4, item 1) **and** its paired log-loss gain is
  above zero with a 95% CI excluding 0 **both** over frozen v2 and over candidate A.
- Otherwise candidate A stands, and the protocol decides between A and v2 exactly as written. The switch to v3 still
  depends on Y5k alone; Y6k, R1 and R1b are judged per target as the protocol says.
- Gate unchanged: if Y5k has fewer than 250 training positives, neither candidate is run.

## 3. Why a fail is the likely outcome
The data run from 2 Dec to 13 Dec 2026: about eleven and a half days, holding only two weekends (5 to 6 Dec, and 12 Dec
with the morning of 13 Dec), both partly inside the held-out rows. A tree can barely learn a weekly pattern from two
examples of it, and seven day values over eleven days act partly as a date label. The expected gain is small, and a fail
here is an acceptable result; it is published either way.

## 4. Predictions written before the run
- Candidate B's paired log-loss gain over candidate A for Y5k: between −0.003 and +0.002, CI including 0 (85%).
- Candidate B adopted for Y5k: 10%. For Y6k: 5%.
- If adopted, its ROC-AUC on the held-out rows is within 0.01 of candidate A's.
