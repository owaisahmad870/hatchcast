import random
from lt.features import feats, gini


def T(ts, block, kind, usd, w, anom=False, idx=0):
    return {"block_timestamp": ts, "block_number": block, "tx16": f"{block}{w}", "tx_idx": idx, "kind": kind,
            "volume_in_usd": usd, "tx_from_address": w, "is_anomalous": anom}


TRADES = [T(1000, 10, "buy", 60.0, "dev"), T(1001, 12, "buy", 30.0, "a"), T(1100, 50, "buy", 10.0, "a"),
          T(1200, 80, "sell", 50.0, "dev"), T(1300, 90, "buy", 999.0, "x", anom=True),
          T(1901, 99, "buy", 500.0, "late")]  # after T = t0 + 900: must never be read


def test_hand_computed_values():
    f = feats("m", 1000, TRADES)
    assert (f["n_trades"], f["n_buys"], f["n_sells"], f["uniq_buyers"], f["uniq_sellers"]) == (4, 3, 1, 2, 1)
    assert (f["buy_usd"], f["sell_usd"]) == (100.0, 50.0)
    assert f["imbalance"] == round(50 / 150, 6)
    assert f["early2blk_buy_share"] == 0.9      # blocks 10 and 12 of buys 60+30 over 100
    assert f["top1_buyer_share"] == 0.6
    assert f["anomalous_share"] == 0.2          # 1 of the 5 trades inside the window


def test_no_read_after_T_and_order_invariant():
    base = feats("m", 1000, TRADES)
    assert feats("m", 1000, [t for t in TRADES if t["block_timestamp"] <= 1900]) == base
    shuffled = TRADES[:]
    random.Random(0).shuffle(shuffled)
    assert feats("m", 1000, shuffled) == base


def test_empty_and_gini():
    assert feats("m", 0, [])["n_trades"] == 0 and feats("m", 0, [])["imbalance"] is None
    assert gini([1, 1, 1, 1]) == 0 and gini([]) is None
