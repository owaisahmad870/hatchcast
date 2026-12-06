"""Pairing shares cover every pump.fun launch; graduation is counted only among sampled launches live at 15 minutes."""
import pyarrow as pa, pyarrow.parquet as pq
from lt import pairing
from lt.score import wilson


def put(path, rows):
    path.mkdir(parents=True); pq.write_table(pa.Table.from_pylist(rows), path / "a.parquet")


def test_shares_and_graduation_by_pairing(tmp_path):
    L = [{"token": f"t{i}", "dex": "pump-fun", "quote": pairing.SOL if i < 8 else "OTHERTOKEN", "pool_created_at": "2026-12-05T00:00:00Z"} for i in range(10)]
    L.append({"token": "x", "dex": "meteora-dbc", "quote": "OTHERTOKEN", "pool_created_at": "2026-12-05T00:00:00Z"})   # not pump.fun
    put(tmp_path / "launches" / "d", L)
    put(tmp_path / "features_T" / "d", [{"mint": m, "secs_since_last_trade": s} for m, s in (("t0", 10), ("t1", 10), ("t8", 10), ("t9", 900))])
    put(tmp_path / "labels_y1" / "d", [{"mint": m, "completed": c} for m, c in (("t0", True), ("t1", False), ("t8", False), ("t9", True))])
    d = pairing.compute(tmp_path, wilson)
    assert d["launches"] == 10 and d["by_pairing"]["token"] == {"launches": 2, "share": 0.2}
    g = d["graduated_24h_among_live_at_15min"]
    assert (g["SOL"]["k"], g["SOL"]["n"]) == (1, 2) and (g["token"]["k"], g["token"]["n"]) == (0, 1)   # t9 not live at 15 min
    assert set(d["examples_token_paired"]) == {"t8", "t9"}
