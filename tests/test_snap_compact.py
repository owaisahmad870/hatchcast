import datetime as dt
import pyarrow as pa, pyarrow.parquet as pq
from lt import capture
from lt.capture import compact, read_all, snapshots


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.Table.from_pylist(rows), path)


def test_compact_merges_finished_days_only(tmp_path):
    t = tmp_path / "launches"
    write(t / "2026-12-03" / "010000.parquet", [{"pool": "a", "name": None}])        # all-null column
    write(t / "2026-12-03" / "020000.parquet", [{"pool": "b", "name": "x"}, {"pool": "c", "name": "y"}])
    write(t / "2026-12-03" / "bf_h003.parquet", [{"pool": "d", "name": "z"}])
    write(t / "2026-12-04" / "010000.parquet", [{"pool": "e", "name": "q"}])
    write(t / "2026-12-04" / "020000.parquet", [{"pool": "f", "name": "r"}])
    before = sorted(r["pool"] for r in read_all(t))
    assert compact(t, "2026-12-04", rows_per_part=3) == 3
    assert sorted(f.name for f in (t / "2026-12-03").iterdir()) == ["part-000.parquet", "part-001.parquet"]
    assert len(list((t / "2026-12-04").iterdir())) == 2                               # today is untouched
    assert sorted(r["pool"] for r in read_all(t)) == before                           # no row lost or added
    assert compact(t, "2026-12-04") == 0                                              # idempotent
    write(t / "2026-12-03" / "late1.parquet", [{"pool": "g", "name": "s"}])
    write(t / "2026-12-03" / "late2.parquet", [{"pool": "h", "name": "t"}])
    assert compact(t, "2026-12-04") == 2 and len(read_all(t)) == 8                    # later files join as a new part


def test_snapshots_once_per_token_in_age_window(tmp_path, monkeypatch):
    now = dt.datetime(2026, 12, 4, 3, 0, 0, tzinfo=dt.timezone.utc)
    iso = lambda age: (now - dt.timedelta(seconds=age)).strftime("%Y-%m-%dT%H:%M:%SZ")
    cohort = [{"token": "young", "pool": "P1", "pool_created_at": iso(300)},
              {"token": "due", "pool": "P2", "pool_created_at": iso(900)},
              {"token": "old", "pool": "P3", "pool_created_at": iso(4000)}]
    calls = []

    def fake_get(path, params=None):
        calls.append(path)
        if "/pools/multi/" in path:
            return {"data": [{"attributes": {"address": a, "fdv_usd": "1"}} for a in path.rsplit("/", 1)[1].split(",")]}, {}
        return {"data": {"attributes": {"holders": {"count": 7}}}}, {}

    monkeypatch.setattr(capture.cg, "get", fake_get)
    monkeypatch.setattr(capture, "INFO_P", 100)
    assert snapshots(cohort, tmp_path, now) == (1, 1)
    (s,) = read_all(tmp_path / "snap_T")
    assert s["mint"] == "due" and 890 <= s["age_s"] and '"fdv_usd"' in s["attrs"]   # age_s uses the wall clock: no upper bound
    assert read_all(tmp_path / "info_T")[0]["mint"] == "due"
    assert snapshots(cohort, tmp_path, now + dt.timedelta(seconds=60)) == (0, 0)      # already snapped
    assert len(calls) == 2


def test_read_all_merges_whole_number_and_decimal_columns(tmp_path):
    write(tmp_path / "t" / "2026-01-01" / "a.parquet", [{"mint": "a", "dev_sell_usd": 0}])       # an all-zero file is typed as integer
    write(tmp_path / "t" / "2026-01-01" / "b.parquet", [{"mint": "b", "dev_sell_usd": 1.5}])
    assert sorted(r["dev_sell_usd"] for r in read_all(tmp_path / "t")) == [0.0, 1.5]
    assert compact(tmp_path / "t", "9999-01-01") == 2 and len(read_all(tmp_path / "t")) == 2
