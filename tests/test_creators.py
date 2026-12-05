"""Launch-wallet flags: the frozen rules of prereg/creator_flags_v1.md, history only from earlier launches, no address
in public rows, services never linked."""
import datetime as dt
from lt import creators

T0 = 1_800_000_000


def tr(w, kind, amt, blk, ts=0):
    return {"tx_from_address": w, "kind": kind, "to_token_amount": amt if kind == "buy" else None,
            "from_token_amount": amt if kind == "sell" else None, "block_number": blk, "tx16": "a", "tx_idx": blk,
            "block_timestamp": T0 + ts, "is_anomalous": False}


def test_launch_row_takes_the_earliest_trader_and_its_buying_share():
    r = creators.launch_row("M", T0, [tr("B", "buy", 20, 2, 5), tr("A", "buy", 80, 1), tr("A", "sell", 80, 3, 60),
                                       tr("C", "buy", 999, 4, 2000)])            # after T: ignored
    assert (r["wallet"], r["lw_tokens"], r["all_tokens"]) == ("A", 80.0, 100.0)
    assert creators.launch_row("E", T0, [])["wallet"] is None


def test_flags_use_only_earlier_launches_and_publish_no_address():
    cs = [{"mint": f"m{i}", "t0": T0 + i * 3600, "wallet": "W" if i < 5 else f"X{i}", "lw_tokens": 90.0, "all_tokens": 100.0} for i in range(7)]
    funders = {"W": {"wallet": "W", "funder": "F", "status": "found"}, "X5": {"wallet": "X5", "funder": "F", "status": "found"},
               "X6": {"wallet": "X6", "funder": "S", "status": "busy_funder"}}
    feats = {"m0": {"dev_sold": True, "dev_tokens_kept_share": 0.05, "top5_buyer_share": 0.9},
             "m1": {"dev_sold": True, "dev_tokens_kept_share": 0.5, "top5_buyer_share": 0.5}}
    rows = {r["mint"]: r for r in creators.flags(cs, funders, feats, at=1)}
    assert rows["m0"]["f1_launch_heavy"] and rows["m0"]["f2_launch_sold_out"] and rows["m0"]["f3_concentrated"]
    assert not rows["m1"]["f2_launch_sold_out"] and not rows["m1"]["f3_concentrated"]
    assert [rows[f"m{i}"]["prior_launches"] for i in range(5)] == [0, 1, 2, 3, 4]      # earlier launches only
    assert not rows["m2"]["f4_repeat_launcher"] and rows["m3"]["f4_repeat_launcher"]
    assert rows["m5"]["funder_prior_launches"] == 5 and rows["m5"]["f5_shared_funder"]    # new wallet, same funder
    assert not rows["m6"]["f5_shared_funder"] and rows["m6"]["funder_status"] == "busy_funder"
    text = str(list(rows.values()))
    assert "'W'" not in text and "'F'" not in text and "X5" not in text                  # no wallet appears in public rows


def test_funder_from_balances_and_services_are_not_links(monkeypatch):
    def fake(method, params):
        w = params[0]
        if method == "getSignaturesForAddress":
            return [{"signature": "s"}] * (1000 if w in ("BUSY", "EXCH") else 3)
        return {"transaction": {"message": {"accountKeys": ["PAYER", "NEW"]}}, "meta": {"preBalances": [5_000_000_000, 0], "postBalances": [3_999_995_000, 1_000_000_000]}}
    monkeypatch.setattr(creators, "busy", lambda w: w == "EXCH")
    assert creators.funder_of("NEW", fake) == ("PAYER", "found")
    assert creators.funder_of("BUSY", fake) == (None, "busy_wallet")
    monkeypatch.setattr(creators, "busy", lambda w: True)
    assert creators.funder_of("NEW", fake) == (None, "busy_funder")


def test_lookup_is_capped_and_stops_on_endpoint_trouble(tmp_path):
    now = dt.datetime(2026, 12, 6, tzinfo=dt.timezone.utc)
    calls = []
    n = creators.lookup(tmp_path, [f"w{i}" for i in range(50)], now, max_wallets=5, find=lambda w: (calls.append(w) or (None, "none")))
    assert n == 5 and len(calls) == 5
    assert creators.lookup(tmp_path, ["w0", "w1"], now, find=lambda w: 1 / 0) == 0   # already looked up: no calls
    def boom(w):
        raise RuntimeError("429")
    assert creators.lookup(tmp_path, ["z1", "z2"], now, find=boom) == 0
