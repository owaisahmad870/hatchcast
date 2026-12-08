"""Export the GRU history set (ledger 8 Dec 03:25) as arrays only: no mint, no wallet. -> build/gru_hist/gru_hist.npz"""
import runpy, io, contextlib, pathlib, numpy as np

with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path("build/hist_scripts/full.py")
R, P, vol = g["R"], g["P"], g["vol"]
rows = sorted((r for r in R if r["firstm"] == 0 and any(10 <= i < 15 for i in r["vol"])), key=lambda r: float(r["t0"]))


def bars(p0, mins):
    """15 x 4: ln(close/p0), ln(high/low), ln(1+usd), traded. Gaps carry the last close."""
    x, last = np.zeros((15, 4), np.float32), p0
    for i in range(15):
        c = mins.get(i)
        if c:
            last = c[4]
            x[i, 1] = np.log(c[2] / c[3]) if c[2] and c[3] and c[3] > 0 else 0
            x[i, 2], x[i, 3] = np.log1p(c[5] or 0), 1
        x[i, 0] = np.clip(np.log(last / p0), -5, 5)
    return x


X = np.stack([bars(P[r["mint"]][0], P[r["mint"]][2]) for r in rows])
c = lambda r, i: P[r["mint"]][1][i]
# heads: any h1-2, $1k h1-2, R1, R1b, then lasting life (amendment 8 Dec 03:55): $1k h4-6, any trade h12-16
Y = np.array([[any(60 <= i < 120 for i in r["vol"]), vol(r, 60, 120) >= 1000,
               c(r, 134) <= .5 * c(r, 14), c(r, 134) <= .1 * c(r, 14),
               vol(r, 240, 360) >= 1000, any(720 <= i < 960 for i in r["vol"])] for r in rows], np.float32)
pads = sorted({r["launchpad"] for r in rows})
out = pathlib.Path("build/gru_hist"); out.mkdir(exist_ok=True)
np.savez_compressed(out / "gru_hist.npz", X=X, Y=Y, t0=np.array([float(r["t0"]) for r in rows]),
                    pad=np.array([pads.index(r["launchpad"]) for r in rows], np.int8), pads=np.array(pads))
assert X.shape == (2431, 15, 4) and np.isfinite(X).all(), X.shape
print(X.shape, "positives any/1k/R1/R1b:", Y.sum(0).astype(int), "pads:", pads)
