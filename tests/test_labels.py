import datetime as dt
import pyarrow as pa, pyarrow.parquet as pq
from lt import features, labels
from lt.capture import read_all
from lt.labels import derive_y1, derive_y2, measure_alive, measure_y2
from tests.test_features import T, TRADES

H = 3600


def test_y1_population_and_label():
    base = {"t0": 0, "completed": True}
    assert derive_y1({"t0": 0, "completed": False, "completed_at": None}) == (True, 0)
    assert derive_y1({**base, "completed_at": 2700}) == (False, None)        # graduated at D: outside population
    assert derive_y1({**base, "completed_at": 2701}) == (True, 1)
    assert derive_y1({**base, "completed_at": 24 * H}) == (True, 1)
    assert derive_y1({**base, "completed_at": 24 * H + 1}) == (True, 0)      # graduated, but after 24 h
    assert derive_y1({**base, "completed_at": None}) == (False, None)       # undetermined


def trade(w, block, usd, anom=False):
    return {"attributes": {"tx_from_address": w, "block_number": block, "volume_in_usd": str(usd), "is_anomalous": anom}}


def test_y2_counts_thresholds_and_early_stop():
    pages = [{"data": [trade(f"w{i}", i, 100) for i in range(6)] + [trade("launch", 9, 5000), trade("x", 1, 9999, True)],
              "meta": {"next_cursor": "c1"}},
             {"data": [trade("w0", 50, 10)], "meta": {"next_cursor": None}}]
    calls = []

    def get(path, params):
        calls.append(params)
        return pages[len(calls) - 1], {}

    r = measure_y2("m", 0, {"launch"}, get)
    assert calls[0]["from"] == 20 * H and calls[0]["to"] == 24 * H and calls[1]["cursor"] == "c1"
    # 6 non-launch wallets; launch wallet's volume counts toward USD but not toward wallets; anomalous ignored
    assert (r["wallets"], r["wallets_2blk"], r["usd"], r["pages"], r["exhausted"], r["y2"]) == (6, 1, 5610.0, 2, True, 1)
    assert derive_y2(r, n=10, usd=2000.0) == 0                                # strict variant: read to the end, unmet
    assert derive_y2({**r, "exhausted": False}, n=10, usd=2000.0) is None     # not read to the end: undetermined

    calls.clear()
    busy = {"data": [trade(f"w{i}", i, 300) for i in range(12)], "meta": {"next_cursor": "more"}}
    r = measure_y2("m", 0, set(), lambda p, q: (calls.append(q) or busy, {}))
    assert r["pages"] == 1 and not r["exhausted"] and r["y2"] == 1            # strictest variant met: stop paging
    calls.clear()
    r = measure_alive("m", 100, set(), 1, 2, lambda p, q: (calls.append(q) or {"data": [], "meta": {}}, {}))
    assert (calls[0]["from"], calls[0]["to"]) == (100 + H, 100 + 2 * H) and r["y"] == 0 and "y2" not in r   # the 2-hour window


def test_feature_sync_public_rows_and_private_wallets(tmp_path):
    data, priv = tmp_path / "data", tmp_path / "private"
    now = dt.datetime(2026, 12, 4, tzinfo=dt.timezone.utc)
    for folder, rows in ((data / "trades_index" / "d", [{"mint": "m", "t0": 1000, "pool": "P", "dex": "pump-fun", "n_trades": 6},
                                                         {"mint": "empty", "t0": 5, "pool": "Q", "dex": "pump-fun", "n_trades": 0},
                                                         {"mint": "late", "t0": 7, "pool": "R", "dex": "pump-fun", "n_trades": 3}]),
                         (priv / "trades_T" / "d", [{**t, "mint": "m"} for t in TRADES])):
        folder.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist(rows), folder / "a.parquet")
    assert features.sync(data, priv, now) == 2                                # "late" waits for its trades
    f = {r["mint"]: r for r in read_all(data / "features_T")}
    assert f["m"]["n_trades"] == 4 and f["m"]["dex"] == "pump-fun" and f["empty"]["n_trades"] == 0
    assert "tx_from_address" not in f["m"] and not any("wallets" == k for k in f["m"])
    assert {r["mint"]: r["wallets"] for r in read_all(priv / "launch_w")} == {"m": ["dev"], "empty": []}
    b = {r["wallet"]: r for r in read_all(priv / "buyers")}
    assert set(b) == {"dev", "a"} and b["dev"]["sold"] and not b["a"]["sold"]
    assert (b["a"]["usd"], b["a"]["early"], b["a"]["launch_block"], b["dev"]["launch_block"]) == (40.0, True, False, True)
    assert sorted(r["mint"] for r in read_all(priv / "buyers_done")) == ["empty", "m"]
    assert f["m"]["fv"] == features.FEATURE_VERSION
    assert features.sync(data, priv, now) == 0


