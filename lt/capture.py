"""Capture job: enumerate new Solana pools, fetch as-live T-window trades for the sample.

Gap tolerant: every run pages back until it meets pools it already has.
Public outputs (data branch):   launches/, trades_index/, receipts/, credits.csv
Private outputs (private repo): trades_T/  (compact per-trade rows; never published)

Usage: python -m lt.capture [--sweep] [--no-trades] [--data data] [--private private]
"""
import argparse, csv, hashlib, json, os, time, datetime as dt, pathlib
import pyarrow as pa, pyarrow.parquet as pq
from . import cg

NET = "/onchain/networks/solana"
# Pools on these dexes are launch pools. pumpswap / meteora-damm-v2 etc. are migration
# destinations: a token first seen there is left-censored and not in the cohort.
LAUNCHPADS = {"pump-fun", "meteora-dbc", "stonkfun", "letsbonk-fun", "raydium-launchlab", "bags-fm",
              "moonshot", "moonit"}  # verified 4 Dec: pools on these return launchpad_details (prereg/labels_v1.md)
DAILY_CAP = 18_000   # our own ok calls per UTC day (all jobs); the plan is <= 18k/day through 22 Dec
ONE_OFF_CAP = {"2026-12-04": 45_000, "2026-12-05": 30_000}   # label backlog of the 72 h backfill (logged in the ledger)
RESERVE = 30_000     # never spend the key's last credits
P = 12            # sample percent, fixed by prereg/labels_v1_2.md; changing it needs a new memo
T_SEC = 900       # decision time T = t0 + 15 min
SETTLE = 120      # fetch trades no earlier than T + 2 min (indexing lag)
MAX_LATE = 6 * 3600   # a token whose T passed longer ago is not an "as-live" fetch: skipped here, left to backfill
SNAP_AGE = (600, 1500)  # snapshot a token once, when it is 10-25 min old (T is at 15 min)
INFO_P = 0            # token-info snapshots are off since 4 Dec (credit budget); set to 2 to resume
SNAP_ON = False      # snap_T pool snapshots are off since 9 Dec (~1,080 credits/day; no model, label or page reads them); True to resume
MAX_PAGES_ENUM = 400
MAX_PAGES_TRADES = 40


def ts(s):
    return int(dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def in_sample(mint, p=P):
    return int(hashlib.sha256(mint.encode()).hexdigest(), 16) % 100 < p


def read_all(folder, columns=None):
    """All rows of a table folder. Files are read one by one and unified, because a small file whose
    column is entirely null gets a null type that a single dataset schema cannot absorb."""
    files = sorted(pathlib.Path(folder).rglob("*.parquet"))
    if not files:
        return []
    return pa.concat_tables([pq.read_table(f, columns=columns) for f in files], promote_options="permissive").to_pylist()


def write_rows(rows, folder, now):
    if not rows:
        return
    out = pathlib.Path(folder) / now.strftime("%Y-%m-%d")
    out.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(rows), out / (now.strftime("%H%M%S") + ".parquet"), compression="zstd")


def append_csv(path, header, row):
    fresh = not path.exists()
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        if fresh:
            w.writerow(header)
        w.writerow(row)


def pool_rows(page, source, now_iso):
    toks = {t["id"]: t["attributes"] for t in page.get("included", []) if t["type"] == "token"}
    for r in page["data"]:
        a, rel = r["attributes"], r["relationships"]
        base = rel["base_token"]["data"]["id"]
        tok = toks.get(base, {})
        yield {"pool": a["address"], "token": base.split("_", 1)[1],
               "quote": rel["quote_token"]["data"]["id"].split("_", 1)[1], "dex": rel["dex"]["data"]["id"],
               "pool_created_at": a["pool_created_at"], "first_seen_utc": now_iso, "source": source,
               "token_name": tok.get("name"), "token_symbol": tok.get("symbol")}


