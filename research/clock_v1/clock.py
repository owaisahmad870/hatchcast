"""Survival clock v1 (history only): odds of trading in hours 12-16 given what a launch did by each checkpoint.
Population: history launches LIVE@T-equivalent (candles from minute 0, a trade in minutes 10-15), t0 <= 28 Nov 2026.
-> build/clock_v1.json (frozen table; its SHA-256 goes in prereg/edge_v1.md)."""
import runpy, io, contextlib, json, math, hashlib

with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path("build/hist_scripts/full.py")
R, vol = g["R"], g["vol"]
S = [r for r in R if r["firstm"] == 0 and any(10 <= i < 15 for i in r["vol"])]
traded = lambda r, a, b: any(a <= i < b for i in r["vol"])          # minutes [a, b)


def wilson(k, n, z=1.96):
    p, d = k / n, 1 + z * z / n
    c, h = p + z * z / (2 * n), z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return [round(p, 4), round((c - h) / d, 4), round((c + h) / d, 4), k, n]


STATES = {   # checkpoint -> state -> test; states at one checkpoint do not overlap
    "m15": {"live_at_15": lambda r: True},
    "h2": {"k1": lambda r: vol(r, 60, 120) >= 1000, "traded": lambda r: traded(r, 60, 120) and vol(r, 60, 120) < 1000,
           "quiet": lambda r: not traded(r, 60, 120)},
    "h6": {"k1": lambda r: vol(r, 240, 360) >= 1000, "traded": lambda r: traded(r, 240, 360) and vol(r, 240, 360) < 1000,
           "quiet": lambda r: not traded(r, 240, 360)},
}
OUT = {"any": lambda r: traded(r, 720, 960), "k1": lambda r: vol(r, 720, 960) >= 1000}
table = {cp: {st: {o: wilson(sum(1 for r in S if f(r) and t(r)), sum(1 for r in S if f(r))) for o, t in OUT.items()}
              for st, f in sts.items()} for cp, sts in STATES.items()}
assert sum(table["h2"][s]["any"][4] for s in table["h2"]) == len(S) == sum(table["h6"][s]["any"][4] for s in table["h6"])
doc = {"version": "clock_v1", "population": len(S), "fields": "[rate, ci_low, ci_high, k, n]",
       "outcomes": {"any": "any trade in hours 12-16", "k1": "$1,000+ volume in hours 12-16"}, "table": table}
txt = json.dumps(doc, indent=1, sort_keys=True)
open("build/clock_v1.json", "w", newline="\n").write(txt)
print(txt); print("sha256", hashlib.sha256(txt.encode()).hexdigest())
