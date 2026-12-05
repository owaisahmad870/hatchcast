# Pre-registration: launch-wallet warning flags, version 1

Frozen once its SHA-256 is posted in a Solana mainnet memo (see `prereg/memos.md`). It adds to the earlier files and
changes nothing in them. Written 5 Dec 2026, before any outcome had been tabulated by any of these flags.

## Purpose
Show, for each sampled launch, factual warnings about how its first wallets behaved in the first 15 minutes, and
publish how often launches with each warning were still trading 2 hours later. These are descriptions of trading
patterns. They are not forecasts, are not model inputs, and say nothing about any person's intent.

## Words used
- **Launch wallet**: the wallet that sent the token's earliest trade (the same "developer proxy" the features use).
  On 29 low-activity pump.fun tokens checked on 5 Dec 2026, it was the fee payer of the token's creation
  transaction in 26 cases. The site calls it "launch wallet (usually the creator)", never "the dev" or a person.
- **First 15 minutes**: trades with `t0 <= block_timestamp <= T`, T = t0 + 15 min, as already captured.

## Flags (each 1 or 0 per sample token, computed only from data that existed at T)
- **F1 `launch_heavy`**: the launch wallet bought at least 50% of all tokens bought in the first 15 minutes.
- **F2 `launch_sold_out`**: the launch wallet sold at least 90% of the tokens it bought, within the first 15 minutes
  (`dev_tokens_kept_share <= 0.10`).
- **F3 `concentrated`**: the top five buying wallets made at least 80% of the buy volume in USD in the first 15 minutes
  (`top5_buyer_share >= 0.80`).
- **F4 `repeat_launcher`**: the launch wallet was the launch wallet of at least 3 earlier sample launches whose t0 is
  before this token's t0.
- **F5 `shared_funder`**: the wallet that first funded the launch wallet also first funded the launch wallets of at
  least 2 earlier sample launches (t0 before this token's t0).
  - Funder: in the launch wallet's oldest transaction, the account (other than the launch wallet) whose SOL balance
    fell while the launch wallet's rose from zero.
  - Not linked (flag 0, counted as "no funder found"): the launch wallet has 1,000 or more transactions when looked
    up; the funder has 1,000 or more transactions (exchanges and services fund many wallets); or no funder is found.
  - Looked up from public Solana RPC, at most once per wallet, after T. Coverage (share of launch wallets with a
    funder found) is published.

## Track record shown for each flag
Among LIVE@T sample tokens with a Y5 label: share still trading at 2 hours with the flag, and without it, each as
k of n with a 95% Wilson interval. Shown only when n with the flag is at least 30. The same for every flag, whatever
the result.

## What is never published
No wallet address, and no hash or short form of one. Only counts and rates per token or per flag.

## What had been seen before this was frozen
- The underlying first-15-minute measures (`dev_*`, `top5_buyer_share`) have been model inputs since version 0;
  their contribution to the model was not examined one by one.
- The launch-wallet check above (26 of 29), and funder lookups on 6 wallets to test the method (no outcomes read).
- One public post (5 Dec 2026) describing a wallet that bought most of the curve at launch and sold within minutes.
- No outcome rate had been computed for any flag.
