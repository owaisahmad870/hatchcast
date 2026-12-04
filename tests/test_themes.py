from lt.themes import build, terms

NOW = 1_800_000_000
ISO = lambda t: __import__("datetime").datetime.fromtimestamp(t, __import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
H = 3600


def test_terms_normalise_names():
    assert terms("BabyDoge Coin", "BDOGE") == {"baby", "doge", "bdoge"}        # camelCase split; "coin" is a stop word
    assert terms("ＴＲＵＭＰ 2028!!", "") == {"trump"}                              # full-width letters fold; bare numbers dropped
    assert terms("猫 cat 🚀", "") == {"猫", "cat", "🚀"} and terms("a of", "x") == set()


def launch(i, age_h, name, dex="pump-fun"):
    return {"token": f"t{i}", "dex": dex, "pool_created_at": ISO(NOW - int(age_h * H)), "token_name": name, "token_symbol": "X" + str(i % 3)}


def test_surging_theme_is_found_and_steady_one_is_not():
    L, i = [], 0
    for h in range(96):                                                        # "dog": steady, 2 an hour for four days
        for _ in range(2):
            L.append(launch(i, h + 0.5, "Dog Thing")); i += 1
    for k in range(40):                                                        # "moonpig mania": 40 launches in the last 4 hours, none before
        L.append(launch(i, k / 10, "Moonpig Mania")); i += 1
    L.append(launch(i, 1, "Moonpig Mania", dex="pumpswap"))                    # not a launchpad: ignored
    feats = [{"mint": f"t{j}", "secs_since_last_trade": 10 if j % 2 else 900} for j in range(i - 40, i)]
    y5 = {f"t{j}": int(j % 4 == 1) for j in range(i - 40, i) if j % 2}
    doc = build(L, feats, y5, NOW)
    s = {t["theme"]: t for t in doc["surging"]}
    assert len({"moonpig", "mania"} & set(s)) == 1 and "dog" not in s          # the two words share every launch: one theme, not two
    m = s.get("moonpig") or s["mania"]
    assert (m["launches_24h"], m["launches_prior_72h"], m["state"], m["examples"]) == (40, 0, "born", ["Moonpig Mania"])
    assert (m["sample_tokens"], m["alive_at_minute_15"]) == (40, 20) and m["alive_2h"]["of_live_labelled"] == 20
    assert m["alive_2h"]["survived"] == sum(y5.values()) and doc["launches_24h"] == 48 + 40
    assert doc["biggest"][0]["theme"] in ("dog", "thing") and doc["copycats_last_hour"][0] == {"name": "moonpig mania", "launches": 11}
