"""Launch-wallet warning flags, exactly as frozen in prereg/creator_flags_v1.md. Not a model input.

Private (wallet addresses):
  private/creators : one row per sample token: launch wallet, tokens it bought and all tokens bought in the first 15 min
  private/funders  : one row per launch wallet: the wallet that first funded it, or why none is linked
Public (no address, no hash of one):
  data/creator_flags : one row per sample token, F1-F5 and counts; a later row for the same mint supersedes an earlier
                       one (written again only when its funder lookup finishes)
"""
import collections, json, pathlib, time, urllib.request
from .capture import T_SEC, read_all, write_rows

H = 3600
RPC = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"]
BUSY = 1000                 # a wallet with this many transactions or more is a service, never a link
MAX_WALLETS, MAX_SECONDS = 20, 30


def tokens(t):
    return t["to_token_amount"] if t["kind"] == "buy" else t["from_token_amount"]


def launch_row(mint, t0, trades):
    """The launch wallet (sender of the earliest non-anomalous trade, as in features.feats) and its share of buying."""
    tr = sorted((t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC and not t["is_anomalous"]),
                key=lambda t: (t["block_number"], t["tx16"], t["tx_idx"]))
    if not tr:
        return {"mint": mint, "t0": t0, "wallet": None, "lw_tokens": 0.0, "all_tokens": 0.0}
    w, buys = tr[0]["tx_from_address"], [t for t in tr if t["kind"] == "buy"]
    return {"mint": mint, "t0": t0, "wallet": w, "lw_tokens": float(sum(tokens(t) or 0 for t in buys if t["tx_from_address"] == w)),
            "all_tokens": float(sum(tokens(t) or 0 for t in buys))}


def rpc(method, params, timeout=20):
    last = None
    for url in RPC:
        try:
            req = urllib.request.Request(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                         {"content-type": "application/json"})
            d = json.loads(urllib.request.urlopen(req, timeout=timeout).read())
            if "result" in d:
                return d["result"]
            last = d.get("error")
        except Exception as e:                    # rate limit or outage: try the next endpoint
            last = repr(e)[:80]
    raise RuntimeError(f"{method}: {last}")


def busy(wallet):
    return len(rpc("getSignaturesForAddress", [wallet, {"limit": BUSY}]) or []) >= BUSY


def funder_of(wallet, get=rpc):
    """(funder or None, status). The funder is the account whose SOL fell most in the wallet's oldest transaction,
    where the wallet's own balance rose from zero."""
    sigs = get("getSignaturesForAddress", [wallet, {"limit": BUSY}]) or []
    if len(sigs) >= BUSY:
        return None, "busy_wallet"
    if not sigs:
        return None, "none"
    tx = get("getTransaction", [sigs[-1]["signature"], {"encoding": "json", "maxSupportedTransactionVersion": 1}])
    if not tx:
        return None, "none"
    m = tx["transaction"]["message"]
    keys = list(m["accountKeys"]) + [k for part in ("writable", "readonly") for k in ((tx.get("meta") or {}).get("loadedAddresses") or {}).get(part, [])]
    pre, post = tx["meta"]["preBalances"], tx["meta"]["postBalances"]
    if wallet not in keys:
        return None, "none"
    i = keys.index(wallet)
    if not (pre[i] == 0 and post[i] > 0):
        return None, "none"
    drops = [(pre[j] - post[j], keys[j]) for j in range(min(len(pre), len(keys))) if j != i and pre[j] > post[j]]
    if not drops:
        return None, "none"
    f = max(drops)[1]
    return (None, "busy_funder") if busy(f) else (f, "found")


def lookup(priv, wallets, now, max_wallets=MAX_WALLETS, max_seconds=MAX_SECONDS, find=funder_of):
    """Funder rows for up to max_wallets new wallets (in the order given). Never raises."""
    have = {r["wallet"] for r in read_all(pathlib.Path(priv) / "funders", ["wallet"])}
    start, rows = time.monotonic(), []
    for w in [w for w in dict.fromkeys(wallets) if w and w not in have][:max_wallets]:
        if time.monotonic() - start > max_seconds:
            break
        try:
            f, st = find(w)
        except Exception as e:
            print("funder lookup error", str(e)[:80])
            break                                 # endpoint trouble: stop for this run, never retry in a loop
        rows.append({"wallet": w, "funder": f, "status": st, "looked_utc": int(now.timestamp())})
    write_rows(rows, pathlib.Path(priv) / "funders", now)
    return len(rows)


def flags(creators, funders, feats, at=0):
    """Public flag rows for every sample token. creators: private rows; funders: {wallet: row}; feats: {mint: row}."""
    by_wallet, by_funder = collections.defaultdict(list), collections.defaultdict(list)
    for c in creators:
        if c["wallet"]:
            by_wallet[c["wallet"]].append(c["t0"])
            f = funders.get(c["wallet"])
            if f and f["status"] == "found":
                by_funder[f["funder"]].append(c["t0"])
    for v in list(by_wallet.values()) + list(by_funder.values()):
        v.sort()
    import bisect
    out = []
    for c in creators:
        x, w = feats.get(c["mint"]) or {}, c["wallet"]
        f = funders.get(w) if w else None
        prior = bisect.bisect_left(by_wallet[w], c["t0"]) if w else 0
        fprior = bisect.bisect_left(by_funder[f["funder"]], c["t0"]) if f and f["status"] == "found" else 0
        kept, top5 = x.get("dev_tokens_kept_share"), x.get("top5_buyer_share")
        out.append({"mint": c["mint"], "t0": c["t0"],
                    "f1_launch_heavy": bool(c["all_tokens"] and c["lw_tokens"] / c["all_tokens"] >= 0.5),
                    "launch_share": round(c["lw_tokens"] / c["all_tokens"], 4) if c["all_tokens"] else None,
                    "f2_launch_sold_out": bool(x.get("dev_sold") and kept is not None and kept <= 0.10),
                    "f3_concentrated": bool(top5 is not None and top5 >= 0.80),
                    "f4_repeat_launcher": prior >= 3, "prior_launches": prior,
                    "f5_shared_funder": fprior >= 2, "funder_prior_launches": fprior,
                    "funder_status": f["status"] if f else ("no_wallet" if not w else "pending"), "at": at})
    return out


def run(data, priv, now, live_first=()):
    """Look up a few funders (forecast tokens first), then publish flag rows that are new or whose funder status
    changed. Returns (lookups, rows written)."""
    data, priv = pathlib.Path(data), pathlib.Path(priv)
    creators = read_all(priv / "creators")
    wallet = {c["mint"]: c["wallet"] for c in creators}
    order = [wallet.get(m) for m in live_first] + [c["wallet"] for c in sorted(creators, key=lambda c: -c["t0"])]
    n = lookup(priv, order, now)
    funders = {r["wallet"]: r for r in read_all(priv / "funders")}
    feats = {f["mint"]: f for f in read_all(data / "features_T", ["mint", "dev_sold", "dev_tokens_kept_share", "top5_buyer_share"])}
    last = {m: r["funder_status"] for m, r in latest(data).items()}
    new = [r for r in flags(creators, funders, feats, int(now.timestamp())) if last.get(r["mint"]) != r["funder_status"]]
    write_rows(new, data / "creator_flags", now)
    return n, len(new)


def latest(data):
    """{mint: newest flag row} from the public table."""
    out = {}
    for r in read_all(pathlib.Path(data) / "creator_flags"):
        if r["mint"] not in out or r["at"] >= out[r["mint"]]["at"]:
            out[r["mint"]] = r
    return out
