"""Outcome labels, exactly as frozen in prereg/labels_v1.md. Runs inside the capture job.

Raw measurements are stored; the 0/1 labels and their variants are derived from them (derive_y1, derive_y2),
so every published label can be recomputed from the public tables.
Public outputs: data/labels_y1, data/labels_y2.  Reads private/launch_w (launch-block wallets).
"""
import datetime as dt, time
from . import cg
from .capture import NET, T_SEC, read_all, ts, write_rows

D_SEC = 2700           # D = t0 + 45 min
H = 3600
SETTLE = 1800          # fetch no earlier than 30 min after the label window ends
Y2_MAX_PAGES = 20
VARIANTS = {"y2": (5, 500.0), "y2_loose": (3, 100.0), "y2_strict": (10, 2000.0)}


def derive_y1(row):
    """(in_population, label). Population: not graduated at D. Label: graduated in (D, t0+24h]."""
    if not row["completed"]:
        return True, 0
    if row["completed_at"] is None:
        return False, None                       # undetermined: excluded and counted
    if row["completed_at"] <= row["t0"] + D_SEC:
        return False, None                       # graduated by D: outside the population
    return True, int(row["completed_at"] <= row["t0"] + 24 * H)


def derive_y2(row, wallets_key="wallets", n=5, usd=500.0):
    """1 if thresholds met, 0 if the window was read to the end without meeting them, else None."""
    if row[wallets_key] >= n and row["usd"] >= usd:
        return 1
    return 0 if row["exhausted"] else None


def measure_y2(mint, t0, launch_w, get=None):
    """Page the window [t0+20h, t0+24h] newest-first until the strictest variant is met or it is exhausted."""
    get = get or cg.get
    blocks, usd, cursor, exhausted, pages = {}, 0.0, None, False, 0
    need_w, need_usd = VARIANTS["y2_strict"]
    while pages < Y2_MAX_PAGES:
        d, _ = get(f"{NET}/tokens/{mint}/trades/range",
                   {"from": t0 + 20 * H, "to": t0 + 24 * H, "per_page": 300, "include_anomalous": "true", "cursor": cursor})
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
    row["y2"] = derive_y2(row)
    return row


def run(data, priv, now, max_seconds=480):
    """Label every sample token whose windows have closed. Returns (n_y1, n_y2)."""
    now_s, started = int(now.timestamp()), time.monotonic()
    idx = [r for r in read_all(data / "trades_index", ["mint", "t0", "pool", "n_trades"])
           if now_s >= r["t0"] + 24 * H + SETTLE]
    if not idx:
        return 0, 0
    idx.sort(key=lambda r: r["t0"])

    have1 = {r["mint"] for r in read_all(data / "labels_y1", ["mint"])}
    y1 = []
    todo = [r for r in idx if r["mint"] not in have1]
    for i in range(0, len(todo), 50):
        if time.monotonic() - started > max_seconds / 4:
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

    have2 = {r["mint"] for r in read_all(data / "labels_y2", ["mint"])}
    lw = {r["mint"]: set(r["wallets"]) for r in read_all(priv / "launch_w")}
    y2 = []
    for r in idx:
        if time.monotonic() - started > max_seconds:
            break
        if r["mint"] in have2 or (r["mint"] not in lw and r["n_trades"]):
            continue                              # launch-block wallets not derived yet: next run
        try:
            y2.append(measure_y2(r["mint"], r["t0"], lw.get(r["mint"], set())))
        except RuntimeError as e:
            print("y2 error", r["mint"][:6], str(e)[:80])
    write_rows(y2, data / "labels_y2", now.replace(microsecond=0))
    return len(y1), len(y2)
