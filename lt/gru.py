"""GRU score from a launch's first 15 one-minute bars. Trained on history only, on Kaggle (kaggle/gru.py); served here
with numpy (no torch in Actions). Bars come from stored launch-pool trades, built the way
build/hist_scripts/gru_data.py builds them from CoinGecko candles."""
import json, math
import numpy as np
from .features import price


def bars(trades, t0, pool):
    """15 x 4 per minute: ln(close/p0) clipped to +-5, ln(high/low) (0 if no trade), ln(1 + USD volume), traded flag."""
    base = int(t0) // 60 * 60
    tr = sorted((t for t in trades if t.get("pool_address") == pool and base <= t["block_timestamp"] < base + 900), key=lambda t: t["block_timestamp"])
    tr = [t for t in tr if price(t) == price(t) and price(t) > 0]
    x = np.zeros((15, 4), np.float32)
    if not tr:
        return None
    p0 = last = price(tr[0])
    by = {}
    for t in tr:
        by.setdefault((t["block_timestamp"] - base) // 60, []).append(t)
    for i in range(15):
        m = by.get(i)
        if m:
            ps = [price(t) for t in m]
            last = ps[-1]
            x[i, 1], x[i, 2], x[i, 3] = math.log(max(ps) / min(ps)), math.log1p(sum(t["volume_in_usd"] or 0 for t in m)), 1
        x[i, 0] = max(-5, min(5, math.log(last / p0)))
    return x


def _sig(z):
    return 1 / (1 + np.exp(-z))


def forward(seed, h, x):
    """torch.nn.GRU (gate order r, z, n) over x (n, 15, 4), then the linear head on the last hidden state."""
    Wi, Wh = np.array(seed["gru.weight_ih_l0"]), np.array(seed["gru.weight_hh_l0"])
    bi, bh = np.array(seed["gru.bias_ih_l0"]), np.array(seed["gru.bias_hh_l0"])
    s = np.zeros((x.shape[0], h))
    for t in range(x.shape[1]):
        gi, gh = x[:, t] @ Wi.T + bi, s @ Wh.T + bh
        r, z = _sig(gi[:, :h] + gh[:, :h]), _sig(gi[:, h:2 * h] + gh[:, h:2 * h])
        n = np.tanh(gi[:, 2 * h:] + r * gh[:, 2 * h:])
        s = (1 - z) * n + z * s
    return s @ np.array(seed["out.weight"]).T + np.array(seed["out.bias"])


def predict(model, X):
    """Mean probability over the seeds, per head. X: (n, 15, 4) raw bars."""
    Xn = (np.asarray(X, np.float64) - np.array(model["mean"])) / np.array(model["std"])
    return np.mean([_sig(forward(s, model["hidden"], Xn)) for s in model["seeds"]], 0)


def load(path):
    r = json.load(open(path))
    return {**r["model"], "heads": r["heads"], "reference": r["reference"]}


def check(model):
    """Numpy must match the torch outputs the kernel saved for fixed inputs."""
    d = np.abs(predict(model, model["reference"]["x"]) - np.array(model["reference"]["p"])).max()
    assert d < 1e-5, f"numpy forward differs from torch by {d}"
    return d
