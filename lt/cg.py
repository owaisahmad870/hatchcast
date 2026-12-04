"""One CoinGecko HTTP wrapper: header auth, throttle, 429 backoff, call log, receipts.

The key never appears in a URL, a log line or a receipt.
"""
import hashlib, json, os, time, datetime as dt, pathlib, urllib.request, urllib.parse, urllib.error

BASE = "https://pro-api.coingecko.com/api/v3"
MIN_GAP = 0.6  # s between calls (~100/min): the 500/min key limit is shared with another workload
_last = 0.0
CALLS = []  # one receipt per call: path, params, utc, status, sha256


def _key():
    k = os.environ.get("COINGECKO_API_KEY")
    if not k:
        env = pathlib.Path(__file__).resolve().parent.parent / ".env"
        if env.exists():
            for ln in env.read_text().splitlines():
                if ln.startswith("COINGECKO_API_KEY="):
                    k = ln.split("=", 1)[1].strip()
    if not k:
        raise SystemExit("COINGECKO_API_KEY is not set (see .env.example)")
    return k


def get(path, params=None, tries=5):
    """GET path -> (parsed json, receipt). Raises on a non-retryable error."""
    global _last
    params = {k: v for k, v in sorted((params or {}).items()) if v is not None}
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    for attempt in range(tries):
        wait = MIN_GAP - (time.monotonic() - _last)
        if wait > 0:
            time.sleep(wait)
        _last = time.monotonic()
        utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        req = urllib.request.Request(url, headers={"x-cg-pro-api-key": _key(), "accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body, status = r.read(), r.status
        except urllib.error.HTTPError as e:
            body, status = e.read(), e.code
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            body, status = b"", 0
        rec = {"path": path, "params": params, "utc": utc, "status": status,
               "sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body)}
        CALLS.append(rec)
        if status == 200:
            return json.loads(body), rec
        if status in (0, 429, 500, 502, 503, 504) and attempt < tries - 1:
            time.sleep(min(60, 2 ** attempt * 2))
            continue
        raise RuntimeError(f"GET {path} -> {status}: {body[:200]!r}")


def credits():
    """Current /key usage (lags 5-15 s; another workload shares the key)."""
    d, _ = get("/key")
    return d


def ok_calls():
    return sum(1 for c in CALLS if c["status"] == 200 and c["path"] != "/key")
