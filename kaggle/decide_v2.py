"""Model v2's decision, run ONCE (prereg/labels_v1_4.md section 4): v1's configuration carried unchanged, evaluated
on a dataset built with --label-usd 1000. No candidate is tried. Writes decisions.json in the form --fit-final reads.

Usage: python kaggle/decide_v2.py --data build/dataset_v2 --v1 models/v1/model.json --out build/decision_v2
"""
import argparse, json, pathlib, warnings
import pandas as pd
import train as T

GATE = 150     # labels_v1_1.md: a target with fewer positives in its training rows is not validated


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--v1", required=True); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    warnings.filterwarnings("ignore")
    data, out = pathlib.Path(a.data), pathlib.Path(a.out)
    man = json.loads((data / "manifest.json").read_text())
    if man.get("label_usd") != 1000.0 or man.get("vault_open"):
        raise SystemExit("needs a dataset built with --label-usd 1000 and the vault closed")
    if (out / "decisions.json").exists():
        raise SystemExit("the v2 decision has already been run once")
    v1 = json.loads(pathlib.Path(a.v1).read_text())
    feats, df = v1["features"], pd.read_parquet(data / "v1.parquet")
    dec = {}
    for t in ("y5", "y6", "r1", "r1b"):
        params = v1["targets"][t]["params"]
        cfg = {} if params == T.PARAMS else {"params": {k: v for k, v in params.items() if T.PARAMS.get(k) != v}}
        o, res = T.evaluate(df, t, feats, **cfg)
        final = T.metrics(o)
        pos = int(T.train_rows(df, t)[t].sum())
        ok = T.passes(final) and pos >= GATE
        dec[t] = {"config": cfg, "final": final, "training_positives": pos, "passes_bar": bool(ok),
                  "frozen_as_b1r_by_floor": bool(final.get("logloss_gain_vs_b1r", -1) <= 0), "ship": True}
        c = final.get("ci95", {})
        print(t, "| pos", pos, "| n", final["n"], final["positives"], "| AUC", round(final.get("roc_auc", 0), 3),
              "| skill vs B0", round(final.get("brier_skill_vs_b0", 0), 3), c.get("brier_skill_vs_b0"),
              "| gain vs B1", c.get("logloss_gain_vs_b1"), "| vs B1r", c.get("logloss_gain_vs_b1r"),
              "| slope", round(final.get("calibration_slope") or 0, 3), "| blocks", final.get("n_blocks"), "| PASS", ok)
    out.mkdir(parents=True, exist_ok=True)
    (out / "decisions.json").write_text(json.dumps({"dataset_sha256": man["sha256"], "label_usd": 1000.0, "decisions": dec,
                                                    "switch": dec["y5"]["passes_bar"]}, indent=1, sort_keys=True))
    print("SWITCH to v2:", dec["y5"]["passes_bar"])


if __name__ == "__main__":
    main()
