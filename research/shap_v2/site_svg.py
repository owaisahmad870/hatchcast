"""Writes the two SHAP charts (violins, then every call as a dot) into site/method.html between the shap markers.
Inline SVG coloured with the site's CSS variables, so both themes work. Reads build/shap_v2/shap.json (from shap.py).
  .venv/Scripts/python research/shap_v2/site_svg.py"""
import datetime as dt, json, pathlib, random, re
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC, PAGE = ROOT / "build/shap_v2/shap.json", ROOT / "site/method.html"
LABEL = {"price_T": "Price at minute 15", "buy_usd_median": "Typical buy size", "net_usd": "Net money in", "buy_usd": "Total buying",
         "ret_t0_T": "Price change since launch", "ret_last5": "Price change, last 5 min", "buy_usd_p90": "Largest buys (top 10%)",
         "accel": "Trading speeding up", "trades_per_min_0_5": "Trades/min, first 5 min", "last5_vol_share": "Volume share, last 5 min",
         "net_sol_in": "Net SOL in", "dev_buy_usd": "Launch wallet's own buy", "buy_size_gini": "Uneven buy sizes", "realized_vol": "Price swings",
         "sym_len": "Ticker length", "flipper_share_min1": "Quick flippers, minute 1", "sol_ret_24h": "SOL move, 24 h", "sol_ret_1h": "SOL move, 1 h",
         "top5_buyer_share": "Top 5 buyers' share", "max_same_block_buyers": "Most buyers in one block"}
UP, DN, MIX = "#257de0", "#ec4647", "#9c9c9c"          # the original chart's colours
RAMP = ["#e4defc", "#d3c9f9", "#c2b4f6", "#b09ef2", "#9887ef", "#836ce9", "#6a4ce2", "#5a3ec4", "#4a32a3", "#3b2684"]
W = 960
T = lambda x, y, txt, anchor="start", size=13, var="--muted", extra="": f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" font-size="{size}" style="fill:var({var})"{extra}>{txt}</text>'
svg = lambda h, label, body: f'<svg viewBox="0 0 {W} {h}" role="img" aria-label="{label}" style="width:100%;height:auto;font-family:var(--font)">{body}</svg>'


def load():
    return json.loads(SRC.read_text())["y5"]


def colour(d):
    return UP if (d or 0) > .3 else DN if (d or 0) < -.3 else MIX


def bars(S):
    """Share of total SHAP weight for the top 16 signals; red bars point left (higher value lowers the odds)."""
    R = S["features"][:16]; LW, X1, top, rh = 270, 900, 8, 28
    lo, hi = -4, 2 * int(np.ceil(100 * R[0]["share"] / 2 + .5))
    k = (X1 - LW) / (hi - lo); mid = LW - lo * k; s = []
    for t in range(lo, hi + 1, 2):
        x = mid + t * k
        s.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{top}" y2="{top + len(R) * rh}" style="stroke:var({"--muted" if t == 0 else "--line"})"/>' + T(x, top + len(R) * rh + 18, f"{abs(t)}%", "middle"))
    s.append(T(mid - 10, top + len(R) * rh + 38, "&#8592; lowers odds", "end") + T(mid + 10, top + len(R) * rh + 38, "raises odds &#8594;"))
    for i, r in enumerate(R):
        y, sh, d = top + i * rh + 5, 100 * r["share"], r["direction"]; c = colour(d); neg = c == DN; w = sh * k; x = mid - w if neg else mid
        what = "Higher values raise the odds" if c == UP else "Higher values lower the odds" if c == DN else "Mixed: it depends on the coin"
        s.append(T(LW - 10, y + 13, LABEL.get(r["feature"], r["feature"]), "end", 14, "--ink") +
                 f'<g><title>{LABEL.get(r["feature"], r["feature"])}: {sh:.1f}% of the model\'s total SHAP weight. {what}.</title>'
                 f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="18" rx="2" fill="{c}"/></g>' +
                 T(x - 6 if neg else x + w + 6, y + 13, f"{sh:.1f}%", "end" if neg else "start", 13, "--ink-2"))
    return svg(top + len(R) * rh + 48, "Which signals move the 2-hour odds, and which way", "".join(s))


