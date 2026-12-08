"""Writes the two SHAP charts (violins, then every call as a dot) into site/method.html between the shap markers.
Inline SVG coloured with the site's CSS variables, so both themes work. Reads build/shap_v2/shap.json (from shap.py).
  .venv/Scripts/python research/shap_v2/site_svg.py"""
import datetime as dt, json, pathlib, random, re
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC, PAGE = ROOT / "build/shap_v2/shap.json", ROOT / "site/method.html"
LABEL = {"price_T": "Price at minute 15", "buy_usd_median": "Typical buy size", "net_usd": "Net money in", "buy_usd": "Total buying",
         "ret_t0_T": "Price change since launch", "ret_last5": "Price change, last 5 min", "buy_usd_p90": "Largest buys (top 10%)",
         "accel": "Trading speeding up", "trades_per_min_0_5": "Trades per minute, first 5", "last5_vol_share": "Volume share, last 5 min",
         "dev_buy_usd": "Launch wallet's own buy", "realized_vol": "Choppy price swings", "sym_len": "Longer ticker"}
LO, HI, NG = -0.6, 1.3, 96
W, X0, X1, TOP, RH = 960, 250, 860, 16, 44


def rows():
    S = json.loads(SRC.read_text())["y5"]
    up = [r for r in S["features"] if (r["direction"] or 0) > .3][:7]
    dn = [r for r in S["features"] if (r["direction"] or 0) < -.3][:3]
    grid, rnd, out = np.linspace(LO, HI, NG), random.Random(3), []
    for r in up + dn:
        P = S["points"][r["feature"]]; v = np.array(P["shap"]); bw = 1.06 * v.std() * len(v) ** -0.2 + 1e-3
        den = np.exp(-0.5 * ((grid[:, None] - v[None, :]) / bw) ** 2).sum(1); den /= den.max()
        idx = rnd.sample(range(len(v)), min(200, len(v)))
        out.append({"f": LABEL.get(r["feature"], r["feature"]), "share": 100 * r["share"], "up": r["direction"] > 0, "kde": den,
                    "q": np.percentile(v, [25, 50, 75]), "pts": [(P["shap"][i], P["pct"][i]) for i in idx]})
    return S["n"], out


xs = lambda v: X0 + (min(max(v, LO), HI) - LO) / (HI - LO) * (X1 - X0)


def frame(R, title):
    h = TOP + len(R) * RH
    s = [f'<svg viewBox="0 0 {W} {h + 70}" role="img" aria-label="{title}" style="width:100%;height:auto;font-family:var(--font)">']
    for v in (-0.5, 0, 0.5, 1):
        s.append(f'<line x1="{xs(v):.1f}" x2="{xs(v):.1f}" y1="{TOP - 6}" y2="{h}" style="stroke:var({"--muted" if v == 0 else "--line"})" stroke-width="{1.5 if v == 0 else 1}"/>'
                 f'<text x="{xs(v):.1f}" y="{h + 22}" text-anchor="middle" font-size="13" style="fill:var(--muted)">{"+" if v > 0 else ""}{v:g}</text>')
    s.append(f'<text x="{xs(0) - 10:.1f}" y="{h + 46}" text-anchor="end" font-size="13" style="fill:var(--muted)">&#8592; lowers the odds</text>'
             f'<text x="{xs(0) + 10:.1f}" y="{h + 46}" font-size="13" style="fill:var(--muted)">raises the odds &#8594;</text>'
             f'<text x="{X1 + 24}" y="{h + 22}" font-size="12" style="fill:var(--muted)">share of</text><text x="{X1 + 24}" y="{h + 38}" font-size="12" style="fill:var(--muted)">weight</text>')
    for i, r in enumerate(R):
        cy = TOP + i * RH + RH / 2
        s.append(f'<text x="{X0 - 14}" y="{cy + 5:.1f}" text-anchor="end" font-size="14" style="fill:var(--ink)">{r["f"]}</text>'
                 f'<text x="{X1 + 24}" y="{cy + 5:.1f}" font-size="14" font-weight="600" style="fill:var({"--yolk" if r["up"] else "--down"});font-family:var(--mono)">{r["share"]:.1f}%</text>')
    return s, h


