"""Forecast job: score every LIVE@T sample token that has no forecast yet, write the batch, memo its hash on Solana.

Runs inside the capture job right after features are derived, so a forecast is on-chain within minutes of T.
Batch file : data/predictions/<date>/<HHMMSS>.jsonl   canonical JSON lines, sorted by mint
Sidecar    : data/predictions/<date>/<HHMMSS>.meta.json  batch id, sha256, model, memo signature and blockTime
Memo text  : LT1|<batch_id>|<sha256 of the batch file>|<model sha8>   (LTS|... while the model is a SAMPLE)
"""
import datetime as dt, hashlib, json, math, pathlib, time
import numpy as np, pandas as pd, lightgbm as lgb
from . import dataset, memo
from .capture import T_SEC

ROOT = pathlib.Path(__file__).resolve().parent.parent
D_SEC = 2700


def load_model(name=None):
    name = name or (ROOT / "models" / "ACTIVE").read_text().strip()
    raw = (ROOT / "models" / name / "model.json").read_bytes()
    m = json.loads(raw)
    m["sha256"], m["name"] = hashlib.sha256(raw).hexdigest(), name
    m["sample"] = bool(m.get("sample", False))     # only an artifact that says so is a sample
    for t in m["targets"].values():
        t["_boosters"] = [lgb.Booster(model_str=s) for s in t["boosters"]]
    return m


