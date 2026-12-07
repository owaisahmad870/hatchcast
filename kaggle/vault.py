"""Score the frozen model v1 on the vault (prereg/model_v1.md, "The vault"). Nothing is fitted: forecasts and the
B1/B1r/B1p baselines come from the frozen model file, exactly as lt/predict.py makes them live; B0 is the dataset's
per-launchpad rate. Metrics and the pass bar are kaggle/train.py's.

Usage: python kaggle/vault.py --data <dir with v1.parquet + manifest.json> [--model models/v1/model.json] --out <json>
       [--dry-run]   a non-vault window (in-sample for v1: a plumbing check only, never evidence)
"""
import argparse, hashlib, importlib.util, json, pathlib, sys, warnings
import numpy as np, pandas as pd

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from lt.predict import load_model, score  # noqa: E402
spec = importlib.util.spec_from_file_location("train", ROOT / "kaggle" / "train.py")
train = importlib.util.module_from_spec(spec); spec.loader.exec_module(train)

ts = lambda s: int(pd.Timestamp(s).timestamp())
VAULT = (ts("2026-12-06T06:00:00Z"), ts("2026-12-07T05:30:00Z"))   # prereg/model_protocol_v1.md
DRY = (ts("2026-12-05T06:00:00Z"), ts("2026-12-06T05:30:00Z"))     # the 23.5 h just before: training rows for v1
TARGETS = ("y5", "y6", "r1", "r1b")
PUBLIC_DROP = "wh_"                                                # private-derived aggregates, unused by v1


def frame(df, model, t, lo, hi):
    """Out-of-sample frame for target t: labelled LIVE@T rows with t0 in [lo, hi] and >= 24 h of history."""
    d = df[df[t].notna() & df["live_at_T"].astype(bool) & (df["t0"] >= lo) & (df["t0"] <= hi) & (df["hist_hours"] >= 24)]
    d = d.sort_values("t0").reset_index(drop=True)
    s = score(d.to_dict("records"), {**model, "targets": {t: model["targets"][t]}})[t]
    rate = model["targets"][t]["positives"] / model["targets"][t]["rows"]      # B0 fallback: v1's training rate
    b0 = d[f"b0_{t}"].to_numpy(float)
    return pd.DataFrame({"mint": d["mint"], "t0": d["t0"].to_numpy(float), "y": d[t].to_numpy(float),
                         "active_at_T": d["active_at_T"].astype(bool), "p": s["p"],
                         "b0": np.where(np.isnan(b0), rate, b0), **{b: s[b] for b in ("b1", "b1r", "b1p") if b in s}})


def run(data, model_path, dry_run=False):
    data = pathlib.Path(data)
    man = json.loads((data / "manifest.json").read_text())
    df = pd.read_parquet(data / "v1.parquet")
    lo, hi = DRY if dry_run else VAULT
    if not dry_run and not man.get("vault_open"):
        raise SystemExit("vault rows have no labels in this dataset: build it with --open-vault")
    if dry_run and hi >= VAULT[0]:
        raise SystemExit("dry run must stay before the vault")
    mp = pathlib.Path(model_path).resolve()
    if mp.parent.parent != ROOT / "models":
        raise SystemExit("model must be models/<name>/model.json")
    model = load_model(mp.parent.name)
    if float(man.get("label_usd", 500.0)) != float(model.get("label_usd", 500.0)):   # prereg/labels_v1_4.md: v1 $500, v2 $1,000
        raise SystemExit(f"dataset labels at ${man.get('label_usd', 500.0):,.0f} but the model is graded at ${model.get('label_usd', 500.0):,.0f}")
    out = {"window_utc": [pd.Timestamp(lo, unit="s").isoformat() + "Z", pd.Timestamp(hi, unit="s").isoformat() + "Z"],
           "dry_run": dry_run, "dataset_sha256": man["sha256"], "model_sha256": model["sha256"],
           "label_usd": float(model.get("label_usd", 500.0)), "not_validated": model.get("not_validated", []), "targets": {}}
    for t in TARGETS:
        if t not in model["targets"]:
            continue
        o = frame(df, model, t, lo, hi)
        m = train.metrics(o) if len(o) else {"n": 0, "note": "no labelled rows"}
        out["targets"][t] = {"LIVE@T": m, "LIVE@T and ACTIVE@T": train.metrics(o[o["active_at_T"]]) if len(o) else {},
                             "passes_bar": train.passes(m)}
        if not dry_run:
            # every LIVE@T vault row should have its label; missing ones are counted, never imputed
            live = df[df["live_at_T"].astype(bool) & (df["t0"] >= lo) & (df["t0"] <= hi)]
            out["targets"][t]["live_rows_missing_label"] = int(live[t].isna().sum())
    return out


def public_table(data, out):
    """The vault dataset as published for reproduce-vault: the build minus the private-derived wh_ columns."""
    data, out = pathlib.Path(data), pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    man = json.loads((data / "manifest.json").read_text())
    df = pd.read_parquet(data / "v1.parquet")
    df = df[[c for c in df.columns if not c.startswith(PUBLIC_DROP)]]
    df.to_parquet(out / "v1.parquet", index=False, compression="zstd")
    man = {**man, "source_sha256": man["sha256"], "sha256": hashlib.sha256((out / "v1.parquet").read_bytes()).hexdigest(),
           "features": [f for f in man["features"] if not f.startswith(PUBLIC_DROP)], "private_derived_aggregates": [],
           "note": "public copy: private-derived wh_ columns removed (model v1 does not use them)"}
    (out / "manifest.json").write_text(json.dumps(man, indent=1, sort_keys=True), newline="\n")
    return man


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--model", default="models/v1/model.json")
    ap.add_argument("--out", required=True); ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    warnings.filterwarnings("ignore")
    res = run(a.data, ROOT / a.model, a.dry_run)
    pathlib.Path(a.out).write_text(json.dumps(res, indent=1, sort_keys=True), newline="\n")
    for t, r in res["targets"].items():
        m = r["LIVE@T"]
        if "ci95" in m:
            c = m["ci95"]
            print(f"{t}: n={m['n']} pos={m['positives']} blocks={m['n_blocks']} AUC {m['roc_auc']:.3f} (B1r {m['roc_auc_b1r']:.3f})"
                  f" | BSS vs B0 {m['brier_skill_vs_b0']:.3f} [{c['brier_skill_vs_b0'][0]:.3f}, {c['brier_skill_vs_b0'][1]:.3f}]"
                  f" | gain vs B1r {m['logloss_gain_vs_b1r']:.4f} [{c['logloss_gain_vs_b1r'][0]:.4f}, {c['logloss_gain_vs_b1r'][1]:.4f}]"
                  f" | slope {m['calibration_slope']:.3f} | PASS {r['passes_bar']} | missing labels {r.get('live_rows_missing_label', '-')}")
        else:
            print(t, m)


if __name__ == "__main__":
    main()
