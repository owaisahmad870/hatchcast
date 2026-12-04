import pandas as pd
from lt.eow import eow
from tests.test_features import T


def test_end_of_window_features_by_hand():
    # t0 = 1000, T = 1900, last five minutes = [1600, 1900]
    tr = [T(1000, 10, "buy", 60.0, "dev", px=1.0), T(1500, 40, "buy", 10.0, "a", px=2.0),
          T(1600, 50, "buy", 20.0, "a", px=3.0), T(1700, 60, "buy", 5.0, "new1", px=4.0), T(1800, 70, "sell", 8.0, "dev", px=5.0),
          T(1850, 80, "buy", 999.0, "x", anom=True), T(1901, 90, "buy", 7.0, "late", px=9.0)]
    df = pd.DataFrame([{**t, "mint": "m"} for t in tr])
    r = eow(df, pd.DataFrame([{"mint": "m", "t0": 1000}, {"mint": "empty", "t0": 5}])).set_index("mint")
    m = r.loc["m"]
    assert (m.e_trades, m.e_buyers, m.e_sellers, m.e_buy_usd, m.e_sell_usd, m.e_new_buyers) == (3, 2, 1, 25.0, 8.0, 1)
    assert m.e_ret == 5.0 / 2.0 - 1 and m.e_trade_share == 3 / 5       # 3 of the 5 clean trades at or before T
    e = r.loc["empty"]
    assert e.e_trades == 0 and pd.isna(e.e_ret) and pd.isna(e.e_trade_share)
