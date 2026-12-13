# Pre-registration: bot share of early trading, version 1

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It adds to the earlier files and
changes nothing in them: labels, models and flags F1-F8 stay as frozen. Written 13 Dec 2026.

## Purpose
Show, for each sampled launch, how much of its first 15 minutes of trading came from one machine: pump.fun's Mayhem
Mode agent, or any single wallet. Disclose how much of the trading our minute-15 forecasts read comes from such
wallets, and list the busiest trading bots. Descriptions of trading, not forecasts, not model inputs, not claims about
any person.

## Words used
- **First 15 minutes, T, sample**: as in `creator_flags_v1.md`. Trades are the non-anomalous rows of `trades_T`.
- **Mayhem agent**: a wallet in `lt/known_wallets.json` with role `mayhem_agent`. Version 1 lists one:
  `Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA`. Evidence, 13 Dec 2026: it signs its own transactions, which call the
  program Solscan names "Pump Mayhem Program" (`MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e`), and Solscan shows it was
  funded by "Pump.fun Fee Account". pump.fun describes Mayhem Mode as an opt-in setting in which its AI agent buys and
  sells a new coin during its first 24 hours.
- **Top wallet**: the wallet, other than a Mayhem agent, with the most trades in the first 15 minutes.

## Per token (computed once, after T, from the first 15 minutes only)
- `n_trades`; `mayhem_share` and `mayhem_usd_share`: Mayhem agents' share of trades and of USD volume.
- `top_share`, `top_usd_share`, `top_avg_usd`: the top wallet's share of trades, of USD volume, its average trade.
- `top_kind`: `two_sided` (its buy and sell USD within 20% of each other), `buy_only`, `sell_only`, or `mixed`.
- `top_is_launch`: the top wallet is the launch wallet.
- **B1 `bot_heavy`**: `n_trades >= 50` and `top_share >= 0.20`.
- **B2 `mayhem`**: a Mayhem agent traded the token in the first 15 minutes.

## Busiest bots (rebuilt at most once an hour)
Wallets with trades on at least 100 sample tokens in the stored first-15-minute trades (about the last 6 days),
ranked by trades: trades, tokens, buy and sell USD, median trade size, share of all stored trades, and a label only
where `lt/known_wallets.json` gives one with its evidence. Addresses are shown (owner's decision, 12-13 Dec 2026).

## Volume integrity disclosure
Over the same stored trades: the share of all first-15-minute trades and USD made by Mayhem agents and by the listed
bots; the same among tokens that were trading at minute 15, split by whether they were active at 2 hours. This says
how much of what the forecasts read is machine trading. The Y5/Y6 labels count each wallet once (so one bot cannot
make 5 wallets) but their USD volume includes bot trades; the labeller stores no per-wallet split, so that part is
not measured.

## Track record
Among LIVE@T sample tokens with a Y5 label: share active at 2 hours with B1 and without, and with B2 and without, k of
n with a 95% Wilson interval, shown at n >= 30 with the flag. Graded only on tokens with t0 after this file's memo time;
earlier tokens are labelled "seen while designing".

## Addresses
The top wallet's address is shown on a token page only when it is the launch wallet (public since 12 Dec) or a listed
bot. Other sellers, receivers and funders stay private.

## What had been seen before this was frozen (13 Dec 2026)
- A public X post (13 Dec) on a coin where one wallet made 28% of trades, and 7 of 25 hot coins with one wallet at 20%+.
- On our stored trades (20,945 sample tokens with 50+ first-15-minute trades): the Mayhem agent made 1,575,619 trades
  on 28,633 tokens, 22.8% of all stored trades, buys $4.97M and sells $4.96M, median trade $1.82.
- Excluding wallets that were the top trader on 20+ tokens: one wallet at 20%+ of trades on 694 tokens (3.3%); 332
  two-sided (median $3.70), 19 buy-only (median $0.30), 310 the launch wallet. Active at 2 h among those trading at
  minute 15: 6 of 138 (4.3%) vs 369 of 4,824 (7.6%) for the rest; buy-only 0 of 14. The B1 threshold (20%) was taken
  from the X post before these rates were read; the service-wallet exclusion used there differs from B1's.
- RPC reads of the 3 busiest wallets' recent transactions (no outcomes).
