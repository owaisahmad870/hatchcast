# Hatchcast

**Odds for every fresh Solana launch, 15 minutes after it starts trading. Each forecast batch is fingerprinted on Solana mainnet before the outcome exists, then graded in public.**

Live app: **https://hatchcast-sol.vercel.app** (mirror: https://owaisahmad870.github.io/hatchcast/)
Demo video (3 min): **https://youtu.be/yyW2gaO-3pw**
Track: Long Tail: Analytics, Data & Media with CoinGecko Data. Built from 4 Dec 2026 (first commit); everything here is new.

## Who it is for

Anyone looking at a new Solana token in its first minutes, such as traders, writers and community moderators, who wants to know: **is this one likely to still be trading two hours from now, and can I trust the number?**

About 48,000 tokens launch on Solana launchpads every day. Most stop trading within minutes. Hatchcast watches every launch and does three things:

- At minute 15 it publishes a calibrated chance that the token is still **active at 2 hours** (5+ different wallets and $1,000 of volume in the hour before the mark).
- It fingerprints each batch of forecasts on Solana, so nobody (including us) can change a forecast after the fact.
- It grades every forecast against what happened, on a public scorecard, by the rules written down beforehand.

It also shows the context of each forecast: the coin's price since launch, launch-wallet warnings, the launch wallet's earlier coins, how much of the early trading came from one automated wallet, narratives surging in coin names and who launched them, copycat names, and each launchpad's typical rate.

**The record so far** (live record, 15 Dec 09:39 UTC, model v2 under the $1,000 rule): **5,643 forecasts** recorded on Solana before their result, **5,598 graded**, 285 active at 2 h (5.1%). When we said under 5%, 1.0% were active (50 of 4,849). When we said 50% or more, 55.1% were active (86 of 156). Skill against each launchpad's typical rate was above zero on every day from 7 to 14 Dec (95% range above zero on 7 of 8 days).

## What each page does, and when to use it

| Page | What it shows | Best for |
|---|---|---|
| **Radar** (home) | Open forecasts, highest chance first, with tags (warnings, narrative, factory, bot volume) and quick filters; a watchlist saved in the browser, with a price chart for each coin; live market cells from GeckoTerminal; recent results; Pulse, Narratives and Launchpads in one side box | Scanning every launchpad in seconds |
| **Launches** | Every recent forecast: our chance at 2 h and 6 h, how it compares with the launchpad's typical rate, and the graded result; filters by launchpad, chance and status | Following forecasts over time |
| **Coin page** | A plain-language summary (fixed sentences, no AI), the price since launch with the forecast and result marked on it, the forecast, what happened at 2 h, 6 h and 7 days, launch-wallet and bot checks, "will it last?" rates from 18 months of history, and its Solana record with a verify button | Checking one coin in depth |
| **Narratives** | Words in new coin names running at twice their usual rate or more, grouped as born, rising, peaking or fading; who launched each word first and most, and which listed bots trade it; which narratives last; copycat names | Seeing whether a trend is many people or one wallet |
| **Proof** | What we said against what happened, with 95% ranges; skill by day; best and worst forecasts; warning tests; the full record as a CSV download; and "Verify a forecast batch" (the browser downloads a batch, hashes it and reads its record from Solana) | Trusting the numbers without trusting us |
| **Factories** | Launch wallets that open coin after coin and graduate almost all of them, with each wallet's address, pump.fun name and every sampled coin; each coin page shows its launch wallet's earlier launches | Seeing who is behind a fresh graduate |
| **Bots** | How much of a coin's first 15 minutes of trading was one machine: pump.fun's Mayhem Mode agent (22.9% of all early trades, identified on chain) and the busiest bots, with a check that our odds are not inflated by them | Telling a busy chart from a busy market |
| **Pulse · Search · Method** | The full live event stream; search for any coin, word or token link; every rule in plain words | Following along; finding one coin; checking the rules |

## Screenshots

| Radar: open forecasts, tags, Pulse | A coin: summary, price since launch, our forecast |
|---|---|
| ![Radar](docs/img/radar.png) | ![Token page](docs/img/token.png) |

| Proof: the public scorecard | Narratives: surging words, by launchpad |
|---|---|
| ![Proof](docs/img/proof.png) | ![Narratives](docs/img/narratives.png) |

| Factories: wallets that graduate almost every coin | Bots: pump.fun's Mayhem agent and the busiest bots |
|---|---|
| ![Factories](docs/img/factories.png) | ![Bots](docs/img/bots.png) |

## How it works

1. **Capture.** Every few minutes a GitHub Actions job lists every new pool on Solana launchpads (pump.fun, Meteora DBC, Raydium LaunchLab, Bags, LetsBonk, Moonshot, Moonit, Stonk.fun). For a fixed 12% sample, chosen by a hash of the token address so nobody picks which tokens, it stores every trade of the first 15 minutes, exactly as it looked live.
2. **Forecast.** At minute 15 a LightGBM model (64 features of the first 15 minutes, Platt-calibrated) scores every sampled token that is still trading. The batch file is hashed (SHA-256) and the hash is written to Solana in a memo.
3. **Grade.** After 2 and 6 hours the labeller reads each token's trades and applies the pre-registered rule. The scorecard grades each model only by its own rule and never mixes models.
4. **Investigate.** From the same stored trades, the pipeline describes each launch: launch-wallet warnings, the launch wallet's earlier coins (as known at minute 15), and the share of early trades made by pump.fun's Mayhem Mode agent or any single wallet. These are display only, never model inputs, each under its own frozen rules ([`creator_flags_v1`](prereg/creator_flags_v1.md), [`launch_history_v1`](prereg/launch_history_v1.md), [`bot_share_v1`](prereg/bot_share_v1.md)).
5. **Publish.** Everything the site shows is JSON on this repo's public `data` branch. The site is static and reads only that branch and, for live market cells, GeckoTerminal's free API in the visitor's browser.

