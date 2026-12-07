"""Dataset builder: one row per sample token, every feature computed as of T = t0 + 15 min.

The same code builds training rows (batch) and a live row: a value may depend only on records that
existed at T. tests/test_dataset.py deletes everything after T and checks the row does not change.

Inputs  (public data branch): launches, trades_index, features_T, labels_y1, labels_y2
        (private repo):       buyers (one row per buying wallet), context/sol_hourly
Output: <out>/v1.parquet + manifest.json. No wallet address ever reaches the output.
Usage:  python -m lt.dataset --data <export of origin/data> --private private --out <dir> [--fetch-sol] [--open-vault]
"""
import argparse, bisect, collections, hashlib, json, math, pathlib, statistics, unicodedata, datetime as dt
import pyarrow as pa, pyarrow.parquet as pq
from .capture import LAUNCHPADS, P as SAMPLE_P, T_SEC, in_sample, read_all, ts
from .features import FEATURE_VERSION
from .labels import derive_y2, is_live, relabel

H = 3600
CAPTURE_START = ts("2026-12-04T01:35:22Z")
BACKFILL_FROM = CAPTURE_START - 72 * H          # prereg/labels_v1.md section 2
FORWARD_FROM = ts("2026-12-03T23:00:00Z")       # first full clock hour enumerated by forward capture
VAULT_FROM = ts("2026-12-06T06:00:00Z")         # labels at or after this t0 stay hidden until the vault is opened once
# A label is usable in another token's features or baselines only if its t0 + lag <= that token's T (prereg v1.1 item 7)
LAG = {"y1": 24 * H + 1800, "grad": 24 * H + 1800, "y5": 2 * H + 1800, "y6": 6 * H + 1800}
RT = ("r1", "r1b", "r2", "r3")             # price-path outcomes (prereg/labels_v1_3.md); label lag 6 h 45 min after t0
LAG.update({t: 6 * H + 2700 for t in RT})
SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
SHRINK = 5.0                                    # Beta prior strength for wallet outcome rates
B0_MIN_N = 30

NON_FEATURES = ["mint", "t0", "dex_id", "is_backfill", "capture_lag_s", "complete", "active_at_T", "live_at_T", "monitor",
                "vault", "hist_hours",
                "y1", "y1_in_population", "y2", "y5", "y5_loose", "y5_strict", "y6", "y6_loose", "y6_strict",
                "b0_y1", "b0_y1_n", "b0_y5", "b0_y5_n", "b0_y6", "b0_y6_n",
                "r1", "r1b", "r2", "r3", "b0_r1", "b0_r1_n", "b0_r1b", "b0_r1b_n", "b0_r2", "b0_r2_n", "b0_r3", "b0_r3_n"]


def norm(s):
    return unicodedata.normalize("NFKC", s or "").strip().lower()


class Series:
    """Events sorted by time with prefix sums, so any [lo, hi] time range is two bisects."""

    def __init__(self, rows, keys):
        rows = sorted(rows, key=lambda r: r[0])
        self.t = [r[0] for r in rows]
        self.pre = {k: [0.0] for k in keys}
        for r in rows:
            for k, v in zip(keys, r[1:]):
                self.pre[k].append(self.pre[k][-1] + (v or 0))

    def rng(self, lo, hi):
        """Index range of events with lo <= time <= hi."""
        return bisect.bisect_left(self.t, lo), bisect.bisect_right(self.t, hi)

    def total(self, k, a, b):
        return self.pre[k][b] - self.pre[k][a]


