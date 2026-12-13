"""Launch-wallet history, factory launches and seller checks, as frozen in prereg/launch_history_v1.md. Display only:
never a model input.

Private: private/handoff : launch wallets' supply splits found by RPC (receiving wallets)
Public (owner's decision, 12 Dec 2026: launch wallets are shown; sellers, receivers and funders never are):
  data/launch_history : one row per sample token: launch wallet, history line as of T, F6 factory, F7 sold_unbought,
                        F8 handoff; a later row for the same mint supersedes an earlier one
  data/factories.json : factory table with each launch wallet and its sampled coins, totals and track record
"""
import bisect, collections, json, pathlib, time
from .capture import LAUNCHPADS, T_SEC, read_all, ts, write_rows
from .creators import rpc
from .labels import derive_alive, is_live, live_usd

H, DAY = 3600, 86400
INF = float("inf")
MAX_WALLETS, MAX_SECONDS, MAX_PAGES, MAX_TX = 10, 45, 3, 40


def graduations(launches):
    """{token: first time our enumeration saw a pool of it outside LAUNCHPADS}."""
    g = {}
    for r in launches:
        if r["dex"] not in LAUNCHPADS:
            t = ts(r["first_seen_utc"])
            if t < g.get(r["token"], INF):
                g[r["token"]] = t
    return g


def history(creators, grad, rl, y5, usd, only=None):
    """{mint: history fields as of its T} for every token (or the mints in `only`). rl, y5: {mint: label row}."""
    byw = collections.defaultdict(list)
    for c in creators:
        if c["wallet"]:
            byw[c["wallet"]].append((c["t0"], c["mint"]))
    for v in byw.values():
        v.sort()
    out = {}
    for c in creators:
        if only is not None and c["mint"] not in only:
            continue
        T, h = c["t0"] + T_SEC, {"h_prior": 0, "h_grad": 0, "h_r_n": 0, "h_fell90": 0, "h_y5_n": 0, "h_y5": 0}
        if c["wallet"]:
            ws = byw[c["wallet"]]
            for t0, m in ws[:bisect.bisect_left(ws, (c["t0"], ""))]:
                h["h_prior"] += 1
                h["h_grad"] += grad.get(m, INF) <= T
                r = rl.get(m)
                if r and r["fetched_utc"] <= T and r["max_6h"] and r["close_6h"] is not None:
                    h["h_r_n"] += 1
                    h["h_fell90"] += r["close_6h"] <= 0.1 * r["max_6h"]
                y = y5.get(m)
                if y and y["fetched_utc"] <= T and t0 + 2 * H + 30 * 60 <= T:
                    h["h_y5_n"] += 1
                    h["h_y5"] += bool(derive_alive(y, usd=usd))
        h["f6_factory"] = h["h_prior"] >= 5 and h["h_grad"] / h["h_prior"] >= 0.5
        out[c["mint"]] = h
    return out


def unbought(trades, t0):
    """Share of tokens sold in the first 15 minutes by wallets with no buy in that window (None when nothing sold)."""
    tr = [t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC and not t["is_anomalous"]]
    buyers = {t["tx_from_address"] for t in tr if t["kind"] == "buy"}
    sold = [(t["tx_from_address"], t["from_token_amount"] or 0) for t in tr if t["kind"] == "sell"]
    tot = sum(a for _, a in sold)
    return round(sum(a for w, a in sold if w not in buyers) / tot, 4) if tot > 0 else None


def trades_for(priv, mints, cols=None):
    """{mint: first-15-minute trade rows} for these mints, from private/trades_T."""
    import pyarrow.dataset as ds
    p = pathlib.Path(priv) / "trades_T"
    if not mints or not p.exists():
        return {}
    cols = cols or ["mint", "block_timestamp", "tx_from_address", "kind", "from_token_amount", "is_anomalous"]
    out = collections.defaultdict(list)
    for r in ds.dataset(str(p)).to_table(columns=cols, filter=ds.field("mint").isin(list(mints))).to_pylist():
        out[r["mint"]].append(r)
    return out


