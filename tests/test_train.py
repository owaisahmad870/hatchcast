"""The evaluation harness must find skill where there is signal and none where labels are shuffled."""
import importlib.util, pathlib
import numpy as np, pandas as pd

spec = importlib.util.spec_from_file_location("train", pathlib.Path(__file__).parent.parent / "kaggle" / "train.py")
train = importlib.util.module_from_spec(spec); spec.loader.exec_module(train)
FEATS = ["uniq_buyers", "imbalance", "net_usd", "secs_since_last_trade", "trades_per_min_5_15", "hidden", "noise", "dex"]


def world(n=4000, seed=0):
    r = np.random.default_rng(seed)
    hidden = r.normal(size=n)                                     # a signal the baselines do not see
    recent = r.exponential(300, n)
    z = -2.2 + 1.3 * hidden - recent / 400
    y = (r.random(n) < 1 / (1 + np.exp(-z))).astype(float)
    return pd.DataFrame({"mint": [f"m{i}" for i in range(n)], "t0": np.sort(r.uniform(0, 5 * 24 * 3600, n)),
                         "vault": False, "live_at_T": True, "active_at_T": r.random(n) < 0.9, "y5": y, "b0_y5": np.full(n, y.mean()),
                         "uniq_buyers": r.poisson(6, n).astype(float), "imbalance": r.uniform(-1, 1, n),
                         "net_usd": r.normal(0, 50, n), "secs_since_last_trade": recent,
                         "trades_per_min_5_15": r.exponential(1, n), "hidden": hidden, "noise": r.normal(size=n),
                         "dex": r.choice(["pump-fun", "meteora-dbc"], n)})


def test_signal_is_found_and_shuffled_labels_show_no_skill():
    df = world()
    o, res = train.evaluate(df, "y5", FEATS)
    m = res["LIVE@T"]
    assert res["folds"] == 3 and m["ci95"]["brier_skill_vs_b0"][0] > 0 and m["ci95"]["logloss_gain_vs_b1r"][0] > 0
    assert 0.7 <= m["calibration_slope"] <= 1.3 and m["roc_auc"] > m["roc_auc_b1r"] > 0.5
    # validation rows always start one label lag after the training window ends
    for k, (tr, va) in enumerate(train.folds(df["t0"].to_numpy(), train.LAG["y5"])):
        assert df["t0"].to_numpy()[va].min() > df["t0"].to_numpy()[tr].max() + train.LAG["y5"] - 1
    _, sh = train.evaluate(df, "y5", FEATS, shuffle=True)
    s = sh["LIVE@T"]
    assert s["brier_skill_vs_b0"] < 0.01 and abs(s["roc_auc"] - 0.5) < 0.06 and not sh["passes_bar"]


def test_vault_rows_never_enter_training_or_validation():
    df = world(1500)
    df.loc[df.index[-300:], "vault"] = True
    o, _ = train.evaluate(df, "y5", FEATS)
    assert not set(o["mint"]) & set(df.loc[df["vault"], "mint"])


def test_decision_run_adopts_only_real_improvements(monkeypatch):
    monkeypatch.setattr(train, "SEEDS", [11])
    monkeypatch.setattr(train, "GRID", train.GRID[:2])
    df = world(3000, seed=3)
    r = np.random.default_rng(5)
    df["hist_hours"] = 48.0
    df["y6"] = ((df["y5"] == 1) & (r.random(len(df)) < 0.6)).astype(float)       # 6-hour survival follows 2-hour survival
    df["b0_y6"] = df["y6"].mean()
    df["junk"] = r.normal(size=len(df))
    base = [f for f in FEATS if f != "hidden"]                                    # the real signal is held back...
    dec = train.decide(df, base, extra=["hidden"])                                # ...and offered as candidate 2
    c5 = {c["candidate"][0]: c for c in dec["y5"]["candidates"]}
    assert c5["2"]["adopt"] and c5["2"]["logloss_gain"] > 0 and dec["y5"]["config"]["feats"] == len(base) + 1
    assert set(c5) == {"2", "3", "4", "5"} and all(isinstance(c["adopt"], bool) for c in c5.values())
    assert dec["y6"]["candidates"][0]["candidate"].startswith("1 chained") and "final" in dec["y6"]
    junk = train.decide(df, FEATS, extra=["junk"])                                # a useless column is not adopted
    assert not {c["candidate"][0]: c for c in junk["y5"]["candidates"]}["2"]["adopt"]
