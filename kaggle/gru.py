"""GRU on the first 15 one-minute bars, history only (ledger 8 Dec 03:25). Runs on Kaggle (torch); writes gru_result.json.

Output: grid results, chosen config, GRU vs logistic on the last 20% by t0, final weights (5 seeds, all rows),
and reference inputs/outputs so the numpy forward pass (lt/gru.py) can be checked against torch.
"""
import glob, json, sys
import numpy as np, torch
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, log_loss

HEADS = ["any_h1_2", "k1_h1_2", "r1", "r1b", "k1_h4_6", "any_h12_16"]
src = (sys.argv[1:] or glob.glob("/kaggle/input/**/gru_hist.npz", recursive=True) or ["build/gru_hist/gru_hist.npz"])[0]
d = np.load(src)
X, Y, t0 = d["X"].astype(np.float32), d["Y"].astype(np.float32), d["t0"]
o = np.argsort(t0, kind="stable"); X, Y = X[o], Y[o]
cut = int(0.8 * len(X))


class Net(torch.nn.Module):
    def __init__(s, h, p):
        super().__init__(); s.gru = torch.nn.GRU(4, h, batch_first=True); s.drop = torch.nn.Dropout(p); s.out = torch.nn.Linear(h, len(HEADS))
    def forward(s, x):
        return s.out(s.drop(s.gru(x)[1][0]))


def norm(Xtr):
    m, sd = Xtr.reshape(-1, 4).mean(0), Xtr.reshape(-1, 4).std(0) + 1e-6
    return m.astype(np.float32), sd.astype(np.float32)


def fit(Xtr, Ytr, h, p, seed, epochs, Xva=None, Yva=None, patience=10):
    torch.manual_seed(seed); np.random.seed(seed)
    net, lossf = Net(h, p), torch.nn.BCEWithLogitsLoss()
    opt = torch.optim.Adam(net.parameters(), lr=1e-3, weight_decay=1e-4)
    xt, yt = torch.tensor(Xtr), torch.tensor(Ytr)
    best, best_ep, best_state, wait = 1e9, 0, None, 0
    for ep in range(1, epochs + 1):
        net.train(); perm = torch.randperm(len(xt))
        for i in range(0, len(xt), 64):
            b = perm[i:i + 64]; opt.zero_grad(); lossf(net(xt[b]), yt[b]).backward(); opt.step()
        if Xva is None: continue
        net.eval()
        with torch.no_grad(): v = lossf(net(torch.tensor(Xva)), torch.tensor(Yva)).item()
        if v < best - 1e-5: best, best_ep, wait, best_state = v, ep, 0, {k: x.clone() for k, x in net.state_dict().items()}
        else:
            wait += 1
            if wait >= patience: break
    if best_state: net.load_state_dict(best_state)
    net.eval(); return net, best_ep


def prob(net, Xn):
    with torch.no_grad(): return torch.sigmoid(net(torch.tensor(Xn))).numpy().astype(np.float64)


def metrics(Yv, Pv):
    Pv = np.clip(Pv, 1e-6, 1 - 1e-6)
    return {h: {"auc": float(roc_auc_score(Yv[:, j], Pv[:, j])) if 0 < Yv[:, j].sum() < len(Yv) else None,
                "logloss": float(log_loss(Yv[:, j], Pv[:, j], labels=[0, 1])), "pos": int(Yv[:, j].sum())} for j, h in enumerate(HEADS)}


def agg(X):  # logistic baseline: 15-minute aggregates
    peak = np.maximum(0, X[:, :, 0].max(1))
    return np.c_[X[:, :, 2].sum(1), X[:, :, 3].sum(1), X[:, 14, 0], 1 - np.exp(X[:, 14, 0] - peak)]


m, sd = norm(X[:cut]); Xtr, Xva = (X[:cut] - m) / sd, (X[cut:] - m) / sd
grid = []
for h in (16, 32):
    for p in (0.0, 0.2):
        net, ep = fit(Xtr, Y[:cut], h, p, 0, 100, Xva, Y[cut:])
        grid.append({"hidden": h, "dropout": p, "epochs": ep, "val": metrics(Y[cut:], prob(net, Xva))})
        print(grid[-1]["hidden"], p, ep, grid[-1]["val"]["k1_h1_2"], flush=True)
best = min(grid, key=lambda g: (g["val"]["k1_h1_2"]["logloss"] + g["val"]["any_h12_16"]["logloss"]) / 2)  # amendment 8 Dec 03:55

# logistic baseline, same split
A = agg(X); am, asd = A[:cut].mean(0), A[:cut].std(0) + 1e-9
L = np.c_[[LogisticRegression(max_iter=1000).fit((A[:cut] - am) / asd, Y[:cut, j]).predict_proba((A[cut:] - am) / asd)[:, 1]
           for j in range(len(HEADS))]].T
net, _ = fit(Xtr, Y[:cut], best["hidden"], best["dropout"], 0, best["epochs"])  # chosen config, fixed epochs, train split
G = prob(net, Xva)
rng = np.random.default_rng(0); n = len(G); diff = {}
for j, hname in enumerate(HEADS):  # paired row bootstrap of log-loss gain (logistic minus GRU)
    y, g, l = Y[cut:, j], np.clip(G[:, j], 1e-6, 1 - 1e-6), np.clip(L[:, j], 1e-6, 1 - 1e-6)
    ll = lambda p: -(y * np.log(p) + (1 - y) * np.log(1 - p))
    dd = ll(l) - ll(g); bs = [dd[rng.integers(0, n, n)].mean() for _ in range(1000)]
    diff[hname] = {"gain": float(dd.mean()), "ci95": [float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))]}

# final: all rows, chosen config and epoch count, 5 seeds
fm, fsd = norm(X); Xn = (X - fm) / fsd
seeds = []
for s in range(5):
    net, _ = fit(Xn, Y, best["hidden"], best["dropout"], s, best["epochs"])
    seeds.append({k: v.numpy().tolist() for k, v in net.state_dict().items()})
ref_x = X[:5]
ref_p = np.mean([prob(_n, (ref_x - fm) / fsd) for _n in [fit(Xn, Y, best["hidden"], best["dropout"], s, best["epochs"])[0] for s in range(5)]], 0)
json.dump({"heads": HEADS, "rows": len(X), "train_rows": cut, "grid": grid, "chosen": best,
           "val_gru": metrics(Y[cut:], G), "val_logistic": metrics(Y[cut:], L), "gain_gru_over_logistic": diff,
           "model": {"hidden": best["hidden"], "mean": fm.tolist(), "std": fsd.tolist(), "seeds": seeds},
           "reference": {"x": ref_x.tolist(), "p": ref_p.tolist()}, "torch": torch.__version__},
          open("gru_result.json", "w"))
print(json.dumps({"chosen": {k: best[k] for k in ("hidden", "dropout", "epochs")}, "gru": metrics(Y[cut:], G),
                  "logistic": metrics(Y[cut:], L), "gain": diff}, indent=1))
