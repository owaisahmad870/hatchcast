"""Full-history rerun: death curve, life table, prices, creators, splits. Reads build/hist_*.jsonl, prints a report.
Weights undo the sampling design: bursts per day differ by age band, and a burst of K creates covers more launches
when launches are frequent, so each launch is weighted rate/density (launch-weighted, comparable to Bitquery)."""
import json, glob, collections, statistics as S, datetime as dt
B = "D:/Coingecko/app/build/"
DENS = {"pump": [(90, 3), (365, 1), (1040, .5)], "lp": [(90, 2), (620, .5)]}

recs, seen = [], set()
for f in sorted(glob.glob(B + "hist_pump*.jsonl")) + [B + "hist_dbc.jsonl", B + "hist_ll.jsonl"]:
    kind = "pump" if "pump" in f else "lp"
    prev, burst = None, []
    rows = [json.loads(l) for l in open(f) if l.strip()]
    for r in rows:
        r["kind"] = kind; r["t0"] = int(r["t0"]); r["launchpad"] = r.get("launchpad", "pump-fun").replace("pump.fun", "pump-fun")
        # new burst when consecutive file rows are > 1 h apart (bursts are drawn at random times)
        if prev is not None and abs(r["t0"] - prev) > 3600: recs.append(burst); burst = []
        burst.append(r); prev = r["t0"]
    if burst: recs.append(burst)
NOW = max(r["t0"] for b in recs for r in b) + 8 * 86400
rates = []
for b in recs:
    ts = sorted(r["t0"] for r in b)
    b_rate = (len(ts) - 1) / (ts[-1] - ts[0]) if len(ts) > 2 and ts[-1] > ts[0] else None
    for r in b: r["rate"] = b_rate
    if b_rate: rates.append(b_rate)
med_rate = S.median(rates)
L = []
for b in recs:
    for r in b:
        if r["mint"] in seen: continue  # dedupe (the 5-min duplicate runs re-wrote some launches)
        seen.add(r["mint"])
        age = (NOW - r["t0"]) / 86400
        dens = next(d for a, d in DENS[r["kind"]] + [(1e9, DENS[r["kind"]][-1][1])] if age <= a)
        r["w"] = (r["rate"] or med_rate) / dens
        m = r["mint"]
        r["sub"] = "pump" if m.endswith("pump") else "bonk" if m.endswith("bonk") else "bags" if m.lower().endswith("bags") else "other"
        d = dt.datetime.fromtimestamp(r["t0"], dt.UTC)
        r["q"] = f"{d.year}Q{(d.month - 1) // 3 + 1}"; r["hr"] = d.hour
        tl = r["tl"]; r["last"] = max(tl) if tl else 0; r["first_seen"] = min(tl) if tl else 0
        L.append(r)

def wp(rows, fn):
    num = den = 0.0
    for r in rows:
        v = fn(r)
        if v is None: continue
        num += r["w"] * v; den += r["w"]
    return (100 * num / den if den else float("nan")), sum(1 for r in rows if fn(r) is not None)
def fmt(x): return f"{x[0]:5.1f}%" if x[1] >= 30 else "   - "
def active_in(r, a, b):
    """any successful tx touching the mint in [a, b) seconds; truncated timelines (>5000 txs) count as busy early on"""
    if not r["complete"] and b <= r["first_seen"]: return None  # truncated timeline: window unknown
    return int(any(a <= t < b for t in r["tl"]))

print(f"launches {len(L)} (deduped), bursts {len(recs)}, span {min(r['q'] for r in L)}..{max(r['q'] for r in L)}")
print("by launchpad:", dict(collections.Counter(r["launchpad"] for r in L)), " by mint suffix:", dict(collections.Counter(r["sub"] for r in L)))
print("complete timelines:", f"{100*sum(r['complete'] for r in L)/len(L):.1f}%")

H = [("1m", 60), ("2m", 120), ("5m", 300), ("15m", 900), ("30m", 1800), ("1h", 3600), ("2h", 7200), ("6h", 21600), ("24h", 86400), ("7d", 604800), ("30d", 2592000)]
def surv(rows, x): return wp([r for r in rows if (NOW - r["t0"]) > x + 86400], lambda r: int(r["last"] >= x))
def table(title, groups):
    print(f"\n== {title}: share with ANY on-chain activity at or after age X (launch-weighted)")
    print(f"{'group':16}{'n':>7} " + "".join(f"{k:>7}" for k, _ in H))
    for g, rows in groups:
        if len(rows) < 100: continue
        print(f"{g:16}{len(rows):7} " + "".join(f"{fmt(surv(rows, x)):>7}" for _, x in H))
# any-tx "last activity" is contaminated by dust burns, transfers and spam (checked 7 Dec): reference row only
table("ANY TX, reference only", [("ALL", L)])