def enumerate_pools(known, source, now_iso, until=None, seen=None):
    """Page newest-first until a whole page is already known (or, with `until`, until pools older
    than that ISO time appear). Returns new rows; `seen` collects every (pool, created_at) served."""
    path, params = (NET + "/new_pools", {"include": "base_token"}) if source == "new_pools" else \
        ("/onchain/pools/megafilter", {"networks": "solana", "sort": "pool_created_at_desc",
                                       "pool_created_hour_max": 6, "include": "base_token"})
    new = []
    for page in range(1, MAX_PAGES_ENUM + 1):
        d, _ = cg.get(path, {**params, "page": page})
        rows = [r for r in pool_rows(d, source, now_iso) if r["pool"] not in known]
        for r in rows:
            known.add(r["pool"])
        new += rows
        if seen is not None:
            seen.update((r["attributes"]["address"], r["attributes"]["pool_created_at"]) for r in d["data"])
        if not d["data"]:
            break
        if (d["data"][-1]["attributes"]["pool_created_at"] < until) if until else not rows:
            break
    return new


def fetch_trades(mint, t0):
    """All trades of a token in [t0, t0+T]. Returns (rows, pages, complete)."""
    rows, cursor = [], None
    for page in range(1, MAX_PAGES_TRADES + 1):
        d, _ = cg.get(f"{NET}/tokens/{mint}/trades/range",
                      {"from": t0, "to": t0 + T_SEC, "per_page": 300, "include_anomalous": "true", "cursor": cursor})
        for r in d["data"]:
            a = r["attributes"]
            other = a["to_token_address"] if a["from_token_address"] == mint else a["from_token_address"]
            # tx16 = first 16 chars of the tx hash: with block_number it identifies the tx; full hashes cost 64 B/trade
            rows.append({"mint": mint, "tx_idx": int(r["id"].rsplit("_", 2)[1]), "block_number": a["block_number"],
                         "block_timestamp": ts(a["block_timestamp"]), "tx16": a["tx_hash"][:16],
                         "tx_from_address": a["tx_from_address"], "kind": a["kind"], "other_token": other,
                         "from_token_amount": float(a["from_token_amount"]), "to_token_amount": float(a["to_token_amount"]),
                         "price_from_in_usd": float(a["price_from_in_usd"] or "nan"),
                         "price_to_in_usd": float(a["price_to_in_usd"] or "nan"),
                         "volume_in_usd": float(a["volume_in_usd"] or "nan"),
                         "pool_address": a["pool_address"], "pool_dex": a["pool_dex"],
                         "is_anomalous": bool(a.get("is_anomalous"))})
        cursor = (d.get("meta") or {}).get("next_cursor")
        if not cursor:
            return rows, page, True
    return rows, MAX_PAGES_TRADES, False


def snapshots(cohort, priv, now, info=True):
    """Point-in-time state near T for a later model version (never fed to v1). Private repo only.

    snap_T: one pools/multi row per sample token aged SNAP_AGE (once per token).
    info_T: tokens/{mint}/info for the INFO_P% sub-sample (1 credit per token, so a smaller fixed sample).
    The raw attributes are kept as JSON; age_s says how far from t0 the snapshot was taken.
    """
    now_s, now_iso = int(now.timestamp()), now.strftime("%Y-%m-%dT%H:%M:%SZ")
    seen = {r["mint"] for r in read_all(priv / "snap_T", ["mint"])}
    due = [r for r in cohort if r["token"] not in seen and SNAP_AGE[0] <= now_s - ts(r["pool_created_at"]) <= SNAP_AGE[1]]
    snaps, infos = [], []
    for i in range(0, len(due), 50):
        chunk = {r["pool"]: r for r in due[i:i + 50]}
        try:
            d, _ = cg.get(f"{NET}/pools/multi/" + ",".join(chunk))
        except RuntimeError as e:
            print("snap error", str(e)[:80])
            continue
        at = int(dt.datetime.now(dt.timezone.utc).timestamp())
        for p in d["data"]:
            r = chunk.get(p["attributes"]["address"])
            if r:
                snaps.append({"mint": r["token"], "pool": r["pool"], "snap_utc": at,
                              "age_s": at - ts(r["pool_created_at"]), "attrs": json.dumps(p["attributes"], sort_keys=True)})
    for r in due if info else []:
        if not in_sample(r["token"], INFO_P):
            continue
        try:
            d, _ = cg.get(f"{NET}/tokens/{r['token']}/info")
        except RuntimeError as e:
            print("info error", r["token"][:6], str(e)[:80])
            continue
        at = int(dt.datetime.now(dt.timezone.utc).timestamp())
        infos.append({"mint": r["token"], "info_utc": at, "age_s": at - ts(r["pool_created_at"]),
                      "attrs": json.dumps(d["data"]["attributes"], sort_keys=True)})
    write_rows(snaps, priv / "snap_T", now)
    write_rows(infos, priv / "info_T", now)
    return len(snaps), len(infos)


