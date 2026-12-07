"""The row of a token must not change when every record that did not exist at its T is deleted."""
import random
from lt import dataset
from lt.capture import in_sample
from lt.dataset import H, LAG, T_SEC, BACKFILL_FROM, NON_FEATURES, accepted_hours, build, prepare

ISO = lambda t: __import__("datetime").datetime.fromtimestamp(t, __import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def world(n=400, seed=1):
    """A synthetic 4-day world: sample tokens with features, labels and overlapping buyer wallets."""
    rnd = random.Random(seed)
    mints = [m for m in (f"mint{i}" for i in range(20000)) if in_sample(m, 6)][:n]
    wallets = [f"w{i}" for i in range(60)]
    tb = {"launches": [], "index": [], "features": [], "y1": [], "y2": [], "y5": [], "y6": [], "buyers": [], "r": [],
          "sol": [(BACKFILL_FROM - 30 * H + i * H, 70 + rnd.random()) for i in range(140)]}
    for i, m in enumerate(mints):
        t0 = BACKFILL_FROM + 600 + i * (96 * H // n)
        dex = rnd.choice(["pump-fun", "pump-fun", "meteora-dbc"])
        tb["launches"].append({"pool": "P" + m, "token": m, "quote": dataset.SOL, "dex": dex, "pool_created_at": ISO(t0),
                               "token_name": rnd.choice(["Cat Coin", "Dog", "猫"]), "token_symbol": rnd.choice(["CAT", "DOG", "x1"])})
        tb["launches"].append({"pool": "Z" + m, "token": "other" + m, "quote": "Q", "dex": "pumpswap", "pool_created_at": ISO(t0 + 7),
                               "token_name": "Cat Coin", "token_symbol": "CAT"})
        tb["index"].append({"mint": m, "t0": t0, "pool": "P" + m, "capture_lag_s": 100, "complete": True})
        tb["features"].append({"mint": m, "t0": t0, "dex": dex, "fv": 1, "active_at_T": True, "n_trades": i,
                               "secs_since_last_trade": rnd.choice([10, 10, 10, 800])})
        done = rnd.random() < 0.3
        tb["y1"].append({"mint": m, "t0": t0, "completed": done, "completed_at": t0 + rnd.choice([100, 5000, 90000]) if done else None,
                         "in_population": True, "y1": int(done)})
        for k in ("y5", "y6"):
            tb[k].append({"mint": m, "t0": t0, "wallets": rnd.randint(0, 12), "wallets_2blk": 1, "usd": rnd.choice([10.0, 900.0, 5000.0]),
                          "exhausted": True, "y": rnd.randint(0, 1)})
        tb["r"].append({"mint": m, "t0": t0, "r1": rnd.randint(0, 1), "r1b": 0, "r2": rnd.randint(0, 1), "r3": 0})
        for w in rnd.sample(wallets, 6):
            tb["buyers"].append({"mint": m, "t0": t0, "wallet": w, "usd": rnd.random() * 50, "early": rnd.random() < .5,
                                 "launch_block": rnd.random() < .2, "sold": rnd.random() < .5})
    return tb, mints


def truncate(tb, mint, T):
    """Only what existed at T: other tokens whose first 15 min had ended, labels past their lag, prices up to T."""
    t0 = T - T_SEC
    tok = lambda r, key="mint": r[key] == mint or r["t0"] + T_SEC <= t0
    return {"launches": [r for r in tb["launches"] if dataset.ts(r["pool_created_at"]) <= T],
            "index": [r for r in tb["index"] if tok(r)], "features": [r for r in tb["features"] if tok(r)],
            "buyers": [r for r in tb["buyers"] if tok(r)],
            "y1": [r for r in tb["y1"] if r["t0"] + LAG["y1"] <= T], "y2": [],
            "y5": [r for r in tb["y5"] if r["t0"] + LAG["y5"] <= T], "y6": [r for r in tb["y6"] if r["t0"] + LAG["y6"] <= T],
            "r": [r for r in tb["r"] if r["t0"] + LAG["r1"] <= T],
            "sol": [p for p in tb["sol"] if p[0] <= T]}


def test_row_is_unchanged_when_the_future_is_deleted():
    tb, mints = world()
    full = prepare(tb)
    keep = lambda r: {k: v for k, v in r.items() if not k.startswith(("y1", "y2", "y5", "y6", "r1", "r2", "r3"))}
    checked = 0
    for m in random.Random(7).sample(mints, 60):
        T = full["cohort"][m]["t0"] + T_SEC
        past = prepare(truncate(tb, m, T), accepted=full["accepted"])
        assert keep(build(past, only=[m])[0]) == keep(build(full, only=[m])[0]), m
        checked += 1
    assert checked == 60
    late = build(full, only=[mints[-1]])[0]                       # the history features are actually populated
    assert late["wh_seen_share"] > 0 and late["wh_alive_rate"] is not None and late["wh_grad_rate"] is not None and late["sym_dup_24h"] > 0
    assert late["b0_y5_n"] >= 30 and late["b0_y6_n"] >= 30 and late["b0_y1_n"] >= 30


def test_vault_labels_hidden_until_opened(monkeypatch):
    tb, mints = world()
    cut = sorted(r["t0"] for r in tb["index"])[300]
    monkeypatch.setattr(dataset, "VAULT_FROM", cut)
    P = prepare(tb)
    rows = build(P)
    assert all((r["y1"] is None and r["y5"] is None and r["y6"] is None and r["r1"] is None) == (r["t0"] >= cut) for r in rows)
    assert any(r["b0_r1"] is not None for r in rows) and {"r1", "b0_r1", "b0_r2_n"} <= set(NON_FEATURES)
    assert all(r["y5"] is not None for r in build(P, open_vault=True))
    assert not set(NON_FEATURES) - set(rows[0])


def test_cohort_filters_and_backfill_hours():
    tb, mints = world(50)
    tb["index"].append({"mint": "mint_not_in_sample_zz", "t0": BACKFILL_FROM + 999, "pool": "X", "capture_lag_s": 1, "complete": True})
    tb["index"][0] = {**tb["index"][0], "pool": "WRONG"}
    P = prepare(tb)
    assert P["drops"]["no_launch_row"] == 1 and P["drops"]["earliest_pool_mismatch"] == 1 and len(P["cohort"]) == 49
    day = 24 * H; h0 = (dataset.FORWARD_FROM - 5 * day) // H * H
    times = [h0 + d * day + i for d in range(4) for i in range(100)] + [h0 + H + d * day + i for d in range(4) for i in range(100 if d else 20)]
    ok, bad = accepted_hours(times + [h0 - 10])
    # the thin hour on day 0, and the two empty hours on day 4 (other days had 100 pools), are rejected
    assert bad == {h0 + H, h0 + 4 * day, h0 + H + 4 * day} and h0 + H + day in ok and h0 - H not in ok | bad


def test_day_of_week_and_weekend_are_utc_from_t0():
    """dow_utc (0 = Monday) and is_weekend come from t0 in UTC alone (prereg/model_v3_protocol_addendum.md)."""
    tb, mints = world()
    P = prepare(tb)
    m = next(iter(P["cohort"]))
    for iso, dow, wkend in (("2026-12-04T23:59:59Z", 4, 0), ("2026-12-05T00:00:00Z", 5, 1),     # Friday -> Saturday
                            ("2026-12-06T23:59:59Z", 6, 1), ("2026-12-07T00:00:00Z", 0, 0)):    # Sunday -> Monday
        P["cohort"][m] = {**P["cohort"][m], "t0": dataset.ts(iso)}
        r = dataset.row(P, m)
        assert (r["dow_utc"], r["is_weekend"]) == (dow, wkend), iso