def test_y4_pump_and_dump_from_candles():
    from lt.labels import measure_y4
    T0 = 0; T = 900; end = T + 72 * H
    mk = lambda rows: (lambda path, params: ({"data": {"attributes": {"ohlcv_list": rows}}}, {}))
    c = lambda s, high, close: [s, 1, high, 0, close, 1]
    pump_dump = [c(end - 900, 2, 0.9), c(1800, 12, 10), c(0, 99, 99), c(end, 99, 99)]   # last two are outside the window
    assert measure_y4("m", T0, 1.0, ["P"], mk(pump_dump))["y4"] == 1
    assert measure_y4("m", T0, 1.0, ["P"], mk([c(1800, 12, 10), c(end - 900, 11, 5)]))["y4"] == 0    # pumped, did not dump
    assert measure_y4("m", T0, 1.0, ["P"], mk([c(1800, 9.9, 0.1)]))["y4"] == 0                       # never reached 10x
    r = measure_y4("m", T0, 1.0, ["P", "DEST"], mk([c(1800, 12, 1.2)]))
    assert (r["y4"], r["n_candles"], r["n_pools"], r["peak"], r["last"]) == (1, 2, 2, 12, 1.2)
    assert measure_y4("m", T0, 1.0, ["P"], mk([]))["y4"] == 0                                          # no trading after T
    assert measure_y4("m", T0, None, ["P"], mk(pump_dump))["y4"] is None                               # no price at T


def test_run_labels_only_live_tokens_and_the_monitor_sample(tmp_path, monkeypatch):
    from lt.capture import in_sample
    names = [f"tok{i}" for i in range(5000)]
    live_m = next(m for m in names if in_sample(m, 12) and not in_sample(m, 1))
    silent = next(m for m in names if in_sample(m, 12) and not in_sample(m, 1) and m != live_m)
    monitor = next(m for m in names if in_sample(m, 1))
    outside = next(m for m in names if not in_sample(m, 12))
    now = dt.datetime(2026, 12, 4, 12, tzinfo=dt.timezone.utc)
    t0 = int(now.timestamp()) - 3 * H                                  # 2-hour window closed, 6-hour window not yet
    data, priv = tmp_path / "data", tmp_path / "private"
    toks = {live_m: 10, silent: 800, monitor: 800, outside: 10}
    for folder, rows in ((data / "trades_index" / "d", [{"mint": m, "t0": t0, "pool": "P" + m, "n_trades": 5} for m in toks]),
                         (data / "features_T" / "d", [{"mint": m, "t0": t0, "price_T": 1.0, "secs_since_last_trade": s} for m, s in toks.items()]),
                         (priv / "launch_w" / "d", [{"mint": m, "wallets": ["dev"]} for m in toks])):
        folder.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist(rows), folder / "a.parquet")
    calls = []
    monkeypatch.setattr(labels.cg, "get", lambda path, params=None: (calls.append(path) or {"data": [], "meta": {}}, {}))
    done = labels.run(data, priv, now)
    assert sorted(r["mint"] for r in read_all(data / "labels_y5")) == sorted([live_m, monitor])
    assert done["labels_y5"] == 2 and done["labels_y6"] == 0 and len(calls) == 2    # silent and out-of-sample tokens cost nothing
    assert labels.run(data, priv, now)["labels_y5"] == 0                             # never measured twice


