import math, random
from lt.features import SOL, feats, gini, pct


def T(ts, block, kind, usd, w, anom=False, idx=0, px=1.0, tok=100.0, sol=None, pool="P"):
    """A compact trade row. For a buy the wallet pays `sol` and gets `tok` tokens; a sell is the reverse."""
    sol = usd / 100 if sol is None else sol
    return {"block_timestamp": ts, "block_number": block, "tx16": f"{block}{w}", "tx_idx": idx, "kind": kind,
            "volume_in_usd": usd, "tx_from_address": w, "is_anomalous": anom, "other_token": SOL, "pool_address": pool,
            "from_token_amount": sol if kind == "buy" else tok, "to_token_amount": tok if kind == "buy" else sol,
            "price_to_in_usd": px if kind == "buy" else 100.0, "price_from_in_usd": 100.0 if kind == "buy" else px}


# t0 = 1000, T = 1900
TRADES = [T(1000, 10, "buy", 60.0, "dev", px=1.0, tok=600),
          T(1001, 12, "buy", 30.0, "a", px=2.0, tok=300),
          T(1100, 50, "buy", 10.0, "a", px=4.0, tok=100),
          T(1200, 80, "sell", 50.0, "dev", px=2.0, tok=300),
          T(1300, 90, "buy", 999.0, "x", anom=True),
          T(1901, 99, "buy", 500.0, "late")]  # after T: must never be read


def test_hand_computed_values():
    f = feats("m", 1000, TRADES, "P")
    assert (f["n_trades"], f["n_buys"], f["n_sells"], f["uniq_buyers"], f["uniq_sellers"], f["uniq_traders"]) == (4, 3, 1, 2, 1, 2)
    assert (f["buy_usd"], f["sell_usd"], f["net_usd"]) == (100.0, 50.0, 50.0)
    assert f["imbalance"] == round(50 / 150, 10)
    assert f["early2blk_buy_share"] == 0.9          # blocks 10 and 12: 60 + 30 of 100 USD
    assert f["early2blk_token_share"] == 0.9        # 600 + 300 of 1,000 tokens
    assert (f["top1_buyer_share"], f["top5_buyer_share"]) == (0.6, 1.0)
    assert f["anomalous_share"] == 0.2              # 1 of the 5 trades inside the window
    assert (f["trades_per_min_0_5"], f["trades_per_min_5_15"]) == (0.8, 0.0)   # all 4 clean trades before t0+300
    assert (f["secs_to_first_trade"], f["secs_to_first_nondev_buy"], f["secs_since_last_trade"]) == (0, 1, 700)
    assert (f["buy_usd_median"], f["buy_usd_p90"]) == (30.0, 60.0)
    assert f["max_trade_share"] == 0.4              # 60 of 150
    # price path 1 -> 2 -> 4 -> 2
    assert (f["price_T"], f["ret_t0_T"], f["max_drawup"], f["max_drawdown"]) == (2.0, 1.0, 3.0, -0.5)
    assert f["realized_vol"] == round(math.log(2), 10)
    assert f["ret_last5"] == 0.0                    # last price at or before T-300 is also the last price
    assert (f["block0_wallets"], f["bundle_blocks"], f["max_same_block_buyers"]) == (1, 0, 1)
    assert (f["dev_buys"], f["dev_sells"], f["dev_sold"], f["dev_tokens_kept_share"]) == (1, 1, True, 0.5)
    assert f["active_at_T"] is True
    assert f["net_sol_in"] == 0.5                   # 0.6 + 0.3 + 0.1 in, 0.5 out
    assert f["migrated_before_T"] is False
    assert f["flipper_share_min1"] == 0.0           # dev sold 200 s after buying, not within 60 s


def test_flippers_bundles_migration():
    tr = [T(1000, 10, "buy", 10.0, "dev"), T(1000, 10, "buy", 10.0, "a"), T(1000, 10, "buy", 20.0, "b"),
          T(1030, 20, "sell", 5.0, "b"), T(1500, 60, "buy", 1.0, "c", pool="OTHER")]
    f = feats("m", 1000, tr, "P")
    assert (f["block0_wallets"], f["bundle_blocks"], f["max_same_block_buyers"]) == (3, 1, 3)
    assert f["flipper_share_min1"] == 0.5           # b's 20 of the 40 USD bought in the first minute
    assert f["migrated_before_T"] is True


def test_no_read_after_T_and_order_invariant():
    base = feats("m", 1000, TRADES, "P")
    assert feats("m", 1000, [t for t in TRADES if t["block_timestamp"] <= 1900], "P") == base
    shuffled = TRADES[:]
    random.Random(0).shuffle(shuffled)
    assert feats("m", 1000, shuffled, "P") == base


def test_dead_on_arrival_and_helpers():
    f = feats("m", 1000, [T(1000, 10, "buy", 60.0, "dev")], "P")
    assert f["active_at_T"] is False and f["gap_cv"] is None and f["realized_vol"] is None
    e = feats("m", 0, [])
    assert e["n_trades"] == 0 and e["imbalance"] is None and e["price_T"] is None and e["block0_wallets"] == 0
    assert gini([1, 1, 1, 1]) == 0 and gini([]) is None
    assert pct([1, 2, 3, 4], 0.5) == 2 and pct([], 0.5) is None