def compact(table_dir, today, rows_per_part=400_000):
    """Merge each finished UTC day's per-run files into a few part files. Returns files merged.

    Only day folders older than `today` are touched (nothing writes to them any more). The merged
    parts are written and row-counted before any small file is deleted. Parts stay far below
    GitHub's 100 MB file limit (trades are ~68 bytes a row).
    """
    merged = 0
    table_dir = pathlib.Path(table_dir)
    for day in sorted(p for p in table_dir.glob("*") if p.is_dir() and p.name < today):
        small = sorted(f for f in day.glob("*.parquet") if not f.name.startswith("part-"))
        if len(small) < 2:
            continue
        table = pa.concat_tables([pq.read_table(f) for f in small], promote_options="permissive")
        start = len(list(day.glob("part-*.parquet")))
        parts = []
        for k, off in enumerate(range(0, table.num_rows, rows_per_part)):
            parts.append(day / f"part-{start + k:03d}.parquet")
            pq.write_table(table.slice(off, rows_per_part), parts[-1], compression="zstd")
        if sum(pq.read_metadata(f).num_rows for f in parts) != table.num_rows:
            raise RuntimeError(f"compaction row count mismatch in {day}")
        for f in small:
            f.unlink()
        merged += len(small)
    return merged


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sweep", action="store_true", help="force the megafilter recapture sweep (default: once a day)")
    ap.add_argument("--no-trades", action="store_true")
    ap.add_argument("--max-tokens", type=int, default=600, help="cap on trade fetches per run")
    ap.add_argument("--data", default="data")
    ap.add_argument("--private", default="private")
    a = ap.parse_args()
    data, priv = pathlib.Path(a.data), pathlib.Path(a.private)
    now = dt.datetime.now(dt.timezone.utc)
    now_iso, now_s = now.strftime("%Y-%m-%dT%H:%M:%SZ"), int(now.timestamp())
    key0 = cg.credits()

    launches = read_all(data / "launches", ["pool", "token", "dex", "pool_created_at"])
    known = {r["pool"] for r in launches}
    new = enumerate_pools(known, "new_pools", now_iso)
    n_np = len(new)
    sf = data / "state.json"
    state = json.loads(sf.read_text()) if sf.exists() else {}
    iso = lambda s: dt.datetime.fromtimestamp(s, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if a.sweep or now_s - ts(state.get("last_sweep", iso(0))) >= 24 * 3600:  # audit sample: 1 h window once a day (budget; was 12 h until 16 Dec)
        # Capture-recapture: megafilter is paged over a whole window, whatever new_pools already found.
        lo, hi = max(state.get("last_sweep", ""), iso(now_s - 3600)), iso(now_s - 300)
        seen = set()
        via_np = {r["pool"] for r in launches + new if lo <= r["pool_created_at"] < hi}
        new += enumerate_pools(known, "megafilter", now_iso, until=lo, seen=seen)
        via_mf = {p for p, c in seen if lo <= c < hi}
        append_csv(data / "coverage.csv", ["utc", "window_from", "window_to", "n_new_pools", "n_megafilter", "n_both"],
                   [now_iso, lo, hi, len(via_np), len(via_mf), len(via_np & via_mf)])
        state["last_sweep"] = hi
        sf.write_text(json.dumps(state))
    write_rows(new, data / "launches", now)
    launches += new

    # Budget governor: enumeration always runs (cheap, and a gap loses launches for good); trade fetches
    # pause when today's own calls pass the cap or the key is near empty. A pause is logged, never silent.
    cf = data / "credits.csv"
    today = sum(int(x["ok_calls"]) for x in csv.DictReader(cf.open())
                if x["utc"][:10] == now_iso[:10]) if cf.exists() else 0
    low = key0["current_remaining_monthly_calls"] < RESERVE
    capped = low or today + cg.ok_calls() >= ONE_OFF_CAP.get(now_iso[:10], DAILY_CAP)
    # Live trade fetches feed the forecasts and cannot be redone "as live", so only the reserve stops them.
    # Labels and token-info snapshots can wait a day, so the daily cap pauses those first.
    if capped:
        print(f"GOVERNOR: {'trade fetches, ' if low else ''}labels and info paused "
              f"(own calls today {today}, key remaining {key0['current_remaining_monthly_calls']})")
    first = {}  # token -> its earliest known pool
    for r in launches:
        if r["token"] not in first or r["pool_created_at"] < first[r["token"]]["pool_created_at"]:
            first[r["token"]] = r
    cohort = [r for r in first.values() if r["dex"] in LAUNCHPADS and in_sample(r["token"])]
    n_snap = n_info = 0
    if SNAP_ON and not a.no_trades and not low:
        # Before the slow trade fetches, so the snapshot lands as close to T as the run allows.
        n_snap, n_info = snapshots(cohort, priv, now, info=not capped)
    n_tok = n_trades = 0
    if not a.no_trades and not low:
        done = {r["mint"] for r in read_all(data / "trades_index", ["mint"])}
        todo = sorted((r for r in cohort
                       if r["token"] not in done
                       and SETTLE <= now_s - (ts(r["pool_created_at"]) + T_SEC) <= MAX_LATE),
                      key=lambda r: r["pool_created_at"], reverse=True)[:a.max_tokens]   # freshest first: forecasts wait on them
        trades, index = [], []
        started = time.monotonic()
        for r in todo:
            if time.monotonic() - started > 600:  # stay well inside the job timeout; the rest waits for the next run
                break
            t0 = ts(r["pool_created_at"])
            fetched = int(dt.datetime.now(dt.timezone.utc).timestamp())
            try:
                rows, pages, complete = fetch_trades(r["token"], t0)
            except RuntimeError as e:  # one bad token must not lose the batch
                print("trades error", r["token"][:6], str(e)[:80])
                continue
            trades += rows
            index.append({"mint": r["token"], "pool": r["pool"], "dex": r["dex"], "t0": t0, "fetched_utc": fetched,
                          "capture_lag_s": fetched - (t0 + T_SEC), "n_trades": len(rows), "pages": pages,
                          "complete": complete})
        write_rows(trades, priv / "trades_T", now)
        write_rows(index, data / "trades_index", now)
        n_tok, n_trades = len(index), len(trades)

    from . import features, labels            # imported here: both import this module
    n_feat = features.sync(data, priv, now) if not a.no_trades else 0
    # Forecasts go out before the slower label work: each must be on Solana within 45 minutes of launch.
    n_fc, meta = 0, None
    if not a.no_trades and (pathlib.Path(__file__).resolve().parent.parent / "models" / "ACTIVE").exists():
        try:
            from . import predict
            n_fc, meta = predict.run(data, priv, now, do_memo=bool(os.environ.get("SOLANA_MEMO_KEY")))
        except Exception as e:                    # a forecast failure must not stop capture or labels
            print("forecast job failed:", repr(e)[:300])
    print(f"forecasts {n_fc} | memo {(meta or {}).get('memo_sig') and meta['memo_sig'][:12]} blockTime {(meta or {}).get('block_time')}")
    n_lab = labels.run(data, priv, now, max_seconds=300) if not (a.no_trades or capped) else {}
    print(f"features {n_feat} | labels {n_lab}")
    try:
        from . import score
        card = score.run(data, now)
        print("scorecard:", {k: (v["forecasts"], v["counted"]) for k, v in card["models"].items()})
    except Exception as e:
        print("scoring job failed:", repr(e)[:300])
    if now_s - ts(state.get("last_themes", iso(0))) >= 900:        # themes move slowly: every 15 minutes is enough
        try:
            from . import themes
            doc = themes.run(data, now)
            state["last_themes"] = now_iso
            sf.write_text(json.dumps(state))
            print("themes: surging", [t["theme"] for t in doc["surging"][:5]])
        except Exception as e:
            print("themes job failed:", repr(e)[:300])
    try:
        from . import feed
        ev = feed.run(data, now)
        print("pulse events (24 h):", len(ev))
    except Exception as e:
        print("pulse job failed:", repr(e)[:300])
    try:                                          # display only; a failure here must never touch the run
        from . import market
        print("market: refreshed %d, listed %d" % market.run(data, now, budget_ok=not capped))
    except Exception as e:
        print("market job failed:", repr(e)[:300])
    try:                                          # after the memo and everything else: public RPC trouble must cost nothing
        from . import creators
        lv = json.loads((data / "live.json").read_text(encoding="utf-8")).get("forecasts", []) if (data / "live.json").exists() else []
        print("launch wallets: funder lookups %d, flag rows %d" % creators.run(data, priv, now, [f["mint"] for f in lv]))
    except Exception as e:
        print("launch-wallet job failed:", repr(e)[:300])
    try:                                          # launch-wallet history, factories, seller checks (lt/launchers.py); display only
        from . import launchers
        lv2 = json.loads((data / "live.json").read_text(encoding="utf-8")).get("forecasts", []) if (data / "live.json").exists() else []
        print("launch history: new rows %d, handoff lookups %d" % launchers.run(data, priv, now, [f["mint"] for f in lv2]))
    except Exception as e:
        print("launch-history job failed:", repr(e)[:300])
    try:                                          # bot share of early trading, busiest bots (lt/bots.py); display only
        from . import bots
        print("bot share: new rows %d, bots table rebuilt %s" % bots.run(data, priv, now))
    except Exception as e:
        print("bot-share job failed:", repr(e)[:300])
    try:                                          # what moves the model's chance (lt/signals.py); display only
        from . import predict, signals
        m = predict.load_model()
        print("signals: charts rebuilt on %d forecasts" % signals.run(data, now, m["sha256"], m["features"]))
    except Exception as e:
        print("signals job failed:", repr(e)[:300])

    write_rows([{**c, "params": json.dumps(c["params"], sort_keys=True)} for c in cg.CALLS if c["path"] != "/key"],
               data / "receipts", now)
    key1 = cg.credits()
    append_csv(data / "credits.csv", ["utc", "job", "ok_calls", "key_total_before", "key_total_after", "key_remaining_after"],
               [now_iso, "capture-low" if low else "capture-capped" if capped else "capture", cg.ok_calls(), key0["current_total_monthly_calls"],
                key1["current_total_monthly_calls"], key1["current_remaining_monthly_calls"]])
    print(f"new pools {len(new)} (new_pools {n_np}) | sampled tokens {n_tok} trades {n_trades} | snaps {n_snap} infos {n_info}"
          f" | ok calls {cg.ok_calls()} | remaining {key1['current_remaining_monthly_calls']}")
    for root, tables in ((data, ("launches", "trades_index", "receipts", "features_T", "labels_y1", "labels_y2", "labels_y4", "labels_y5", "labels_y6", "labels_y7", "labels_r", "signals")), (priv, ("trades_T", "snap_T", "info_T", "launch_w", "buyers", "buyers_done"))):
        for table in tables:
            n = compact(root / table, now.strftime("%Y-%m-%d"))
            if n:
                print(f"compacted {table}: {n} files merged")


if __name__ == "__main__":
    main()
