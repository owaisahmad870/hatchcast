"""Bot share (prereg/bot_share_v1.md): first 15 minutes only, Mayhem agent apart from the top wallet, B1/B2 rules."""
from lt import bots

T0 = 1_800_000_000


def tr(w, kind, usd, ts=0, anom=False):
    return {"tx_from_address": w, "kind": kind, "volume_in_usd": usd, "block_timestamp": T0 + ts, "is_anomalous": anom}


def test_share_splits_agent_and_top_wallet():
    t = ([tr("AGENT", "buy", 1)] * 30 + [tr("BOT", "buy", 5), tr("BOT", "sell", 5)] * 10 + [tr(f"u{i}", "buy", 10) for i in range(20)]
         + [tr("BOT", "buy", 999, ts=2000), tr("BOT", "sell", 999, anom=True)])          # after T / anomalous: ignored
    s = bots.share(t, T0, "LW", {"AGENT"})
    assert s["n_trades"] == 70 and s["mayhem_share"] == round(30 / 70, 4) and s["b2_mayhem"]
    assert s["top_wallet"] == "BOT" and s["top_share"] == round(20 / 70, 4) and s["top_kind"] == "two_sided" and s["b1_bot_heavy"]
    assert s["top_avg_usd"] == 5.0 and not s["top_is_launch"]


def test_buy_only_and_small_coins_are_not_bot_heavy():
    s = bots.share([tr("B", "buy", 0.3)] * 12 + [tr(f"u{i}", "buy", 1) for i in range(20)], T0, "B", set())
    assert s["top_kind"] == "buy_only" and s["top_is_launch"] and not s["b1_bot_heavy"]      # under 50 trades
    assert not s["b2_mayhem"] and s["mayhem_share"] == 0
    assert bots.share([], T0, None, set())["top_share"] is None
