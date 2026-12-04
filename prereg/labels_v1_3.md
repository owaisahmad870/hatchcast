# Pre-registration: price-path outcomes (collapse, doubling, pump-and-dump), version 1.3

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It adds to the earlier files and
changes nothing in them. Written 4 Dec 2026, before any price path after T had been read for any token.

## Who they are measured for
Every LIVE@T sample token (`labels_v1_2.md`): the same tokens that get a forecast.

## Price data
- Price path: 1-minute candle **closes** from `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=1`
  (USD, priced for this token), for the token's launch pool and, if it graduated, for the destination pool reported in
  `launchpad_details.migrated_destination_pool_address` at measurement time. The two series are merged by time.
  Candle highs are not used: a single odd trade can set a high.
- `price_ref`: the close of the last candle that ended at or before T = t0 + 15 min (start time `s` with `s + 60 s <= T`).
  No such candle: all outcomes are undefined, excluded and counted.
- Why candles and not the trade feed: token-level trades also include side pools. On 8 of 50 tokens checked, the
  last trade before T came from another pool at a very different price (a migration destination, or a pool trading
  a few cents). Candles of the launch and destination pools avoid that, and all 326 minutes with a trade had a candle.
- Outcomes read only candles with `T <= s < T + 6 h`. Measured no earlier than 30 minutes after `T + 6 h`.

## Outcomes
- **R1 `halves_2h`** = 1 iff the last close with `s < T + 2 h` is at most 50% of `price_ref`.
- **R1b `collapse_2h`** = 1 iff that close is at most 10% of `price_ref` (down 90% or more).
- **R2 `doubles_2h`** = 1 iff the highest close with `s < T + 2 h` is at least 2 x `price_ref`.
- **R3 `pump_dump_6h`** = 1 iff the highest close with `s < T + 6 h` is at least 3 x `price_ref` **and** the last close
  with `s < T + 6 h` is at most 50% of that highest close.
- No candle in the window means no trade moved the price: the outcome is 0. (Whether the token is still trading at
  all is what Y5 and Y6 measure.)
- Why R1 is "halves" and the 90% fall is secondary: a token on a bonding curve cannot trade below the curve's starting
  price. At minute 15 the median LIVE@T token is priced at 0.97 x its first trade, only 3.3% are 10 x above it, and
  20.7% have already fallen 90% or more from their peak. For most tokens the collapse is already over at T.

## Status and how they could become forecasts
- They are measured and published for every LIVE@T sample token from now on, and for the backfill.
- A forecast for R1, R2 or R3 ships in model version 1 only if, on the decision dataset of `model_protocol_v1.md` and
  with the champion configuration unchanged (no candidate is tried for them), it meets the same pass bar as Y5:
  Brier skill vs B0 with a 95% CI lower bound above 0, log loss better than B1, B1r **and B1p** with CIs excluding 0,
  and a calibration slope within 0.8 to 1.2, on LIVE@T rows. B1p is a logistic regression on B1r's five inputs plus
  three price inputs known at T: return since the first trade, drawdown from the peak, and the last-5-minute return.
  Without it, "already fell 80% before T" would pass as skill. B0 here is the per-launchpad rate of that outcome among LIVE@T
  tokens measured before T (label lag 6 h 45 min after t0).
- An outcome that does not meet the bar is shown as a measured rate only, with no forecast.
- There is one decision look, on the decision dataset. Any earlier look is disclosed and decides nothing. The vault
  result is published for these outcomes too.
- An outcome with fewer than 150 positives, or fewer than 150 negatives, in the training rows of the decision dataset
  is not forecast.

## Wording
These are price patterns. The site describes them as such ("fell 90% or more within two hours"). No token is called
a rug or a scam, and nothing here is financial advice.

## Known limits
- 1-minute candles start on minute boundaries, so up to 60 seconds after T is not in the window.
- Trading on pools other than the launch pool and its reported destination is not seen.
- A token that stops trading keeps its last price: R1 can be 0 for a token nobody can sell.
- Closes come from the API's candles as returned; anomalous trades are not filtered out of candles.

## What had been seen before this was frozen
- Candles **before T only** for 50 LIVE@T tokens, to check completeness and the price basis (the findings above).
- From features at T: the ratio of price at T to the first trade price, and drawdown from the peak, by launchpad.
- One earlier candle call on one token that returned candles up to 22 minutes after T; only their count and
  timestamps were read.
- 70 measurements of the 72-hour pump-and-dump outcome (Y4), whose results were not read.
- No price after T was examined for any token.
- Known defect, disclosed: the first-15-minute price features of model version 1 come from the trade feed and so
  include side-pool trades for some tokens. They are left as built; a later feature version will fix them.

## Predictions written before measuring
R1 halves within 2 h: 12% of LIVE@T tokens (plausible 5 to 30%). R1b falls 90%: 2% (0.5 to 6%). R2 doubles within
2 h: 8% (3 to 20%). R3 pump-and-dump within 6 h: 3% (1 to 10%). Whether any is forecastable from the first 15 minutes
is unknown; my guess is R1 yes (ROC-AUC 0.70 to 0.80, much of it from how far above its floor the token sits), R2 and
R3 weakly (0.60 to 0.70). R1b and R3 may have too few positives to forecast at all.
