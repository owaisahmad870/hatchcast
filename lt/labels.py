"""Outcome labels, exactly as frozen in prereg/labels_v1.md, labels_v1_1.md and y4_v1.md. Runs inside the capture job.

Raw measurements are stored; the 0/1 labels and their variants are derived from them (derive_y1, derive_alive),
so every published label can be recomputed from the public tables.
Public outputs: data/labels_y1, labels_y2, labels_y3, labels_y4, labels_y5, labels_y6, labels_y7.  Reads private/launch_w.
"""
import datetime as dt, time
from . import cg
from .capture import NET, P, T_SEC, in_sample, read_all, ts, write_rows

D_SEC = 2700           # D = t0 + 45 min
H = 3600
SETTLE = 1800          # fetch no earlier than 30 min after the label window ends
MAX_PAGES = 20
VARIANTS = {"headline": (5, 500.0), "loose": (3, 100.0), "strict": (10, 2000.0)}
# table -> (window start h, window end h, sample percent, share of the run's label time it may use up to)
# labels_y3: Y3 alive_7d, the Y2 rule on [t0 + 6 d, t0 + 7 d], 2% sub-sample, LIVE@T only; shown, never forecast
# (prereg/labels_v1.md section 6, labels_v1_2.md item 6)
# labels_y7: Y7 lasting_16h on [t0 + 12 h, t0 + 16 h], LIVE@T only, t0 >= Y7_FROM (prereg/edge_v1.md)
WINDOWS = {"labels_y5": (1, 2, P, 0.45), "labels_y6": (4, 6, P, 0.85), "labels_y7": (12, 16, P, 0.9), "labels_y2": (20, 24, 2, 0.92), "labels_y3": (144, 168, 2, 0.95)}
Y7_FROM = None         # off: set to the edge_v1 memo blockTime once the owner approves its credits (~700/day)
BATCH_EVERY = 1800     # graduation and price outcomes share one pools/multi call per 50 tokens, so they wait to fill it (16 Dec, credits)
Y4_ON = False          # paused 16 Dec (~140 credits/day): no model or page reads Y4, and its candles can still be fetched later
MONITOR_P = 1          # this sub-sample is measured for Y5/Y6 even when not LIVE@T (prereg/labels_v1_2.md item 4)


def is_live(secs_since_last_trade):
    """LIVE@T: a non-anomalous trade in the last 5 minutes before T (prereg/labels_v1_2.md item 2)."""
    return secs_since_last_trade is not None and secs_since_last_trade <= 300


def batch_due(rows, now_s):
    """True when the last batch of this table was stored BATCH_EVERY or longer ago (or never)."""
    return now_s - max((r["fetched_utc"] for r in rows), default=0) >= BATCH_EVERY


def derive_y1(row):
    """(in_population, label). Population: not graduated at D. Label: graduated in (D, t0+24h]."""
    if not row["completed"]:
        return True, 0
    if row["completed_at"] is None:
        return False, None                       # undetermined: excluded and counted
    if row["completed_at"] <= row["t0"] + D_SEC:
        return False, None                       # graduated by D: outside the population
    return True, int(row["completed_at"] <= row["t0"] + 24 * H)


def derive_alive(row, wallets_key="wallets", n=5, usd=500.0):
    """1 if thresholds met, 0 if the window was read to the end without meeting them, else None."""
    if row[wallets_key] >= n and row["usd"] >= usd:
        return 1
    return 0 if row["exhausted"] else None


derive_y2 = derive_alive


def relabel(rows, usd=500.0):
    """Y5/Y6 rows with `y` derived at `usd` from the stored raw counts (prereg/labels_v1_4.md). The stored `y` is the
    $500 rule; the labeller pages until 10 wallets and $2,000, so any threshold up to that is exact."""
    return rows if usd == 500.0 else [{**r, "y": derive_alive(r, usd=usd)} for r in rows]


def live_usd(root=None):
    """Volume threshold of the rule the live model (models/ACTIVE) is graded on: v0/v1 $500, v2 $1,000."""
    import json, pathlib
    root = pathlib.Path(root or pathlib.Path(__file__).resolve().parent.parent)
    info = root / "models" / (root / "models" / "ACTIVE").read_text().strip() / "info.json"
    return float(json.loads(info.read_text()).get("label_usd", 500.0)) if info.exists() else 500.0


