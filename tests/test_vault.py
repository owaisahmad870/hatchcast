"""The vault scorer refuses a closed vault, never strays into it on a dry run, and publishes no private-derived column."""
import hashlib, importlib.util, json, pathlib
import pandas as pd, pytest

spec = importlib.util.spec_from_file_location("vault", pathlib.Path(__file__).parent.parent / "kaggle" / "vault.py")
vault = importlib.util.module_from_spec(spec); spec.loader.exec_module(vault)


def build(tmp, vault_open):
    df = pd.DataFrame({"mint": ["a", "b"], "t0": [vault.VAULT[0], vault.DRY[0]], "wh_alive_rate": [0.1, 0.2], "uniq_buyers": [3.0, 4.0]})
    df.to_parquet(tmp / "v1.parquet")
    (tmp / "manifest.json").write_text(json.dumps({"sha256": "x", "vault_open": vault_open,
                                                   "features": ["wh_alive_rate", "uniq_buyers"], "private_derived_aggregates": ["wh_alive_rate"]}))


def test_closed_vault_is_refused(tmp_path):
    build(tmp_path, False)
    with pytest.raises(SystemExit, match="open-vault"):
        vault.run(tmp_path, vault.ROOT / "models" / "v1" / "model.json")


def test_dry_run_window_ends_before_the_vault():
    assert vault.DRY[1] < vault.VAULT[0] and vault.VAULT == (1796536800, 1796621400)   # 6 Dec 06:00Z, 7 Dec 05:30Z


def test_public_table_drops_private_derived_columns(tmp_path):
    build(tmp_path, True)
    man = vault.public_table(tmp_path, tmp_path / "pub")
    pub = pd.read_parquet(tmp_path / "pub" / "v1.parquet")
    assert not [c for c in pub.columns if c.startswith("wh_")] and man["features"] == ["uniq_buyers"]
    assert man["sha256"] == hashlib.sha256((tmp_path / "pub" / "v1.parquet").read_bytes()).hexdigest() and man["vault_open"]
