"""Deterministic T-window features from recorded trades (no API calls).

Input: private/trades_T (compact trade rows) + data/trades_index (mint, t0).
Output: canonical JSON, rows sorted by mint; prints its SHA-256.
Usage: python -m lt.features <out.json> [--data data] [--private private]
"""
import hashlib, json, sys, pathlib, collections
from .capture import T_SEC, read_all


def gini(x):
    x = sorted(x); n = len(x); s = sum(x)
    return round(sum((2 * i - n - 1) * v for i, v in enumerate(x, 1)) / (n * s), 6) if n and s else None


def feats(mint, t0, trades):
    """Features of one token from its trades in [t0, t0+T]. Order of `trades` does not matter."""
    win = [t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC]
    tr = sorted((t for t in win if not t["is_anomalous"]), key=lambda t: (t["block_number"], t["tx16"], t["tx_idx"]))
    buys = [t for t in tr if t["kind"] == "buy"]; sells = [t for t in tr if t["kind"] == "sell"]
    v = lambda L: sum(t["volume_in_usd"] for t in L)
    b0 = tr[0]["block_number"] if tr else None
    early = [t for t in buys if t["block_number"] - b0 <= 2]
    byw = collections.Counter()
    for t in buys:
        byw[t["tx_from_address"]] += t["volume_in_usd"]
    top = sorted(byw.values(), reverse=True)
    tot = v(buys) + v(sells)
    return {"mint": mint, "n_trades": len(tr), "n_buys": len(buys), "n_sells": len(sells),
            "uniq_buyers": len(byw), "uniq_sellers": len({t["tx_from_address"] for t in sells}),
            "buy_usd": round(v(buys), 6), "sell_usd": round(v(sells), 6),
            "imbalance": round((v(buys) - v(sells)) / tot, 6) if tot else None,
            "early2blk_buy_share": round(v(early) / v(buys), 6) if v(buys) else None,
            "top1_buyer_share": round(top[0] / sum(top), 6) if top and sum(top) else None,
            "buy_size_gini": gini([t["volume_in_usd"] for t in buys]),
            "anomalous_share": round(sum(t["is_anomalous"] for t in win) / len(win), 6) if win else None}


def build(data="data", private="private"):
    by = collections.defaultdict(list)
    for t in read_all(pathlib.Path(private) / "trades_T"):
        by[t["mint"]].append(t)
    t0 = {r["mint"]: r["t0"] for r in read_all(pathlib.Path(data) / "trades_index", ["mint", "t0"])}
    return sorted((feats(m, t0[m], by.get(m, [])) for m in t0), key=lambda r: r["mint"])


if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda k, d: a[a.index(k) + 1] if k in a else d
    out = json.dumps(build(opt("--data", "data"), opt("--private", "private")), sort_keys=True, separators=(",", ":")).encode()
    pathlib.Path(a[0]).write_bytes(out)
    print(hashlib.sha256(out).hexdigest(), len(out))