def measure_alive(mint, t0, launch_w, lo_h, hi_h, get=None):
    """Page the window [t0+lo_h, t0+hi_h] newest-first until the strictest variant is met or it is exhausted."""
    get = get or cg.get
    blocks, usd, cursor, exhausted, pages = {}, 0.0, None, False, 0
    need_w, need_usd = VARIANTS["strict"]
    while pages < MAX_PAGES:
        d, _ = get(f"{NET}/tokens/{mint}/trades/range",
                   {"from": t0 + lo_h * H, "to": t0 + hi_h * H, "per_page": 300, "include_anomalous": "true", "cursor": cursor})
        pages += 1
        for r in d["data"]:
            a = r["attributes"]
            if a.get("is_anomalous"):
                continue
            usd += float(a["volume_in_usd"] or 0)
            if a["tx_from_address"] not in launch_w:
                blocks.setdefault(a["tx_from_address"], set()).add(a["block_number"])
        cursor = (d.get("meta") or {}).get("next_cursor")
        if not cursor:
            exhausted = True
            break
        if len(blocks) >= need_w and usd >= need_usd:
            break
    row = {"mint": mint, "t0": t0, "wallets": len(blocks), "wallets_2blk": sum(len(b) >= 2 for b in blocks.values()),
           "usd": round(usd, 6), "pages": pages, "exhausted": exhausted,
           "fetched_utc": int(dt.datetime.now(dt.timezone.utc).timestamp())}
    row["y"] = derive_alive(row)
    return row


def measure_y2(mint, t0, launch_w, get=None):
    row = measure_alive(mint, t0, launch_w, 20, 24, get)
    row["y2"] = row["y"]                           # the y2 table keeps its original column name
    return row


def measure_y4(mint, t0, price_T, pools, get=None):
    """Pump-and-dump outcome from 15-minute candles (prereg/y4_v1.md)."""
    get = get or cg.get
    T, end, candles = t0 + T_SEC, t0 + T_SEC + 72 * H, []
    for pool in pools:
        d, _ = get(f"{NET}/pools/{pool}/ohlcv/minute", {"aggregate": 15, "limit": 1000, "before_timestamp": end, "token": mint})
        candles += [c for c in d["data"]["attributes"]["ohlcv_list"] if T <= c[0] < end]
    peak = max((c[2] for c in candles), default=None)
    last = max(candles, key=lambda c: c[0])[4] if candles else None
    y4 = None if not price_T else int(bool(candles) and peak >= 10 * price_T and last <= 0.10 * peak)
    return {"mint": mint, "t0": t0, "price_T": price_T, "peak": peak, "last": last, "n_candles": len(candles),
            "n_pools": len(pools), "y4": y4, "fetched_utc": int(dt.datetime.now(dt.timezone.utc).timestamp())}


def measure_risk(mint, t0, pools, get=None):
    """Price-path outcomes from 1-minute candle closes (prereg/labels_v1_3.md), launch pool + official destination only.
    price_ref = close of the last candle that ended at or before T. R1 halves_2h, R1b collapse_2h, R2 doubles_2h,
    R3 pump_dump_6h. All undefined (None) when there is no candle before T."""
    get = get or cg.get
    T, end, candles = t0 + T_SEC, t0 + T_SEC + 6 * H, {}
    for pool in pools:
        d, _ = get(f"{NET}/pools/{pool}/ohlcv/minute", {"aggregate": 1, "limit": 1000, "before_timestamp": end, "token": mint})
        for c in d["data"]["attributes"]["ohlcv_list"]:
            if c[0] < end and c[4]:
                candles[(c[0], pool)] = c[4]                       # close price in USD
    order = sorted(candles.items())
    before = [v for (s, _), v in order if s + 60 <= T]
    seq = [v for (s, _), v in order if s >= T]
    two = [v for (s, _), v in order if T <= s < T + 2 * H]
    ref = before[-1] if before else None
    row = {"mint": mint, "t0": t0, "price_ref": ref, "n_candles": len(seq), "n_pools": len(pools),
           "close_2h": two[-1] if two else None, "max_2h": max(two, default=None),
           "close_6h": seq[-1] if seq else None, "max_6h": max(seq, default=None),
           "fetched_utc": int(dt.datetime.now(dt.timezone.utc).timestamp())}
    row["r1"] = int(bool(two) and two[-1] <= 0.50 * ref) if ref else None
    row["r1b"] = int(bool(two) and two[-1] <= 0.10 * ref) if ref else None
    row["r2"] = int(bool(two) and max(two) >= 2 * ref) if ref else None
    row["r3"] = int(bool(seq) and max(seq) >= 3 * ref and seq[-1] <= 0.5 * max(seq)) if ref else None
    return row