def violins(R, n):
    s, h = frame(R, "Which signals move the 2-hour odds, and which way")
    for i, r in enumerate(R):
        cy, hh, c = TOP + i * RH + RH / 2, RH * .44, "--yolk" if r["up"] else "--down"
        pts = [(X0 + k / (NG - 1) * (X1 - X0), d) for k, d in enumerate(r["kde"])]
        d = "M" + "L".join(f"{x:.1f},{cy - y * hh:.1f}" for x, y in pts) + "L" + "L".join(f"{x:.1f},{cy + y * hh:.1f}" for x, y in reversed(pts)) + "Z"
        tip = (f'{r["f"]}: {r["share"]:.1f}% of the model\'s total weight. Higher values {"raise" if r["up"] else "lower"} the odds. '
               f'Middle half of its pushes: {r["q"][0]:+.2f} to {r["q"][2]:+.2f} log-odds, across {n} calls.')
        s.append(f'<g><title>{tip}</title><path d="{d}" style="fill:var({c})" opacity=".82"/>'
                 f'<line x1="{xs(r["q"][0]):.1f}" x2="{xs(r["q"][2]):.1f}" y1="{cy}" y2="{cy}" style="stroke:var(--bg)" stroke-width="3"/>'
                 f'<circle cx="{xs(r["q"][1]):.1f}" cy="{cy}" r="3.5" style="fill:var(--bg)"/></g>')
    return "".join(s) + "</svg>"


def swarm(R):
    s, h = frame(R, "Every call, every push: one dot per call, coloured by the signal's value")
    rnd = random.Random(9)
    for i, r in enumerate(R):
        cy = TOP + i * RH + RH / 2
        s.append(f'<g><title>{r["f"]}: one dot per call. Grey = low value for this signal, gold = high.</title>')
        for v, p in r["pts"]:
            fill = "var(--line-2)" if p is None else f"color-mix(in srgb, var(--yolk) {round(15 + 85 * min(p, 1))}%, var(--line-2))"
            s.append(f'<circle cx="{xs(v):.1f}" cy="{cy + (rnd.random() - .5) * RH * .62:.1f}" r="2.6" style="fill:{fill}"/>')
        s.append("</g>")
    return "".join(s) + "</svg>"


def main():
    n, R = rows()
    m = dt.datetime.fromtimestamp(SRC.stat().st_mtime, dt.timezone.utc); day = f"{m.day} {m:%B %Y}"
    html = f"""<!-- shap:start (written by research/shap_v2/site_svg.py; do not edit by hand) -->
<h2>What moves the odds</h2>
<p>These two charts open up the live model (v2) on its own {n:,} calls, from 7 December 2026 to {day}. For each call, a signal's push is its SHAP value: how far that signal moved the call's 2-hour odds, in log-odds, away from the model's average call. Shown: the seven signals that most raise the odds and the three that most lower them. They describe what the model does, not why tokens last: a signal can matter to the model without causing anything.</p>
<figure class="chart-fig"><figcaption><strong>Which signals move the 2-hour odds, and which way.</strong> Each shape shows where that signal's pushes fall across the calls; taller means more calls. Gold: higher values raise the odds. Red: higher values lower them. The bar marks the middle half; the dot, the median.</figcaption>
<div class="scroll">{violins(R, n)}</div></figure>
<figure class="chart-fig"><figcaption><strong>Every call, every push.</strong> One dot per call (200 sampled per signal). Gold dots are calls where that signal's value was high, grey dots where it was low: for example, a high price at minute 15 sits on the right, raising the odds.</figcaption>
<div class="scroll">{swarm(R)}</div>
<p class="small muted">Reproduce: <code>research/shap_v2/shap.py</code> (TreeSHAP from LightGBM, scaled by the model's calibration step, averaged over its 5 boosters). No outcomes are read to make these charts.</p></figure>
<!-- shap:end -->"""
    page = PAGE.read_text(encoding="utf-8")
    if "<!-- shap:start" in page:
        page = re.sub(r"<!-- shap:start.*?<!-- shap:end -->", lambda m: html, page, flags=re.S)
    else:
        anchor = "<h2>Price outcomes</h2>"
        assert page.count(anchor) == 1, "anchor not found"
        page = page.replace(anchor, html + "\n\n" + anchor)
    PAGE.write_text(page, encoding="utf-8")
    print("method.html: SHAP charts for", len(R), "signals,", n, "calls")


if __name__ == "__main__":
    main()