def handoff(wallet, mint, t0, get=rpc):
    """(status, receivers): a first-15-minute transaction that moved the token from the launch wallet to 3+ wallets."""
    sigs, before = [], None
    for _ in range(MAX_PAGES):
        p = {"limit": 1000, **({"before": before} if before else {})}
        page = get("getSignaturesForAddress", [wallet, p]) or []
        sigs += page
        if len(page) < 1000 or (page[-1].get("blockTime") or 0) < t0:
            break
        before = page[-1]["signature"]
    else:
        if sigs and (sigs[-1].get("blockTime") or 0) >= t0:
            return "too_busy", []
    win = [s for s in sigs if s.get("blockTime") and t0 <= s["blockTime"] <= t0 + T_SEC and not s.get("err")][::-1]
    for s in win[:MAX_TX]:
        tx = get("getTransaction", [s["signature"], {"encoding": "json", "maxSupportedTransactionVersion": 1}])
        meta = (tx or {}).get("meta") or {}
        bal = lambda part: {b["owner"]: float(b["uiTokenAmount"]["uiAmount"] or 0) for b in meta.get(part) or [] if b.get("mint") == mint}
        pre, post = bal("preTokenBalances"), bal("postTokenBalances")
        ups = [o for o in post if o != wallet and post[o] > pre.get(o, 0)]
        if pre.get(wallet, 0) > post.get(wallet, 0) and len(ups) >= 3:
            return "found", ups
    return "none", []


def latest(data):
    out = {}
    for r in read_all(pathlib.Path(data) / "launch_history"):
        if r["mint"] not in out or r["at"] >= out[r["mint"]]["at"]:
            out[r["mint"]] = r
    return out