def run(data, priv, now, max_seconds=480):
    """Label every sample token whose windows have closed. Returns {table: rows written}."""
    now_s, started, done = int(now.timestamp()), time.monotonic(), {}
    spent = lambda: time.monotonic() - started
    idx = sorted(read_all(data / "trades_index", ["mint", "t0", "pool", "n_trades"]), key=lambda r: r["t0"])
    lw = {r["mint"]: set(r["wallets"]) for r in read_all(priv / "launch_w")}
    feat = read_all(data / "features_T", ["mint", "t0", "price_T", "secs_since_last_trade"])
    live = {f["mint"] for f in feat if is_live(f["secs_since_last_trade"])}
    known = {f["mint"] for f in feat}              # tokens without features yet wait for the next run

    # short-horizon windows first: they feed the headline targets and the live scorecard
    for table, (lo_h, hi_h, pct, share) in WINDOWS.items():
        have = {r["mint"] for r in read_all(data / table, ["mint"])}
        rows = []
        for r in idx:
            if spent() > max_seconds * share:
                break
            m = r["mint"]
            monitor = table in ("labels_y5", "labels_y6") and in_sample(m, MONITOR_P)
            if table == "labels_y7" and (Y7_FROM is None or r["t0"] < Y7_FROM):
                continue
            if (m in have or m not in known or not in_sample(m, pct) or not (m in live or monitor)
                    or now_s < r["t0"] + hi_h * H + SETTLE
                    or (m not in lw and r["n_trades"])):       # launch-block wallets not derived yet: next run
                continue
            try:
                rows.append(measure_y2(m, r["t0"], lw.get(m, set())) if table == "labels_y2"
                            else measure_alive(m, r["t0"], lw.get(m, set()), lo_h, hi_h))
            except RuntimeError as e:
                print(table, "error", m[:6], str(e)[:80])
        write_rows(rows, data / table, now)
        done[table] = len(rows)

    # Y1: one pools/multi call per 50 tokens
    old1 = read_all(data / "labels_y1", ["mint", "fetched_utc"])
    have1 = {r["mint"] for r in old1}
    todo = [r for r in idx if r["mint"] not in have1 and in_sample(r["mint"], P) and r["mint"] in live
            and now_s >= r["t0"] + 24 * H + SETTLE] if batch_due(old1, now_s) else []
    y1 = []
    for i in range(0, len(todo), 50):
        if spent() > max_seconds:
            break
        chunk = {r["pool"]: r for r in todo[i:i + 50]}
        try:
            d, _ = cg.get(f"{NET}/pools/multi/" + ",".join(chunk))
        except RuntimeError as e:
            print("y1 error", str(e)[:80])
            continue
        at = int(dt.datetime.now(dt.timezone.utc).timestamp())
        for p in d["data"]:
            r = chunk.get(p["attributes"]["address"])
            lp = p["attributes"].get("launchpad_details") or {}
            if not r:
                continue
            row = {"mint": r["mint"], "pool": r["pool"], "t0": r["t0"], "completed": bool(lp.get("completed")),
                   "completed_at": ts(lp["completed_at"]) if lp.get("completed_at") else None,
                   "graduation_percentage": lp.get("graduation_percentage"),
                   "destination_pool": lp.get("migrated_destination_pool_address"), "fetched_utc": at}
            row["in_population"], row["y1"] = derive_y1(row)
            y1.append(row)
    write_rows(y1, data / "labels_y1", now)
    done["labels_y1"] = len(y1)

    # Price-path outcomes R1-R3 for every LIVE@T sample token, once T + 6 h has passed. One pools/multi call per 50
    # tokens finds a graduated token's destination pool; then one candle call per pool.
    oldr = read_all(data / "labels_r", ["mint", "fetched_utc"])
    haver = {r["mint"] for r in oldr}
    todo = [r for r in idx if r["mint"] in live and r["mint"] not in haver and in_sample(r["mint"], P)
            and now_s >= r["t0"] + T_SEC + 6 * H + SETTLE] if batch_due(oldr, now_s) else []
    risk = []
    for i in range(0, len(todo), 50):
        if spent() > max_seconds + 90:
            break
        chunk = todo[i:i + 50]
        try:
            d, _ = cg.get(f"{NET}/pools/multi/" + ",".join(r["pool"] for r in chunk))
            dest = {p["attributes"]["address"]: (p["attributes"].get("launchpad_details") or {}).get("migrated_destination_pool_address")
                    for p in d["data"]}
        except RuntimeError as e:
            print("risk error", str(e)[:80])
            continue
        for r in chunk:
            if spent() > max_seconds + 90:
                break
            try:
                row = measure_risk(r["mint"], r["t0"], [p for p in (r["pool"], dest.get(r["pool"])) if p])
                risk.append({**row, "destination_pool": dest.get(r["pool"])})
            except RuntimeError as e:
                print("risk error", r["mint"][:6], str(e)[:80])
    write_rows(risk, data / "labels_r", now)
    done["labels_r"] = len(risk)

    # Y4 on the 2% sub-sample, once T + 72 h has passed and the Y1 row (destination pool) exists
    have4 = {r["mint"] for r in read_all(data / "labels_y4", ["mint"])}
    dest = {r["mint"]: r for r in read_all(data / "labels_y1", ["mint", "pool", "destination_pool"])}
    y4 = []
    for f in feat if Y4_ON else []:
        if spent() > max_seconds + 30:
            break
        m = f["mint"]
        if m in have4 or m not in dest or m not in live or not in_sample(m, 2) or now_s < f["t0"] + T_SEC + 72 * H + SETTLE:
            continue
        try:
            y4.append(measure_y4(m, f["t0"], f["price_T"], [p for p in (dest[m]["pool"], dest[m]["destination_pool"]) if p]))
        except RuntimeError as e:
            print("y4 error", m[:6], str(e)[:80])
    write_rows(y4, data / "labels_y4", now)
    done["labels_y4"] = len(y4)
    return done
