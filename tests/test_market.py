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
    assert r["img"] == "https://assets.geckoterminal.com/abc" and "reserve" not in str(r)


def test_young_pool_and_foreign_image():
    now = 1_800_000_000
    r = market.parse(doc(40 * 60, now, "https://evil.example/x.png"), now)["M1"]
    assert r["chg_h1"] is None and r["chg_h24"] is None and r["img"] is None
    assert market.parse(doc(2 * 3600, now, "missing.png"), now)["M1"]["chg_h1"] == -3.7