def memo_time(root, name="launch_history_v1"):
    """Memo time of a prereg from prereg/memos.md (None until memo'd)."""
    p = pathlib.Path(root) / "prereg" / "memos.md"
    for line in (p.read_text(encoding="utf-8").splitlines() if p.exists() else []):
        if f"|{name}|" in line:
            import re
            m = re.search(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", line)
            if m:
                return ts(m.group(0))
    return None


def names(launches):
    """{token: (name, symbol, launchpad)} from its first launchpad pool."""
    out, first = {}, {}
    for r in launches:
        if r["dex"] in LAUNCHPADS:
            t = ts(r["pool_created_at"]) if r.get("pool_created_at") else INF
            if t < first.get(r["token"], INF) or r["token"] not in out:
                first[r["token"]], out[r["token"]] = t, (r.get("token_name"), r.get("token_symbol"), r["dex"])
    return out


def pump_names(root):
    """{wallet: pump.fun profile name} checked by hand (lt/pump_names.json), and when it was checked."""
    p = pathlib.Path(root) / "lt" / "pump_names.json"
    d = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    return d.get("names", {}), d.get("checked_utc")


def factories(creators, grad, rl, y5, usd, now_s, wilson, nm=None, names_=None):
    """Factory table (launch wallets with 5+ launches at least 24 h old, half or more graduated), each with its coins."""
    aged = [c for c in creators if c["t0"] <= now_s - DAY]
    byw = collections.defaultdict(list)
    for c in creators:
        if c["wallet"]:
            byw[c["wallet"]].append(c)
    rate = lambda k, n: {"k": int(k), "n": int(n), "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)}
    rows, fac_grads = [], 0
    for cs in byw.values():
        old = [c for c in cs if c["t0"] <= now_s - DAY]
        g = sum(c["mint"] in grad and grad[c["mint"]] <= now_s for c in old)
        if len(old) < 5 or g / len(old) < 0.5:
            continue
        fac_grads += g
        r = [rl[c["mint"]] for c in cs if c["mint"] in rl and rl[c["mint"]]["max_6h"] and rl[c["mint"]]["close_6h"] is not None]
        y = [y5[c["mint"]] for c in cs if c["mint"] in y5]
        nm = nm or {}
        coins = []
        for c in sorted(cs, key=lambda c: -c["t0"]):
            x, yy, n = rl.get(c["mint"]), y5.get(c["mint"]), nm.get(c["mint"], (None, None, None))
            coins.append({"mint": c["mint"], "t0": c["t0"], "name": n[0], "symbol": n[1], "dex": n[2],
                          "graduated": grad.get(c["mint"], INF) <= now_s,
                          "fell90": (x["close_6h"] <= 0.1 * x["max_6h"]) if x and x["max_6h"] and x["close_6h"] is not None else None,
                          "alive_2h": bool(derive_alive(yy, usd=usd)) if yy else None})
        pads = collections.Counter(x["dex"] for x in coins if x["dex"])
        rows.append({"pump_name": (names_ or {}).get(cs[0]["wallet"]), "launchpad": pads.most_common(1)[0][0] if pads else None,
                     "wallet": cs[0]["wallet"], "first": min(c["t0"] for c in cs), "last": max(c["t0"] for c in cs), "coins": coins,
                     "launches": len(cs), "graduated": rate(g, len(old)),
                     "fell90": rate(sum(x["close_6h"] <= 0.1 * x["max_6h"] for x in r), len(r)),
                     "alive_2h": rate(sum(bool(derive_alive(x, usd=usd)) for x in y), len(y)),
                     "days": len({c["t0"] // DAY for c in cs}), "last_24h": any(c["t0"] > now_s - DAY for c in cs)})
    rows.sort(key=lambda r: r["first"])
    for i, r in enumerate(rows, 1):
        r["name"] = f"Factory {i}"                       # numbered by first sampled launch
    all_g = sum(c["mint"] in grad and grad[c["mint"]] <= now_s for c in aged)
    pad_n, pad_g = collections.Counter(), collections.Counter()      # each launchpad's own graduation rate, same sample
    for c in aged:
        d = (nm or {}).get(c["mint"], (None, None, None))[2]
        pad_n[d] += 1
        pad_g[d] += c["mint"] in grad and grad[c["mint"]] <= now_s
    fac_n = sum(r["graduated"]["n"] for r in rows)
    allr = [x for x in rl.values() if x["max_6h"] and x["close_6h"] is not None]
    ally = list(y5.values())
    return {"factories": sorted(rows, key=lambda r: -r["launches"]),
            "totals": {"sample_launches_24h_old": len(aged), "graduated": rate(all_g, len(aged)),
                       "factory_launches": fac_n, "factory_graduated": rate(fac_grads, fac_n),
                       "graduated_by_launchpad": {d: rate(pad_g[d], n) for d, n in pad_n.items() if d and n >= 30},
                       "share_of_graduates_from_factories": round(fac_grads / all_g, 4) if all_g else None,
                       "launch_wallets_5plus": sum(1 for cs in byw.values() if sum(c["t0"] <= now_s - DAY for c in cs) >= 5),
                       "fell90_all": rate(sum(x["close_6h"] <= 0.1 * x["max_6h"] for x in allr), len(allr)),
                       "alive_2h_all": rate(sum(bool(derive_alive(x, usd=usd)) for x in ally), len(ally))}}


def track(rows, feats, y5, usd, memo_s, wilson):
    """Still trading at 2 h with and without F6/F7/F8, LIVE@T tokens with a Y5 label; graded = t0 after the memo."""
    rate = lambda k, n: {"k": int(k), "n": int(n), "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)}
    live = {f["mint"] for f in feats if is_live(f["secs_since_last_trade"])}
    out = {}
    for period, keep in (("graded", lambda r: memo_s is not None and r["t0"] > memo_s), ("design", lambda r: memo_s is None or r["t0"] <= memo_s)):
        lab = [(r, bool(derive_alive(y5[m], usd=usd))) for m, r in rows.items() if m in live and m in y5 and keep(r)]
        out[period] = {}
        for k, ok in (("f6_factory", lambda r: True), ("f7_sold_unbought", lambda r: r["unbought_share"] is not None),
                      ("f8_handoff", lambda r: r["handoff_status"] in ("found", "none"))):
            w = [y for r, y in lab if ok(r) and r[k]]
            wo = [y for r, y in lab if ok(r) and not r[k]]
            out[period][k] = {"with": rate(sum(w), len(w)), "without": rate(sum(wo), len(wo)), "shown": len(w) >= 30}
    return out


def run(data, priv, now, live_first=(), root=None):
    """Write history rows for new sample tokens, look up F8 for a few live forecasts, rebuild factories.json.
    Returns (new rows, handoff lookups)."""
    from .score import wilson
    data, priv = pathlib.Path(data), pathlib.Path(priv)
    root = pathlib.Path(root or pathlib.Path(__file__).resolve().parent.parent)
    now_s, usd = int(now.timestamp()), live_usd(root)
    creators = read_all(priv / "creators")
    launches = read_all(data / "launches", ["token", "dex", "first_seen_utc", "pool_created_at", "token_name", "token_symbol"])
    grad, nm = graduations(launches), names(launches)
    del launches
    rl = {r["mint"]: r for r in read_all(data / "labels_r", ["mint", "t0", "max_6h", "close_6h", "fetched_utc"])}
    y5 = {r["mint"]: r for r in read_all(data / "labels_y5")}
    have = latest(data)
    todo = [c for c in creators if c["mint"] not in have and c["t0"] + T_SEC <= now_s]
    out = {}                                             # mint -> row to write this run (one file per run)
    if todo:
        hist = history(creators, grad, rl, y5, usd, only={c["mint"] for c in todo})
        tr = trades_for(priv, {c["mint"] for c in todo})
        live = set(live_first)
        for c in todo:
            u = unbought(tr[c["mint"]], c["t0"]) if c["mint"] in tr else None
            look = c["mint"] in live and c["wallet"] and now_s < c["t0"] + 2 * H
            out[c["mint"]] = {"mint": c["mint"], "t0": c["t0"], "wallet": c["wallet"], **hist[c["mint"]], "label_usd": usd,
                              "unbought_share": u, "f7_sold_unbought": bool(u is not None and u >= 0.30),
                              "handoff_status": "pending" if look else "not_looked",
                              "f8_handoff": False, "handoff_n": 0, "handoff_sold": False, "at": now_s}
        have.update(out)
    n_new = len(out)
    wallet = {c["mint"]: c["wallet"] for c in creators}
    for m, r in list(have.items()):                      # rows written before launch wallets were published
        if "wallet" not in r or (r.get("wallet") is None and wallet.get(m)):
            out[m] = have[m] = {**r, "wallet": wallet.get(m), "at": now_s}
    # F8: forward only, live forecasts first, while the public RPC still holds their first 15 minutes
    pend = [m for m in dict.fromkeys(list(live_first) + sorted(have, key=lambda m: -have[m]["t0"]))
            if m in have and have[m]["handoff_status"] == "pending" and wallet.get(m) and now_s < have[m]["t0"] + 2 * H]
    start, n_look, hand, sells = time.monotonic(), 0, [], None
    for m in pend[:MAX_WALLETS]:
        if time.monotonic() - start > MAX_SECONDS:
            break
        r = have[m]
        try:
            st, ups = handoff(wallet[m], m, r["t0"])
        except Exception as e:
            print("handoff lookup error", str(e)[:80])
            st, ups = "unavailable", []
        sold = False
        if ups:
            sells = sells if sells is not None else trades_for(priv, set(pend[:MAX_WALLETS]))
            sellers = {t["tx_from_address"] for t in sells.get(m, []) if t["kind"] == "sell" and r["t0"] <= t["block_timestamp"] <= r["t0"] + T_SEC}
            sold = bool(sellers & set(ups))
            hand.append({"mint": m, "t0": r["t0"], "wallet": wallet[m], "receivers": json.dumps(ups), "looked_utc": now_s})
        n_look += 1
        out[m] = have[m] = {**r, "handoff_status": st, "f8_handoff": st == "found", "handoff_n": len(ups), "handoff_sold": sold, "at": now_s}
    for m, r in list(have.items()):
        if r["handoff_status"] == "pending" and now_s >= r["t0"] + 2 * H:
            out[m] = have[m] = {**r, "handoff_status": "unavailable", "at": now_s}
    write_rows(list(out.values()), data / "launch_history", now)
    write_rows(hand, priv / "handoff", now)
    feats = read_all(data / "features_T", ["mint", "secs_since_last_trade"])
    pn, pn_at = pump_names(root)
    doc = factories(creators, grad, rl, y5, usd, now_s, wilson, nm, pn)
    doc["pump_names_checked_utc"] = pn_at
    looked = [r for r in have.values() if r["handoff_status"] in ("found", "none", "too_busy", "unavailable")]
    doc.update({"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "label_usd": usd, "memo_utc": memo_time(root),
                "track": track(have, feats, y5, usd, memo_time(root), wilson),
                "handoff_coverage": {"looked": len(looked), "answered": sum(r["handoff_status"] in ("found", "none") for r in looked),
                                     "found": sum(r["handoff_status"] == "found" for r in looked)},
                "sold_unbought_share_of_sample": (lambda v: round(sum(x["f7_sold_unbought"] for x in v) / len(v), 4) if v else None)(
                    [r for r in have.values() if r["unbought_share"] is not None])})
    (data / "factories.json").write_text(json.dumps(doc, indent=1, sort_keys=True), encoding="utf-8", newline="\n")
    return n_new, n_look