def test_y3_seven_day_window_on_the_two_percent_live_sample(tmp_path, monkeypatch):
    from lt.capture import in_sample
    names = [f"tok{i}" for i in range(5000)]
    two = next(m for m in names if in_sample(m, 2) and not in_sample(m, 1))
    twelve = next(m for m in names if in_sample(m, 12) and not in_sample(m, 2))
    silent2 = next(m for m in names if in_sample(m, 2) and not in_sample(m, 1) and m != two)
    now = dt.datetime(2026, 12, 12, 12, tzinfo=dt.timezone.utc)
    t0 = int(now.timestamp()) - 7 * 24 * H - 3600                      # the 6-to-7-day window closed an hour ago
    data, priv = tmp_path / "data", tmp_path / "private"
    toks = {two: 10, twelve: 10, silent2: 800}
    for folder, rows in ((data / "trades_index" / "d", [{"mint": m, "t0": t0, "pool": "P" + m, "n_trades": 5} for m in toks]),
                         (data / "features_T" / "d", [{"mint": m, "t0": t0, "price_T": 1.0, "secs_since_last_trade": s} for m, s in toks.items()]),
                         (priv / "launch_w" / "d", [{"mint": m, "wallets": ["dev"]} for m in toks])):
        folder.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist(rows), folder / "a.parquet")
    seen = []
    fake = lambda path: {"data": {"attributes": {"ohlcv_list": []}}} if "ohlcv" in path else {"data": [], "meta": {}}
    monkeypatch.setattr(labels.cg, "get", lambda path, params=None: (seen.append((path, params)) or fake(path), {}))
    labels.run(data, priv, now)
    y3 = read_all(data / "labels_y3")
    assert [r["mint"] for r in y3] == [two] and y3[0]["y"] == 0                     # read to the end, thresholds unmet
    w = [p for path, p in seen if two in path and p and p.get("from") == t0 + 144 * H]
    assert w and w[0]["to"] == t0 + 168 * H


def test_price_risk_outcomes_from_minute_closes():
    from lt.labels import measure_risk
    T0, T = 0, 900
    mk = lambda by_pool: (lambda path, params: ({"data": {"attributes": {"ohlcv_list": by_pool[path.split("/pools/")[1].split("/")[0]]}}}, {}))
    c = lambda minutes_after_T, close: [T + minutes_after_T * 60, 9, 9, 9, close, 1]       # highs (9) must be ignored
    # reference = last candle that ENDED by T: the one starting 1 min before T (close 1.0), not the one starting at T
    r = measure_risk("m", T0, ["P"], mk({"P": [c(-5, 50), c(-1, 1.0), c(0, 1.5), c(119, 0.09), c(121, 4.0), c(359, 1.0), c(360, 0.0)]}))
    assert (r["price_ref"], r["close_2h"], r["max_2h"], r["close_6h"], r["max_6h"], r["n_candles"]) == (1.0, 0.09, 1.5, 1.0, 4.0, 4)
    assert (r["r1"], r["r1b"], r["r2"], r["r3"]) == (1, 1, 0, 1)   # halved and down 91% at 2 h; never doubled; 4x then gave back 75%
    r = measure_risk("m", T0, ["P", "DEST"], mk({"P": [c(-3, 1.0), c(5, 1.2)], "DEST": [c(30, 2.0), c(110, 0.6), c(300, 2.9)]}))
    assert (r["r1"], r["r1b"], r["r2"], r["r3"], r["n_pools"], r["max_6h"]) == (0, 0, 1, 0, 2, 2.9)   # doubled on the destination pool
    r = measure_risk("m", T0, ["P", "DEST"], mk({"P": [c(-9, 5.0)], "DEST": [c(-2, 1.0), c(10, 0.4)]}))
    assert (r["price_ref"], r["r1"], r["r1b"]) == (1.0, 1, 0)       # graduated before T: the reference comes from the destination pool
    r = measure_risk("m", T0, ["P"], mk({"P": [c(-2, 1.0)]}))
    assert (r["r1"], r["r2"], r["r3"], r["close_2h"]) == (0, 0, 0, None)                 # no trade after T: no price move
    assert measure_risk("m", T0, ["P"], mk({"P": [c(5, 1.2)]}))["r1"] is None             # no candle before T: undefined


