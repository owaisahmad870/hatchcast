"""Themes engine: which words are surging in the names of new Solana launches, and how those launches fare.

Deterministic and explainable: a theme is a word (or symbol) from token names. No language model, no embeddings.
A theme is "surging" when its launches in the last 24 h run well above its own rate over the 72 h before that.
Output: data/themes.json. Inputs: launches (every launch, names), features_T and labels_y5 (the 12% sample).
"""
import collections, json, math, pathlib, re, unicodedata
from .capture import LAUNCHPADS, read_all, ts
from .labels import is_live, live_usd, relabel

H = 3600
STOP = {"the", "of", "and", "coin", "token", "sol", "solana", "pump", "fun", "official", "inu", "for", "you", "new", "meme",
        "this", "that", "with", "from", "not", "are", "was", "has", "its", "our", "your", "one", "all", "day", "www", "com", "http", "https"}
WORD = re.compile(r"[a-z0-9]+|[぀-ヿ㐀-鿿가-힯]+|[\U0001F300-\U0001FAFF☀-➿]")
CAMEL = re.compile(r"(?<=[a-z])(?=[A-Z])")


def terms(name, symbol=""):
    """The set of theme words of one launch. camelCase is split, text is NFKC-normalised and lowercased,
    CJK runs and emoji are kept as words, short Latin words and bare numbers are dropped."""
    out = set()
    for text in (name or "", symbol or ""):
        text = unicodedata.normalize("NFKC", CAMEL.sub(" ", text)).lower()
        for w in WORD.findall(text):
            if w in STOP or w.isdigit() or (w.isascii() and len(w) < 3):
                continue
            out.add(w)
    return out


def wilson(k, n, z=1.96):
    if not n:
        return None
    p = k / n; d = 1 + z * z / n; c = p + z * z / (2 * n); h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return [round((c - h) / d, 4), round((c + h) / d, 4)]


FLAGS = ("f1_launch_heavy", "f2_launch_sold_out", "f3_concentrated", "f4_repeat_launcher", "f5_shared_funder")
MIN_WARN_N = 30            # below this many sampled launches in 24 h a narrative's warning shares are published as a small sample (the site says so and never highlights them)


def warn_share(mints, flags):
    """Share of sampled launches carrying each launch-wallet warning (prereg/creator_flags_v1.md)."""
    rows = [flags[m] for m in mints if m in flags]
    out = {"n": len(rows)}
    for k in FLAGS:
        c = sum(bool(r[k]) for r in rows)
        out[k] = {"k": c, "rate": round(c / len(rows), 4) if rows else None, "ci95": wilson(c, len(rows))}
    return out


def who(ms, info, hist, bots):
    """Who is behind a word, over the 96 h window: its first launch, its first sampled launch (only those have a known
    launch wallet), the wallets that launched it 2+ times, and the listed bots that were a coin's busiest wallet.
    hist: launch_history rows (launch wallets), bots: bot_share rows (top_wallet is already blank unless listed)."""
    coin = lambda t, m: {"mint": m, "t0": t, "name": info[m][1], "symbol": info[m][2]}
    ms = sorted((t, m) for t, m, _ in ms)
    known = [(t, m) for t, m in ms if (hist.get(m) or {}).get("wallet")]
    top = lambda c, least: [{"wallet": w, "coins": n} for w, n in sorted(c.items(), key=lambda x: (-x[1], x[0])) if n >= least][:3]
    traded = [bots[m] for _, m in ms if m in bots]
    return {"first": coin(*ms[0]), "first_sampled": {**coin(*known[0]), "wallet": hist[known[0][1]]["wallet"]} if known else None,
            "sampled": len(known), "launchers": top(collections.Counter(hist[m]["wallet"] for _, m in known), 2),
            "bots_checked": len(traded), "mayhem": sum(bool(b.get("b2_mayhem")) for b in traded),
            "bots": top(collections.Counter(b["top_wallet"] for b in traded if b.get("top_wallet") and not b.get("top_is_launch")), 1)}


