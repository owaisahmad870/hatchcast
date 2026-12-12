"""Launch-wallet history (prereg/launch_history_v1.md): as of T only, factory rule, sold-unbought share, handoff
detection, no address in public output."""
import datetime as dt, json
from lt import launchers

T0, H = 1_800_000_000, 3600


def c(i, w, t):
    return {"mint": f"m{i}", "t0": t, "wallet": w}


def test_history_counts_only_what_was_known_at_T():
    cs = [c(i, "W", T0 + i * 3 * H) for i in range(7)]
    grad = {"m0": T0 + 60, "m1": T0 + 3 * H + 60, "m2": T0 + 99 * H, "m3": T0 + 9 * H + 60, "m4": T0 + 12 * H + 60}
    rl = {"m0": {"fetched_utc": T0 + 7 * H, "max_6h": 1.0, "close_6h": 0.05},
          "m1": {"fetched_utc": T0 + 99 * H, "max_6h": 1.0, "close_6h": 0.05}}       # fetched too late for m2..m6
    y5 = {"m0": {"fetched_utc": T0 + 3 * H, "wallets": 9, "usd": 5000, "wallets_2blk": 9}}
    h = launchers.history(cs, grad, rl, y5, 1000.0)
    assert h["m0"]["h_prior"] == 0 and not h["m0"]["f6_factory"]
    assert (h["m1"]["h_prior"], h["m1"]["h_grad"], h["m1"]["h_y5_n"]) == (1, 1, 1)     # m0's 2 h label known by m1's T
    assert h["m2"]["h_grad"] == 2 and h["m2"]["h_r_n"] == 0                            # m0's 6 h label not yet fetched
    assert h["m3"]["h_r_n"] == 1 and h["m3"]["h_fell90"] == 1
    assert h["m3"]["h_grad"] == 2                                                      # m2 graduated only later
    assert h["m5"]["h_prior"] == 5 and h["m5"]["h_grad"] == 4 and h["m5"]["f6_factory"]
    assert launchers.history([c(9, None, T0)], {}, {}, {}, 1000.0)["m9"]["h_prior"] == 0


def tr(w, kind, amt, ts=0, anom=False):
    return {"tx_from_address": w, "kind": kind, "from_token_amount": amt if kind == "sell" else None,
            "block_timestamp": T0 + ts, "is_anomalous": anom}


def test_unbought_share():
    t = [tr("A", "buy", 0), tr("A", "sell", 30), tr("R", "sell", 70), tr("Z", "sell", 999, ts=2000), tr("Q", "sell", 50, anom=True)]
    assert launchers.unbought(t, T0) == 0.7
    assert launchers.unbought([tr("A", "buy", 0)], T0) is None


def test_handoff_finds_a_split_oldest_first_and_reports_too_busy():
    def bal(owner, amt):
        return {"owner": owner, "mint": "M", "uiTokenAmount": {"uiAmount": amt}}
    txs = {"s1": {"meta": {"preTokenBalances": [bal("W", 100)], "postTokenBalances": [bal("W", 25), bal("a", 25), bal("b", 25), bal("c", 25)]}},
           "s2": {"meta": {"preTokenBalances": [bal("W", 25)], "postTokenBalances": [bal("W", 0), bal("d", 25)]}}}
    def get(method, params):
        if method == "getSignaturesForAddress":
            return [{"signature": "s2", "blockTime": T0 + 120}, {"signature": "s1", "blockTime": T0 + 60}, {"signature": "s0", "blockTime": T0 - 5}]
        return txs.get(params[0])
    st, ups = launchers.handoff("W", "M", T0, get=get)
    assert st == "found" and sorted(ups) == ["a", "b", "c"]
    busy = lambda m, p: [{"signature": f"x{i}", "blockTime": T0 + 500} for i in range(1000)] if m == "getSignaturesForAddress" else None
    assert launchers.handoff("W", "M", T0, get=busy)[0] == "too_busy"


def test_factories_page_lists_wallet_and_coins_and_uses_aged_launches():
    now = T0 + 10 * 24 * H
    cs = [c(i, "SECRETWALLET", T0 + i * H) for i in range(6)] + [c(10 + i, f"X{i}", T0) for i in range(20)]
    grad = {f"m{i}": T0 + i * H + 60 for i in range(6)}
    nm = {"m5": ("Five", "FIVE", "pump-fun")}
    doc = launchers.factories(cs, grad, {}, {}, 1000.0, now, lambda k, n: None, nm)
    f = doc["factories"][0]
    assert len(doc["factories"]) == 1 and f["graduated"]["k"] == 6 and f["wallet"] == "SECRETWALLET"
    assert [c["mint"] for c in f["coins"]][:2] == ["m5", "m4"] and f["coins"][0]["name"] == "Five" and f["coins"][0]["graduated"]
    assert doc["totals"]["share_of_graduates_from_factories"] == 1.0
    named = launchers.factories(cs, grad, {}, {}, 1000.0, now, lambda k, n: None, nm, {"SECRETWALLET": "LuckSeriousFrog"})["factories"][0]
    assert named["pump_name"] == "LuckSeriousFrog" and named["launchpad"] == "pump-fun"
    cs2 = cs + [c(6, "SECRETWALLET", now - 3600)]                                         # a new launch joins its factory
    f2 = launchers.factories(cs2, grad, {}, {}, 1000.0, now, lambda k, n: None, nm)["factories"][0]
    assert f2["launches"] == 7 and f2["coins"][0]["mint"] == "m6" and f2["graduated"]["n"] == 6
