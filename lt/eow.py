"""Feature version 2 add-on (candidate 2 of prereg/model_protocol_v1.md): the last five minutes before T.

Computed offline from the private first-15-minute trades; one row per token, no wallet in the output.
Usage: python -m lt.eow --data <export of origin/data> --private private --out build/features_v2.parquet
"""
import argparse, pathlib
import numpy as np, pandas as pd

T_SEC, LAST = 900, 300
COLS = ["e_trades", "e_buyers", "e_sellers", "e_buy_usd", "e_sell_usd", "e_new_buyers", "e_ret", "e_trade_share"]


def eow(trades, index):
    """trades: frame of compact trade rows; index: frame with mint, t0. Returns one row per mint in index."""
    t = trades.merge(index[["mint", "t0"]], on="mint")
    t = t[(~t["is_anomalous"]) & (t["block_timestamp"] >= t["t0"]) & (t["block_timestamp"] <= t["t0"] + T_SEC)].copy()
    t["last"] = t["block_timestamp"] >= t["t0"] + T_SEC - LAST
    t["buy"] = t["kind"] == "buy"
    t["price"] = np.where(t["buy"], t["price_to_in_usd"], t["price_from_in_usd"])
    t = t.sort_values(["mint", "block_number", "tx16", "tx_idx"])
    first_seen = t.groupby(["mint", "tx_from_address"])["block_timestamp"].transform("min")
    t["new"] = first_seen >= t["t0"] + T_SEC - LAST                 # wallet's first trade in the window is in the last 5 min
    L = t[t["last"]]
    g = lambda frame, col, fn: frame.groupby("mint")[col].agg(fn)
    out = pd.DataFrame(index=pd.Index(index["mint"], name="mint"))
    out["e_trades"] = g(L, "kind", "size")
    out["e_buyers"] = g(L[L["buy"]], "tx_from_address", "nunique")
    out["e_sellers"] = g(L[~L["buy"]], "tx_from_address", "nunique")
    out["e_buy_usd"] = g(L[L["buy"]], "volume_in_usd", "sum")
    out["e_sell_usd"] = g(L[~L["buy"]], "volume_in_usd", "sum")
    out["e_new_buyers"] = g(L[L["buy"] & L["new"]], "tx_from_address", "nunique")
    out = out.fillna(0.0)
    px = t[t["price"] > 0]
    last_px, before = px.groupby("mint")["price"].last(), px[~px["last"]].groupby("mint")["price"].last()
    out["e_ret"] = (last_px / before - 1).reindex(out.index)         # NaN when there is no price before the last 5 min
    out["e_trade_share"] = (out["e_trades"] / t.groupby("mint")["kind"].size().reindex(out.index)).astype(float)
    return out.reset_index()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--private", default="private"); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    cols = ["mint", "block_timestamp", "block_number", "tx16", "tx_idx", "tx_from_address", "kind", "volume_in_usd",
            "price_to_in_usd", "price_from_in_usd", "is_anomalous"]
    trades = pd.concat([pd.read_parquet(f, columns=cols) for f in sorted((pathlib.Path(a.private) / "trades_T").rglob("*.parquet"))], ignore_index=True)
    index = pd.concat([pd.read_parquet(f, columns=["mint", "t0"]) for f in sorted((pathlib.Path(a.data) / "trades_index").rglob("*.parquet"))], ignore_index=True)
    out = eow(trades, index.drop_duplicates("mint"))
    pathlib.Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    out.to_parquet(a.out, index=False)
    print("tokens", len(out), "| trades read", len(trades), "| with a trade in the last 5 min:", int((out["e_trades"] > 0).sum()))


if __name__ == "__main__":
    main()
