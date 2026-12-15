"""Serving must reproduce training exactly, batches must hash deterministically, and scoring must apply the deadline."""
import datetime as dt, hashlib, json
import numpy as np, pandas as pd, lightgbm as lgb
import pyarrow as pa, pyarrow.parquet as pq
from lt import predict, score
from tests.test_train import FEATS, train, world


def artifact(monkeypatch, n=1500):
    monkeypatch.setattr(train, "SEEDS", [11, 23])
    df = world(n, seed=2)
    df["hist_hours"] = 48.0
    df["y6"] = ((df["y5"] == 1) & (np.random.default_rng(1).random(n) < 0.6)).astype(float)
    art = json.loads(json.dumps(train.fit_final(df, FEATS)))            # exactly what is written to model.json
    for t in art["targets"].values():
        t["_boosters"] = [lgb.Booster(model_str=s) for s in t["boosters"]]
    return df, art


def test_serving_matches_training(monkeypatch):
    df, art = artifact(monkeypatch)
    rows = df.head(200).to_dict("records")
    got = predict.score(rows, art)
    x = train.prep(df, FEATS)                                           # the frame the trees were fitted on
    for t in ("y5", "y6"):
        raw = np.mean([b.predict(x.head(200)) for b in art["targets"][t]["_boosters"]], axis=0)
        a, b = art["targets"][t]["platt"]
        assert np.allclose(got[t]["p"], 1 / (1 + np.exp(-(a * train.logit(raw) + b))), atol=1e-12)
        d = df[df[t].notna()].sort_values("t0")
        ref = train.Logit(train.B1R).fit(d, d[t].to_numpy(float)).predict(df.head(200))
        assert np.allclose(got[t]["b1r"], ref, atol=1e-9)
    assert 0 < got["y5"]["p"].min() and got["y5"]["p"].max() < 1 and got["y5"]["p"].std() > 0.01


def test_batch_bytes_are_canonical():
    rows = [{"mint": "b", "p_y5": 0.25, "t0": 2}, {"t0": 1, "mint": "a", "p_y5": 0.5}]
    body = predict.canonical(rows)
    assert body == b'{"mint":"a","p_y5":0.5,"t0":1}\n{"mint":"b","p_y5":0.25,"t0":2}\n'
    assert predict.canonical(rows[::-1]) == body


