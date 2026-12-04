"""Two feature checks from prereg/model_protocol_v1.md. They never read an outcome label.
Usage: python kaggle/checks.py --data <dir with v1.parquet>"""
import argparse, json, pathlib, warnings
import numpy as np, pandas as pd, lightgbm as lgb
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold


def cv_auc(x, z, seed=0):
    """5-fold cross-validated ROC-AUC of a small LightGBM telling z = 1 rows from z = 0 rows."""
    p = np.zeros(len(z))
    for tr, va in StratifiedKFold(5, shuffle=True, random_state=seed).split(x, z):
        m = lgb.LGBMClassifier(n_estimators=150, num_leaves=15, min_data_in_leaf=20, learning_rate=0.05, verbose=-1, random_state=seed)
        p[va] = m.fit(x.iloc[tr], z[tr]).predict_proba(x.iloc[va])[:, 1]
    return float(roc_auc_score(z, p))


def num(df, cols):
    x = df[cols].copy()
    for c in cols:
        x[c] = x[c].astype("category") if x[c].dtype == object or str(x[c].dtype) in ("str", "string") else pd.to_numeric(x[c].astype(float) if x[c].dtype == bool else x[c], errors="coerce")
    return x


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--data", required=True); a = ap.parse_args()
    warnings.filterwarnings("ignore")
    d = pathlib.Path(a.data)
    df = pd.read_parquet(d / "v1.parquet"); man = json.loads((d / "manifest.json").read_text())
    live = df[df["live_at_T"].astype(bool)].reset_index(drop=True)
    feats = [f for f in man["features"] if f != "weekday"]
    wh = [f for f in feats if f.startswith("wh_")]
    out = {"dataset_sha256": man["sha256"], "live_rows": int(len(live))}
    # warm-up: can wallet-history columns alone tell rows with a short history from the rest?
    for name, lo, hi in (("under_24h_vs_rest", 0, 24), ("24_to_48h_vs_rest", 24, 48)):
        sub = live if lo == 0 else live[live["hist_hours"] >= 24].reset_index(drop=True)
        z = ((sub["hist_hours"] >= lo) & (sub["hist_hours"] < hi)).to_numpy().astype(int)
        out["warmup_" + name] = {"n": int(len(z)), "n_short": int(z.sum()), "auc": cv_auc(num(sub, wh), z) if 20 < z.sum() < len(z) - 20 else None}
    # live versus backfill, inside the hours where both kinds of row exist
    # (all sample rows, not only LIVE@T: capture timing cannot depend on that, and LIVE@T alone leaves too few rows)
    lo, hi = df.loc[~df["is_backfill"], "t0"].min(), df.loc[df["is_backfill"], "t0"].max()
    both = df[(df["t0"] >= lo) & (df["t0"] <= hi)].reset_index(drop=True)
    z = both["is_backfill"].to_numpy().astype(int)
    res = {"n": int(len(z)), "n_backfill": int(z.sum()), "window_hours": round((hi - lo) / 3600, 2)}
    if 20 < z.sum() < len(z) - 20:
        base = cv_auc(num(both, feats), z)
        res["auc"] = base
        drops = {f: base - cv_auc(num(both, [c for c in feats if c != f]), z) for f in feats}
        res["largest_auc_drops_when_removed"] = dict(sorted(drops.items(), key=lambda kv: -kv[1])[:5])
    out["live_vs_backfill"] = res
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
