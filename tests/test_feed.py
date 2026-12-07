import json, datetime as dt
import pyarrow as pa, pyarrow.parquet as pq
from lt.feed import build

NOW = 1_800_000_000
ISO = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def test_events_are_timed_by_what_happened_and_never_duplicated(tmp_path):
    d = tmp_path
    (d / "launches" / "x").mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([{"token": "m1", "dex": "pump-fun", "pool_created_at": ISO(NOW - 3 * 3600), "token_name": "Suzy Moo", "token_symbol": "SUZY"},
                                         {"token": "m2", "dex": "pump-fun", "pool_created_at": ISO(NOW - 600), "token_name": "Dog", "token_symbol": "DOG"}]),
                   d / "launches" / "x" / "a.parquet")
    (d / "labels_y5" / "x").mkdir(parents=True)
    pq.write_table(pa.Table.from_pylist([{"mint": "m1", "y": 1, "fetched_utc": NOW - 1800, "wallets": 7, "usd": 1912.4, "exhausted": True}]), d / "labels_y5" / "x" / "a.parquet")
    f = lambda m, bt, **k: {"mint": m, "dex": "pump-fun", "p_y5": 0.3, "b0_y5": 0.07, "sample": False, "memo_sig": "S" + m, "block_time": bt, "counted": True, **k}
    (d / "live.json").write_text(json.dumps({"forecasts": [f("m1", NOW - 3 * 3600 + 1500), f("m2", NOW - 60), f("m3", NOW - 30, sample=True)]}))
    (d / "themes.json").write_text(json.dumps({"surging": [{"theme": "suzy", "state": "born", "launches_24h": 400, "launches_prior_72h": 3, "examples": ["Suzy Moo"]}],
                                               "copycats_last_hour": [{"name": "dog", "launches": 9}]}))
    ev = build(d, NOW)
    k = {e["id"]: e for e in ev}
    assert k["f:m1"]["ts"] == NOW - 3 * 3600 + 1500 and k["f:m1"]["themes"] == ["suzy"] and k["f:m1"]["name"] == "Suzy Moo"
    assert k["o:m1"]["hit"] is True and k["o:m1"]["ts"] == NOW - 1800 and k["o:m1"]["usd"] == 1912
    assert "f:m3" not in k and "o:m2" not in k                       # sample forecasts and unknown outcomes are not events
    assert {e["kind"] for e in ev} == {"forecast", "outcome", "theme", "copycat"}
    again = build(d, NOW + 300, ev)                                   # a later run keeps the first sighting, adds nothing twice
    assert len(again) == len(ev) and {e["id"]: e["ts"] for e in again} == {e["id"]: e["ts"] for e in ev}
    assert all(e["ts"] >= NOW + 300 - 24 * 3600 for e in build(d, NOW + 25 * 3600, ev) if e["kind"] == "forecast")   # 24 h window
