"""Live market snapshot for the tokens the site lists: price, FDV, the token's top pool's price change and volume, and
its GeckoTerminal image. Display only: no model, label or score reads this file. Output: data/market.json.

Cost: one tokens/multi call per 30 tokens. Open calls (before their 2-hour mark) and the newest are refreshed every
run; the whole list every FULL_EVERY seconds. Reserves are never published (dead bonding curves report phantom
reserves). A change is withheld when the pool is younger than its window, so "1 h change" never means "since birth".
"""
import json, pathlib
from urllib.parse import urlparse
from . import cg
from .capture import NET, ts

FULL_EVERY = 1800
CHUNK = 30
IMG_HOSTS = {"assets.geckoterminal.com", "coin-images.coingecko.com"}   # anything else falls back to the letter badge
H = 3600


def num(x):
    try:
        return None if x is None else float(x)
    except (TypeError, ValueError):
        return None


def image(url):
    if not url or "missing" in url:
        return None
    u = urlparse(url)
    return url if u.scheme == "https" and u.hostname in IMG_HOSTS else None


def parse(doc, now_s):
    """{mint: record} from one tokens/multi?include=top_pools response."""
    pools = {p["id"]: p["attributes"] for p in doc.get("included", []) if p.get("type") == "pool"}
    out = {}
    for t in doc.get("data", []):
        a = t["attributes"]
        top = ((t.get("relationships") or {}).get("top_pools") or {}).get("data") or []
        p = pools.get(top[0]["id"]) if top else None
        age = now_s - ts(p["pool_created_at"]) if p and p.get("pool_created_at") else None
        chg, vol = (p or {}).get("price_change_percentage") or {}, (p or {}).get("volume_usd") or {}
        out[a["address"]] = {"price": num(a.get("price_usd")), "fdv": num(a.get("fdv_usd")), "mcap": num(a.get("market_cap_usd")),
                             "chg_h1": num(chg.get("h1")) if age is not None and age >= H else None,
                             "chg_h24": num(chg.get("h24")) if age is not None and age >= 24 * H else None,
                             "vol_h1": num(vol.get("h1")), "vol_h24": num(vol.get("h24")),
                             "img": image(a.get("image_url")), "pool": p and p.get("address"), "at": now_s}
    return out


def run(data, now, budget_ok=True):
    data, now_s = pathlib.Path(data), int(now.timestamp())
    path = data / "market.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"tokens": {}, "full_utc": 0}
    live = json.loads((data / "live.json").read_text(encoding="utf-8")) if (data / "live.json").exists() else {}
    tk = json.loads((data / "track.json").read_text(encoding="utf-8")) if (data / "track.json").exists() else {}
    rows = live.get("forecasts", []) + live.get("survivors", []) + tk.get("best", []) + tk.get("missed_high", []) + tk.get("missed_low", [])
    want = list(dict.fromkeys(r["mint"] for r in rows))
    hot = list(dict.fromkeys([r["mint"] for r in rows if r.get("t0", 0) + 2 * H > now_s] +
                             [r["mint"] for r in sorted(rows, key=lambda r: -r.get("t0", 0))[:CHUNK]]))
    full = budget_ok and now_s - old.get("full_utc", 0) >= FULL_EVERY
    todo = want if full else hot
    tokens = {m: v for m, v in old.get("tokens", {}).items() if m in set(want)}
    for i in range(0, len(todo), CHUNK):
        try:
            d, _ = cg.get(f"{NET}/tokens/multi/" + ",".join(todo[i:i + CHUNK]), {"include": "top_pools"})
            tokens.update(parse(d, now_s))
        except RuntimeError as e:                 # keep the older snapshot for these tokens
            print("market error", str(e)[:80])
    doc = {"updated": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "full_utc": now_s if full else old.get("full_utc", 0),
           "source": "GeckoTerminal via the CoinGecko API (tokens/multi, top pool)", "tokens": tokens}
    path.write_text(json.dumps(doc, sort_keys=True, ensure_ascii=False), encoding="utf-8", newline="\n")
    return len(todo), len(tokens)
