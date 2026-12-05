"""Track record since launch: how Hatchcast's counted calls turned out. Output: data/track.json, and
data/track_calls.csv (every counted call with its outcome and proof), rewritten at most once per hour.

Counted calls only (memo landed within 45 minutes of launch), from every model that is not a sample. Each row keeps
its model, so a page can show where one model handed over to the next.
"""
import csv, io, json, pathlib
import pandas as pd

H = 3600
BANDS = [(0.0, 0.05, "under 5%"), (0.05, 0.2, "5 to 20%"), (0.2, 0.5, "20 to 50%"), (0.5, 1.01, "50% or more")]
CSV_COLS = ["model", "batch_id", "mint", "name", "symbol", "launchpad", "launched_utc", "chance_2h", "typical_2h", "chance_6h",
            "still_trading_2h", "still_trading_6h", "still_trading_7d", "halved_2h", "doubled_2h", "batch_sha256", "memo_signature"]


def utc(s):
    return pd.Timestamp(int(s), unit="s", tz="UTC").strftime("%Y-%m-%dT%H:%M:%SZ")


def build(rows, labels, y3, risk, names, flags_track, now_s, metrics, wilson):
    """rows: batch rows of every model (dicts with sample, valid, p_y5, ...). Returns (doc, csv rows)."""
    real = [r for r in rows if not r.get("sample") and r.get("valid")]
    real.sort(key=lambda r: r["t0"])
    y5, y6 = labels["y5"], labels["y6"]
    g = [r for r in real if y5.get(r["mint"]) is not None]
    doc = {"since_utc": min((r["created"] for r in real), default=None), "calls": len(real), "graded_2h": len(g),
           "still_trading_2h": sum(y5[r["mint"]] for r in g),
           "models": sorted({(r["model_name"], r["model_sha"]) for r in real}, key=lambda m: m[0])}
    # 2: did our odds come true?
    doc["bands"] = []
    for lo, hi, name in BANDS:
        b = [r for r in g if lo <= r["p_y5"] < hi]
        k = sum(y5[r["mint"]] for r in b)
        doc["bands"].append({"band": name, "from": lo, "to": min(hi, 1.0), "n": len(b), "k": int(k),
                             "rate": round(k / len(b), 4) if b else None, "ci95": wilson(k, len(b)),
                             "mean_forecast": round(sum(r["p_y5"] for r in b) / len(b), 4) if b else None})
    doc["base_rate_2h"] = round(doc["still_trading_2h"] / len(g), 4) if g else None
    # 3: skill by UTC day of launch (Brier skill against the launchpad's typical rate)
    doc["daily"] = []
    if g:
        o = pd.DataFrame([{"t0": r["t0"], "y": y5[r["mint"]], "p": r["p_y5"], "b0": r.get("b0_y5"), "b1": r.get("b1_y5"),
                           "b1r": r.get("b1r_y5"), "model": r["model_name"]} for r in g])
        o["b0"] = o["b0"].ffill().bfill()
        o["day"] = pd.to_datetime(o["t0"], unit="s", utc=True).dt.strftime("%Y-%m-%d")
        for day, part in o.groupby("day"):
            m = metrics(part.reset_index(drop=True), n_boot=300)
            doc["daily"].append({"day": day, "n": int(len(part)), "positives": int(part["y"].sum()),
                                 "models": sorted(part["model"].unique().tolist()),
                                 "brier_skill_vs_b0": m.get("brier_skill_vs_b0"), "ci95": (m.get("ci95") or {}).get("brier_skill_vs_b0"),
                                 "note": m.get("note")})
    # 5 and 6: best calls and worst misses, from graded calls (no wallet, no price claims)
    def card(r):
        nm = names.get(r["mint"], (None, None, None))
        return {"mint": r["mint"], "name": nm[0], "symbol": nm[1], "dex": nm[2] or r.get("dex"), "t0": r["t0"], "p_y5": r["p_y5"],
                "b0_y5": r.get("b0_y5"), "memo_sig": r.get("memo_sig"),
                "outcome": {"y5": y5.get(r["mint"]), "y6": y6.get(r["mint"]), "y3": y3.get(r["mint"]),
                            "r1": (risk.get(r["mint"]) or {}).get("r1"), "r2": (risk.get(r["mint"]) or {}).get("r2")}}
    survived = [r for r in real if y6.get(r["mint"]) == 1 or y3.get(r["mint"]) == 1]
    doc["best"] = [card(r) for r in sorted(survived, key=lambda r: -r["p_y5"])[:12]]
    doc["missed_high"] = [card(r) for r in sorted((r for r in g if y5[r["mint"]] == 0), key=lambda r: -r["p_y5"])[:8]]
    doc["missed_low"] = [card(r) for r in sorted((r for r in g if y5[r["mint"]] == 1), key=lambda r: r["p_y5"])[:8]]
    # 8: launch-wallet warnings, how often each fired and what followed
    doc["warnings"] = flags_track
    doc["updated"] = utc(now_s)
    out = [{"model": r["model_name"], "batch_id": r["batch_id"], "mint": r["mint"], "name": names.get(r["mint"], (None,))[0],
            "symbol": names.get(r["mint"], (None, None))[1], "launchpad": r.get("dex"), "launched_utc": utc(r["t0"]),
            "chance_2h": r["p_y5"], "typical_2h": r.get("b0_y5"), "chance_6h": r.get("p_y6"),
            "still_trading_2h": y5.get(r["mint"]), "still_trading_6h": y6.get(r["mint"]), "still_trading_7d": y3.get(r["mint"]),
            "halved_2h": (risk.get(r["mint"]) or {}).get("r1"), "doubled_2h": (risk.get(r["mint"]) or {}).get("r2"),
            "batch_sha256": r.get("batch_sha256"), "memo_signature": r.get("memo_sig")} for r in real]
    return doc, out


def write(data, doc, calls, now_s):
    """track.json every run; the CSV only when the hour has changed since it was last written."""
    data = pathlib.Path(data)
    path = data / "track.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    doc["csv_hour"] = old.get("csv_hour")
    if old.get("csv_hour") != now_s // H or not (data / "track_calls.csv").exists():
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=CSV_COLS, lineterminator="\n")
        w.writeheader(); w.writerows(calls)
        (data / "track_calls.csv").write_text(buf.getvalue(), encoding="utf-8", newline="\n")
        doc["csv_hour"], doc["csv_rows"] = now_s // H, len(calls)
    else:
        doc["csv_rows"] = old.get("csv_rows")
    path.write_text(json.dumps(doc, sort_keys=True, ensure_ascii=False), encoding="utf-8", newline="\n")
