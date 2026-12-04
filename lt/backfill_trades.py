"""One-off: first-15-minute trades for backfilled sample tokens (t0 within 72 h before capture start).

Oldest first, idempotent (skips mints already in trades_index), writes a batch every 200 tokens.
Usage: python -m lt.backfill_trades [p] [max_calls]
"""
import hashlib, json, sys, datetime as dt, pathlib
from . import cg
from .capture import LAUNCHPADS, append_csv, fetch_trades, in_sample, read_all, ts, write_rows, T_SEC

CUT_FROM = ts("2026-12-01T01:35:22Z")   # 72 h before forward capture started (prereg/labels_v1.md)


def main(p=12, max_calls=30_000, shard=0, shards=1, data=pathlib.Path("data"), priv=pathlib.Path("private")):
    first = {}
    for r in read_all(data / "launches", ["pool", "token", "dex", "pool_created_at"]):
        if r["token"] not in first or r["pool_created_at"] < first[r["token"]]["pool_created_at"]:
            first[r["token"]] = r
    done = {r["mint"] for r in read_all(data / "trades_index", ["mint"])}
    now_s = int(dt.datetime.now(dt.timezone.utc).timestamp())
    todo = sorted((r for r in first.values()
                   if r["dex"] in LAUNCHPADS and in_sample(r["token"], p) and r["token"] not in done
                   and int(hashlib.sha256(r["token"].encode()).hexdigest(), 16) // 100 % shards == shard
                   and CUT_FROM <= ts(r["pool_created_at"]) <= now_s - 7 * 3600),   # younger ones belong to live capture
                  key=lambda r: r["pool_created_at"])  # oldest first: they can be labelled soonest
    print("todo", len(todo), flush=True)
    for i in range(0, len(todo), 200):
        if cg.ok_calls() >= max_calls:
            print("STOP: call cap reached", cg.ok_calls(), flush=True)
            break
        now = dt.datetime.now(dt.timezone.utc)
        n0, trades, index = len(cg.CALLS), [], []
        for r in todo[i:i + 200]:
            t0 = ts(r["pool_created_at"])
            fetched = int(dt.datetime.now(dt.timezone.utc).timestamp())
            try:
                rows, pages, complete = fetch_trades(r["token"], t0)
            except RuntimeError as e:
                print("trades error", r["token"][:6], str(e)[:80], flush=True)
                continue
            trades += rows
            index.append({"mint": r["token"], "pool": r["pool"], "dex": r["dex"], "t0": t0, "fetched_utc": fetched,
                          "capture_lag_s": fetched - (t0 + T_SEC), "n_trades": len(rows), "pages": pages, "complete": complete})
        stamp = dt.datetime.now(dt.timezone.utc)
        for rows, folder in ((trades, priv / "trades_T"), (index, data / "trades_index"),
                             ([{**c, "params": json.dumps(c["params"], sort_keys=True)} for c in cg.CALLS[n0:]], data / "receipts")):
            if rows:
                out = folder / stamp.strftime("%Y-%m-%d")
                out.mkdir(parents=True, exist_ok=True)
                import pyarrow as pa, pyarrow.parquet as pq
                pq.write_table(pa.Table.from_pylist(rows), out / f"bt{shard}_{stamp.strftime('%H%M%S')}.parquet", compression="zstd")
        append_csv(data / "backfill_trades.csv", ["utc", "tokens", "trades", "ok_calls_total"],
                   [now.strftime("%Y-%m-%dT%H:%M:%SZ"), len(index), len(trades), cg.ok_calls()])
        print(i + len(index), len(trades), cg.ok_calls(), flush=True)


if __name__ == "__main__":
    main(*map(int, sys.argv[1:5]))
