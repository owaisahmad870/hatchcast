import pathlib, re
site = pathlib.Path(__file__).resolve().parent.parent / "site"
D = "Survival odds for new Solana tokens, fingerprinted on Solana before the outcome and graded in public."
FONTS = ('<link rel="preconnect" href="https://api.fontshare.com" crossorigin>\n<link rel="preconnect" href="https://cdn.fontshare.com" crossorigin>\n'
         '<link href="https://api.fontshare.com/v2/css?f[]=gambetta@500,600&display=swap" rel="stylesheet">\n'
         '<link href="https://api.fontshare.com/v2/css?f[]=switzer@400,500,600&display=swap" rel="stylesheet">\n'
         '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&display=swap" rel="stylesheet">\n')
NAV = [("index.html", "Today"), ("live.html", "Live"), ("scorecard.html", "Scorecard"), ("themes.html", "Themes"), ("method.html", "Method")]

def page(name, title, body, current):
    nav = "".join(f'<a href="{h}"{" aria-current=\"page\"" if h == current else ""}>{t}</a>' for h, t in NAV)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{D}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{D}">
<meta name="color-scheme" content="light dark">
{FONTS}<link rel="stylesheet" href="style.css">
</head>
<body data-page="{name}">
<a class="skip" href="#main">Skip to content</a>
<div class="shell">
<aside class="side" id="side">
  <div class="bar"><a class="wordmark" href="index.html">Hatchcast</a>
  <button class="menu-btn" type="button" aria-expanded="false" aria-controls="side-nav" onclick="var s=document.getElementById('side'),o=s.classList.toggle('open');this.setAttribute('aria-expanded',o);this.textContent=o?'Close':'Menu'">Menu</button></div>
  <nav id="side-nav" aria-label="Pages">{nav}</nav>
  <div class="meta">On-chain data by <a href="https://www.geckoterminal.com" target="_blank" rel="noopener">GeckoTerminal</a>, via the <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>.</div>
</aside>
<div class="content">
<p class="status" id="status" aria-live="polite"></p>
<div id="notice"></div>
<main class="wrap" id="main">
{body}
</main>
<footer>
<p>On-chain data provided by <a href="https://www.geckoterminal.com" target="_blank" rel="noopener">GeckoTerminal</a>. Powered by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>. Forecasts and scores are our own model, not CoinGecko fields.</p>
<p>Launch counts cover GeckoTerminal's index. Anything involving trades uses a 12% sample. Not financial advice.</p>
<p><a href="https://github.com/owaisahmad870/hatchcast" target="_blank" rel="noopener">Source and pre-registrations</a></p>
</footer>
</div>
</div>
<noscript><p style="padding:20px">This page shows live numbers and needs JavaScript to load them. The method is readable without it on the Method page.</p></noscript>
<script src="app.js"></script>
</body>
</html>
'''

LOADING = '<p class="muted" style="margin-top:54px">Loading the latest numbers.</p>'
for name, title in (("index", "Hatchcast, the Solana launch forecast"), ("live", "Live forecasts, Hatchcast"), ("scorecard", "Scorecard, Hatchcast"),
                    ("themes", "Themes, Hatchcast"), ("t", "Token forecast, Hatchcast")):
    cur = {"index": "index.html", "live": "live.html", "scorecard": "scorecard.html", "themes": "themes.html", "t": "live.html"}[name]
    (site / f"{name}.html").write_text(page(name, title, LOADING, cur), encoding="utf-8", newline="\n")
old = (site / "method.html").read_text(encoding="utf-8")
body = re.search(r'<main class="wrap" id="main">\n(.*?)\n</main>', old, re.S).group(1)
body = body.replace('<h1 class="long">', '<h1 class="long enter">')
(site / "method.html").write_text(page("method", "Method, Hatchcast", body, "method.html"), encoding="utf-8", newline="\n")
print("pages written:", sorted(p.name for p in site.glob("*.html")))
