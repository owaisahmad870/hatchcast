"""Bot share of early trading, as frozen in prereg/bot_share_v1.md. Display only: never a model input.

Public:
  data/bot_share : one row per sample token: Mayhem agent share, top wallet share and kind, B1 bot_heavy, B2 mayhem
  data/bots.json : busiest bots (addresses on 100+ sample tokens), volume integrity disclosure, track record
"""
import collections, json, pathlib, statistics, time
from .capture import T_SEC, read_all, write_rows
from .labels import derive_alive, is_live, live_usd

H = 3600
COLS = ["mint", "block_timestamp", "tx_from_address", "kind", "volume_in_usd", "is_anomalous"]


def known(root):
    p = pathlib.Path(root) / "lt" / "known_wallets.json"
    return json.loads(p.read_text(encoding="utf-8")).get("wallets", {}) if p.exists() else {}


def share(trades, t0, launch_wallet, agents):
    """Per-token fields from its first-15-minute trades (prereg section 'Per token')."""
    tr = [t for t in trades if t0 <= t["block_timestamp"] <= t0 + T_SEC and not t["is_anomalous"]]
    n, usd = len(tr), sum(t["volume_in_usd"] or 0 for t in tr)
    ag = [t for t in tr if t["tx_from_address"] in agents]
    cnt = collections.Counter(t["tx_from_address"] for t in tr if t["tx_from_address"] not in agents)
    out = {"n_trades": n, "mayhem_share": round(len(ag) / n, 4) if n else None,
           "mayhem_usd_share": round(sum(t["volume_in_usd"] or 0 for t in ag) / usd, 4) if usd else None,
           "top_share": None, "top_usd_share": None, "top_avg_usd": None, "top_kind": None, "top_is_launch": False,
           "top_wallet": None, "b2_mayhem": bool(ag)}
    if cnt:
        w, k = cnt.most_common(1)[0]
        mine = [t for t in tr if t["tx_from_address"] == w]
        b = sum(t["volume_in_usd"] or 0 for t in mine if t["kind"] == "buy")
        s = sum(t["volume_in_usd"] or 0 for t in mine if t["kind"] == "sell")
        kinds = {t["kind"] for t in mine}
        kind = ("buy_only" if kinds == {"buy"} else "sell_only" if kinds == {"sell"}
                else "two_sided" if max(b, s) and min(b, s) / max(b, s) >= 0.8 else "mixed")
        out.update({"top_share": round(k / n, 4), "top_usd_share": round((b + s) / usd, 4) if usd else None,
                    "top_avg_usd": round((b + s) / k, 2), "top_kind": kind, "top_is_launch": w == launch_wallet, "top_wallet": w})
    out["b1_bot_heavy"] = bool(n >= 50 and (out["top_share"] or 0) >= 0.20)
    return out


def busiest(priv, agents, labels, min_tokens=100, top=25, names=None):
    """Busiest bots over all stored first-15-minute trades, plus totals for the integrity disclosure (pyarrow)."""
    import pyarrow.compute as pc, pyarrow.dataset as ds
    t = ds.dataset(str(pathlib.Path(priv) / "trades_T")).to_table(columns=COLS, filter=~ds.field("is_anomalous"))
    usd = pc.fill_null(t["volume_in_usd"], 0.0)
    t = t.set_column(t.schema.get_field_index("volume_in_usd"), "volume_in_usd", usd)
    is_buy = pc.equal(t["kind"], "buy")
    t = t.append_column("buy_usd", pc.if_else(is_buy, usd, 0.0)).append_column("sell_usd", pc.if_else(is_buy, 0.0, usd))
    g = t.group_by("tx_from_address").aggregate([("mint", "count"), ("mint", "count_distinct"), ("buy_usd", "sum"),
                                                 ("sell_usd", "sum"), ("volume_in_usd", "approximate_median")])
    n_all, usd_all = t.num_rows, float(pc.sum(usd).as_py() or 0)
    rows = [r for r in g.to_pylist() if r["mint_count_distinct"] >= min_tokens]
    rows.sort(key=lambda r: -r["mint_count"])
    bots = [{"wallet": r["tx_from_address"], "trades": r["mint_count"], "tokens": r["mint_count_distinct"],
             "buy_usd": round(r["buy_usd_sum"], 2), "sell_usd": round(r["sell_usd_sum"], 2),
             "median_usd": round(r["volume_in_usd_approximate_median"] or 0, 2),
             "share_of_trades": round(r["mint_count"] / n_all, 5) if n_all else None,
             "label": (labels.get(r["tx_from_address"]) or {}).get("label"), "pump_name": (names or {}).get(r["tx_from_address"])} for r in rows[:top]]
    ag = [r for r in rows if r["tx_from_address"] in agents]
    listed = rows[:top]
    tot = lambda rs, k: sum(r[k] for r in rs)
    return bots, {"trades": n_all, "usd": round(usd_all, 2), "tokens": len(set(t["mint"].to_pylist())),
                  "mayhem_trade_share": round(tot(ag, "mint_count") / n_all, 4) if n_all else None,
                  "mayhem_usd_share": round((tot(ag, "buy_usd_sum") + tot(ag, "sell_usd_sum")) / usd_all, 4) if usd_all else None,
                  "listed_bots_trade_share": round(tot(listed, "mint_count") / n_all, 4) if n_all else None,
                  "listed_bots_usd_share": round((tot(listed, "buy_usd_sum") + tot(listed, "sell_usd_sum")) / usd_all, 4) if usd_all else None}


