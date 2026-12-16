"""Method-page charts: shares add up, direction follows the push, and only the asked model's rows are used."""
import datetime as dt, json
from lt import signals
from lt.capture import write_rows


def test_shares_direction_and_model_filter(tmp_path):
    now = dt.datetime(2026, 12, 16, tzinfo=dt.timezone.utc)
    rec = lambda i, model="aaaaaaaa": {"mint": f"m{i}", "t0": 1000 + i, "model": model, "shap": [.02 * i - .6, .1 - .01 * i / 3, 0.0], "x": [float(i), float(i), None]}
    write_rows([rec(i) for i in range(60)] + [rec(99, "bbbbbbbb")], tmp_path / "signals", now)
    assert signals.run(tmp_path, now, "aaaaaaaa" + "0" * 56, ["up", "down", "blank"]) == 60
    d = json.loads((tmp_path / "signals.json").read_text())
    assert (d["from"], d["to"]) == (1000, 1059) and [s["key"] for s in d["signals"]] == ["up", "down", "blank"]
    assert abs(sum(s["share"] for s in d["signals"]) - 1) < 1e-3
    assert d["signals"][0]["direction"] == 1 and d["signals"][1]["direction"] == -1 and d["signals"][2]["direction"] is None
    assert (d["count"]["raise"], d["count"]["lower"], d["count"]["mixed"]) == (1, 1, 1) and 0 < d["count"]["pushed_down"] < 1
    assert len(d["signals"][0]["dots"]) == 60 and d["signals"][2]["dots"][0][1] is None
    assert signals.run(tmp_path, now + dt.timedelta(hours=1), "aaaaaaaa", ["up", "down", "blank"]) == 0      # not due yet
