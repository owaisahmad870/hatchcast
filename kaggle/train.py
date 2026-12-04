"""Walk-forward training and evaluation. Self-contained: runs locally and as a Kaggle script (CPU, no internet).

Input : v1.parquet + manifest.json from lt/dataset.py (public features and labels only).
Output: metrics.json and oof_<target>.parquet (out-of-fold predictions).
Usage : python kaggle/train.py --data <dir with v1.parquet> --out <dir> [--targets y5,y6] [--shuffle-test] [--drop-prefix wh_]
        On Kaggle it takes no arguments: the dataset is found under /kaggle/input and outputs go to /kaggle/working.

Design (fixed before any result was seen; see the model pre-registration):
- Folds: expanding window by t0. Cuts at 40/60/80% of the labelled time span; validation = the next slice, starting
  one embargo after the cut. Embargo = the target's label lag, so every training label existed when validation began.
- Model: LightGBM, log loss, no class weights, 5 seeds averaged. Calibration (Platt) is fitted on the last 20% of the
  training window, which the trees never see.
- Baselines: B0 per-launchpad base rate known at T (column b0_*), B1 and B1r logistic regressions.
- CIs: block bootstrap over 6-hour blocks of t0.
"""
import argparse, json, pathlib, warnings
import numpy as np, pandas as pd
import lightgbm as lgb
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score

H = 3600
LAG = {"y1": 24.5 * H, "y5": 2.5 * H, "y6": 6.5 * H}
B1 = ["uniq_buyers", "imbalance", "net_usd"]
B1R = B1 + ["secs_since_last_trade", "trades_per_min_5_15"]
SEEDS = [11, 23, 37, 53, 71]
PARAMS = dict(objective="binary", learning_rate=0.05, num_leaves=15, min_data_in_leaf=40, feature_fraction=0.8,
              bagging_fraction=0.8, bagging_freq=1, lambda_l2=1.0, n_estimators=250, verbose=-1, n_jobs=4)
EPS = 1e-6


def clip(p):
    return np.clip(np.asarray(p, float), EPS, 1 - EPS)


def logloss(y, p):
    p = clip(p)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def signed_log(x):
    return np.sign(x) * np.log1p(np.abs(x))


class Logit:
    """Logistic baseline on a few inputs: signed-log transform, median imputation, standardisation."""

    def __init__(self, cols):
        self.cols = cols

    def _x(self, df):
        return signed_log(df[self.cols].astype(float).to_numpy())

    def fit(self, df, y):
        x = self._x(df)
        self.med = np.nanmedian(x, axis=0)
        x = np.where(np.isnan(x), self.med, x)
        self.mu, self.sd = x.mean(0), x.std(0) + 1e-9
        self.m = LogisticRegression(C=1.0, max_iter=1000).fit((x - self.mu) / self.sd, y)
        return self

    def predict(self, df):
        x = self._x(df)
        x = np.where(np.isnan(x), self.med, x)
        return self.m.predict_proba((x - self.mu) / self.sd)[:, 1]


def prep(df, feats):
    x = df[feats].copy()
    for c in x.columns:
        if x[c].dtype == object or str(x[c].dtype) in ("string", "str", "category"):
            x[c] = x[c].astype("category")
        elif x[c].dtype == bool:
            x[c] = x[c].astype(float)
        else:
            x[c] = pd.to_numeric(x[c], errors="coerce")
    return x


def fit_gbm(xtr, ytr, cats):
    """Trees on the first 80% of the window (by time order), Platt calibration on the last 20%."""
    k = int(len(xtr) * 0.8)
    models = [lgb.LGBMClassifier(**PARAMS, random_state=s).fit(xtr.iloc[:k], ytr[:k], categorical_feature=cats) for s in SEEDS]
    raw = lambda x: np.mean([m.predict_proba(x)[:, 1] for m in models], axis=0)
    z = np.log(clip(raw(xtr.iloc[k:])) / (1 - clip(raw(xtr.iloc[k:])))).reshape(-1, 1)
    cal = LogisticRegression(C=1e6, max_iter=1000).fit(z, ytr[k:]) if 0 < ytr[k:].sum() < len(ytr[k:]) else None

    def predict(x):
        p = raw(x)
        if cal is None:
            return p
        return cal.predict_proba(np.log(clip(p) / (1 - clip(p))).reshape(-1, 1))[:, 1]
    return predict, raw, models


def folds(t0, lag):
    lo, hi = t0.min(), t0.max()
    cuts = [lo + (hi - lo) * q for q in (0.4, 0.6, 0.8, 1.0)]
    for a, b in zip(cuts, cuts[1:]):
        yield np.where(t0 <= a)[0], np.where((t0 > a + lag) & (t0 <= b))[0]


