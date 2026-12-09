"""Market snapshot: fields parsed from tokens/multi, young-pool changes withheld, foreign image hosts dropped."""
import datetime as dt
from lt import market


def doc(age_s, now_s, img):
    created = dt.datetime.fromtimestamp(now_s - age_s, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"data": [{"attributes": {"address": "M1", "price_usd": "0.000002", "fdv_usd": "2675.1", "market_cap_usd": None,
                                     "image_url": img}, "relationships": {"top_pools": {"data": [{"id": "solana_P1", "type": "pool"}]}}}],
            "included": [{"id": "solana_P1", "type": "pool", "attributes": {"address": "P1", "pool_created_at": created, "reserve_in_usd": "2111",
                          "price_change_percentage": {"h1": "-3.7", "h24": "-66.9"}, "volume_usd": {"h1": "7.7", "h24": "30614.7"}}}]}


def test_parse_reads_fields_and_never_reserves():
    now = 1_800_000_000
    r = market.parse(doc(30 * 3600, now, "https://assets.geckoterminal.com/abc"), now)["M1"]
    assert (r["price"], r["fdv"], r["mcap"], r["chg_h1"], r["chg_h24"], r["vol_h24"], r["pool"]) == (2e-06, 2675.1, None, -3.7, -66.9, 30614.7, "P1")
    assert r["img"] == "https://assets.geckoterminal.com/abc" and "reserve" not in str(r) and "2111" not in str(r)
    assert r["thin"] is False                                  # $2,111 in the top pool: not thin


def test_thin_pool_flag():
    now, d = 1_800_000_000, doc(3600, 1_800_000_000, "x")
    d["included"][0]["attributes"]["reserve_in_usd"] = "0.0121"
    assert market.parse(d, now)["M1"]["thin"] is True
    d["included"][0]["attributes"]["reserve_in_usd"] = None
    assert market.parse(d, now)["M1"]["thin"] is None


def test_young_pool_and_foreign_image():
    now = 1_800_000_000
    r = market.parse(doc(40 * 60, now, "https://evil.example/x.png"), now)["M1"]
    assert r["chg_h1"] is None and r["chg_h24"] is None and r["img"] is None
    assert market.parse(doc(2 * 3600, now, "missing.png"), now)["M1"]["chg_h1"] == -3.7


def test_refresh_schedule_new_every_15_min_full_every_2_h(tmp_path, monkeypatch):
    import json
    calls = []
    monkeypatch.setattr(market.cg, "get", lambda path, params=None: (calls.append(path) or {"data": [], "included": []}, None))
    live = lambda mints: (tmp_path / "live.json").write_text(json.dumps({"forecasts": [{"mint": m, "t0": 0} for m in mints]}))
    at = lambda s: dt.datetime.fromtimestamp(1_800_000_000 + s, dt.timezone.utc)
    live(["A", "B"]); market.run(tmp_path, at(0))
    assert len(calls) == 1                                    # first run: full list
    (tmp_path / "market.json").write_text(json.dumps({**json.loads((tmp_path / "market.json").read_text()),
                                                       "tokens": {"A": {}, "B": {}}}))
    market.run(tmp_path, at(180)); assert len(calls) == 1     # 3 min later: nothing due
    live(["A", "B", "C"]); market.run(tmp_path, at(600)); assert len(calls) == 1   # new token, but < 15 min
    market.run(tmp_path, at(960)); assert len(calls) == 2 and calls[-1].endswith("/multi/C")   # 16 min: only the new one
    market.run(tmp_path, at(7300)); assert len(calls) == 3 and calls[-1].endswith("/multi/A,B,C")  # 2 h: full list
