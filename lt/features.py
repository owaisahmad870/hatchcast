"""Deterministic T-window features from recorded trades (no API calls).

Input: private/trades_T (compact trade rows) + data/trades_index (mint, t0, pool, dex).
Output: canonical JSON, rows sorted by mint; prints its SHA-256.
Usage: python -m lt.features <out.json> [--data data] [--private private]

Point-in-time rule: only trades with t0 <= block_timestamp <= t0 + T are read.
Unless a feature says otherwise it uses non-anomalous trades only.
"""
import collections, hashlib, json, math, pathlib, sys
from .capture import T_SEC, read_all

SOL = "So11111111111111111111111111111111111111112"


def r(x):
    """Round to 10 significant digits (prices are ~1e-8, so fixed decimals would erase them)."""
    return None if x is None else float(f"{x:.10g}")


def div(a, b):
    return a / b if b else None


def gini(x):
    x = sorted(x); n = len(x); s = sum(x)
    return sum((2 * i - n - 1) * v for i, v in enumerate(x, 1)) / (n * s) if n and s else None


def pct(x, q):
    """Nearest-rank percentile of a list (deterministic, no interpolation)."""
    x = sorted(x)
    return x[max(0, math.ceil(q * len(x)) - 1)] if x else None


def price(t):
    """USD price of the token in this trade."""
    return t["price_to_in_usd"] if t["kind"] == "buy" else t["price_from_in_usd"]


def tokens(t):
    """Token amount moved in this trade."""
    return t["to_token_amount"] if t["kind"] == "buy" else t["from_token_amount"]


