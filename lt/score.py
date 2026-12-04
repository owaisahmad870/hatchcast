"""Scoring job: grade every forecast whose outcome is known and write the public scorecard.

A forecast counts only if its batch memo's blockTime is at or before D = t0 + 45 min (prereg/labels_v1.md section 10
as amended). Everything else is counted and shown, never scored. Output: data/scorecard.json.
"""
import datetime as dt, importlib.util, json, math, pathlib
import numpy as np, pandas as pd
from .capture import T_SEC, in_sample, read_all
from .labels import is_live
from .predict import D_SEC, batches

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


def run(data, now):
    data, tr = pathlib.Path(data), harness()
    now_s = int(now.timestamp())
    labels = {t: {r["mint"]: r["y"] for r in read_all(data / f"labels_{t}", ["mint", "y"])} for t in ("y5", "y6")}
    card = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "deadline_seconds_after_launch": D_SEC, "models": {}}
    rows = []
    for _, meta, fc in batches(data):
        for r in fc:
            rows.append({**r, "batch_id": meta["batch_id"], "block_time": meta.get("block_time"), "model_name": meta["model_name"],
                         "model_sha": meta["model_sha256"][:8]})
    first = {}
    if rows:
        df = pd.DataFrame(rows)
        df["valid"] = df["block_time"].notna() & (df["block_time"] <= df["t0"] + D_SEC)
        for sha, g in df.groupby("model_sha"):
            first[sha] = int(g["t0"].min())
            v = g[g["valid"]]
            lag = (v["block_time"] - (v["t0"] + T_SEC)).astype(float)
            m = {"name": g["model_name"].iloc[0], "sample": bool(g["sample"].iloc[0]), "batches": int(g["batch_id"].nunique()),
                 "forecasts": int(len(g)), "counted": int(len(v)), "excluded_memo_after_deadline": int((g["block_time"].notna() & ~g["valid"]).sum()),
                 "memo_pending": int(g["block_time"].isna().sum()),
                 "memo_lag_seconds_after_T": {q: float(lag.quantile(p)) for q, p in (("p50", .5), ("p90", .9), ("max", 1.0))} if len(lag) else None,
                 "targets": {}}
            for t in ("y5", "y6"):
                o = v.assign(y=v["mint"].map(labels[t])).rename(columns={f"p_{t}": "p", f"b0_{t}": "b0", f"b1_{t}": "b1", f"b1r_{t}": "b1r"})
                o = o[o["y"].notna()][["mint", "t0", "y", "p", "b0", "b1", "b1r", "active_at_T"]].copy()
                o["b0"] = o["b0"].fillna(o["y"].mean() if len(o) else 0.0)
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
    feats = read_all(data / "features_T", ["mint", "t0", "secs_since_last_trade"])
    counted = set(pd.DataFrame(rows).loc[lambda d: d["block_time"].notna() & (d["block_time"] <= d["t0"] + D_SEC), "mint"]) if rows else set()
    since = min(first.values()) if first else None
    live_since = [f for f in feats if since is not None and f["t0"] >= since and is_live(f["secs_since_last_trade"]) and in_sample(f["mint"], 12)]
    card["live_tokens_since_first_batch"] = len(live_since)
    card["live_tokens_without_counted_forecast"] = sum(f["mint"] not in counted for f in live_since)
    # silent tokens (not LIVE@T) get no forecast: their measured survival, from the monitor sub-sample
    silent = {f["mint"] for f in feats if not is_live(f["secs_since_last_trade"])}
    card["silent_tokens"] = {t: {"n": (n := sum(m in silent and y is not None for m, y in labels[t].items())),
                                 "survived": (k := sum(1 for m, y in labels[t].items() if m in silent and y == 1)),
                                 "rate": round(k / n, 5) if n else None, "ci95": wilson(k, n)} for t in ("y5", "y6")}
    (data / "scorecard.json").write_text(json.dumps(card, indent=1, sort_keys=True), newline="\n")
    return card