def test_scorecard_counts_only_forecasts_memoed_before_the_deadline(tmp_path):
    now = dt.datetime(2026, 12, 5, 12, tzinfo=dt.timezone.utc); now_s = int(now.timestamp())
    t0 = now_s - 5 * 3600
    def batch(name, mints, block_time, ps):
        f = tmp_path / "predictions" / "2026-12-05"; f.mkdir(parents=True, exist_ok=True)
        rows = [{"mint": m, "t0": t0, "dex": "pump-fun", "active_at_T": True, "model": "abcdef12", "sample": False,
                 "p_y5": p, "b0_y5": 0.5, "b1_y5": 0.5, "b1r_y5": 0.5, "p_y6": p, "b0_y6": 0.5, "b1_y6": 0.5, "b1r_y6": 0.5} for m, p in zip(mints, ps)]
        (f / f"{name}.jsonl").write_bytes(predict.canonical(rows))
        body = predict.canonical(rows); (f / f"{name}.jsonl").write_bytes(body); sha = hashlib.sha256(body).hexdigest()
        (f / f"{name}.meta.json").write_text(json.dumps({"batch_id": name, "model_sha256": "abcdef12" + "0" * 56, "model_name": "smoke", "sha256": sha,
                                                         "memo_text": f"LT1|{name}|{sha}|abcdef12", "sample": False, "created": now_s, "memo_sig": "s", "block_time": block_time}))
    batch("ontime", ["a", "b", "c", "d"], t0 + 2700, [0.9, 0.1, 0.8, 0.2])       # memo exactly at the deadline: counts
    batch("edited", ["g"], t0 + 100, [0.9])                                        # file changed after its memo: never graded
    (tmp_path / "predictions" / "2026-12-05" / "edited.jsonl").write_text("{}")
    batch("late", ["e"], t0 + 2701, [0.9])                                         # one second late: excluded
    batch("pending", ["f"], None, [0.9])                                           # memo not confirmed: excluded
    for t, ys in (("y5", {"a": 1, "b": 0, "c": 0, "e": 1, "f": 1}), ("y6", {"a": 1})):
        d = tmp_path / f"labels_{t}" / "x"; d.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist([{"mint": m, "y": y, "wallets": 12 * y, "usd": 2500.0 * y, "exhausted": True} for m, y in ys.items()]), d / "a.parquet")
    f = tmp_path / "features_T" / "x"; f.mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([{"mint": m, "t0": t0, "secs_since_last_trade": 10, "n_trades": 7, "net_usd": 2100.5 if m == "a" else None, "trades_per_min_0_5": 4.0 if m == "a" else None, "trades_per_min_5_15": 6.5 if m == "a" else None, "price_T": 3e-06 if m == "a" else None, "ret_t0_T": 0.5 if m == "a" else None} for m in "abcdef"]), f / "a.parquet")
    card = score.run(tmp_path, now)
    m = card["models"]["abcdef12"]
    assert (m["forecasts"], m["counted"], m["excluded_memo_after_deadline"], m["memo_pending"], m["sample"]) == (6, 4, 1, 1, False)   # the edited batch is not counted as a forecast at all
    assert card["batch_hash_mismatches"] == 1
    y5 = m["targets"]["y5"]
    assert (y5["scored"], y5["positives"], y5["awaiting_outcome"]) == (3, 1, 1)      # d has no outcome yet
    assert m["memo_lag_seconds_after_T"]["max"] == 1800.0
    rel = {(b["from"], b["to"]): b for b in y5["reliability"]}
    assert rel[(0.4, 1.0)]["n"] == 2 and rel[(0.4, 1.0)]["observed"] == 0.5 and rel[(0.05, 0.1)]["n"] == 1
    assert json.loads((tmp_path / "scorecard.json").read_text())["models"]["abcdef12"]["counted"] == 4
    f = card["facts"]
    assert f["alive_at_minute_15"]["n"] == 6 and (f["outcomes_among_live"]["y5"]["k"], f["outcomes_among_live"]["y5"]["n"]) == (3, 5)
    feed = {x["mint"]: x for x in json.loads((tmp_path / "live.json").read_text())["forecasts"]}
    assert feed["a"]["counted"] and not feed["e"]["counted"] and feed["a"]["outcome"]["y5"] == 1 and feed["d"]["outcome"]["y5"] is None
    assert feed["a"]["batch_file"] == "predictions/2026-12-05/ontime.jsonl"
    assert feed["a"]["life"]["h2"] == {"wallets": 12, "usd": 2500.0, "full": True, "px": None} and feed["a"]["life"]["d1"] is None  # life card from stored rows
    assert feed["a"]["life"]["m15"]["net"] == 2100.5 and feed["b"]["life"]["m15"]["net"] is None   # net volume frozen at minute 15
    assert feed["a"]["life"]["m15"]["tpm"] == 6.5 and feed["a"]["life"]["m15"]["tpm0"] == 4.0 and feed["b"]["life"]["m15"]["tpm"] is None
    assert feed["a"]["p0"] == 2e-06 and feed["b"]["p0"] is None   # up 50% at minute 15, so the first trade was at 2e-06
    assert [x["mint"] for x in json.loads((tmp_path / "live.json").read_text())["survivors"]] == ["a"]   # counted, still trading at 6 h
    tk = json.loads((tmp_path / "track.json").read_text())
    assert tk["calls"] == 4 and tk["graded_2h"] == 3 and tk["still_trading_2h"] == 1          # sample-free models only, counted only
    band = {b["band"]: b for b in tk["bands"]}
    assert band["50% or more"]["n"] == 2 and band["50% or more"]["k"] == 1 and [b["mint"] for b in tk["best"]] == ["a"]