def accepted_hours(pool_times):
    """prereg section 7: backfilled clock hours whose pool count is >= 60% of the same hour's median on other days.
    Returns (accepted, rejected) sets of hour-start timestamps before FORWARD_FROM."""
    counts = collections.Counter(t // H * H for t in pool_times if t < FORWARD_FROM)
    if not counts:
        return set(), set()
    hours = [h for h in range(min(counts) + H, FORWARD_FROM, H)]      # the first, partial hour is dropped
    ok, bad = set(), set()
    for h in hours:
        others = [counts.get(o, 0) for o in hours if o != h and (o - h) % (24 * H) == 0]
        (ok if not others or counts.get(h, 0) >= 0.6 * statistics.median(others) else bad).add(h)
    return ok, bad


def load(data, priv, label_usd=500.0):
    """label_usd: volume threshold of the Y5/Y6 rule (prereg/labels_v1_4.md); B0 and wallet outcome rates follow it."""
    data, priv = pathlib.Path(data), pathlib.Path(priv)
    return {"launches": read_all(data / "launches", ["pool", "token", "quote", "dex", "pool_created_at", "token_name", "token_symbol"]),
            "index": read_all(data / "trades_index", ["mint", "t0", "pool", "capture_lag_s", "complete"]),
            "features": read_all(data / "features_T"),
            "y1": read_all(data / "labels_y1"), "y2": read_all(data / "labels_y2"),
            "y5": relabel(read_all(data / "labels_y5"), label_usd), "y6": relabel(read_all(data / "labels_y6"), label_usd),
            "r": read_all(data / "labels_r", ["mint", *RT]),
            "buyers": read_all(priv / "buyers"),
            "sol": sorted((r["ts"], r["price"]) for r in read_all(priv / "context"))}


def prepare(tb, accepted=None):
    """Index the tables for as-of lookups and apply the frozen cohort and sample rules."""
    pools = {}
    for r in tb["launches"]:
        pools.setdefault(r["pool"], {**r, "t": ts(r["pool_created_at"])})
    first = {}
    for r in pools.values():
        if r["token"] not in first or r["t"] < first[r["token"]]["t"]:
            first[r["token"]] = r
    all_t = sorted(r["t"] for r in pools.values())
    if accepted is None:
        accepted, rejected = accepted_hours(all_t)
    else:
        rejected = set()
    drops, cohort = collections.Counter(), {}
    feats = {f["mint"]: f for f in tb["features"]}
    for x in tb["index"]:
        m, f = x["mint"], first.get(x["mint"])
        why = ("no_launch_row" if f is None else "earliest_pool_mismatch" if f["pool"] != x["pool"] or f["t"] != x["t0"]
               else "not_launchpad" if f["dex"] not in LAUNCHPADS else "outside_sample" if not in_sample(m, SAMPLE_P)
               else "before_72h_cutoff" if x["t0"] < BACKFILL_FROM
               else "rejected_backfill_hour" if x["t0"] < FORWARD_FROM and x["t0"] // H * H not in accepted
               else "no_features" if m not in feats
               else "feature_version" if (feats[m].get("fv") or 1) != FEATURE_VERSION else None)
        if why:
            drops[why] += 1
        else:
            cohort[m] = {**x, **f}
    y1 = {r["mint"]: r for r in tb["y1"] if r["mint"] in cohort}
    y2 = {r["mint"]: r for r in tb["y2"] if r["mint"] in cohort}
    y5 = {r["mint"]: r for r in tb["y5"] if r["mint"] in cohort}
    y6 = {r["mint"]: r for r in tb["y6"] if r["mint"] in cohort}
    rk = {r["mint"]: r for r in tb.get("r", []) if r["mint"] in cohort}
    live = {m for m in cohort if is_live(feats[m].get("secs_since_last_trade"))}
    # every label history (B0 and wallet outcome rates) uses LIVE@T tokens only: prereg/labels_v1_2.md item 5
    val = lambda r: (r["y"], 1) if r and r["y"] is not None and r["mint"] in live else (None, 0)
    grad = lambda r: int(bool(r["completed"] and r["completed_at"] is not None and r["completed_at"] <= r["t0"] + 24 * H))
    lab = collections.defaultdict(list)          # dex (and "*") -> label events at the token's t0
    for m, c in cohort.items():
        a = y1.get(m) if m in live else None
        ev = (c["t0"], a["y1"] if a and a["in_population"] else None, int(bool(a and a["in_population"])),
              *val(y5.get(m)), *val(y6.get(m)), grad(a) if a else None, int(bool(a)),
              *[x for t in RT for x in ((rk[m][t], 1) if m in rk and m in live and rk[m][t] is not None else (None, 0))])
        lab[c["dex"]].append(ev); lab["*"].append(ev)
    keys = ["y1", "n_y1", "y5", "n_y5", "y6", "n_y6", "grad", "n_grad", *[k for t in RT for k in (t, "n_" + t)]]
    by_wallet, by_mint = collections.defaultdict(list), collections.defaultdict(list)
    for b in tb["buyers"]:
        if b["mint"] in cohort:                   # wallet history sees only the frozen sample, as live will
            by_mint[b["mint"]].append(b)
            a = y1.get(b["mint"]) if b["mint"] in live else None
            by_wallet[b["wallet"]].append((b["t0"], 1, int(b["early"]), int(b["sold"]), int(b["launch_block"]),
                                           *val(y5.get(b["mint"])), grad(a) if a else None, int(bool(a))))
    name_t = collections.defaultdict(list)
    for r in first.values():
        name_t["s:" + norm(r["token_symbol"])].append(r["t"]); name_t["n:" + norm(r["token_name"])].append(r["t"])
    for v in name_t.values():
        v.sort()
    dex_t = collections.defaultdict(list)
    for r in pools.values():
        dex_t[r["dex"]].append(r["t"])
    return {"cohort": cohort, "feats": feats, "live": live, "y1": y1, "y2": y2, "y5": y5, "y6": y6, "r": rk, "drops": drops, "accepted": accepted, "rejected": rejected,
            "all_t": all_t, "lp_t": sorted(r["t"] for r in pools.values() if r["dex"] in LAUNCHPADS),
            "dex_t": {k: sorted(v) for k, v in dex_t.items()}, "name_t": name_t,
            "lab": {k: Series(v, keys) for k, v in lab.items()},
            "wallet": {w: Series(v, ["n", "early", "sold", "lb", "y5", "n_y5", "grad", "n_grad"]) for w, v in by_wallet.items()},
            "buyers": by_mint, "sol": tb["sol"]}


def count(times, lo, hi):
    """Events with lo <= t < hi."""
    return bisect.bisect_left(times, hi) - bisect.bisect_left(times, lo)


def base_rate(P, dex, T, y):
    """B0: label rate among sample tokens of the same launchpad whose labels were usable at T, over the 24 h of t0
    before that. Falls back to all launchpads when the launchpad has fewer than B0_MIN_N usable labels."""
    for key in (dex, "*"):
        s = P["lab"].get(key)
        if s:
            a, b = s.rng(T - LAG[y] - 24 * H, T - LAG[y])
            k = s.total("n_" + y, a, b)
            if k >= B0_MIN_N:
                return s.total(y, a, b) / k, int(k)
    return None, 0


def sol_price(sol, t):
    i = bisect.bisect_right(sol, (t, float("inf"))) - 1
    return sol[i][1] if i >= 0 else None


def wallet_history(P, m, t0):
    """Aggregates over the token's buyers of what those wallets did on earlier sample tokens.
    Activity window: tokens whose first 15 min ended before this launch, within 24 h before T.
    Outcome windows: tokens whose labels were usable at T (2 h 30 min for alive_2h, 24 h 30 min for graduation),
    within 72 h before T."""
    T, bs = t0 + T_SEC, P["buyers"].get(m, [])
    g = P["lab"].get("*")
    def rate(s, y):
        a, e = s.rng(T - 72 * H, T - LAG[y])
        return (s.total(y, a, e), s.total("n_" + y, a, e))
    base = {y: (rate(g, y)[0] / rate(g, y)[1] if g and rate(g, y)[1] else None) for y in ("y5", "grad")}
    n = seen = serial = 0
    usd = seen_usd = prior = early = sold = lb_prior = 0.0
    logs, r2, rg = [], [], []
    for b in bs:
        s = P["wallet"][b["wallet"]]
        a, e = s.rng(T - 24 * H, t0 - T_SEC)
        k = s.total("n", a, e)
        n += 1; usd += b["usd"]; prior += k; early += s.total("early", a, e); sold += s.total("sold", a, e)
        seen += k > 0; serial += k >= 5; seen_usd += b["usd"] if k > 0 else 0.0
        logs.append(math.log1p(k))
        if b["launch_block"]:
            lb_prior += s.total("lb", a, e)
        for y, acc in (("y5", r2), ("grad", rg)):
            k, cnt = rate(s, y)
            if base[y] is not None and cnt:
                acc.append((k + SHRINK * base[y]) / (cnt + SHRINK))
    d = lambda x, y: x / y if y else None
    return {"wh_seen_share": d(seen, n), "wh_seen_usd_share": d(seen_usd, usd), "wh_serial_share": d(serial, n),
            "wh_mean_log_prior": d(sum(logs), n), "wh_early_rate": d(early, prior), "wh_sold_rate": d(sold, prior),
            "wh_launch_block_prior": lb_prior if n else None,
            "wh_outcome_wallet_share": d(len(r2), n), "wh_alive_rate": d(sum(r2), len(r2)), "wh_grad_rate": d(sum(rg), len(rg))}


def row(P, m, open_vault=False):
    c, f = P["cohort"][m], P["feats"][m]
    t0, T = c["t0"], c["t0"] + T_SEC
    out = {"mint": m, "t0": t0, "dex_id": c["dex"], "is_backfill": c["capture_lag_s"] > 6 * H,
           "capture_lag_s": c["capture_lag_s"], "complete": c["complete"], "active_at_T": f["active_at_T"],
           "live_at_T": m in P["live"], "monitor": in_sample(m, 1),
           "vault": t0 >= VAULT_FROM, "hist_hours": (t0 - BACKFILL_FROM) / H}
    out.update({k: v for k, v in f.items() if k not in ("mint", "t0", "dex", "fv", "active_at_T")})
    # context known at T
    n_all = count(P["all_t"], t0 - H, t0)
    s_now, s_1h, s_24h = (sol_price(P["sol"], T - x) for x in (0, H, 24 * H))
    when = dt.datetime.fromtimestamp(t0, dt.timezone.utc)
    out.update({"dex": c["dex"], "quote_class": "sol" if c["quote"] == SOL else "usdc" if c["quote"] == USDC else "other",
                "hour_utc": when.hour, "weekday": when.weekday(), "launches_1h": n_all,
                # day of week from t0 alone (UTC, 0 = Monday): only the v3 addendum's candidate may use these
                "dow_utc": when.weekday(), "is_weekend": int(when.weekday() >= 5),
                "launchpad_launches_1h": count(P["lp_t"], t0 - H, t0),
                "dex_share_1h": count(P["dex_t"][c["dex"]], t0 - H, t0) / n_all if n_all else None,
                "sol_ret_1h": s_now / s_1h - 1 if s_now and s_1h else None,
                "sol_ret_24h": s_now / s_24h - 1 if s_now and s_24h else None})
    # name (only launches created before t0 are counted)
    sym, name = c["token_symbol"] or "", c["token_name"] or ""
    out.update({"sym_len": len(sym), "name_len": len(name), "name_words": len(name.split()),
                "sym_has_digit": any(ch.isdigit() for ch in sym), "sym_upper": sym.isupper(),
                "name_nonascii_share": sum(ord(ch) > 127 for ch in name) / len(name) if name else None,
                "sym_dup_1h": count(P["name_t"]["s:" + norm(sym)], t0 - H, t0),
                "sym_dup_24h": count(P["name_t"]["s:" + norm(sym)], t0 - 24 * H, t0),
                "name_dup_1h": count(P["name_t"]["n:" + norm(name)], t0 - H, t0),
                "name_dup_24h": count(P["name_t"]["n:" + norm(name)], t0 - 24 * H, t0)})
    out.update(wallet_history(P, m, t0))
    for y in ("y1", "y5", "y6", *RT):
        out["b0_" + y], out["b0_" + y + "_n"] = base_rate(P, c["dex"], T, y)
    a, b = P["y1"].get(m), P["y2"].get(m)
    hide = out["vault"] and not open_vault
    out.update({"y1": None if hide or not a else a["y1"], "y1_in_population": None if hide or not a else a["in_population"],
                "y2": None if hide or not b else b["y2"]})
    for y in ("y5", "y6"):
        b = None if hide else P[y].get(m)
        out.update({y: b["y"] if b else None, y + "_loose": derive_y2(b, n=3, usd=100.0) if b else None,
                    y + "_strict": derive_y2(b, n=10, usd=2000.0) if b else None})
    rr = None if hide else P.get("r", {}).get(m)
    out.update({t: rr[t] if rr else None for t in RT})
    return out


def build(P, open_vault=False, only=None):
    return [row(P, m, open_vault) for m in sorted(only or P["cohort"])]


def fetch_sol(priv, now_s):
    """Hourly SOL/USD from the CoinGecko market chart (kept private; only returns derived from it are published)."""
    from . import cg
    d, _ = cg.get("/coins/solana/market_chart/range", {"vs_currency": "usd", "from": BACKFILL_FROM - 3 * 24 * H, "to": now_s})
    out = pathlib.Path(priv) / "context"
    out.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist([{"ts": int(t // 1000), "price": p} for t, p in d["prices"]]), out / "sol_hourly.parquet")
    return len(d["prices"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--private", default="private"); ap.add_argument("--out", required=True)
    ap.add_argument("--fetch-sol", action="store_true"); ap.add_argument("--open-vault", action="store_true")
    ap.add_argument("--label-usd", type=float, default=500.0, help="Y5/Y6 volume threshold (prereg/labels_v1_4.md)")
    a = ap.parse_args()
    if a.fetch_sol:
        print("sol hourly points", fetch_sol(a.private, int(dt.datetime.now(dt.timezone.utc).timestamp())))
    prep = prepare(load(a.data, a.private, a.label_usd))
    rows = build(prep, a.open_vault)
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(rows), out / "v1.parquet", compression="zstd")
    feats = [k for k in rows[0] if k not in NON_FEATURES] if rows else []
    manifest = {"rows": len(rows), "sha256": hashlib.sha256((out / "v1.parquet").read_bytes()).hexdigest(),
                "feature_version": FEATURE_VERSION, "sample_percent": SAMPLE_P, "vault_from": VAULT_FROM, "vault_open": a.open_vault, "label_usd": a.label_usd,
                "features": feats, "non_features": NON_FEATURES,
                "private_derived_aggregates": [k for k in feats if k.startswith("wh_")],
                "dropped": dict(prep["drops"]), "rejected_backfill_hours": sorted(prep["rejected"])} if rows else {"rows": 0}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, sort_keys=True), newline="\n")
    print("rows", len(rows), "| features", len(feats), "| dropped", dict(prep["drops"]), "| rejected hours", len(prep["rejected"]))


if __name__ == "__main__":
    main()