print("\n== WINDOW ACTIVITY (same windows as our labels; any tx)")
for name, a, b in (("min 10-15", 600, 900), ("min 15-60", 900, 3600), ("h1-2", 3600, 7200), ("h4-6", 14400, 21600), ("h20-24", 72000, 86400)):
    print(f" {name:10} {fmt(wp(L, lambda r: active_in(r, a, b)))}")
q15 = [r for r in L if not active_in(r, 600, 900)]; l15 = [r for r in L if active_in(r, 600, 900)]
print(f" P(any h1-2 | active min 10-15) {fmt(wp(l15, lambda r: active_in(r, 3600, 7200)))} n={len(l15)} | P(any h1-2 | quiet min 10-15) {fmt(wp(q15, lambda r: active_in(r, 3600, 7200)))} n={len(q15)}")

print("\n== BY LAUNCH HOUR (UTC, all launchpads): alive at 1h / 24h")
print(" " + " ".join(f"{h:02d}:{fmt(surv([r for r in L if r['hr']==h], 3600)).strip()}/{fmt(surv([r for r in L if r['hr']==h], 86400)).strip()}" for h in range(24)))
print(" by weekday:", " ".join(f"{d}:{fmt(surv([r for r in L if dt.datetime.fromtimestamp(r['t0'], dt.UTC).weekday()==i], 3600)).strip()}" for i, d in enumerate("MTWTFSS")))

cc = collections.Counter(r["creator"] for r in L)
print(f"\n== CREATORS: {len(cc)} creators; {sum(1 for c in cc.values() if c >= 2)} appear 2+ times in the sample ({sum(c for c in cc.values() if c >= 2)} launches)")
for g, rows in (("repeat creator", [r for r in L if cc[r["creator"]] >= 2]), ("one-off", [r for r in L if cc[r["creator"]] == 1])):
    print(f" {g:15} n={len(rows):6} alive 1h {fmt(surv(rows, 3600))} 24h {fmt(surv(rows, 86400))} 7d {fmt(surv(rows, 604800))}")
for g, rows in (("1 tx only", [r for r in L if r["n"] <= 1]), ("<=5 tx", [r for r in L if r["n"] <= 5])):
    print(f" {g:15} share {100*sum(r['w'] for r in rows)/sum(r['w'] for r in L):5.1f}% of launches")

