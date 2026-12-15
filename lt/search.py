"""Search index for the site: every sampled launch of the last 24 hours, one compact row each.

Row: [mint, name, symbol, launchpad, t0, live_at_15min, chance_2h or null, still_trading_2h or null, warnings, first_trade_price or null]
warnings is a bit field over FLAGS (bit 0 = f1_launch_heavy ...). Output: data/search.json.
"""
import json, pathlib
from .labels import is_live

FLAGS = ("f1_launch_heavy", "f2_launch_sold_out", "f3_concentrated", "f4_repeat_launcher", "f5_shared_funder",
         "f6_factory", "f7_sold_unbought", "b1_bot_heavy", "b2_mayhem")   # f6/f7: prereg/launch_history_v1.md
H = 3600


def busiest(rows, detail):
    """{mint: [wallet or null, share of trades, average $ a trade, is the launch wallet]} for coins with bot volume or a
    listed bot as busiest wallet. The wallet is null unless listed or the launch wallet (lt/bots.py decides)."""
    out = {}
    for m in (r[0] for r in rows):
        g = detail.get(m) or {}
        if g.get("b1_bot_heavy") or (g.get("top_wallet") and not g.get("top_is_launch")):
            out[m] = [g.get("top_wallet"), g.get("top_share"), g.get("top_avg_usd"), bool(g.get("top_is_launch"))]
    return out


def build(feats, names, chance, y5, flags, now_s, p0=None):
    rows = []
    for f in feats:
        if f["t0"] < now_s - 24 * H:
            continue
        m = f["mint"]
        t, dex, name, sym = names.get(m, (f["t0"], None, None, None))
        g = flags.get(m) or {}
        rows.append([m, name, sym, dex, f["t0"], int(is_live(f["secs_since_last_trade"])), chance.get(m), y5.get(m),
                     sum(1 << i for i, k in enumerate(FLAGS) if g.get(k)), (p0 or {}).get(m)])
    rows.sort(key=lambda r: -r[4])
    return rows


def write(data, rows, updated, top=None):
    pathlib.Path(data, "search.json").write_text(json.dumps({"updated": updated, "flags": FLAGS, "rows": rows, "top": top or {}}, ensure_ascii=False,
                                                            separators=(",", ":")), encoding="utf-8", newline="\n")
