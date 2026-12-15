"""Search index: last 24 h only, live flag, chance and outcome carried, warnings as bits, no wallet."""
from lt import search


def test_rows_and_warning_bits():
    now = 1_800_000_000
    feats = [{"mint": "A", "t0": now - 3600, "secs_since_last_trade": 10}, {"mint": "B", "t0": now - 30 * 3600, "secs_since_last_trade": 10}]
    names = {"A": (now - 3600, "pump-fun", "Quantum Cat", "QCAT")}
    rows = search.build(feats, names, {"A": 0.25}, {"A": 1}, {"A": {"f1_launch_heavy": True, "f3_concentrated": True, "wallet": "W"}}, now, {"A": 2.5e-06})
    assert rows == [["A", "Quantum Cat", "QCAT", "pump-fun", now - 3600, 1, 0.25, 1, 0b101, 2.5e-06]]       # B is older than 24 h


def test_busiest_never_names_an_unlisted_wallet():
    rows = [["A"], ["B"], ["C"]]
    d = {"A": {"b1_bot_heavy": True, "top_wallet": None, "top_share": .3, "top_avg_usd": 2.0},
         "B": {"top_wallet": "BOT", "top_share": .1, "top_avg_usd": 1.0}, "C": {"top_wallet": "L", "top_is_launch": True}}
    assert search.busiest(rows, d) == {"A": [None, .3, 2.0, False], "B": ["BOT", .1, 1.0, False]}