# ---- prices from 1-minute candles (CoinGecko, base-token USD, first ~16.7 h)
W = {r["mint"]: r for r in L}
P = {}; ACT = {}  # ACT: launch + destination candles, for trade presence/volume only (prices don't join at the seam)
DST = {d["mint"]: d["candles"] for d in map(json.loads, open(B + "hist_ohlcv_dst.jsonl")) if d["candles"]}
for f in (B + "hist_ohlcv.jsonl", B + "hist_ohlcv_lp.jsonl"):
    for l in open(f):
        c = json.loads(l)
        m = c["mint"]
        if m not in W or m in P or not c.get("candles"): continue
        base = (int(c["t0"]) // 60) * 60
        cs = sorted((int((x[0] - base) // 60), x) for x in c["candles"] if x[0] >= base and x[4] and x[4] > 0)
        if not cs: continue
        mins = {i: x for i, x in cs}
        p0 = cs[0][1][1] or cs[0][1][4]
        close, last = [], p0
        for i in range(1000):
            if i in mins: last = mins[i][4]
            close.append(last)
        P[m] = (p0, close, mins)
        act = dict(mins)
        for x in DST.get(m, []):   # graduated: merge destination-pool candles by time (labels_v1_3 does the same)
            i = int((x[0] - base) // 60)
            if i < 0 or not (x[4] and x[4] > 0): continue
            v = (act[i][5] or 0) if i in act else 0
            act[i] = [x[0], x[1], max(x[2], act[i][2]) if i in act else x[2], x[3], x[4], (x[5] or 0) + v]
        ACT[m] = act
R = [W[m] for m in P]
print(f"\n== PRICES: {len(P)} launches with candles ({100*len(P)/len(L):.0f}% of sample; no candles = never traded on a pool CoinGecko knows)")
print(" drawdown: close vs highest high so far, end of minute/hour:")
print("   age  |  >=10%  >=20%  >=50%  >=80%  >=90%")
for lab, i in (("m0", 0), ("m1", 1), ("m2", 2), ("m5", 5), ("m14", 14), ("h1", 59), ("h6", 359), ("h16", 999)):
    def dd(r, i=i):
        p0, c, mins = P[r["mint"]]; return 1 - c[i] / max([p0] + [mins[k][2] for k in mins if k <= i])  # peak = intra-minute high
    print(f"   {lab:5}| " + "  ".join(fmt(wp(R, lambda r, q=q: int(dd(r) >= q))) for q in (.1, .2, .5, .8, .9)))
print(" price vs launch price (first trade):")
for lab, i in (("m0", 0), ("m5", 5), ("m14", 14), ("h1", 59), ("h6", 359), ("h16", 999)):
    ch = [P[r["mint"]][1][i] / P[r["mint"]][0] - 1 for r in R]
    print(f"   {lab:5}| median {100*S.median(ch):+6.1f}% | below launch {fmt(wp(R, lambda r: int(P[r['mint']][1][i] < P[r['mint']][0])))} | >=2x {fmt(wp(R, lambda r: int(P[r['mint']][1][i] >= 2*P[r['mint']][0])))} | >=10x {wp(R, lambda r: int(P[r['mint']][1][i] >= 10*P[r['mint']][0]))[0]:5.2f}%")
pk15 = collections.Counter(); pkh = collections.Counter()
for r in R:
    c = P[r["mint"]][1]
    pk15[max(range(15), key=lambda i: (c[i], -i))] += r["w"]
    pkh[max(range(1000), key=lambda i: (c[i], -i)) // 60] += r["w"]
tw = sum(r["w"] for r in R)
print(" minute of 15-min peak:", ", ".join(f"m{k}:{100*pk15[k]/tw:.1f}%" for k in range(15)))
print(" hour of 16-h peak:   ", ", ".join(f"h{k}:{100*pkh[k]/tw:.1f}%" for k in range(17)))
print(" BUY at close of minute m (only launches that traded in minute m), value later (last traded price):")
for mi in (0, 1, 2, 3, 5, 10, 15, 30, 60):
    rows = [r for r in R if mi in P[r["mint"]][2]]
    for lab, j in (("m15", 15), ("h1", 60), ("h16", 999)):
        if j <= mi: continue
        g = lambda r: P[r["mint"]][1][j] / P[r["mint"]][1][mi] - 1
        if len(rows) < 30: continue
        print(f"   buy m{mi:<3}-> {lab:4} n={len(rows):6} | median {100*S.median(g(r) for r in rows):+6.1f}% | lose>=50% {fmt(wp(rows, lambda r: int(g(r) <= -.5)))} | lose>=90% {fmt(wp(rows, lambda r: int(g(r) <= -.9)))} | 2x {fmt(wp(rows, lambda r: int(g(r) >= 1)))} | 10x {wp(rows, lambda r: int(g(r) >= 9))[0]:5.2f}%")
print(" by launchpad (h1 vs launch | down>=90% from peak by h1):")
for k in sorted({r["launchpad"] for r in R}):
    rows = [r for r in R if r["launchpad"] == k]
    print(f"   {k:14} n={len(rows):6} median h1 {100*S.median(P[r['mint']][1][59]/P[r['mint']][0]-1 for r in rows):+6.1f}% | down>=90% {fmt(wp(rows, lambda r: int(P[r['mint']][1][59] <= .1*max([P[r['mint']][0]]+P[r['mint']][1][:60]))))}")
print(" by year (pump.fun):")
for y in sorted({r["q"][:4] for r in R}):
    rows = [r for r in R if r["q"][:4] == y and r["kind"] == "pump"]
    if len(rows) >= 100: print(f"   {y} n={len(rows):6} median h1 {100*S.median(P[r['mint']][1][59]/P[r['mint']][0]-1 for r in rows):+6.1f}% | peak in m0 {fmt(wp(rows, lambda r: int(max(range(15), key=lambda i: (P[r['mint']][1][i], -i)) == 0)))}")

# ---- TRADE-based death curve from candles (a candle = at least one trade CoinGecko saw in that minute)
for r in R:
    act = ACT[r["mint"]]
    r["lastm"] = max(act); r["firstm"] = min(P[r["mint"]][2])
    r["vol"] = {i: x[5] or 0 for i, x in act.items()}
print(f"\n launches whose candles start after minute 0 (1000-candle cap hit, early minutes missing): {sum(1 for r in R if r['firstm'] > 0)}")
HM = [("1m", 1), ("2m", 2), ("5m", 5), ("15m", 15), ("30m", 30), ("1h", 60), ("2h", 120), ("6h", 360), ("12h", 720), ("16h", 999)]
U = [r for r in L if r["mint"] not in P]
def ttable(title, groups):
    print(f"\n== {title}: share with a TRADE at or after age X (candles; launch-weighted). lo = unpriced launches counted dead")
    print(f"{'group':18}{'n':>7} " + "".join(f"{k:>7}" for k, _ in HM) + "   lo@1h  lo@16h")
    for g, rows, un in groups:
        if len(rows) < 100: continue
        lo = lambda m: wp(rows + un, lambda r: int(r["mint"] in P and r["lastm"] >= m))
        print(f"{g:18}{len(rows):7} " + "".join(f"{fmt(wp(rows, lambda r, m=m: int(r['lastm'] >= m))):>7}" for _, m in HM) + f"  {fmt(lo(60))} {fmt(lo(999))}")
ttable("TRADE DEATH CURVE", [("ALL", R, U)] + [(k, [r for r in R if r["launchpad"] == k], [r for r in U if r["launchpad"] == k]) for k in ("pump-fun", "meteora-dbc", "raydium-launchlab")]
       + [("suffix " + k, [r for r in R if r["sub"] == k], [r for r in U if r["sub"] == k]) for k in ("pump", "bonk", "bags", "other")])
ttable("BY QUARTER", [(q, [r for r in R if r["q"] == q], [r for r in U if r["q"] == q]) for q in sorted({r["q"] for r in L})])

def vol(r, a, b): return sum(v for i, v in r["vol"].items() if a <= i < b)
print("\n== TRADE WINDOWS (candles): any trade / $1k+ volume (no wallet count in candles)")
for name, a, b in (("min 1-2", 1, 2), ("min 10-15", 10, 15), ("min 15-60", 15, 60), ("h1-2", 60, 120), ("h4-6", 240, 360), ("h12-16", 720, 1000)):
    print(f" {name:10} any {fmt(wp(R, lambda r: int(any(a <= i < b for i in r['vol']))))} | $1k+ {fmt(wp(R, lambda r: int(vol(r, a, b) >= 1000)))}")
print(f" P(trade h1-2 | trade min 10-15) {fmt(wp([r for r in R if any(10 <= i < 15 for i in r['vol'])], lambda r: int(any(60 <= i < 120 for i in r['vol']))))} | P(trade h1-2 | none min 10-15) {fmt(wp([r for r in R if not any(10 <= i < 15 for i in r['vol'])], lambda r: int(any(60 <= i < 120 for i in r['vol']))))}")
print(f" P($1k h4-6 | $1k h1-2) {fmt(wp([r for r in R if vol(r, 60, 120) >= 1000], lambda r: int(vol(r, 240, 360) >= 1000)))} | P($1k h4-6 | not) {fmt(wp([r for r in R if vol(r, 60, 120) < 1000], lambda r: int(vol(r, 240, 360) >= 1000)))}")
print("\n== TRADE LIFE TABLE: P(trade at/after 2X | trade at/after X), P(trade in h12-16 | X)")
for k, m in HM[:8]:
    a = [r for r in R if r["lastm"] >= m]
    print(f" trading at {k:>4}: n={len(a):6} | P(at 2X) {fmt(wp(a, lambda r: int(r['lastm'] >= min(999, 2*m))))} | P(trade h12-16) {fmt(wp(a, lambda r: int(r['lastm'] >= 720)))}")

# ---- multi-day horizons from RPC timelines, dense rule: >= 5 txs inside one hour (filters lone burns/transfers)
def dense(r, a, b, k=5):
    if not r["complete"] and b <= r["first_seen"]: return None  # truncated timeline: window unknown
    ts = [t for t in r["tl"] if a <= t < b]; j = 0
    for i in range(len(ts)):
        while ts[i] - ts[j] > 3600: j += 1
        if i - j + 1 >= k: return 1
    return 0
print("\n== DENSE ACTIVITY (>=5 txs within one hour) in windows, RPC")
DW = [("h1-2", 3600, 7200), ("h4-6", 14400, 21600), ("d1(24-48h)", 86400, 172800), ("d2-7", 172800, 604800), ("d7-30", 604800, 2592000)]
print(f"{'group':18}{'n':>7} " + "".join(f"{k:>12}" for k, _, _ in DW))
for g, rows in [("ALL", L)] + [(k, [r for r in L if r["launchpad"] == k]) for k in ("pump-fun", "meteora-dbc", "raydium-launchlab")] + [(q, [r for r in L if r["q"] == q]) for q in sorted({r["q"] for r in L})]:
    if len(rows) < 100: continue
    print(f"{g:18}{len(rows):7} " + "".join(f"{fmt(wp([r for r in rows if NOW - r['t0'] > b + 86400], lambda r, a=a, b=b: dense(r, a, b))):>12}" for _, a, b in DW))
for g, rows in (("repeat creator", [r for r in R if cc[r["creator"]] >= 2]), ("one-off", [r for r in R if cc[r["creator"]] == 1])):
    print(f" TRADES {g:15} n={len(rows):6} trade at 1h {fmt(wp(rows, lambda r: int(r['lastm'] >= 60)))} 16h {fmt(wp(rows, lambda r: int(r['lastm'] >= 999)))} | $1k h1-2 {fmt(wp(rows, lambda r: int(vol(r, 60, 120) >= 1000)))}")
print(f"\n weighting check (ALL, trade at 1h): weighted {fmt(wp(R, lambda r: int(r['lastm'] >= 60)))} vs unweighted {100*sum(r['lastm'] >= 60 for r in R)/len(R):5.1f}%")