def build(launches, feats, y5, now_s, min_24h=15, top=30, flags=None, hist=None, bots=None):
    """launches: rows with token, dex, pool_created_at, token_name, token_symbol. Returns the themes document."""
    first, dex = {}, {}                                         # dex: the launchpad of each token's first pool
    for r in launches:
        t = ts(r["pool_created_at"])
        if r["dex"] in LAUNCHPADS and now_s - 96 * H <= t <= now_s and (r["token"] not in first or t < first[r["token"]][0]):
            first[r["token"]] = (t, r["token_name"] or "", r["token_symbol"] or ""); dex[r["token"]] = r["dex"]
    members = collections.defaultdict(list)
    for mint, (t, name, sym) in first.items():
        for w in terms(name, sym):
            members[w].append((t, mint, name))
    live = {f["mint"]: is_live(f["secs_since_last_trade"]) for f in feats}
    n24 = sum(now_s - 24 * H <= t for t, _, _ in first.values())
    cand = []
    for w, ms in members.items():
        c1, c6, c24 = (sum(now_s - h * H <= t for t, _, _ in ms) for h in (1, 6, 24))
        if c24 < min_24h:
            continue
        base = len(ms) - c24                                   # launches in the 72 h before the last 24 h
        expected = base / 3                                    # what 24 h at the earlier rate would give
        lift = (c24 + 1) / (expected + 1)
        pace = (c6 / 6) / (c24 / 24)
        state = ("born" if base <= 2 else "rising" if pace >= 1.5 else "fading" if pace < 0.75 else "peaking")
        mints = {m for t, m, _ in ms if now_s - 24 * H <= t}
        all_m = {m for _, m, _ in ms}
        sample = [m for m in all_m if m in live]
        lab = [m for m in sample if live[m] and y5.get(m) is not None]
        k = sum(y5[m] for m in lab)
        names = collections.Counter(n for t, _, n in ms if now_s - 24 * H <= t)
        by = collections.defaultdict(lambda: [0, 0])          # per launchpad: [last 24 h, the 72 h before], same cut as above
        for t, m, _ in ms:
            by[dex[m]][now_s - 24 * H > t] += 1
        cand.append({"theme": w, "launches_1h": c1, "launches_6h": c6, "launches_24h": c24, "launches_prior_72h": base,
                     "lift_vs_own_history": round(lift, 2), "z": round((c24 - expected) / math.sqrt(expected + 1), 2),
                     "state": state, "share_of_launches_24h": round(c24 / n24, 5) if n24 else None,
                     "examples": [n for n, _ in names.most_common(5)],
                     "by_launchpad": {k: {"launches_24h": v[0], "launches_prior_72h": v[1]} for k, v in sorted(by.items())},
                     "first_seen_utc": min(t for t, _, _ in ms),          # earliest launch with the word in the 96 h window
                     "sample_tokens": len(sample), "alive_at_minute_15": sum(live[m] for m in sample),
                     "alive_2h": {"survived": int(k), "of_live_labelled": len(lab), "ci95": wilson(k, len(lab))}, "_m": mints,
                     **({"who": who(ms, first, hist, bots or {})} if hist else {}),
                     **({"warnings": warn_share(mints, flags)} if flags and any(m in flags for m in mints) else {})})

    def dedupe(rows, cap=None):                                # drop a theme whose launches mostly belong to a stronger one
        kept = []
        for r in rows:
            if all(len(r["_m"] & k["_m"]) < 0.8 * len(r["_m"]) for k in kept):
                kept.append(r)
        return [{k: v for k, v in r.items() if k != "_m"} for r in (kept[:cap] if cap else kept)]
    # every surging word is published (the site groups and scrolls them); "biggest" stays a top list
    surging = dedupe(sorted((c for c in cand if c["lift_vs_own_history"] >= 2), key=lambda c: (-c["z"], c["theme"])))
    biggest = dedupe(sorted(cand, key=lambda c: (-c["launches_24h"], c["theme"])), top)
    hour = collections.Counter(unicodedata.normalize("NFKC", n).strip().lower() for t, n, _ in first.values() if now_s - H <= t and n.strip())
    recent = {m for m, (t, _, _) in first.items() if now_s - 24 * H <= t}
    return {"launches_24h": n24, "window_hours": 96, "surging": surging, "biggest": biggest,
            **({"warnings_all_launches": warn_share(recent, flags)} if flags else {}),
            "copycats_last_hour": [{"name": n, "launches": c} for n, c in hour.most_common(10) if c >= 5],
            "note": "A theme is a word from token names. Surging = last 24 h at least 2x its own rate over the prior 72 h. "
                    "Survival figures come from the 12% sample and only from tokens still trading at minute 15."}


def run(data, now):
    from .creators import latest
    data = pathlib.Path(data)
    now_s = int(now.timestamp())
    try:                                                       # display only: never stops the themes
        from .bots import latest as bot_latest
        from .launchers import latest as hist_latest
        hist, bots = hist_latest(data), bot_latest(data)
    except Exception as e:
        print("themes: launch wallets unavailable:", repr(e)[:200]); hist = bots = None
    doc = build(read_all(data / "launches", ["token", "dex", "pool_created_at", "token_name", "token_symbol"]),
                read_all(data / "features_T", ["mint", "secs_since_last_trade"]),
                {r["mint"]: r["y"] for r in relabel(read_all(data / "labels_y5", ["mint", "y", "wallets", "usd", "exhausted"]), live_usd())},
                now_s, flags=latest(data), hist=hist, bots=bots)
    doc["updated"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    (data / "themes.json").write_text(json.dumps(doc, indent=1, sort_keys=True, ensure_ascii=False), encoding="utf-8", newline="\n")
    return doc
