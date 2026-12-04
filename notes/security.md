# Security custody map

**Summary (read first):**
- Four secrets. None is ever printed, logged, committed, or placed in client code or Vercel.
- Pre-commit `tools/secret_scan.py` (regex + exact `.env` values) and CI gitleaks over full history.

| Secret | Created by | Lives in | Readable by | If leaked | If lost |
|---|---|---|---|---|---|
| CoinGecko key | owner | `D:\Coingecko\coingecko.txt` → `app/.env` (gitignored) + GH secret `COINGECKO_API_KEY` | owner, Actions | disqualification; rotate | ask CoinGecko |
| Kaggle token | owner | `D:\Coingecko\.env` → `app/.env` | owner | rotate on Kaggle | regenerate |
| Raw-repo deploy key (write) | Claude, locally | `D:\Coingecko\secrets\raw_deploy` + GH secret `RAW_DEPLOY_KEY` | Actions | private trade tables exposed/overwritten; delete the deploy key, add a new one | generate a new one |
| Burner wallet | Claude, locally | `D:\Coingecko\secrets\` (owner's offline backup) + GH secret `SOLANA_MEMO_KEY` | Actions | lose ≤ ~0.05 SOL; forged memos possible → switch wallet, log it | memos stop; new wallet, log the switch |

Workflows: no `pull_request_target`; `contents: write` only on jobs that commit; the key travels in a header only; all data-branch writers share the `data-writer` concurrency group.