def latest(data):
    out = {}
    for r in read_all(pathlib.Path(data) / "bot_share"):
        if r["mint"] not in out or r["at"] >= out[r["mint"]]["at"]:
            out[r["mint"]] = r
    return out


def run(data, priv, now, root=None):
    """Per-token rows for tokens past T; busiest bots and disclosures at most once an hour. Returns (new rows, rebuilt)."""
    from .launchers import memo_time, trades_for
    from .score import wilson
    data, priv = pathlib.Path(data), pathlib.Path(priv)
    root = pathlib.Path(root or pathlib.Path(__file__).resolve().parent.parent)
    now_s, kw = int(now.timestamp()), known(root)
    agents = {w for w, v in kw.items() if v.get("role") == "mayhem_agent"}
    creators = read_all(priv / "creators", ["mint", "t0", "wallet"])
    have = latest(data)
    out = data / "bots.json"
    old = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
    listed = {b["wallet"] for b in old.get("bots", [])} | agents      # a top wallet's address is public only when listed
    todo = [c for c in creators if c["mint"] not in have and c["t0"] + T_SEC <= now_s]
    rows = []
    if todo:
        tr = trades_for(priv, {c["mint"] for c in todo}, COLS)
        for c in todo:
            if c["mint"] in tr:
                r = {"mint": c["mint"], "t0": c["t0"], **share(tr[c["mint"]], c["t0"], c["wallet"], agents), "at": now_s}
                if r["top_wallet"] not in listed and not r["top_is_launch"]:
                    r["top_wallet"] = None
                rows.append(r)
        write_rows(rows, data / "bot_share", now)
        have.update({r["mint"]: r for r in rows})
    if old.get("built_s", 0) > now_s - H and old.get("track"):
        return len(rows), False
    from .launchers import pump_names
    pn, pn_at = pump_names(root)
    bots, totals = busiest(priv, agents, kw, names=pn)
    usd = live_usd(root)
    feats = read_all(data / "features_T", ["mint", "secs_since_last_trade"])
    live = {f["mint"] for f in feats if is_live(f["secs_since_last_trade"])}
    y5 = {r["mint"]: r for r in read_all(data / "labels_y5")}
    rate = lambda k, n: {"k": int(k), "n": int(n), "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)}
    memo_s = memo_time(root, "bot_share_v1")
    lab = [(r, bool(derive_alive(y5[m], usd=usd))) for m, r in have.items() if m in live and m in y5]
    track = {}
    for period, keep in (("graded", lambda r: memo_s is not None and r["t0"] > memo_s), ("design", lambda r: memo_s is None or r["t0"] <= memo_s)):
        track[period] = {}
        for k in ("b1_bot_heavy", "b2_mayhem"):
            w = [y for r, y in lab if keep(r) and r[k]]
            wo = [y for r, y in lab if keep(r) and not r[k]]
            track[period][k] = {"with": rate(sum(w), len(w)), "without": rate(sum(wo), len(wo)), "shown": len(w) >= 30}
    mean = lambda v: round(statistics.fmean(v), 4) if v else None
    live_split = {name: {"tokens": len(g), "mayhem_share_mean": mean([r["mayhem_share"] for r, _ in g if r["mayhem_share"] is not None]),
                         "mayhem_usd_share_mean": mean([r["mayhem_usd_share"] for r, _ in g if r["mayhem_usd_share"] is not None]),
                         "bot_heavy": rate(sum(r["b1_bot_heavy"] for r, _ in g), len(g)), "mayhem": rate(sum(r["b2_mayhem"] for r, _ in g), len(g))}
                  for name, g in (("active_2h", [x for x in lab if x[1]]), ("gone_2h", [x for x in lab if not x[1]]))}
    # do our minute-15 forecasts overrate machine-traded coins? mean forecast vs what happened, per group
    pred = {}
    for f in sorted((data / "predictions").rglob("*.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            x = json.loads(line)
            if x.get("p_y5") is not None:
                pred[x["mint"]] = x["p_y5"]
    calib = {}
    for name, keep in (("mayhem", lambda r: r["b2_mayhem"]), ("bot_heavy", lambda r: r["b1_bot_heavy"]),
                       ("neither", lambda r: not r["b2_mayhem"] and not r["b1_bot_heavy"])):
        g = [(pred[r["mint"]], y) for r, y in lab if r["mint"] in pred and keep(r)]
        calib[name] = {"n": len(g), "forecast_mean": mean([p for p, _ in g]), "actual": rate(sum(y for _, y in g), len(g))}
    allr = list(have.values())
    doc = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "built_s": now_s, "pump_names_checked_utc": pn_at, "label_usd": usd, "memo_utc": memo_s,
           "bots": bots, "totals": totals, "live_by_outcome": live_split, "track": track, "forecast_check": calib,
           "known": {w: {"label": v["label"], "evidence": v["evidence"]} for w, v in kw.items()},
           "sample": {"tokens": len(allr), "bot_heavy": rate(sum(r["b1_bot_heavy"] for r in allr), len(allr)),
                      "mayhem": rate(sum(r["b2_mayhem"] for r in allr), len(allr))}}
    out.write_text(json.dumps(doc, indent=1, sort_keys=True), encoding="utf-8", newline="\n")
    return len(rows), True
