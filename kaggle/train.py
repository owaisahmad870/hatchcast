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
# price-path outcomes (prereg/labels_v1_3.md): label lag 6 h 45 min; judged against B1p as well; no candidates;
# not forecast at all with fewer than MIN_CLASS positives or negatives in the training rows
RT = ("r1", "r1b", "r2", "r3")
LAG.update({t: 6.75 * H for t in RT})
MIN_CLASS = 150
B1 = ["uniq_buyers", "imbalance", "net_usd"]
B1R = B1 + ["secs_since_last_trade", "trades_per_min_5_15"]
B1P = B1R + ["ret_t0_T", "max_drawdown", "ret_last5"]      # B1r plus the three price inputs known at T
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


GRID = [(7, 40, 250, 1), (15, 20, 250, 1), (15, 80, 250, 1), (31, 40, 250, 1), (15, 40, 120, 1), (15, 40, 500, 1),
        (15, 40, 250, 10), (7, 80, 120, 10)]       # candidate 4: (num_leaves, min_data_in_leaf, n_estimators, lambda_l2)


def logit(p):
    p = clip(p)
    return np.log(p / (1 - p))


def fit_gbm(xtr, ytr, cats, params=None, calib="platt", ycal=None):
    """Trees on the first 80% of the window (by time order); calibration on the last 20%, which the trees never see.
    ycal: label to calibrate against when it differs from the tree label (chained Y6: trees learn Y5, map to Y6)."""
    k = int(len(xtr) * 0.8)
    pr = {**PARAMS, **(params or {})}
    models = [lgb.LGBMClassifier(**pr, random_state=s).fit(xtr.iloc[:k], ytr[:k], categorical_feature=cats) for s in SEEDS]
    raw = lambda x: np.mean([m.predict_proba(x)[:, 1] for m in models], axis=0)
    yc = (ytr if ycal is None else ycal)[k:]
    ok = 0 < yc.sum() < len(yc)
    if calib == "isotonic" and ok:
        from sklearn.isotonic import IsotonicRegression
        iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(raw(xtr.iloc[k:]), yc)
        return (lambda x: clip(iso.predict(raw(x)))), raw, models
    cal = LogisticRegression(C=1e6, max_iter=1000).fit(logit(raw(xtr.iloc[k:])).reshape(-1, 1), yc) if ok else None
    return (lambda x: raw(x) if cal is None else cal.predict_proba(logit(raw(x)).reshape(-1, 1))[:, 1]), raw, models


