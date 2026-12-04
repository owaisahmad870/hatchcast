"""Day-0 backfill: enumerate pools created up to 120 h ago, one megafilter 1-hour age window at a time.

Enumeration only (no outcomes). Windows are walked from young to old, so a pool that ages across a
window edge while we page is caught by the next window. Usage: python -m lt.backfill [first_h] [last_h]
"""
import collections, json, sys, datetime as dt, pathlib
import pyarrow as pa, pyarrow.parquet as pq
from . import cg
from .capture import append_csv, pool_rows, read_all


def main(first=3, last=120, data=pathlib.Path("data")):
    known = {r["pool"] for r in read_all(data / "launches", ["pool"])}
    for h in range(first, last):
        now = dt.datetime.now(dt.timezone.utc)
        now_iso, n0 = now.strftime("%Y-%m-%dT%H:%M:%SZ"), len(cg.CALLS)
        rows, served, page = [], collections.Counter(), 0
        while True:
            page += 1
            d, _ = cg.get("/onchain/pools/megafilter", {
                "networks": "solana", "sort": "pool_created_at_desc", "include": "base_token",
                "pool_created_hour_min": h, "pool_created_hour_max": h + 1, "page": page})
            if not d["data"]:
                break
            for r in pool_rows(d, "backfill", now_iso):
                served[r["dex"]] += 1
                if r["pool"] not in known:
                    known.add(r["pool"])
                    rows.append(r)
        out = data / "launches" / now.strftime("%Y-%m-%d")
        out.mkdir(parents=True, exist_ok=True)
        stamp = f"bf_h{h:03d}_{now.strftime('%H%M%S')}"
        if rows:
            pq.write_table(pa.Table.from_pylist(rows), out / f"{stamp}.parquet", compression="zstd")
        rec = data / "receipts" / now.strftime("%Y-%m-%d")
        rec.mkdir(parents=True, exist_ok=True)
        pq.write_table(pa.Table.from_pylist([{**c, "params": json.dumps(c["params"], sort_keys=True)}
                                             for c in cg.CALLS[n0:]]), rec / f"{stamp}.parquet", compression="zstd")
        append_csv(data / "backfill_hours.csv",
                   ["run_utc", "age_h_min", "age_h_max", "pages", "rows_served", "new_pools", "by_dex"],
                   [now_iso, h, h + 1, page, sum(served.values()), len(rows), json.dumps(served, sort_keys=True)])
        print(h, page, sum(served.values()), len(rows), flush=True)


if __name__ == "__main__":
    main(*map(int, sys.argv[1:3]))
