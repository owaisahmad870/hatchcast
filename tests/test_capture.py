from lt.capture import in_sample, pool_rows, ts


def test_sample_is_deterministic_and_about_p_percent():
    mints = [f"mint{i}" for i in range(20000)]
    picked = [m for m in mints if in_sample(m)]
    assert picked == [m for m in mints if in_sample(m)]
    assert 0.05 < len(picked) / len(mints) < 0.07
    assert not any(in_sample(m, 0) for m in mints) and all(in_sample(m, 100) for m in mints)


def test_pool_rows_parses_api_shape():
    page = {"data": [{"attributes": {"address": "POOL", "pool_created_at": "2026-12-04T01:00:00Z"},
                      "relationships": {"base_token": {"data": {"id": "solana_MINT"}},
                                        "quote_token": {"data": {"id": "solana_QUOTE"}},
                                        "dex": {"data": {"id": "pump-fun"}}}}],
            "included": [{"id": "solana_MINT", "type": "token", "attributes": {"name": "N", "symbol": "S"}}]}
    (r,) = pool_rows(page, "new_pools", "2026-12-04T01:05:00Z")
    assert (r["pool"], r["token"], r["quote"], r["dex"], r["token_name"]) == ("POOL", "MINT", "QUOTE", "pump-fun", "N")
    assert ts(r["pool_created_at"]) == 1796346000
