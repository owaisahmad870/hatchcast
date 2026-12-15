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


def test_narrative_warning_shares_published_with_their_sample_size():
    L, i = [], 0
    for k in range(40):
        L.append(launch(i, k / 10, "Moonpig Mania")); i += 1
    for k in range(10):
        L.append(launch(i, k / 10, "Tiny Frog")); i += 1
    F = ("f1_launch_heavy", "f2_launch_sold_out", "f3_concentrated", "f4_repeat_launcher", "f5_shared_funder")
    flags = {f"t{j}": {**{k: False for k in F}, "f3_concentrated": j % 4 == 0} for j in range(i)}
    doc = build(L, [], {}, NOW, min_24h=5, flags=flags)
    t = {x["theme"]: x for x in doc["biggest"]}
    m = t.get("moonpig") or t["mania"]
    assert m["warnings"]["n"] == 40 and m["warnings"]["f3_concentrated"]["k"] == 10
    assert (t.get("tiny") or t["frog"])["warnings"]["n"] == 10                  # small sample: published with its n, the site flags it
    assert doc["warnings_all_launches"]["n"] == 50 and "warnings" not in str(build(L, [], {}, NOW, min_24h=5)["biggest"])


def test_per_launchpad_counts_add_up_to_the_totals():
    L, i = [], 0
    for k in range(30):                                                        # last 24 h: 20 on pump.fun, 10 on LetsBonk
        L.append(launch(i, k / 2, "Moonpig", dex="pump-fun" if k < 20 else "letsbonk-fun")); i += 1
    for k in range(6):                                                         # the 72 h before: pump.fun only
        L.append(launch(i, 30 + k, "Moonpig")); i += 1
    L.append(launch(i, 1, "Moonpig", dex="pumpswap"))                          # not a launchpad: no entry
    m = next(t for t in build(L, [], {}, NOW)["biggest"] if t["theme"] == "moonpig")
    assert m["by_launchpad"] == {"letsbonk-fun": {"launches_24h": 10, "launches_prior_72h": 0},
                                 "pump-fun": {"launches_24h": 20, "launches_prior_72h": 6}}
    assert sum(v["launches_24h"] for v in m["by_launchpad"].values()) == m["launches_24h"] == 30
    assert sum(v["launches_prior_72h"] for v in m["by_launchpad"].values()) == m["launches_prior_72h"] == 6


def test_who_names_first_launch_repeat_wallets_and_listed_bots():
    info = {m: (t, m, m) for m, t in (("A", 10), ("B", 20), ("C", 30))}
    ms = [(t, m, m) for m, (t, _, _) in info.items()]
    hist = {"B": {"wallet": "W"}, "C": {"wallet": "W"}}          # A is outside the sample: its launch wallet is unknown
    bots = {"B": {"b2_mayhem": True, "top_wallet": "BOT", "top_is_launch": False}, "C": {"b2_mayhem": False, "top_wallet": "W", "top_is_launch": True}}
    from lt.themes import who
    w = who(ms, info, hist, bots)
    assert w["first"]["mint"] == "A" and w["first_sampled"]["mint"] == "B" and w["first_sampled"]["wallet"] == "W"
    assert w["launchers"] == [{"wallet": "W", "coins": 2}] and w["bots"] == [{"wallet": "BOT", "coins": 1}]   # a launch wallet is not a bot
    assert (w["mayhem"], w["bots_checked"]) == (1, 2)