def swarm(S):
    """Every call as a dot (160 sampled per signal) for the top 8 signals; colour = that signal's value for the coin."""
    R = S["features"][:8]; LW, top, rh, lo, hi = 270, 10, 46, -0.6, 1.3; X1 = 900
    xs = lambda v: LW + 20 + (min(max(v, lo), hi) - lo) / (hi - lo) * (X1 - LW - 20); rnd = random.Random(3); s = []
    for v in (-0.5, 0, 0.5, 1):
        s.append(f'<line x1="{xs(v):.1f}" x2="{xs(v):.1f}" y1="{top - 4}" y2="{top + len(R) * rh}" style="stroke:var({"--muted" if v == 0 else "--line"})"/>' +
                 T(xs(v), top + len(R) * rh + 20, f'{"+" if v > 0 else ""}{v:g}', "middle"))
    s.append(T(xs(0), top + len(R) * rh + 40, "push on the 2 h odds (log-odds) &#8594;", "middle"))
    for i, r in enumerate(R):
        cy = top + i * rh + rh / 2; P = S["points"][r["feature"]]; name = LABEL.get(r["feature"], r["feature"])
        s.append(T(LW - 10, cy + 5, name, "end", 14, "--ink") + f'<g><title>{name}: one dot per call. Light = low value for this signal, deep purple = high.</title>')
        for j in rnd.sample(range(len(P["shap"])), min(160, len(P["shap"]))):
            p = P["pct"][j]; fill = MIX if p is None else RAMP[min(9, int(p * 10))]
            s.append(f'<circle cx="{xs(P["shap"][j]):.1f}" cy="{cy + (rnd.random() - .5) * rh * .64:.1f}" r="3" fill="{fill}" opacity=".9"/>')
        s.append("</g>")
    return svg(top + len(R) * rh + 50, "Every call, every push: one dot per call, coloured by the signal's value", "".join(s))


KEY = lambda c, t, round_=False: f'<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px"><i style="display:inline-block;width:11px;height:11px;border-radius:{"50%" if round_ else "2px"};background:{c}"></i>{t}</span>'


def main():
    S = load()
    m = dt.datetime.fromtimestamp(SRC.stat().st_mtime, dt.timezone.utc); day = f"{m.day} {m:%B %Y}"
    html = f"""<!-- shap:start (written by research/shap_v2/site_svg.py; do not edit by hand) -->
<h2>What moves the odds</h2>
<p>These two charts open up the live model (v2) on its own {S["n"]:,} calls, from 7 December 2026 to {day}. For each call, a signal's push is its SHAP value: how far that signal moved the call's 2-hour odds, in log-odds, away from the model's average call. They describe what the model does, not why tokens last: a signal can matter to the model without causing anything.</p>
<figure class="chart-fig"><figcaption><strong>1 · Which signals move the 2 h odds, and which way.</strong> Share of total SHAP weight, {S["n"]:,} live calls, model v2.</figcaption>
<p class="small muted chart-key">{KEY(UP, "Higher value raises odds")}{KEY(DN, "Higher value lowers odds")}{KEY(MIX, "Mixed (depends on the coin)")}</p>
<div class="scroll">{bars(S)}</div></figure>
<figure class="chart-fig"><figcaption><strong>2 · Every call, every push.</strong> Each dot is one call (160 sampled per signal). Right = pushed the odds up. Colour = the signal's value for that coin.</figcaption>
<p class="small muted chart-key">Signal value: <span style="display:inline-flex;gap:2px;vertical-align:-1px;margin:0 6px">{"".join(f'<i style="display:inline-block;width:11px;height:11px;border-radius:2px;background:{c}"></i>' for c in RAMP)}</span> low &#8594; high</p>
<div class="scroll">{swarm(S)}</div>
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
    print("method.html: SHAP bars + swarm,", S["n"], "calls")


if __name__ == "__main__":
    main()
