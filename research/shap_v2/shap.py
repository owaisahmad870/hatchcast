"""Which of the 64 signals move the active model's 2-hour odds, and which way: TreeSHAP (LightGBM pred_contrib) on
every LIVE@T call the active model has scored. Explains the model's output only: no labels read, nothing fitted or scored.
Values are in log-odds after the model's Platt step (raw SHAP x Platt slope), averaged over its 5 seed boosters."""
import json, sys, time
sys.path.insert(0, ".")
import numpy as np, pandas as pd
from lt import dataset, predict
t0 = time.time()
model = predict.load_model()
P = dataset.prepare(dataset.load("data", "private", model.get("label_usd", 500.0)))
since = 1796608635            # model v2's first batch, 7 Dec 2026 01:37 UTC (models/ACTIVE switch)
live = [m for m in P["live"] if P["cohort"][m]["t0"] >= since - 3600]
rows = dataset.build(P, only=live)
out = {}
for target in ("y5", "y6"):
    art = model["targets"][target]; X = predict.frame(rows, model, target)
    contrib = np.mean([b.predict(X, pred_contrib=True) for b in art["_boosters"]], axis=0)   # n x (features + bias)
    a = art["platt"][0]; S = contrib[:, :-1] * a
    feats = model["features"]
    imp = np.abs(S).mean(0)
    def direction(j):
        x = pd.to_numeric(X.iloc[:, j], errors="coerce") if X.iloc[:, j].dtype.name != "category" else X.iloc[:, j].cat.codes.replace(-1, np.nan)
        ok = x.notna().to_numpy()
        if ok.sum() < 30 or np.nanstd(x[ok]) == 0: return None
        return float(pd.Series(x[ok]).rank().corr(pd.Series(S[ok, j]).rank()))      # Spearman: + means higher value -> higher odds
    tab = sorted(({"feature": f, "mean_abs": float(imp[j]), "mean": float(S[:, j].mean()), "share": float(imp[j] / imp.sum()),
                   "direction": direction(j), "pos_share": float((S[:, j] > 0).mean())} for j, f in enumerate(feats)), key=lambda r: -r["mean_abs"])
    out[target] = {"n": len(rows), "platt_slope": a, "features": tab}
    top = [r["feature"] for r in tab[:24]]          # per-call values for the beeswarm / dependence charts
    pts = {}
    for f in top:
        j = feats.index(f); x = X.iloc[:, j]
        x = x.cat.codes.replace(-1, np.nan) if x.dtype.name == "category" else pd.to_numeric(x, errors="coerce")
        pts[f] = {"x": [None if pd.isna(v) else round(float(v), 6) for v in x], "pct": [None if pd.isna(v) else round(float(v), 4) for v in x.rank(pct=True)],
                  "shap": [round(float(v), 4) for v in S[:, j]]}
    out[target]["points"] = pts
    out[target]["base_logit"] = float(np.mean(contrib[:, -1]) * a + art["platt"][1])
json.dump(out, open("build/shap_v2/shap.json", "w"))
for t in out:
    print(f"== {t}: {out[t]['n']} calls")
    for r in out[t]["features"][:20]:
        print(f"{r['feature']:24s} share {100*r['share']:5.1f}%  mean|SHAP| {r['mean_abs']:.3f}  dir {r['direction'] if r['direction'] is None else round(r['direction'],2)}")
print("secs", round(time.time() - t0))
