"""Which of the model's signals move its 2-hour chance, and which way: the two charts on the Method page. Explains the
model's output only: no label is read and nothing is fitted. Never a model input.

At forecast time predict.run() calls store(): one row per forecast with its TreeSHAP values (LightGBM pred_contrib, in
log-odds after the model's calibration slope, averaged over its 5 boosters) and its signal values.
  data/signals/<date>/<time>.parquet   mint, t0, model, shap[], x[] in the model's feature order
  data/signals.json                    the charts' numbers, rebuilt every 6 hours by run()
Backfill of forecasts made before this job: .venv/Scripts/python -m lt.signals
"""
import json, pathlib, random
import numpy as np, pandas as pd
from .capture import read_all, write_rows

REBUILD = 6 * 3600
BARS, DOTS, SAMPLED = 16, 8, 160


def explain(rows, model):
    """(shap, x, log-odds): forecasts x signals arrays, and the model's full output for checking."""
    from .predict import frame
    art = model["targets"]["y5"]
    X = frame(rows, model, "y5")
    contrib = np.mean([b.predict(X, pred_contrib=True) for b in art["_boosters"]], axis=0)     # last column = the average forecast
    a, b = art["platt"]
    x = np.column_stack([X[c].cat.codes.replace(-1, np.nan) if X[c].dtype.name == "category" else X[c] for c in X.columns]).astype(float)
    return contrib[:, :-1] * a, x, contrib.sum(1) * a + b


def store(rows, model, data, now):
    S, x, _ = explain(rows, model)
    num = lambda v: [None if np.isnan(k) else float(f"{k:.5g}") for k in v]
    write_rows([{"mint": r["mint"], "t0": r["t0"], "model": model["sha256"][:8], "shap": num(S[i]), "x": num(x[i])} for i, r in enumerate(rows)],
               pathlib.Path(data) / "signals", now)


def build(recs, features):
    """The charts' numbers from stored rows of one model."""
    S, x = (np.array([[np.nan if v is None else v for v in r[k]] for r in recs], float) for k in ("shap", "x"))
    size = np.abs(S).mean(0)
    order = np.argsort(-size, kind="stable")

    def direction(j):            # Spearman: above 0, a higher value goes with a higher chance
        ok = ~np.isnan(x[:, j])
        if ok.sum() < 30 or np.std(x[ok, j]) == 0 or np.std(S[ok, j]) == 0:
            return None
        return round(float(pd.Series(x[ok, j]).rank().corr(pd.Series(S[ok, j]).rank())), 3)
    pick = sorted(random.Random(3).sample(range(len(recs)), min(SAMPLED, len(recs))))
    rank = lambda j: pd.Series(x[:, j]).rank(pct=True).to_numpy()
    out = []
    for n, j in enumerate(order[:BARS]):
        r = {"key": features[j], "share": round(float(size[j] / size.sum()), 5), "direction": direction(j)}
        if n < DOTS:             # [push, where this coin's value ranks among all forecasts (0 to 1)]
            q = rank(j)
            r["dots"] = [[round(float(S[i, j]), 3), None if np.isnan(q[i]) else round(float(q[i]), 2)] for i in pick]
        out.append(r)
    dirs = [direction(j) or 0 for j in range(len(features))]     # every signal, not only the ones drawn
    count = {"total": len(dirs), "raise": sum(d > .3 for d in dirs), "lower": sum(d < -.3 for d in dirs), "mixed": sum(abs(d) <= .3 for d in dirs),
             "pushed_down": round(float(-S[S < 0].sum() / np.abs(S).sum()), 3)}
    return {"count": count, "n": len(recs), "from": min(r["t0"] for r in recs), "to": max(r["t0"] for r in recs), "signals": out}


def run(data, now, model_sha, features):
    """Rebuild signals.json when it is REBUILD old. Returns the number of forecasts behind it, or 0 when not due."""
    data, now_s = pathlib.Path(data), int(now.timestamp())
    out = data / "signals.json"
    if out.exists() and now_s - json.loads(out.read_text(encoding="utf-8"))["built_s"] < REBUILD:
        return 0
    recs = [r for r in read_all(data / "signals") if r["model"] == model_sha[:8]]
    if not recs:
        return 0
    doc = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "built_s": now_s, "model": model_sha[:8], **build(recs, features)}
    out.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8", newline="\n")
    return doc["n"]


def backfill():
    """Store rows for every published forecast of the active model that has none, and check they reproduce the published chance."""
    import datetime as dt
    from . import dataset, predict
    model = predict.load_model()
    have = {r["mint"] for r in read_all("data/signals", ["mint", "model"]) if r["model"] == model["sha256"][:8]}
    pub = {r["mint"]: r["p_y5"] for _, meta, rows in predict.batches("data") if meta["model_sha256"] == model["sha256"] for r in rows}
    P = dataset.prepare(dataset.load("data", "private", model.get("label_usd", 500.0)))
    rows = dataset.build(P, only=[m for m in P["cohort"] if m in pub and m not in have])
    z = explain(rows, model)[2]
    gap = np.abs(1 / (1 + np.exp(-z)) - np.array([pub[r["mint"]] for r in rows]))
    print(f"published {len(pub)}, rebuilt {len(rows)}; gap to the published chance: median {np.median(gap):.5f}, within 1 point {100 * (gap < .01).mean():.1f}%")
    store(rows, model, "data", dt.datetime.now(dt.timezone.utc))


if __name__ == "__main__":
    backfill()