def frame(rows, model, target):
    """Rows (dicts from dataset.row) -> the frame the trees were trained on, same dtypes and category levels."""
    x = pd.DataFrame(rows)[model["features"]].copy()
    cats = model["targets"][target]["categories"]
    for c in x.columns:
        if c in cats:
            x[c] = pd.Categorical(x[c].astype(str), categories=cats[c])
        elif x[c].dtype == bool:
            x[c] = x[c].astype(float)
        else:
            x[c] = pd.to_numeric(x[c], errors="coerce")
    return x


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def logit(p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def score(rows, model):
    """Model and baseline probabilities for each row. Returns {target: {"p": [...], "b1": [...], "b1r": [...]}}."""
    out = {}
    for t, art in model["targets"].items():
        raw = np.mean([b.predict(frame(rows, model, t)) for b in art["_boosters"]], axis=0)
        a, b = art["platt"]
        res = {"p": sigmoid(a * logit(raw) + b)}
        df = pd.DataFrame(rows)
        for name, bl in art["baselines"].items():
            v = df[bl["cols"]].astype(float).to_numpy()
            v = np.sign(v) * np.log1p(np.abs(v))
            v = np.where(np.isnan(v), np.array(bl["med"]), v)
            res[name] = sigmoid(((v - np.array(bl["mu"])) / np.array(bl["sd"])) @ np.array(bl["coef"]) + bl["intercept"])
        if art.get("serve") == "b1r":             # the floor: this target's model did not beat the recency baseline,
            res["p"] = res["b1r"]                 # so the baseline itself is what gets published
        out[t] = res
    return out


def canonical(rows):
    """The exact bytes that are hashed and memo'd: one JSON object per line, keys sorted, rows sorted by mint."""
    return "".join(json.dumps(r, sort_keys=True, separators=(",", ":")) + "\n" for r in sorted(rows, key=lambda r: r["mint"])).encode()


def batches(data):
    """Every batch: (meta dict, list of forecast rows)."""
    for m in sorted((pathlib.Path(data) / "predictions").rglob("*.meta.json")):
        meta = json.loads(m.read_text())
        rows = [json.loads(ln) for ln in m.with_name(m.name.replace(".meta.json", ".jsonl")).read_text().splitlines() if ln]
        yield m, meta, rows


def send(meta, urls=None):
    """Memo a batch (idempotent) and fill in signature and blockTime. Never raises: a failed memo is retried next run."""
    try:
        sig = memo.send_memo(urls or memo.MAINNET, meta["memo_text"])
        for _ in range(10):
            try:
                text, bt, _ = memo.read_memo(urls or memo.MAINNET, sig)
                if text == meta["memo_text"]:
                    meta["memo_sig"], meta["block_time"] = sig, bt
                break
            except RuntimeError:
                time.sleep(2)
    except Exception as e:                       # RPC trouble must not lose the batch
        print("memo failed:", str(e)[:120])
    return meta


def run(data, priv, now, model=None, do_memo=True, max_age=D_SEC - T_SEC):
    """Forecast new LIVE@T tokens. Returns (n forecasts, batch meta or None)."""
    data = pathlib.Path(data)
    model = model or load_model()
    now_s = int(now.timestamp())
    done, start = set(), None
    for path, meta, rows in batches(data):
        if meta["model_sha256"] == model["sha256"]:
            done |= {r["mint"] for r in rows}
            start = min(start or meta["created"], meta["created"])
        if do_memo and not meta.get("memo_sig"):  # an earlier memo failed: try again (the hash is unchanged)
            path.write_text(json.dumps(send(meta), sort_keys=True))
    # Refresh the hourly SOL price when its newest point is over 65 minutes old. (Keyed on the data, not the file's
    # modification time: a fresh checkout always looks "just modified", so the price would never refresh.)
    newest = max((r["ts"] for r in dataset.read_all(pathlib.Path(priv) / "context")), default=0)
    # The hour's point is published ~30 min after the hour; until then every 3-min run refetched (~260 calls/day).
    # Retry at most every 15 min: a missing point means features use the previous hour's price, as before.
    tried = pathlib.Path(priv) / "context" / "sol_last_try.txt"
    last_try = int(tried.read_text()) if tried.exists() else 0
    if newest < now_s // 3600 * 3600 and now_s - last_try >= 900:   # current hour's point missing: fetch
        tried.parent.mkdir(parents=True, exist_ok=True); tried.write_text(str(now_s))
        try:
            dataset.fetch_sol(priv, now_s)
        except Exception as e:
            print("sol context fetch failed:", str(e)[:80])
    P = dataset.prepare(dataset.load(data, priv, model.get("label_usd", 500.0)))
    wall = int(time.time())
    todo = [m for m in P["live"] if m not in done and wall - (P["cohort"][m]["t0"] + T_SEC) <= max_age
            and P["cohort"][m]["t0"] + T_SEC <= wall]
    if not todo:
        return 0, None
    rows = dataset.build(P, only=todo)
    sc = score(rows, model)
    r6 = lambda v: None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), 6)
    out = []
    for i, r in enumerate(rows):
        o = {"mint": r["mint"], "t0": r["t0"], "dex": r["dex_id"], "active_at_T": bool(r["active_at_T"]),
             "model": model["sha256"][:8], "sample": model["sample"]}
        for t in sc:
            o.update({f"p_{t}": r6(sc[t]["p"][i]), f"b0_{t}": r6(r.get(f"b0_{t}")), f"b1_{t}": r6(sc[t]["b1"][i]), f"b1r_{t}": r6(sc[t]["b1r"][i])})
            if "b1p" in sc[t]:                    # price-path targets only, so Y5/Y6 batches are byte-identical to before
                o[f"b1p_{t}"] = r6(sc[t]["b1p"][i])
        out.append(o)
    body = canonical(out)
    batch_id = now.strftime("%Y%m%d-%H%M%S")
    sha = hashlib.sha256(body).hexdigest()
    folder = data / "predictions" / now.strftime("%Y-%m-%d")
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{now.strftime('%H%M%S')}.jsonl").write_bytes(body)
    meta = {"batch_id": batch_id, "n": len(out), "sha256": sha, "model_sha256": model["sha256"], "model_name": model["name"],
            "sample": model["sample"], "created": now_s, "memo_sig": None, "block_time": None,
            "served_as_baseline": sorted(t for t, a in model["targets"].items() if a.get("serve") == "b1r"),
            "not_validated": model.get("not_validated", []), "label_usd": model.get("label_usd", 500.0),
            "memo_text": f"{'LTS' if model['sample'] else 'LT1'}|{batch_id}|{sha}|{model['sha256'][:8]}"}
    side = folder / f"{now.strftime('%H%M%S')}.meta.json"
    side.write_text(json.dumps(meta, sort_keys=True))
    if do_memo:
        meta = send(meta)
        side.write_text(json.dumps(meta, sort_keys=True))
    try:                                          # after the forecast is stored and sent: a chart must never cost a forecast
        from . import signals
        signals.store(rows, model, data, now)
    except Exception as e:
        print("signals store failed:", repr(e)[:200])
    return len(out), meta
