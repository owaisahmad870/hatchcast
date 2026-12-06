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


def price_world(n=3000, seed=7):
    """Synthetic only: a price-path outcome partly explained by the B1p price inputs, partly by a hidden signal."""
    df = world(n, seed)
    r = np.random.default_rng(seed + 1)
    df["hist_hours"] = 48.0
    df["ret_t0_T"], df["max_drawdown"], df["ret_last5"] = r.normal(0, 1, n), -r.uniform(0, 1, n), r.normal(0, 0.3, n)
    z = -1.6 + 1.2 * df["ret_t0_T"] + 1.0 * df["hidden"]
    df["r1"] = (r.random(n) < 1 / (1 + np.exp(-z))).astype(float)
    df["b0_r1"] = df["r1"].mean()
    return df


def test_price_targets_are_judged_against_b1p_and_gated_on_class_counts(monkeypatch):
    monkeypatch.setattr(train, "SEEDS", [11])
    df = price_world()
    o, res = train.evaluate(df, "r1", FEATS + ["ret_t0_T", "max_drawdown", "ret_last5"])
    m = res["LIVE@T"]
    assert "b1p" in o and "logloss_gain_vs_b1p" in m["ci95"] and m["ci95"]["logloss_gain_vs_b1p"][0] > 0 and res["passes_bar"]
    o5, r5 = train.evaluate(df, "y5", FEATS)
    assert "b1p" not in o5 and "logloss_gain_vs_b1p" not in r5["LIVE@T"]          # survival targets keep their exact outputs
    assert train.class_gate(df, "r1")["ok"]
    few = df.copy(); few.loc[few.index[200:], "r1"] = 0.0
    g = train.class_gate(few, "r1")
    assert not g["ok"] and g["positives"] < train.MIN_CLASS
    dec = train.decide(few.assign(y6=np.nan), FEATS)
    assert dec["r1"]["passes_bar"] is False and "not forecast" in dec["r1"]["note"]


def test_fit_final_carries_b1p_only_for_price_targets(monkeypatch):
    monkeypatch.setattr(train, "SEEDS", [11])
    df = price_world(1500)
    df["y6"] = ((df["y5"] == 1) & (np.random.default_rng(2).random(len(df)) < 0.6)).astype(float)
    art = train.fit_final(df, FEATS + ["ret_t0_T", "max_drawdown", "ret_last5"], targets=("y5", "y6", "r1"))
    assert set(art["targets"]) == {"y5", "y6", "r1"}
    assert "b1p" in art["targets"]["r1"]["baselines"] and "b1p" not in art["targets"]["y5"]["baselines"]


def test_fit_final_cli_carries_decided_tuning_floor_and_not_validated(tmp_path, monkeypatch):
    monkeypatch.setattr(train, "SEEDS", [11])
    df = world(1500)
    df["y6"] = ((df["y5"] == 1) & (np.random.default_rng(2).random(len(df)) < 0.6)).astype(float)
    df.to_parquet(tmp_path / "v1.parquet")
    (tmp_path / "manifest.json").write_text(train.json.dumps({"sha256": "x", "features": FEATS}))
    dec = {"y5": {"config": {}, "passes_bar": True},
           "y6": {"config": {"params": {"num_leaves": 7}, "feats": len(FEATS)}, "passes_bar": False, "frozen_as_b1r_by_floor": True}}
    (tmp_path / "decisions.json").write_text(train.json.dumps({"decisions": dec}))
    monkeypatch.setattr("sys.argv", ["train.py", "--data", str(tmp_path), "--out", str(tmp_path), "--fit-final"])
    train.main()
    art = train.json.loads((tmp_path / "model.json").read_text())
    assert art["targets"]["y6"]["params"]["num_leaves"] == 7 and art["targets"]["y5"]["params"]["num_leaves"] == 15
    assert art["targets"]["y6"]["serve"] == "b1r" and "serve" not in art["targets"]["y5"] and art["not_validated"] == ["y6"]
    dec["y6"]["config"]["feats"] = len(FEATS) + 1                  # an adopted feature set fit_final cannot build: refuse
    (tmp_path / "decisions.json").write_text(train.json.dumps({"decisions": dec}))
    try:
        train.main(); assert False, "should refuse"
    except SystemExit as e:
        assert "cannot build" in str(e)