def calib_slope(y, p):
    z = np.log(clip(p) / (1 - clip(p))).reshape(-1, 1)
    if y.sum() in (0, len(y)):
        return None, None
    m = LogisticRegression(C=1e6, max_iter=1000).fit(z, y)
    return float(m.coef_[0, 0]), float(m.intercept_[0])


def metrics(o, n_boot=1000, seed=0):
    """o: frame with y, t0, p (model), b0, b1, b1r. Returns point values and block-bootstrap 95% CIs."""
    y = o["y"].to_numpy(float)
    out = {"n": int(len(o)), "positives": int(y.sum()), "base_rate": float(y.mean())}
    if y.sum() < 5 or y.sum() == len(y):
        return {**out, "note": "too few positives to evaluate"}
    br = lambda p: float(np.mean((np.asarray(p) - y) ** 2))
    out.update({"brier": br(o["p"]), "logloss": float(logloss(y, o["p"]).mean()), "roc_auc": float(roc_auc_score(y, o["p"])),
                "pr_auc": float(average_precision_score(y, o["p"]))})
    out["calibration_slope"], out["calibration_intercept"] = calib_slope(y, o["p"].to_numpy())
    top = o["p"].to_numpy() >= np.quantile(o["p"], 0.9)
    out["top_decile_lift"] = float(y[top].mean() / y.mean())
    for b in ("b0", "b1", "b1r"):
        out[f"brier_skill_vs_{b}"] = 1 - br(o["p"]) / br(o[b])
        out[f"logloss_gain_vs_{b}"] = float((logloss(y, o[b]) - logloss(y, o["p"])).mean())
        out[f"roc_auc_{b}"] = float(roc_auc_score(y, o[b]))
    # block bootstrap over 6-hour blocks of t0
    blocks = (o["t0"].to_numpy() // (6 * H)).astype(int)
    ids = np.unique(blocks)
    idx = {b: np.where(blocks == b)[0] for b in ids}
    rng = np.random.default_rng(seed)
    sq = {k: (o[k].to_numpy() - y) ** 2 for k in ("p", "b0", "b1", "b1r")}
    ll = {k: logloss(y, o[k].to_numpy()) for k in ("p", "b0", "b1", "b1r")}
    draws = {f"brier_skill_vs_{b}": [] for b in ("b0", "b1", "b1r")} | {f"logloss_gain_vs_{b}": [] for b in ("b0", "b1", "b1r")}
    for _ in range(n_boot):
        s = np.concatenate([idx[b] for b in rng.choice(ids, len(ids))])
        for b in ("b0", "b1", "b1r"):
            draws[f"brier_skill_vs_{b}"].append(1 - sq["p"][s].mean() / max(sq[b][s].mean(), 1e-12))
            draws[f"logloss_gain_vs_{b}"].append((ll[b][s] - ll["p"][s]).mean())
    out["ci95"] = {k: [float(np.quantile(v, 0.025)), float(np.quantile(v, 0.975))] for k, v in draws.items()}
    out["n_blocks"] = int(len(ids))
    return out


def passes(m):
    """The frozen pass bar (labels_v1.md section 9 + labels_v1_1.md item 6)."""
    if "ci95" not in m:
        return False
    c, s = m["ci95"], m["calibration_slope"]
    return bool(c["brier_skill_vs_b0"][0] > 0 and c["logloss_gain_vs_b1"][0] > 0 and c["logloss_gain_vs_b1r"][0] > 0
                and s is not None and 0.8 <= s <= 1.2)


def evaluate(df, target, feats, shuffle=False, seed=0):
    # forecasts exist only for tokens still trading at minute 15 (LIVE@T): prereg/labels_v1_2.md
    d = df[df[target].notna() & ~df["vault"].astype(bool) & df["live_at_T"].astype(bool)].sort_values("t0").reset_index(drop=True)
    if target == "y1":
        d = d[d["y1_in_population"] == True].reset_index(drop=True)   # noqa: E712
    y = d[target].to_numpy(float)
    if shuffle:                                    # leakage test: labels permuted within the training rows only
        y = y.copy()
    x, t0 = prep(d, feats), d["t0"].to_numpy(float)
    cats = [c for c in x.columns if str(x[c].dtype) == "category"]
    rows = []
    for k, (tr, va) in enumerate(folds(t0, LAG[target])):
        ytr = y[tr]
        if shuffle:
            ytr = np.random.default_rng(seed + k).permutation(ytr)
        if len(va) == 0 or ytr.sum() < 10:
            continue
        predict, _, _ = fit_gbm(x.iloc[tr], ytr, cats)
        base = float(ytr.mean())
        b0 = d[f"b0_{target}"].to_numpy(float)[va]
        rows.append(pd.DataFrame({"mint": d["mint"].to_numpy()[va], "t0": t0[va], "fold": k, "y": y[va],
                                  "active_at_T": d["active_at_T"].to_numpy()[va].astype(bool),
                                  "p": predict(x.iloc[va]), "b0": np.where(np.isnan(b0), base, b0),
                                  "b1": Logit(B1).fit(d.iloc[tr], ytr).predict(d.iloc[va]),
                                  "b1r": Logit(B1R).fit(d.iloc[tr], ytr).predict(d.iloc[va])}))
    if not rows:
        return None, {"note": "not enough labelled rows for walk-forward folds", "labelled": int(len(d)), "positives": int(y.sum())}
    o = pd.concat(rows, ignore_index=True)
    res = {"labelled": int(len(d)), "positives_labelled": int(y.sum()), "folds": int(o["fold"].nunique()),
           "LIVE@T": metrics(o), "LIVE@T and ACTIVE@T": metrics(o[o["active_at_T"]])}
    res["passes_bar"] = passes(res["LIVE@T"])
    return o, res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=None, help="folder with v1.parquet (default: found under /kaggle/input)")
    ap.add_argument("--out", default="/kaggle/working" if pathlib.Path("/kaggle/working").exists() else "out")
    ap.add_argument("--targets", default="y5,y6"); ap.add_argument("--shuffle-test", action="store_true")
    ap.add_argument("--drop-prefix", default="", help="ablation: comma-separated feature prefixes to leave out, e.g. wh_")
    a = ap.parse_args()
    warnings.filterwarnings("ignore")
    found = sorted(pathlib.Path("/kaggle/input").rglob("v1.parquet")) if pathlib.Path("/kaggle/input").exists() else []
    data, out = pathlib.Path(a.data) if a.data else found[0].parent, pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    df = pd.read_parquet(data / "v1.parquet")
    man = json.loads((data / "manifest.json").read_text())
    drop = tuple(p for p in a.drop_prefix.split(",") if p)
    # weekday is excluded by rule (prereg/model_protocol_v1.md): under seven days of data it is a day label
    feats = [f for f in man["features"] if f != "weekday" and not (drop and f.startswith(drop))]
    report = {"dataset_sha256": man["sha256"], "rows": int(len(df)), "n_features": len(feats), "dropped_prefixes": list(drop),
              "params": PARAMS, "seeds": SEEDS, "targets": {},
              "versions": {"lightgbm": lgb.__version__, "numpy": np.__version__, "pandas": pd.__version__,
                           "sklearn": __import__("sklearn").__version__, "python": __import__("platform").python_version()}}
    print("dataset", man["sha256"][:16], "rows", len(df), "features", len(feats), "| versions", report["versions"])
    for t in a.targets.split(","):
        o, res = evaluate(df, t, feats, shuffle=a.shuffle_test)
        report["targets"][t] = res
        if o is not None:
            o.to_parquet(out / f"oof_{t}.parquet", index=False)
        m = res.get("LIVE@T", {})
        print(t, "| labelled", res.get("labelled"), "| positives", res.get("positives_labelled"), "|", res.get("note", ""))
        if "ci95" in m:
            c = m["ci95"]
            print(f"   LIVE@T n={m['n']} pos={m['positives']} | AUC {m['roc_auc']:.3f} (B1r {m['roc_auc_b1r']:.3f}) | PR-AUC {m['pr_auc']:.3f}"
                  f" | Brier skill vs B0 {m['brier_skill_vs_b0']:.3f} [{c['brier_skill_vs_b0'][0]:.3f}, {c['brier_skill_vs_b0'][1]:.3f}]"
                  f" | log-loss gain vs B1 {m['logloss_gain_vs_b1']:.4f} [{c['logloss_gain_vs_b1'][0]:.4f}, {c['logloss_gain_vs_b1'][1]:.4f}]"
                  f" vs B1r {m['logloss_gain_vs_b1r']:.4f} [{c['logloss_gain_vs_b1r'][0]:.4f}, {c['logloss_gain_vs_b1r'][1]:.4f}]"
                  f" | slope {m['calibration_slope']:.2f} | top-decile lift {m['top_decile_lift']:.1f} | blocks {m['n_blocks']} | PASS {res['passes_bar']}")
    (out / ("metrics_shuffled.json" if a.shuffle_test else "metrics.json")).write_text(json.dumps(report, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
