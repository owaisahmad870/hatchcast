# Pre-registration: launch-wallet history, factory launches and seller checks, version 1

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It adds to the earlier files and
changes nothing in them; F1-F5 (`creator_flags_v1.md`) stay as frozen. Written 12 Dec 2026.

## Purpose
Describe, for each sampled launch, what the launch wallet's earlier launches did, whether the launch wallet behaves
like a "factory" (many launches that almost all graduate), and whether the coin's early sellers sold tokens they
never bought. These are descriptions of trading patterns, not forecasts, not model inputs, and say nothing about any
person's intent.

## Words used
- **Sample, launch wallet, first 15 minutes, T**: as in `creator_flags_v1.md` (T = t0 + 15 min).
- **Graduated by time X**: the token has a pool on a DEX outside `LAUNCHPADS` (`lt/capture.py`: pumpswap,
  meteora-damm-v2, raydium and the rest), and our enumeration first saw that pool (`first_seen_utc` in
  `data/launches`) at or before X. Every sample token starts on a launchpad, so every one can graduate.
- **Earlier launches of token k**: sample launches with the same launch wallet and t0 before token k's t0.

## History line (per sample token k, as of T_k; nothing measured after T_k is used)
- `h_prior`: number of earlier launches.
- `h_grad`: how many of them had graduated by T_k.
- `h_r_n`, `h_fell90`: earlier launches with a price label (`labels_r`) fetched by T_k; of those, how many closed their
  first 6 hours at least 90% below their 6-hour high (`close_6h <= 0.1 * max_6h`).
- `h_y5_n`, `h_y5`: earlier launches with a Y5 label fetched by T_k and t0 + 2 h 30 min at or before T_k (the
  availability rule of `labels_v1_1.md`); of those, how many were still trading at 1-2 h under the rule the active
  model is graded on when the row is written (`lt.labels.live_usd()`, recorded in the row as `label_usd`).

## Flags (each 1 or 0 per sample token)
- **F6 `factory`**: as of T_k, `h_prior >= 5` and `h_grad / h_prior >= 0.5`.
- **F7 `sold_unbought`**: of all tokens sold in the first 15 minutes (non-anomalous trades), at least 30% were sold
  by wallets that made no buy in that window. 0 when nothing was sold. `unbought_share` is published.
- **F8 `handoff`** (forward only, public Solana RPC): in the first 15 minutes, one transaction lowered the launch
  wallet's balance of the token and raised at least 3 other wallets' balances of it. `handoff_sold`: at least one of
  those wallets sold the token in the first 15 minutes.
  - Looked up only for tokens forecast live at T, after T and before t0 + 2 h (public RPC keeps a short history), at
    most 10 wallets and 60 seconds per pipeline run, at most 3 pages of 1,000 signatures and 40 transactions (oldest
    first) per wallet. Status `found`, `none`, `too_busy` (history not reached back to t0) or `unavailable`.
  - Coverage (share of looked-up tokens with status `found` or `none`) is published. Receiving wallets stay private.

## Factories page
- A factory on the page is a launch wallet with at least 5 sampled launches that are at least 24 hours old, at least
  half of which had graduated when the page was built. Only those launches count in its graduated share.
- Shown per factory, numbered by first sampled launch: its launch wallet address, sampled launches, graduated (k of n),
  fell 90%+ (k of n), still trading at 2 h (k of n), days with a launch, whether it launched in the last 24 hours, and
  every sampled coin it launched (name, mint, launch time, graduated, fell 90%+, active at 2 h). New launches join their
  factory as they are sampled; the page is rebuilt every pipeline run.
- Shown overall: the sample's graduation rate, the factories' rate, and the share of all sample graduates that came
  from factory wallets.

## Track record
Among LIVE@T sample tokens with a Y5 label: share still trading at 2 hours with each of F6, F7, F8 and without, each as
k of n with a 95% Wilson interval; shown when n with the flag is at least 30. Graded only on tokens with t0 after this
file's memo time. Earlier tokens are shown separately, labelled "seen while designing".

## Addresses
Owner's decision, 12 Dec 2026, before this file was memo'd: the launch wallet address is published, on the factories
page and on each token page (`data/launch_history`, `data/factories.json`). This departs from `creator_flags_v1.md`,
which said no wallet address would be published; F1-F5 themselves are unchanged. Sellers, receivers and funders stay
private, as does any wallet the launch wallet sent supply to.

## What had been seen before this was frozen (12 Dec 2026)
- A public X thread (11 Dec) describing 5 pump.fun dev accounts whose coins graduated 71% of the time and then fell
  95%+, with sellers who received supply from the dev. One of its 5 wallets was in our sample (2 launches).
- In our sample (launches at least 1 day old, 12 Dec ~09:30 UTC): 2,117 of 49,835 graduated (4.25%). 24 launch wallets
  with at least 5 launches had at least half graduate: 473 of 482 (98%), 22.3% of all sample graduates.
- For 17-21 such wallets (an earlier, wrongly computed version: R-labelled coins only): pooled share closing 6 h at
  90%+ below the high 44% vs 14% for all R-labelled coins; still trading at 1-2 h 6 of 436 vs 298 of 10,430. The
  factory definition was therefore chosen after seeing outcomes; its later track record is what tests it.
- The distribution of `unbought_share` over 38,346 sample coins (median 0, 90th percentile 0.21, 95th 0.57; 8.1% at
  0.30 or more) and its median on factory coins (0.05). No outcome rate by F7 had been computed.
- RPC tests: funder lookups on 35 seller wallets of 7 coins (none linked: the public RPC no longer held their oldest
  transactions); handoff lookups on 6 factory coins of 11-12 Dec (1 split to 3 wallets found). No outcomes read.