Every rule (labels, model choice, warnings, the next model's test) was written in `prereg/` and fingerprinted on Solana **before** the data it governs was looked at. The full list is in [`prereg/memos.md`](prereg/memos.md).

## How CoinGecko API is used

CoinGecko on-chain data (GeckoTerminal) is the only market data source. The pipeline calls the Pro API (`pro-api.coingecko.com/api/v3`, Analyst plan) through one wrapper, [`lt/cg.py`](lt/cg.py), which throttles, retries and keeps a receipt (path, parameters, time, SHA-256) for every response.

| Endpoint | What for |
|---|---|
| `/onchain/networks/solana/new_pools`, `/onchain/pools/megafilter` | Find every new launchpad pool, the minute it appears |
| `/onchain/networks/solana/tokens/{mint}/trades/range` | First-15-minute trades for the sample, and the 2 h / 6 h / 7 d outcome windows |
| `/onchain/networks/solana/pools/multi/{pools}` | Pool snapshot at minute 15; price paths for the R1–R3 outcomes |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | Price outcomes (did it halve, double, pump and dump) |
| `/onchain/networks/solana/tokens/{mint}/info` | Holder data for a sub-sample |
| `/onchain/networks/solana/tokens/multi/{mints}` | The market cells (FDV, 1 h change, volume) |
| `/coins/solana/market_chart/range` | SOL price, used as a feature |
| `/key` | Daily credit budget check |

In the visitor's browser the site refreshes the "Now · last hour" volume, FDV and top-10 holder cells, and loads each coin page's price chart, from GeckoTerminal's free public API (one queued call every 10 s, no key). Data is attributed on every page: "On-chain data provided by GeckoTerminal, powered by CoinGecko API".

## How Solana is used

- **On-chain data.** Every token, pool, trade and outcome is Solana on-chain activity, read through CoinGecko.
- **Proof on Solana mainnet.** Each forecast batch is written to Solana mainnet with the SPL Memo program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`), from wallet `2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd`. The memo text is `LT1|<batch id>|<SHA-256 of the batch file>|<model id>`, sent within the forecast window and before any outcome exists. Every pre-registered rule file is fingerprinted the same way. Each call on the site links to its memo on Solscan.
- **Wallets identified on chain.** pump.fun's Mayhem Mode agent (`Gygj9QQby4j2jryqyqBHvLP7ctv2SaANgh4sCb69BUpA`) was identified from the program it calls (Solscan: "Pump Mayhem Program") and its funding by pump.fun's fee account; public Solana RPC is used for launch-wallet funder and supply-split checks.
- **Check it yourself** (no key needed):
  ```
  git clone -b data https://github.com/owaisahmad870/hatchcast hc-data
  sha256sum hc-data/predictions/<date>/<HHMMSS>.jsonl      # e.g. predictions/2026-12-08/080727.jsonl
  cat hc-data/predictions/<date>/<HHMMSS>.meta.json        # memo text, signature, blockTime
  ```
  The hash must equal the one in the memo text, and the signature's memo (on Solscan or via `python -m lt.memo read <signature>`) must show that same text, with a blockTime before the outcome window.

## Setup and run

Python 3.13 and a CoinGecko API key (the hackathon Analyst key works).

```
git clone https://github.com/owaisahmad870/hatchcast && cd hatchcast
python -m venv .venv
.venv/Scripts/python tasks.py setup          # Linux/macOS: .venv/bin/python
cp .env.example .env                          # Windows: copy .env.example .env, then add COINGECKO_API_KEY
.venv/Scripts/python tasks.py test            # the test suite, no network needed
.venv/Scripts/python tasks.py capture-once --no-trades   # one capture pass with your key
```

To view the site locally, copy a few files from the `data` branch into `site/_data/` and serve `site/` (for example `python -m http.server -d site 8765`). On localhost the site reads `site/_data/`.

`.env.example` lists every variable. Only `COINGECKO_API_KEY` is needed to run the pipeline; the memo wallet key and Kaggle token are for the owner's jobs.

## What it does not claim

- Not financial advice. "Active at 2 h" means trading activity, not that the price went up.
- Forecasts cover a fixed 12% sample of launches, and only those still trading at minute 15.
- Our capture was offline on 7 Dec 2026 from 19:11 to 23:39 UTC; launches in that window are missing from the counts.
- The 6-hour forecast is labelled "not yet validated" until it passes its own pre-registered test.
- The one model re-decision set for 13 Dec in [`prereg/model_v3_protocol.md`](prereg/model_v3_protocol.md) was not run, so v2 (frozen 7 Dec) is still the live model. On 9 Dec we also broke that file's rule against fitting models on the $1,000 labels before the run, for research that is not published as a result. We disclose it here.
- The factory rule was chosen after seeing outcomes; only launches after its memo (12 Dec 10:16 UTC) test it. On Meteora DBC most launches get a second pool, so a DBC "factory" graduating almost every coin is close to normal there; the page shows each launchpad's own rate.
- Launch wallets and the busiest bots are shown with their addresses (owner's decision, 12 Dec); sellers and funders are not. Everything is a description of trading, not a claim about any person.

## Repository map

- `lt/`: pipeline (capture, features, labels, forecast and memo, scorecard, themes, market; `creators.py`, `launchers.py` and `bots.py` for the launch-wallet, factory and bot checks).
- `kaggle/`: model training (walk-forward validation; runs on Kaggle).
- `prereg/`: pre-registered rules, each fingerprinted on Solana ([`memos.md`](prereg/memos.md)).
- `site/`: the static site.
- `tests/`: test suite.
- The `data` branch holds published outputs.