def feats(mint, t0, trades, launch_pool=None):
    """Features of one token from its trades in [t0, t0+T]. Order of `trades` does not matter."""
    T = t0 + T_SEC
    win = [t for t in trades if t0 <= t["block_timestamp"] <= T]
    tr = sorted((t for t in win if not t["is_anomalous"]), key=lambda t: (t["block_number"], t["tx16"], t["tx_idx"]))
    buys = [t for t in tr if t["kind"] == "buy"]; sells = [t for t in tr if t["kind"] == "sell"]
    usd = lambda L: float(sum(t["volume_in_usd"] for t in L))   # float even when empty: a whole-number 0 breaks table merges
    bu, su = usd(buys), usd(sells)
    dev = tr[0]["tx_from_address"] if tr else None          # developer proxy: sender of the earliest trade
    b0 = tr[0]["block_number"] if tr else None
    byw = collections.Counter()
    for t in buys:
        byw[t["tx_from_address"]] += t["volume_in_usd"]
    top = sorted(byw.values(), reverse=True)
    nondev_buys = [t for t in buys if t["tx_from_address"] != dev]
    launch_w = {t["tx_from_address"] for t in tr if t["block_number"] == b0}

    # tempo and timing
    early5 = [t for t in tr if t["block_timestamp"] < t0 + 300]
    rate_a, rate_b = len(early5) / 5, (len(tr) - len(early5)) / 10
    ts_list = [t["block_timestamp"] for t in tr]
    gaps = [b - a for a, b in zip(ts_list, ts_list[1:])]
    mean_gap = div(sum(gaps), len(gaps))
    gap_cv = div(math.sqrt(sum((g - mean_gap) ** 2 for g in gaps) / len(gaps)), mean_gap) if gaps and mean_gap else None

    # price path
    px = [(t["block_timestamp"], price(t)) for t in tr if price(t) == price(t) and price(t) > 0]
    ret = drawup = drawdown = vol = last5 = None
    if px:
        first, last = px[0][1], px[-1][1]
        ret, drawup = last / first - 1, max(p for _, p in px) / first - 1
        peak, drawdown = first, 0.0
        for _, p in px:
            peak = max(peak, p); drawdown = min(drawdown, p / peak - 1)
        lr = [math.log(b[1] / a[1]) for a, b in zip(px, px[1:])]
        vol = math.sqrt(sum(x * x for x in lr) / len(lr)) if lr else None
        before = [p for s, p in px if s <= T - 300]
        last5 = last / before[-1] - 1 if before else None

    # block level: sniping, bundles, flippers
    tok_bought = sum(tokens(t) for t in buys)
    early_tok = sum(tokens(t) for t in buys if t["block_number"] - b0 <= 2)
    per_block = collections.defaultdict(set)
    for t in buys:
        per_block[t["block_number"]].add(t["tx_from_address"])
    first_buy, first_sell = {}, {}
    for t in tr:
        d = first_buy if t["kind"] == "buy" else first_sell
        d.setdefault(t["tx_from_address"], t["block_timestamp"])
    minute1 = [t for t in buys if t["block_timestamp"] < t0 + 60]
    flip = [t for t in minute1 if (w := t["tx_from_address"]) in first_sell and 0 <= first_sell[w] - first_buy[w] <= 60]

    # developer proxy behaviour
    dev_b = [t for t in buys if t["tx_from_address"] == dev]; dev_s = [t for t in sells if t["tx_from_address"] == dev]
    dev_tok_b, dev_tok_s = sum(tokens(t) for t in dev_b), sum(tokens(t) for t in dev_s)

    # net quote inflow in SOL (curve-fill proxy); None when no trade is quoted in SOL
    sol = [t for t in tr if t["other_token"] == SOL]
    net_sol = sum(t["from_token_amount"] if t["kind"] == "buy" else -t["to_token_amount"] for t in sol) if sol else None

    out = {
        "mint": mint,
        # counts and flow
        "n_trades": len(tr), "n_buys": len(buys), "n_sells": len(sells),
        "uniq_buyers": len(byw), "uniq_sellers": len({t["tx_from_address"] for t in sells}),
        "uniq_traders": len({t["tx_from_address"] for t in tr}),
        "buy_usd": bu, "sell_usd": su, "net_usd": bu - su, "imbalance": div(bu - su, bu + su),
        "trades_per_min_0_5": rate_a, "trades_per_min_5_15": rate_b, "accel": div(rate_b, rate_a),
        # timing
        "secs_to_first_trade": tr[0]["block_timestamp"] - t0 if tr else None,
        "secs_to_first_nondev_buy": nondev_buys[0]["block_timestamp"] - t0 if nondev_buys else None,
        "secs_since_last_trade": T - tr[-1]["block_timestamp"] if tr else None,
        "gap_cv": gap_cv,
        "last5_vol_share": div(usd([t for t in tr if t["block_timestamp"] > T - 300]), bu + su),
        "anomalous_share": div(sum(t["is_anomalous"] for t in win), len(win)),
        # trade sizes
        "buy_usd_median": pct([t["volume_in_usd"] for t in buys], 0.5),
        "buy_usd_p90": pct([t["volume_in_usd"] for t in buys], 0.9),
        "max_trade_share": div(max((t["volume_in_usd"] for t in tr), default=0), bu + su),
        "buy_size_gini": gini([t["volume_in_usd"] for t in buys]),
        "top1_buyer_share": div(top[0], sum(top)) if top else None,
        "top5_buyer_share": div(sum(top[:5]), sum(top)) if top else None,
        # price path
        "price_T": px[-1][1] if px else None, "ret_t0_T": ret, "max_drawup": drawup, "max_drawdown": drawdown,
        "realized_vol": vol, "ret_last5": last5,
        # block level
        "early2blk_buy_share": div(usd([t for t in buys if t["block_number"] - b0 <= 2]), bu),
        "early2blk_token_share": div(early_tok, tok_bought),
        "block0_wallets": len(per_block.get(b0, ())) if tr else 0,
        "bundle_blocks": sum(len(w) >= 3 for w in per_block.values()),
        "max_same_block_buyers": max((len(w) for w in per_block.values()), default=0),
        "flipper_share_min1": div(usd(flip), usd(minute1)),
        # developer proxy
        "dev_buys": len(dev_b), "dev_sells": len(dev_s), "dev_buy_usd": usd(dev_b), "dev_sell_usd": usd(dev_s),
        "dev_sold": bool(dev_s), "dev_tokens_kept_share": div(dev_tok_b - dev_tok_s, dev_tok_b),
        # prereg/labels_v1.md section 8: a buy by a wallet that did not trade in the launch block
        "active_at_T": any(t["tx_from_address"] not in launch_w for t in buys),
        "launch_block_wallets": len(launch_w),
        # graduation
        "net_sol_in": net_sol,
        "migrated_before_T": any(t["pool_address"] != launch_pool for t in tr) if launch_pool else None,
    }
    return {k: (r(v) if isinstance(v, float) else v) for k, v in out.items()}


def launch_wallets(t0, trades):
    """Launch-block wallets (prereg/labels_v1.md section 4), from the token's first-15-minute trades."""
    tr = [t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC and not t["is_anomalous"]]
    b0 = min((t["block_number"] for t in tr), default=None)
    return sorted({t["tx_from_address"] for t in tr if t["block_number"] == b0})