def test_floor_serves_the_recency_baseline_and_sample_is_explicit(monkeypatch):
    df, art = artifact(monkeypatch)
    art["targets"]["y6"]["serve"] = "b1r"
    got = predict.score(df.head(50).to_dict("records"), art)
    assert np.allclose(got["y6"]["p"], got["y6"]["b1r"]) and not np.allclose(got["y5"]["p"], got["y5"]["b1r"])


def test_record_restarts_with_the_newest_rule_and_grades_it_at_that_rule(tmp_path):
    """prereg/labels_v1_4.md: a $700 window is 'still trading' for a $500 model (v0/v1), not for a $1,000 model (v2)."""
    now = dt.datetime(2026, 12, 7, 12, tzinfo=dt.timezone.utc); now_s = int(now.timestamp()); t0 = now_s - 5 * 3600
    f = tmp_path / "predictions" / "2026-12-07"; f.mkdir(parents=True)
    for name, sha, usd in (("old", "aaaaaaaa", None), ("new", "bbbbbbbb", 1000.0)):
        body = predict.canonical([{"mint": "x", "t0": t0, "dex": "pump-fun", "active_at_T": True, "model": sha, "sample": False,
                                   **{f"{k}_{t}": 0.5 for k in ("p", "b0", "b1", "b1r") for t in ("y5", "y6")}}])
        (f / f"{name}.jsonl").write_bytes(body); h = hashlib.sha256(body).hexdigest()
        (f / f"{name}.meta.json").write_text(json.dumps({"batch_id": name, "model_sha256": sha + "0" * 56, "model_name": name, "sha256": h,
                                                         "memo_text": f"LT1|{name}|{h}|{sha}", "sample": False, "created": now_s, "memo_sig": "s",
                                                         "block_time": t0 + 1000, **({"label_usd": usd} if usd else {})}))
    for t in ("y5", "y6"):
        d = tmp_path / f"labels_{t}" / "x"; d.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist([{"mint": "x", "y": 1, "wallets": 6, "usd": 700.0, "exhausted": True}]), d / "a.parquet")
    f = tmp_path / "features_T" / "x"; f.mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([{"mint": "x", "t0": t0, "secs_since_last_trade": 10, "n_trades": 7}]), f / "a.parquet")
    card = score.run(tmp_path, now)
    # the public record restarted with the newest rule (owner, 7 Dec): the $500 model leaves the scorecard and the record
    assert set(card["models"]) == {"bbbbbbbb"}
    new = card["models"]["bbbbbbbb"]
    assert (new["label_usd"], new["targets"]["y5"]["scored"], new["targets"]["y5"]["positives"]) == (1000.0, 1, 0)   # $700 fails at $1,000
    tk = json.loads((tmp_path / "track.json").read_text())
    assert (tk["rule_usd"], tk["calls"], tk["graded_2h"], tk["still_trading_2h"]) == (1000.0, 1, 1, 0) and "v2" not in tk


def test_trades_by_hour_scales_flags_gaps_and_trims():
    H, hour0 = 3600, 1_800_000_000 // 3600 * 3600
    rows = [{"t0": hour0 - 1 * H + 5, "n_trades": 6} for _ in range(30)]            # last complete hour: 30 tokens x 6 trades
    rows += [{"t0": hour0 - 2 * H + 5, "n_trades": 6} for _ in range(10)]           # under 20 tokens: a gap
    rows += [{"t0": hour0 + 10, "n_trades": 99}]                                     # current hour: not complete, left out
    r = score.trades_by_hour(rows, hour0, min_tokens=20)
    assert r["first_hour_start"] == hour0 - 48 * H and len(r["values"]) == 48
    assert r["values"][-1] == round(30 * 6 / 0.12 / 60, 1) and r["values"][-2] is None and r["values"][0] is None
    assert r["per_launch_trimmed"] is None                                          # too few tokens for a rate
    rows = [{"t0": hour0 - (1 + i % 24) * H, "n_trades": 5} for i in range(500)] + [{"t0": hour0 - H, "n_trades": 100000}] * 2
    assert score.trades_by_hour(rows, hour0, min_tokens=20)["per_launch_trimmed"] == 5.0   # 2 giants of 502 trimmed to the p98 value