def compare(a, b, n_boot=1000, seed=0):
    """Paired log-loss gain of out-of-fold frame b over frame a (same rows), with a 6-hour block-bootstrap 95% CI."""
    m = a.merge(b[["mint", "p"]], on="mint", suffixes=("_a", "_b"))
    y = m["y"].to_numpy(float)
    d = logloss(y, m["p_a"]) - logloss(y, m["p_b"])
    blocks = (m["t0"].to_numpy() // (6 * H)).astype(int)
    ids = np.unique(blocks)
    idx = {k: np.where(blocks == k)[0] for k in ids}
    rng = np.random.default_rng(seed)
    draws = [d[np.concatenate([idx[k] for k in rng.choice(ids, len(ids))])].mean() for _ in range(n_boot)]
    lo, hi = float(np.quantile(draws, 0.025)), float(np.quantile(draws, 0.975))
    return {"logloss_gain": float(d.mean()), "ci95": [lo, hi], "n": int(len(m)), "n_blocks": int(len(ids)), "adopt": bool(lo > 0)}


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
    bl = ("b0", "b1", "b1r") + (("b1p",) if "b1p" in o else ())
    for b in bl:
        out[f"brier_skill_vs_{b}"] = 1 - br(o["p"]) / br(o[b])
        out[f"logloss_gain_vs_{b}"] = float((logloss(y, o[b]) - logloss(y, o["p"])).mean())
        out[f"roc_auc_{b}"] = float(roc_auc_score(y, o[b]))
    # block bootstrap over 6-hour blocks of t0
    blocks = (o["t0"].to_numpy() // (6 * H)).astype(int)
    ids = np.unique(blocks)
    idx = {b: np.where(blocks == b)[0] for b in ids}
    rng = np.random.default_rng(seed)
    sq = {k: (o[k].to_numpy() - y) ** 2 for k in ("p", *bl)}
    ll = {k: logloss(y, o[k].to_numpy()) for k in ("p", *bl)}
    draws = {f"brier_skill_vs_{b}": [] for b in bl} | {f"logloss_gain_vs_{b}": [] for b in bl}
    for _ in range(n_boot):
        s = np.concatenate([idx[b] for b in rng.choice(ids, len(ids))])
        for b in bl:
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
                and ("logloss_gain_vs_b1p" not in c or c["logloss_gain_vs_b1p"][0] > 0)
                and s is not None and 0.8 <= s <= 1.2)


def train_rows(df, t):
    """The rows a target trains on: labelled, non-vault, LIVE@T, at least 24 h of wallet history."""
    d = df[df[t].notna() & ~df["vault"].astype(bool) & df["live_at_T"].astype(bool)]
    return d[d["hist_hours"] >= 24] if "hist_hours" in d else d


def class_gate(df, t):
    """Price-path targets need MIN_CLASS positives and MIN_CLASS negatives in their training rows (labels_v1_3.md)."""
    y = train_rows(df, t)[t].astype(float)
    return {"positives": int(y.sum()), "negatives": int(len(y) - y.sum()), "ok": bool(y.sum() >= MIN_CLASS and len(y) - y.sum() >= MIN_CLASS)}


def evaluate(df, target, feats, shuffle=False, seed=0, params=None, calib="platt", blend=False, chain=False):
    """Walk-forward out-of-fold forecasts. Variants (prereg/model_protocol_v1.md candidates): params (4), calib (5),
    blend with B1r in log-odds (3), chain: trees learn Y5 and are mapped to the target on the calibration slice (1)."""
    # forecasts exist only for tokens still trading at minute 15 (LIVE@T): prereg/labels_v1_2.md
    d = df[df[target].notna() & ~df["vault"].astype(bool) & df["live_at_T"].astype(bool)].sort_values("t0").reset_index(drop=True)
    if "hist_hours" in d:                          # warm-up rule (prereg/model_protocol_v1.md): the wallet-history columns
        d = d[d["hist_hours"] >= 24].reset_index(drop=True)   # give away rows with under 24 h of history (AUC 0.99)
    if target == "y1":
        d = d[d["y1_in_population"] == True].reset_index(drop=True)   # noqa: E712
    if chain:
        d = d[d["y5"].notna()].reset_index(drop=True)
    if d.empty:
        return None, {"note": "no labelled rows", "labelled": 0, "positives": 0}
    y = d[target].to_numpy(float)
    ytree = d["y5"].to_numpy(float) if chain else y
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
        predict, _, _ = fit_gbm(x.iloc[tr], ytree[tr] if chain else ytr, cats, params, calib, ytr if chain else None)
        base = float(ytr.mean())
        p, b1r = predict(x.iloc[va]), Logit(B1R).fit(d.iloc[tr], ytr).predict(d.iloc[va])
        if blend:
            p = 1 / (1 + np.exp(-(logit(p) + logit(b1r)) / 2))
        b0 = d[f"b0_{target}"].to_numpy(float)[va]
        rows.append(pd.DataFrame({"mint": d["mint"].to_numpy()[va], "t0": t0[va], "fold": k, "y": y[va],
                                  "active_at_T": d["active_at_T"].to_numpy()[va].astype(bool),
                                  "p": p, "b0": np.where(np.isnan(b0), base, b0),
                                  "b1": Logit(B1).fit(d.iloc[tr], ytr).predict(d.iloc[va]),
                                  "b1r": b1r,
                                  **({"b1p": Logit(B1P).fit(d.iloc[tr], ytr).predict(d.iloc[va])} if target in RT else {})}))
    if not rows:
        return None, {"note": "not enough labelled rows for walk-forward folds", "labelled": int(len(d)), "positives": int(y.sum())}
    o = pd.concat(rows, ignore_index=True)
    res = {"labelled": int(len(d)), "positives_labelled": int(y.sum()), "folds": int(o["fold"].nunique()),
           "LIVE@T": metrics(o), "LIVE@T and ACTIVE@T": metrics(o[o["active_at_T"]])}
    res["passes_bar"] = passes(res["LIVE@T"])
    return o, res


def fit_final(df, feats, config=None, targets=("y5", "y6")):
    """The model that gets frozen: one per target, fitted on every non-vault LIVE@T row with a label and at least
    24 h of history (trees on the first 80% by time, Platt calibration on the last 20%), plus the logistic baselines.
    Returns a JSON-serialisable artifact that lt/predict.py can score without scikit-learn."""
    art = {"features": feats, "seeds": SEEDS, "params": PARAMS, "targets": {}}
    for t in targets:
        d = train_rows(df, t).sort_values("t0").reset_index(drop=True)
        y, x = d[t].to_numpy(float), prep(d, feats)
        cats = [c for c in x.columns if str(x[c].dtype) == "category"]
        k = int(len(x) * 0.8)
        pr = {**PARAMS, **((config or {}).get(t, {}).get("params") or {})}
        models = [lgb.LGBMClassifier(**pr, random_state=s).fit(x.iloc[:k], y[:k], categorical_feature=cats) for s in SEEDS]
        raw = np.mean([m.predict_proba(x.iloc[k:])[:, 1] for m in models], axis=0)
        cal = LogisticRegression(C=1e6, max_iter=1000).fit(logit(raw).reshape(-1, 1), y[k:])
        base = {}
        for name, cols in (("b1", B1), ("b1r", B1R)) + ((("b1p", B1P),) if t in RT else ()):
            m = Logit(cols).fit(d, y)
            base[name] = {"cols": cols, "med": m.med.tolist(), "mu": m.mu.tolist(), "sd": m.sd.tolist(),
                          "coef": m.m.coef_[0].tolist(), "intercept": float(m.m.intercept_[0])}
        art["targets"][t] = {"boosters": [m.booster_.model_to_string() for m in models],
                             "platt": [float(cal.coef_[0, 0]), float(cal.intercept_[0])], "baselines": base,
                             "categories": {c: [str(v) for v in x[c].cat.categories] for c in cats},
                             "rows": int(len(d)), "positives": int(y.sum()), "params": pr,
                             "t0_min": float(d["t0"].min()), "t0_max": float(d["t0"].max())}
    return art


def decide(df, feats, extra=None):
    """Champion against each candidate of the closed list, in order; a candidate is adopted only if its paired
    log-loss gain has a 95% CI above 0. `extra`: feature-version-2 column names present in df (candidate 2)."""
    out = {}
    for t in ("y5", "y6"):
        champ, cfg, log = None, {}, []
        o, res = evaluate(df, t, feats)
        if o is None:
            out[t] = {"note": res.get("note")}
            continue
        champ = o

        def trial(name, **kw):
            nonlocal champ, cfg
            f = kw.pop("feats", cfg.get("feats", feats))
            run = {k: v for k, v in {**cfg, **kw}.items() if k != "feats"}
            oc, _ = evaluate(df, t, f, **run)
            if oc is None:
                log.append({"candidate": name, "note": "not evaluable"}); return
            c = compare(champ, oc)
            log.append({"candidate": name, **c})
            if c["adopt"]:
                champ, cfg = oc, {**cfg, **kw, "feats": f}
        if t == "y6":
            trial("1 chained Y6", chain=True)
        if extra:
            trial("2 end-of-window features", feats=cfg.get("feats", feats) + extra)
        trial("3 blend with B1r", blend=True)
        names, run, grid = ("num_leaves", "min_data_in_leaf", "n_estimators", "lambda_l2"), {k: v for k, v in cfg.items() if k != "feats"}, []
        for g in GRID:
            og, _ = evaluate(df, t, cfg.get("feats", feats), **{**run, "params": dict(zip(names, g))})
            if og is not None:
                grid.append((float(logloss(og["y"].to_numpy(float), og["p"]).mean()), g))
        if grid:
            best = min(grid)[1]
            trial(f"4 tuning {best}", params=dict(zip(names, best)))
        trial("5 isotonic calibration", calib="isotonic")
        final = metrics(champ)
        floor = final.get("logloss_gain_vs_b1r", -1) <= 0
        out[t] = {"candidates": log, "config": {k: (v if k != "feats" else len(v)) for k, v in cfg.items()},
                  "final": final, "passes_bar": passes(final), "frozen_as_b1r_by_floor": bool(floor)}
    # price-path outcomes: the starting champion only, no candidate is tried; shipped only if gate and bar both pass
    for t in RT:
        if t not in df:
            continue
        gate = class_gate(df, t)
        if not gate["ok"]:
            out[t] = {"gate": gate, "passes_bar": False, "note": f"fewer than {MIN_CLASS} positives or negatives: not forecast"}
            continue
        o, res = evaluate(df, t, feats)
        final = metrics(o) if o is not None else {"note": res.get("note")}
        out[t] = {"gate": gate, "final": final, "passes_bar": passes(final), "ship": passes(final)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=None, help="folder with v1.parquet (default: found under /kaggle/input)")
    ap.add_argument("--out", default="/kaggle/working" if pathlib.Path("/kaggle/working").exists() else "out")
    ap.add_argument("--targets", default="y5,y6"); ap.add_argument("--shuffle-test", action="store_true")
    ap.add_argument("--decide", action="store_true", help="run the closed candidate list (decision dataset only)")
    ap.add_argument("--fit-final", action="store_true", help="fit the model artifact (model.json) on all non-vault rows")
    ap.add_argument("--extra", default=None, help="parquet of feature-version-2 columns keyed by mint (candidate 2)")
    ap.add_argument("--drop-prefix", default="", help="ablation: comma-separated feature prefixes to leave out, e.g. wh_")
    a = ap.parse_args()
    warnings.filterwarnings("ignore")
    found = sorted(pathlib.Path("/kaggle/input").rglob("v1.parquet")) if pathlib.Path("/kaggle/input").exists() else []
    data, out = pathlib.Path(a.data) if a.data else found[0].parent, pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    df = pd.read_parquet(data / "v1.parquet")
    man = json.loads((data / "manifest.json").read_text())
    drop = tuple(p for p in a.drop_prefix.split(",") if p)
    # weekday is excluded by rule (prereg/model_protocol_v1.md): under seven days of data it is a day label; dow_utc and
    # is_weekend enter only as the one extra candidate of prereg/model_v3_protocol_addendum.md
    feats = [f for f in man["features"] if f not in ("weekday", "dow_utc", "is_weekend") and not (drop and f.startswith(drop))]
    report = {"dataset_sha256": man["sha256"], "rows": int(len(df)), "n_features": len(feats), "dropped_prefixes": list(drop),
              "params": PARAMS, "seeds": SEEDS, "targets": {},
              "versions": {"lightgbm": lgb.__version__, "numpy": np.__version__, "pandas": pd.__version__,
                           "sklearn": __import__("sklearn").__version__, "python": __import__("platform").python_version()}}
    print("dataset", man["sha256"][:16], "rows", len(df), "features", len(feats), "| versions", report["versions"])
    if a.fit_final:
        dj = out / "decisions.json"
        if dj.exists():
            for t, r in json.loads(dj.read_text())["decisions"].items():
                c = r.get("config") or {}
                extra = set(c) - {"params", "feats"} | ({"feats"} if c.get("feats", len(feats)) != len(feats) else set())
                if extra:                              # decide() records feats (as a count) once any candidate is adopted
                    raise SystemExit(f"{t}: adopted {sorted(extra)}, which fit_final cannot build yet; implement it before freezing")
        dec = json.loads(dj.read_text())["decisions"] if dj.exists() else {}
        ship = [t for t, r in dec.items() if t in RT and r.get("ship")]
        cfg = {t: r.get("config") or {} for t, r in dec.items()}       # adopted tuning (candidate 4) is refitted as decided
        art = {**fit_final(df, feats, config=cfg, targets=("y5", "y6", *ship)), "dataset_sha256": man["sha256"], "versions": report["versions"],
               "label_usd": man.get("label_usd", 500.0)}
        for t, r in dec.items():
            if r.get("frozen_as_b1r_by_floor") and t in art["targets"]:
                art["targets"][t]["serve"] = "b1r"                     # the floor rule: lt/predict.py publishes B1r
        # forecast and scored live, but labelled "not yet validated" (model_protocol_v1.md, "The frozen model")
        art["not_validated"] = sorted(t for t in art["targets"] if not dec.get(t, {}).get("passes_bar", False))
        (out / "model.json").write_text(json.dumps(art, sort_keys=True))
        for t, v in art["targets"].items():
            print(t, "fitted on", v["rows"], "rows,", v["positives"], "positives")
        return
    if a.decide:
        extra = None
        if a.extra:
            e = pd.read_parquet(a.extra)
            df = df.merge(e, on="mint", how="left")
            extra = [c for c in e.columns if c != "mint"]
        report["decisions"] = decide(df, feats, extra)
        for t, r in report["decisions"].items():
            for c in r.get("candidates", []):
                print(t, c)
            print(t, "-> config", r.get("config"), "| passes bar", r.get("passes_bar"), "| floor to B1r", r.get("frozen_as_b1r_by_floor"))
        (out / "decisions.json").write_text(json.dumps(report, indent=1, sort_keys=True))
        return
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