def test_relabel_at_1000_from_stored_counts():
    """prereg/labels_v1_4.md: the $1,000 label is derived from stored wallets/usd; the stored $500 y is left alone."""
    from lt.labels import relabel
    rows = [{"wallets": 6, "usd": 700.0, "exhausted": True, "y": 1},      # $500 yes, $1,000 no
            {"wallets": 12, "usd": 2500.0, "exhausted": False, "y": 1},   # stopped at the strict variant: yes at both
            {"wallets": 3, "usd": 5000.0, "exhausted": True, "y": 0},     # too few wallets: no at both
            {"wallets": 6, "usd": 800.0, "exhausted": False, "y": 1}]     # page limit hit below $1,000: undetermined
    assert [r["y"] for r in relabel(rows, 1000.0)] == [0, 1, 0, None]
    assert relabel(rows, 500.0) is rows and [r["y"] for r in rows] == [1, 1, 0, 1]


def test_y7_is_off_until_switched_on_and_then_live_only(tmp_path, monkeypatch):
    from lt.capture import in_sample
    names = [f"tok{i}" for i in range(5000)]
    live_m = next(m for m in names if in_sample(m, 12) and not in_sample(m, 1))
    monitor = next(m for m in names if in_sample(m, 1))
    now = dt.datetime(2026, 12, 4, 12, tzinfo=dt.timezone.utc)
    t0 = int(now.timestamp()) - 17 * H                                 # the 12-16 h window has closed and settled
    data, priv = tmp_path / "data", tmp_path / "private"
    toks = {live_m: 10, monitor: 800}
    for folder, rows in ((data / "trades_index" / "d", [{"mint": m, "t0": t0, "pool": "P" + m, "n_trades": 5} for m in toks]),
                         (data / "features_T" / "d", [{"mint": m, "t0": t0, "price_T": 1.0, "secs_since_last_trade": s} for m, s in toks.items()]),
                         (priv / "launch_w" / "d", [{"mint": m, "wallets": ["dev"]} for m in toks])):
        folder.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist(rows), folder / "a.parquet")
    monkeypatch.setattr(labels.cg, "get", lambda path, params=None: ({"data": {"attributes": {"ohlcv_list": []}}} if "ohlcv" in path else {"data": [], "meta": {}}, {}))
    assert labels.run(data, priv, now)["labels_y7"] == 0                              # off by default: no credits spent
    monkeypatch.setattr(labels, "Y7_FROM", t0 + 1)
    assert labels.run(data, priv, now)["labels_y7"] == 0                              # launched before the switch-on
    monkeypatch.setattr(labels, "Y7_FROM", t0)
    assert labels.run(data, priv, now)["labels_y7"] == 1                              # LIVE@T only, the monitor token is not measured
    assert [r["mint"] for r in read_all(data / "labels_y7")] == [live_m]


def test_price_and_graduation_lookups_wait_for_a_half_hour_batch():
    from lt.labels import BATCH_EVERY, batch_due
    now = 1_800_000_000
    assert batch_due([], now)                                                                     # first run ever
    assert not batch_due([{"fetched_utc": now - 9 * 3600}, {"fetched_utc": now - BATCH_EVERY + 1}], now)   # newest batch decides
    assert batch_due([{"fetched_utc": now - BATCH_EVERY}], now)
