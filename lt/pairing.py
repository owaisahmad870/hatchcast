"""What each pump.fun launch's bonding curve is paired to, and how often each kind graduates.

Inputs are public tables on the data branch: launches (every launch in GeckoTerminal's index, with its quote token),
features_T (the 12% sample, with whether it still traded at 15 minutes) and labels_y1 (pump.fun's own "completed"
flag, read within 24 hours). Check it yourself:  python -m lt.pairing data
"""
import pathlib, sys
from .capture import read_all, ts
from .labels import is_live

SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"


def kind(quote):
    return "SOL" if quote == SOL else "USDC" if quote == USDC else "token"


def compute(data, wilson):
    data = pathlib.Path(data)
    first = {}                                     # a token's earliest pump.fun pool decides its pairing
    for r in read_all(data / "launches", ["token", "dex", "quote", "pool_created_at"]):
        if r["dex"] != "pump-fun":
            continue
        t = ts(r["pool_created_at"])
        if r["token"] not in first or t < first[r["token"]][0]:
            first[r["token"]] = (t, kind(r["quote"]))
    total = len(first)
    count = {k: sum(1 for _, q in first.values() if q == k) for k in ("SOL", "token", "USDC")}
    live = {f["mint"] for f in read_all(data / "features_T", ["mint", "secs_since_last_trade"]) if is_live(f["secs_since_last_trade"])}
    grads = {k: [0, 0] for k in count}
    for r in read_all(data / "labels_y1", ["mint", "completed"]):
        m = r["mint"]
        if m in live and m in first:
            g = grads[first[m][1]]
            g[0] += int(bool(r["completed"])); g[1] += 1
    newest = sorted(((t, m) for m, (t, q) in first.items() if q == "token"), reverse=True)[:5]
    return {"since_utc": min((t for t, _ in first.values()), default=None), "launches": total,
            "by_pairing": {k: {"launches": n, "share": round(n / total, 4) if total else None} for k, n in count.items()},
            "graduated_24h_among_live_at_15min": {k: {"k": g[0], "n": g[1], "rate": round(g[0] / g[1], 4) if g[1] else None,
                                                      "ci95": wilson(g[0], g[1])} for k, g in grads.items()},
            "examples_token_paired": [m for _, m in newest]}


if __name__ == "__main__":
    import json
    from .score import wilson
    print(json.dumps(compute(sys.argv[1] if len(sys.argv) > 1 else "data", wilson), indent=1))