FEATURE_VERSION = 1   # bump on any change to feats(); features_T rows are never recomputed in place


def buyers(mint, t0, trades):
    """One private row per buying wallet of a token's first 15 minutes (input of the wallet history)."""
    tr = sorted((t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC and not t["is_anomalous"]),
                key=lambda t: (t["block_number"], t["tx16"], t["tx_idx"]))
    if not tr:
        return []
    b0, sellers, out = tr[0]["block_number"], {t["tx_from_address"] for t in tr if t["kind"] == "sell"}, {}
    for t in tr:
        if t["kind"] == "buy":
            w = out.setdefault(t["tx_from_address"], {"mint": mint, "t0": t0, "wallet": t["tx_from_address"], "usd": 0.0,
                                                      "early": t["block_number"] - b0 <= 2,
                                                      "launch_block": t["block_number"] == b0,
                                                      "sold": t["tx_from_address"] in sellers})
            w["usd"] = r(w["usd"] + t["volume_in_usd"])
    return [out[w] for w in sorted(out)]


def sync(data, priv, now):
    """Derive, for every token in trades_index that lacks them: public features, private launch-block
    wallets and private buyer rows. Returns tokens that got features.

    Public: data/features_T (one row per token, no wallet). Private: launch_w, buyers.
    Trade files are scanned by their mint column first, so only files holding missing tokens are loaded.
    """
    import pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
    from .capture import write_rows
    data, priv = pathlib.Path(data), pathlib.Path(priv)
    idx = {x["mint"]: x for x in read_all(data / "trades_index", ["mint", "t0", "pool", "dex", "n_trades"])}
    need_f = set(idx) - {x["mint"] for x in read_all(data / "features_T", ["mint"])}
    need_b = set(idx) - {x["mint"] for x in read_all(priv / "buyers_done", ["mint"])}
    need_c = set(idx) - {x["mint"] for x in read_all(priv / "creators", ["mint"])}     # launch wallets (creators.py)
    todo = need_f | need_b | need_c
    if not todo:
        return 0
    by = collections.defaultdict(list)
    want = pa.array(sorted(todo))
    for f in sorted((priv / "trades_T").rglob("*.parquet")):
        if todo & set(pq.read_table(f, columns=["mint"]).column("mint").unique().to_pylist()):
            t = pq.read_table(f)
            for row in t.filter(pc.is_in(t.column("mint"), value_set=want)).to_pylist():
                by[row["mint"]].append(row)
    from .creators import launch_row
    rows, lw, buy, done, cr = [], [], [], [], []
    for m in sorted(todo):
        x = idx[m]
        if m not in by and x["n_trades"]:
            continue                               # its trades are not in this checkout yet
        if m in need_f:
            rows.append({**feats(m, x["t0"], by.get(m, []), x["pool"]), "t0": x["t0"], "dex": x["dex"], "fv": FEATURE_VERSION})
            lw.append({"mint": m, "wallets": launch_wallets(x["t0"], by.get(m, []))})
        if m in need_b:
            buy += buyers(m, x["t0"], by.get(m, []))
            done.append({"mint": m})               # tokens with no buyer still count as done
        if m in need_c:
            cr.append(launch_row(m, x["t0"], by.get(m, [])))
    write_rows(rows, data / "features_T", now)
    write_rows(lw, priv / "launch_w", now)
    write_rows(buy, priv / "buyers", now)
    write_rows(done, priv / "buyers_done", now)
    write_rows(cr, priv / "creators", now)
    return len(rows)


def build(data="data", private="private"):
    by = collections.defaultdict(list)
    for t in read_all(pathlib.Path(private) / "trades_T"):
        by[t["mint"]].append(t)
    idx = {x["mint"]: x for x in read_all(pathlib.Path(data) / "trades_index", ["mint", "t0", "pool"])}
    return sorted((feats(m, x["t0"], by.get(m, []), x["pool"]) for m, x in idx.items()), key=lambda x: x["mint"])


if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda k, d: a[a.index(k) + 1] if k in a else d
    out = json.dumps(build(opt("--data", "data"), opt("--private", "private")), sort_keys=True, separators=(",", ":")).encode()
    pathlib.Path(a[0]).write_bytes(out)
    print(hashlib.sha256(out).hexdigest(), len(out))
