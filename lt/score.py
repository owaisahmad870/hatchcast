"""Scoring job: grade every forecast whose outcome is known and write the public scorecard.

A forecast counts only if its batch memo's blockTime is at or before D = t0 + 45 min (prereg/labels_v1.md section 10
as amended). Everything else is counted and shown, never scored. Output: data/scorecard.json.
"""
import collections, datetime as dt, importlib.util, json, math, pathlib
import numpy as np, pandas as pd
from .capture import LAUNCHPADS, T_SEC, in_sample, read_all, ts
from .labels import is_live, live_usd, relabel
from .predict import D_SEC, batches
RT = ("r1", "r1b", "r2", "r3")
FLAGS = ("f1_launch_heavy", "f2_launch_sold_out", "f3_concentrated", "f4_repeat_launcher", "f5_shared_funder")

ROOT = pathlib.Path(__file__).resolve().parent.parent
BINS = [0, 0.02, 0.05, 0.1, 0.2, 0.4, 1.0]
H = 3600


def harness():
    spec = importlib.util.spec_from_file_location("hatchcast_train", ROOT / "kaggle" / "train.py")
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def wilson(k, n, z=1.96):
    if not n:
        return None
    p = k / n; d = 1 + z * z / n; c = p + z * z / (2 * n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return [round((c - h) / d, 5), round((c + h) / d, 5)]


def reliability(o):
    out = []
    for lo, hi in zip(BINS, BINS[1:]):
        g = o[(o["p"] > lo) & (o["p"] <= hi)] if lo else o[o["p"] <= hi]
        if len(g):
            out.append({"from": lo, "to": hi, "n": int(len(g)), "mean_forecast": round(float(g["p"].mean()), 5),
                        "observed": round(float(g["y"].mean()), 5), "ci95": wilson(int(g["y"].sum()), len(g))})
    return out



def trades_by_hour(sample, hour0, share=0.12, min_tokens=20):
    """Trades per minute on new tokens, by launch hour, for the Launch clock (display only; no model reads it).
    sample: features_T rows of the sample's tokens. Each of the last 48 complete hours: first-15-minute trades of the
    tokens launched in it, each token capped at the 98th percentile of the window (one busy token can double an
    hour; capped, the series is a steadier gauge of typical activity), scaled to the market (/share) and per minute.
    None when the hour has under min_tokens sample tokens (a capture gap). per_launch_trimmed: the same capped trades
    per sample launch over the last 24 hours, which the site multiplies by its launch forecast
    (research/hours_v1/trades_fc2.py: unbiased, 23% average error a day ahead vs 36% uncapped)."""
    start = hour0 - 48 * H
    rows = [((f["t0"] - start) // H, f.get("n_trades") or 0) for f in sample if 0 <= (f["t0"] - start) // H < 48]
    vals = sorted(v for _, v in rows)
    cap = vals[int(0.98 * (len(vals) - 1))] if vals else 0
    n, c = [0] * 48, [0] * 48
    for k, v in rows:
        n[k] += min(v, cap); c[k] += 1
    last = [min(v, cap) for k, v in rows if k >= 24]
    return {"first_hour_start": start, "capped_at": cap,
            "values": [round(a / share / 60, 1) if b >= min_tokens else None for a, b in zip(n, c)],
            "per_launch_trimmed": round(sum(last) / len(last), 3) if len(last) >= 24 * min_tokens else None}

def run(data, now):
    data, tr = pathlib.Path(data), harness()
    now_s = int(now.timestamp())
    # "still trading" under each rule (prereg/labels_v1_4.md): a batch is graded by the label_usd its own sidecar records
    # (v0/v1 $500, v2 $1,000); descriptive rates follow the rule of the live model (models/ACTIVE)
    raw = {t: read_all(data / f"labels_{t}", ["mint", "y", "wallets", "usd", "exhausted"]) for t in ("y5", "y6", "y3")}
    alive = {u: {t: {r["mint"]: r["y"] for r in relabel(raw[t], u)} for t in raw} for u in (500.0, 1000.0)}
    act_usd = live_usd(ROOT)
    labels = {t: alive[act_usd][t] for t in ("y5", "y6")}
    y3 = alive[act_usd]["y3"]                                                        # 7-day survival, 2% sub-sample, shown only
    risk = read_all(data / "labels_r", ["mint", "r1", "r1b", "r2", "r3"])
    labels.update({t: {r["mint"]: r[t] for r in risk} for t in RT})                 # graded only where a model forecasts them
    card = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "deadline_seconds_after_launch": D_SEC, "models": {}, "batch_hash_mismatches": 0,
            "label_usd": act_usd}
    # typical minutes between pipeline updates (median gap of the last runs), so the site can say when the next is due
    cf = data / "credits.csv"
    if cf.exists():
        import csv, statistics
        t = [ts(r["utc"]) for r in csv.DictReader(cf.open())][-13:] + [now_s]
        gaps = [(b - a) / 60 for a, b in zip(t, t[1:]) if b > a]
        card["typical_minutes_between_updates"] = round(statistics.median(gaps), 1) if gaps else None
    rows = []
    import hashlib
    tampered = 0
    for path, meta, fc in batches(data):
        rel = path.relative_to(data).as_posix().replace(".meta.json", ".jsonl")
        if hashlib.sha256((data / rel).read_bytes()).hexdigest() != meta.get("sha256") or (meta.get("memo_text") and meta.get("sha256") not in meta["memo_text"]):
            tampered += meta.get("n") or len(fc)                             # counted on the scorecard, never graded or shown
            continue
        for r in fc:
            rows.append({**r, "batch_id": meta["batch_id"], "block_time": meta.get("block_time"), "model_name": meta["model_name"],
                         "label_usd": float(meta.get("label_usd") or 500.0),
                         "created": meta.get("created", 0), "served_as_baseline": ",".join(meta.get("served_as_baseline") or []),
                         "not_validated": ",".join(meta.get("not_validated") or []),
                         "model_sha": meta["model_sha256"][:8], "batch_file": rel, "batch_sha256": meta.get("sha256"),
                         "memo_sig": meta.get("memo_sig"), "memo_text": meta.get("memo_text")})
    # The public record restarts with the current rule (owner's decision, 7 Dec 2026): forecasts graded under an earlier
    # rule (v0, v1, smoke at $500) stay on Solana and in the data branch but leave the scorecard, track record and feed.
    rec_usd = max(rows, key=lambda r: r["created"])["label_usd"] if rows else act_usd    # the newest batch's own rule
    rows = [r for r in rows if r["label_usd"] == rec_usd]
    first = {}
    if rows:
        df = pd.DataFrame(rows)
        df["valid"] = df["block_time"].notna() & (df["block_time"] <= df["t0"] + D_SEC)
        for sha, g in df.groupby("model_sha"):
            first[sha] = int(g["t0"].min())
            v = g[g["valid"]]
            lag = (v["block_time"] - (v["t0"] + T_SEC)).astype(float)
            usd = float(g["label_usd"].iloc[0])
            glab = {**labels, "y5": alive[usd]["y5"], "y6": alive[usd]["y6"]}
            m = {"label_usd": usd, "name": g["model_name"].iloc[0], "sample": bool(g["sample"].iloc[0]), "batches": int(g["batch_id"].nunique()),
                 "first_batch_utc": int(g["created"].min()), "served_as_baseline": [x for x in g["served_as_baseline"].iloc[-1].split(",") if x],
                 "not_validated": [x for x in g["not_validated"].iloc[-1].split(",") if x],
                 "forecasts": int(len(g)), "counted": int(len(v)), "excluded_memo_after_deadline": int((g["block_time"].notna() & ~g["valid"]).sum()),
                 "memo_pending": int(g["block_time"].isna().sum()),
                 "memo_lag_seconds_after_T": {q: float(lag.quantile(p)) for q, p in (("p50", .5), ("p90", .9), ("max", 1.0))} if len(lag) else None,
                 "targets": {}}
            for t in ("y5", "y6") + tuple(t for t in RT if f"p_{t}" in g and g[f"p_{t}"].notna().any()):
                o = v.assign(y=v["mint"].map(glab[t])).rename(columns={f"p_{t}": "p", f"b0_{t}": "b0", f"b1_{t}": "b1", f"b1r_{t}": "b1r", f"b1p_{t}": "b1p"})
                o = o[o["y"].notna()][["mint", "t0", "y", "p", "b0", "b1", "b1r", *(["b1p"] if "b1p" in o else []), "active_at_T"]].copy()
                o["b0"] = o["b0"].ffill().bfill().fillna(0.0)       # never filled from the outcomes being graded
                res = {"scored": int(len(o)), "positives": int(o["y"].sum()) if len(o) else 0,
                       "awaiting_outcome": int(len(v) - len(o)), "reliability": reliability(o) if len(o) else []}
                for name, part in (("all", o), ("last_24h", o[o["t0"] >= now_s - 24 * H]), ("last_7d", o[o["t0"] >= now_s - 7 * 24 * H])):
                    res[name] = tr.metrics(part) if len(part) else {"n": 0}
                    if "ci95" in res[name]:
                        res[name]["passes_bar"] = tr.passes(res[name])
                w = res["last_7d"]
                res["degraded"] = bool("ci95" in w and (w["ci95"]["brier_skill_vs_b0"][0] <= 0
                                                        or not 0.8 <= (w["calibration_slope"] or 0) <= 1.2))
                m["targets"][t] = res
            card["models"][sha] = m
    # tokens that were LIVE@T but got no counted forecast, since the first batch of any model
    feats = read_all(data / "features_T", ["mint", "t0", "secs_since_last_trade", "n_trades"])
    lf = {r["mint"]: r for r in read_all(data / "features_T")}      # all columns: older files may lack some
    # first trade price, for "price since launch" on the site (display only)
    p0 = {f["mint"]: float(f"{f['price_T'] / (1 + f['ret_t0_T']):.4g}") for f in lf.values() if f.get("price_T") and (f.get("ret_t0_T") or 0) > -1 and f.get("ret_t0_T") is not None}
    counted = set(pd.DataFrame(rows).loc[lambda d: d["block_time"].notna() & (d["block_time"] <= d["t0"] + D_SEC), "mint"]) if rows else set()
    card["batch_hash_mismatches"] = tampered
    # the active model is the one that made the newest batch; the feed and the eligibility counts follow it alone
    active = max(rows, key=lambda r: r["created"])["model_sha"] if rows else None
    card["active_model"] = active
    every = [{**r, "valid": bool(r.get("block_time") and r["block_time"] <= r["t0"] + D_SEC)} for r in rows]   # for the track record
    rows = [r for r in rows if r["model_sha"] == active]
    counted = {r["mint"] for r in rows if r["block_time"] and r["block_time"] <= r["t0"] + D_SEC}
    since = first.get(active)
    live_since = [f for f in feats if since is not None and f["t0"] >= since and is_live(f["secs_since_last_trade"]) and in_sample(f["mint"], 12)]
    card["live_tokens_since_first_batch"] = len(live_since)
    card["live_tokens_without_counted_forecast"] = sum(f["mint"] not in counted for f in live_since)
    # silent tokens (not LIVE@T) get no forecast: their measured survival, from the monitor sub-sample
    silent = {f["mint"] for f in feats if not is_live(f["secs_since_last_trade"])}
    card["silent_tokens"] = {t: {"n": (n := sum(m in silent and y is not None for m, y in labels[t].items())),
                                 "survived": (k := sum(1 for m, y in labels[t].items() if m in silent and y == 1)),
                                 "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)} for t in ("y5", "y6")}
    # ---- facts for the Today page: measured rates, every one with its counts ----
    rate = lambda k, n: {"k": int(k), "n": int(n), "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)}
    launches = read_all(data / "launches", ["token", "dex", "pool_created_at", "token_name", "token_symbol"])
    firstp = {}
    for r in launches:
        t = ts(r["pool_created_at"])
        if r["dex"] in LAUNCHPADS and (r["token"] not in firstp or t < firstp[r["token"]][0]):
            firstp[r["token"]] = (t, r["dex"], r["token_name"], r["token_symbol"])
    fdex = {f["mint"]: firstp.get(f["mint"], (0, "?"))[1] for f in feats}
    livem = {f["mint"] for f in feats if is_live(f["secs_since_last_trade"])}
    rmap = {r["mint"]: r for r in risk}
    outcomes = {t: rate(sum(1 for m, y in labels[t].items() if m in livem and y == 1),
                        sum(1 for m, y in labels[t].items() if m in livem and y is not None)) for t in ("y5", "y6")}
    outcomes["y3"] = rate(sum(1 for m, y in y3.items() if m in livem and y == 1), sum(1 for m, y in y3.items() if m in livem and y is not None))
    for k in ("r1", "r1b", "r2", "r3"):
        v = [r[k] for r in risk if r[k] is not None]
        outcomes[k] = rate(sum(v), len(v))
    pads = []
    for dex in sorted({d for _, d, _, _ in firstp.values()}):
        samp = [m for m, d in fdex.items() if d == dex]
        lv = [m for m in samp if m in livem]
        lab = [m for m in lv if labels["y5"].get(m) is not None]
        pads.append({"launchpad": dex, "launches_24h": sum(1 for t, d, _, _ in firstp.values() if d == dex and t >= now_s - 24 * H),
                     "sample_tokens": len(samp), "alive_at_minute_15": rate(len(lv), len(samp)),
                     "alive_2h_among_live": rate(sum(labels["y5"][m] for m in lab), len(lab)),
                     **{f"{k}_among_live": rate(sum(rmap[m][k] for m in lv if m in rmap and rmap[m][k] is not None),
                                                sum(1 for m in lv if m in rmap and rmap[m][k] is not None)) for k in ("r1", "r2", "r3")}})
    # launch-wallet warnings (prereg/creator_flags_v1.md): how often live launches with each flag were still trading at 2 h
    from .creators import latest
    fl = latest(data)
    try:                                           # launch-wallet history (lt/launchers.py, prereg/launch_history_v1.md): display only
        from .launchers import latest as lh_latest
        LH = ("wallet", "h_prior", "h_grad", "h_r_n", "h_fell90", "h_y5_n", "h_y5", "f6_factory", "unbought_share", "f7_sold_unbought",
              "handoff_status", "f8_handoff", "handoff_n", "handoff_sold")
        lh = {m: {k: r.get(k) for k in LH} for m, r in lh_latest(data).items()}
        from .bots import latest as bot_latest                # bot share (prereg/bot_share_v1.md)
        BK = ("n_trades", "mayhem_share", "mayhem_usd_share", "top_share", "top_usd_share", "top_avg_usd", "top_kind", "top_is_launch",
              "top_wallet", "b1_bot_heavy", "b2_mayhem")
        for m, r in bot_latest(data).items():
            lh.setdefault(m, {}).update({k: r.get(k) for k in BK})
    except Exception as e:
        print("launch history read failed:", repr(e)[:200])
        lh = {}
    lab5 = {m: y for m, y in labels["y5"].items() if m in livem and y is not None and m in fl}
    track = {}
    for k in FLAGS:
        w, wo = [y for m, y in lab5.items() if fl[m][k]], [y for m, y in lab5.items() if not fl[m][k]]
        track[k] = {"with": rate(sum(w), len(w)), "without": rate(sum(wo), len(wo)), "shown": len(w) >= 30}
    # Stability check per pattern: the same with/without comparison on slices of the graded launches (time halves,
    # pump.fun only, launch wallets with no earlier sampled launch). A pattern "holds" when its launches did worse in
    # every slice where at least 20 carry it and the 95% ranges do not overlap (the site's "telling" rule). Display only: no rule, threshold or past result changes.
    _st_t0s = sorted(fl[m]["t0"] for m in lab5)
    _st_mid = _st_t0s[len(_st_t0s) // 2] if _st_t0s else 0
    _st_slices = [("all", "All graded launches", lambda m: True), ("first", "First half of the period", lambda m: fl[m]["t0"] <= _st_mid),
              ("second", "Second half of the period", lambda m: fl[m]["t0"] > _st_mid), ("pump", "pump.fun only", lambda m: fdex.get(m) == "pump-fun"),
              ("newwallet", "New launch wallets only", lambda m: not fl[m].get("prior_launches"))]
    _stab = {}
    for k in FLAGS:
        _st_rows = []
        for _st_key, _st_name, _st_keep in _st_slices:
            _st_sub = {m: y for m, y in lab5.items() if _st_keep(m)}
            w, wo = [y for m, y in _st_sub.items() if fl[m][k]], [y for m, y in _st_sub.items() if not fl[m][k]]
            _st_rows.append({"slice": _st_key, "name": _st_name, "with": rate(sum(w), len(w)), "without": rate(sum(wo), len(wo))})
        _st_judged = [r for r in _st_rows if r["with"]["n"] >= 20 and r["without"]["n"] >= 20]
        _st_clear = lambda r: r["with"]["ci95"] and r["without"]["ci95"] and r["with"]["ci95"][1] < r["without"]["ci95"][0]
        _stab[k] = {"slices": _st_rows, "judged": len(_st_judged), "clearly_worse_in": sum(1 for r in _st_judged if _st_clear(r)),
                   "lower_in": sum(1 for r in _st_judged if r["with"]["rate"] < r["without"]["rate"]), "split_at_t0": _st_mid}
    st = collections.Counter(r["funder_status"] for m, r in fl.items() if m in livem)
    done = sum(v for k, v in st.items() if k not in ("pending", "no_wallet"))
    creator_facts = {"track": track, "stability": _stab, "funder_status_live": dict(st), "funder_found_share": round(st["found"] / done, 4) if done else None}
    hour0 = now_s // H * H                                    # launches per clock hour, last 48 complete hours
    per_hour = [0] * 48
    for t, _, _, _ in firstp.values():
        k = (t - (hour0 - 48 * H)) // H
        if 0 <= k < 48:
            per_hour[k] += 1
    tpm = trades_by_hour([f for f in feats if in_sample(f["mint"], 12)], hour0)
    card["facts"] = {"launches_24h": sum(1 for t, _, _, _ in firstp.values() if t >= now_s - 24 * H),
                     "launches_per_hour": {"first_hour_start": hour0 - 48 * H, "counts": per_hour},
                     "trades_per_min_by_hour": tpm,
                     "sample_percent": 12, "sample_tokens": len(feats), "alive_at_minute_15": rate(len(livem), len(feats)),
                     "outcomes_among_live": outcomes, "by_launchpad": sorted(pads, key=lambda p: -p["launches_24h"]),
                     "creator_flags": creator_facts}
    try:                                           # pump.fun pairing (lt/pairing.py): a display fact, never a model input
        from . import pairing
        card["facts"]["pairing"] = pairing.compute(data, wilson)
    except Exception as e:
        print("pairing failed:", repr(e)[:200])
    (data / "scorecard.json").write_text(json.dumps(card, indent=1, sort_keys=True), newline="\n")
    # track record since launch (lt/track.py): never allowed to fail the scorecard
    try:
        from . import track
        live_n = {k: sum(1 for m in livem if m in fl) for k in FLAGS}
        wt = {k: {**v, "fired": int(sum(1 for m in livem if m in fl and fl[m][k])), "of": live_n[k]} for k, v in creator_facts["track"].items()}
        names = {m: (v[2], v[3], v[1]) for m, v in firstp.items()}
        # one record, under the current rule only (the record restarted with v2; earlier rules are not shown)
        doc, calls = track.build(every, {t: alive[rec_usd][t] for t in ("y5", "y6")}, alive[rec_usd]["y3"],
                                 {r["mint"]: r for r in risk}, names, wt, now_s, tr.metrics, wilson)
        doc["rule_usd"] = rec_usd
        for c in doc["best"] + doc["missed_high"] + doc["missed_low"]:
            c["p0"] = p0.get(c["mint"])
        track.write(data, doc, calls, now_s)
    except Exception as e:
        print("track record failed:", repr(e)[:200])
    try:                                           # 24 h search index for the site (lt/search.py); display only
        from . import search
        rows_s = search.build(feats, firstp, {r["mint"]: round(r["p_y5"], 4) for r in rows if r.get("p_y5") is not None},
                              labels["y5"], {m: {**fl.get(m, {}), **lh.get(m, {})} for m in set(fl) | set(lh)}, now_s, p0)
        search.write(data, rows_s, card["updated"], search.busiest(rows_s, lh))
    except Exception as e:
        print("search index failed:", repr(e)[:200])
    # ---- feed of recent forecasts for the Live and token pages ----
    rk = {r["mint"]: r for r in risk}
    # life card (display only, no new calls): what the token did in each measured window; "now" is filled live on the site
    lp = {r["mint"]: r for r in read_all(data / "labels_r")}
    lw = {t: {r["mint"]: r for r in raw[t]} for t in raw}
    lw["y2"] = {r["mint"]: r for r in read_all(data / "labels_y2")}
    r4 = lambda x: None if x is None else round(x, 4)
    def life(m):
        f, p = lf.get(m), lp.get(m) or {}
        def win(t, close=None):
            w = lw[t].get(m)
            px = p[close] / p["price_ref"] - 1 if close and p.get(close) is not None and p.get("price_ref") else None
            # full=False: the labeller stopped paging once 10 wallets and $2,000 were met, so these are lower bounds
            return w and {"wallets": w.get("wallets"), "usd": r4(w.get("usd") or 0), "full": bool(w.get("exhausted", True)), "px": r4(px)}
        g = (f or {}).get
        m15 = f and {"trades": g("n_trades"), "wallets": g("uniq_traders"), "usd": r4((g("buy_usd") or 0) + (g("sell_usd") or 0)), "net": r4(g("net_usd")), "tpm0": r4(g("trades_per_min_0_5")), "tpm": r4(g("trades_per_min_5_15")),
                     "ret": r4(g("ret_t0_T")),
                     "off_high": r4((1 + g("ret_t0_T")) / (1 + g("max_drawup")) - 1) if g("ret_t0_T") is not None and g("max_drawup") is not None else None}
        return {"m15": m15, "h2": win("y5", "close_2h"), "h6": win("y6", "close_6h"), "d1": win("y2"), "d7": win("y3")}
    def entry(r):
        nm = firstp.get(r["mint"], (0, "", None, None))
        return {**{k: r.get(k) for k in ("mint", "t0", "dex", "p_y5", "p_y6", "b0_y5", "b0_y6", "sample", "model_sha", "batch_id",
                                         "batch_file", "batch_sha256", "memo_sig", "block_time", "label_usd")},
                **{k: r.get(k) for t in RT for k in (f"p_{t}", f"b0_{t}") if r.get(k) is not None},
                "flags": {**{k: v for k, v in (fl.get(r["mint"]) or {}).items() if k not in ("mint", "t0", "at")}, **lh.get(r["mint"], {})} or None,
                "name": nm[2], "symbol": nm[3], "p0": p0.get(r["mint"]), "life": life(r["mint"]),
                "counted": bool(r.get("block_time") and r["block_time"] <= r["t0"] + D_SEC),
                "outcome": {"y5": labels["y5"].get(r["mint"]), "y6": labels["y6"].get(r["mint"]), "y3": y3.get(r["mint"]),
                            **{k: (rk.get(r["mint"]) or {}).get(k) for k in ("r1", "r1b", "r2", "r3")}}}
    newest = sorted(rows, key=lambda r: -r["t0"])
    feed = [entry(r) for r in newest[:300]]
    # every counted call of the active model whose token was still trading at 6 hours (or 7 days), newest first
    survivors = [entry(r) for r in newest if r["mint"] in counted
                 and (labels["y6"].get(r["mint"]) == 1 or y3.get(r["mint"]) == 1)]       # all of them: survivors are rare
    (data / "live.json").write_text(json.dumps({"updated": card["updated"], "label_usd": act_usd, "forecasts": feed, "survivors": survivors}, sort_keys=True, ensure_ascii=False),
                                    encoding="utf-8", newline="\n")
    return card
