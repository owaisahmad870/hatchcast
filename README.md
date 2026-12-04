# Launch forecast (working title)

Calibrated probabilities for every Solana token launch, 15 minutes after birth. Each forecast batch is fingerprinted on Solana before the outcome and graded in public.

Work in progress — built from 1 Dec 2026 for "Long Tail: Analytics, Data & Media with CoinGecko Data".

## Setup
```
python -m venv .venv
.venv/Scripts/python tasks.py setup      # Windows  (Linux: .venv/bin/python)
copy .env.example .env                    # then add your CoinGecko API key
.venv/Scripts/python tasks.py capture-once --no-trades
```

On-chain data provided by GeckoTerminal via the CoinGecko API. Forecasts are our model, not a CoinGecko field, and not financial advice.
