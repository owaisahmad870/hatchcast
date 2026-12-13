"""Search index for the site: every sampled launch of the last 24 hours, one compact row each.

Row: [mint, name, symbol, launchpad, t0, live_at_15min, chance_2h or null, still_trading_2h or null, warnings]
warnings is a bit field over FLAGS (bit 0 = f1_launch_heavy ...). No wallet appears. Output: data/search.json.
"""
import json, pathlib
from .labels import is_live

FLAGS = ("f1_launch_heavy", "f2_launch_sold_out", "f3_concentrated", "f4_repeat_launcher", "f5_shared_funder",
         "f6_factory", "f7_sold_unbought", "b1_bot_heavy", "b2_mayhem")   # f6/f7: prereg/launch_history_v1.md
H = 3600


def build(feats, names, chance, y5, flags, now_s):
    rows = []
    for f in feats:
        if f["t0"] < now_s - 24 * H:
            continue
        m = f["mint"]
        t, dex, name, sym = names.get(m, (f["t0"], None, None, None))
        g = flags.get(m) or {}
        rows.append([m, name, sym, dex, f["t0"], int(is_live(f["secs_since_last_trade"])), chance.get(m), y5.get(m),
                     sum(1 << i for i, k in enumerate(FLAGS) if g.get(k))])
    rows.sort(key=lambda r: -r[4])
    return rows


def write(data, rows, updated):
    pathlib.Path(data, "search.json").write_text(json.dumps({"updated": updated, "flags": FLAGS, "rows": rows}, ensure_ascii=False,
                                                            separators=(",", ":")), encoding="utf-8", newline="\n")
