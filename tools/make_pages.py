import pathlib, re
site = pathlib.Path(__file__).resolve().parent.parent / "site"
D = "Survival odds for new Solana tokens, fingerprinted on Solana before the outcome and graded in public."
FONTS = """<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
"""
# file names stay (old links keep working); labels and icons are the owner's chosen names. Icons: 24px grid, 1.6 stroke.
NAV = [("index.html", "Radar", '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1"/>'),
       ("pulse.html", "Pulse", '<path d="M3 12h4l3-7 4 14 3-7h4"/>'),
       ("live.html", "Launches", '<path d="M5 19c2-6 6-10 14-14"/><path d="M14 5h5v5"/><path d="M5 13v6h6"/>'),
       ("themes.html", "Narratives", '<path d="M4 7h16M4 12h10M4 17h13"/>'),
       ("track.html", "Track record", '<path d="M4 19h16"/><path d="M7 16v-4M12 16V8M17 16v-7"/>'),
       ("scorecard.html", "Proof", '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>'),
       ("method.html", "Method", '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>')]
FOOT = ("Proof", "Method")
# dark is the default; the choice is kept in localStorage and applied in <head> before paint
THEME = ("""<button class="theme-btn" type="button" title="Switch between dark and light theme" onclick="var d=document.documentElement,l=d.dataset.theme!=='light';"""
         """if(l)d.dataset.theme='light';else delete d.dataset.theme;try{localStorage.setItem('theme',l?'light':'dark')}catch(e){}">"""
         """<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg><span>Dark theme</span></button>""")
# the mark: an egg with a crack, the "hatch" in Hatchcast
MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c4.2 0 7.5 6 7.5 11a7.5 7.5 0 0 1-15 0c0-5 3.3-11 7.5-11z" fill="#f2b33d"/><path d="M6.2 12.5l2.6 1.8 2.4-2.4 2.6 2.4 2.4-1.8 1.6 1.2" fill="none" stroke="#0a0c0f" stroke-width="1.6" stroke-linejoin="round"/></svg>'

def page(name, title, body, current):
    link = lambda h, t, i: f'<a href="{h}" title="{t}"{" aria-current=\"page\"" if h == current else ""}><svg viewBox="0 0 24 24" aria-hidden="true">{i}</svg><span>{t}</span></a>'
    nav = "".join(link(*x) for x in NAV if x[1] not in FOOT)          # the product pages
    sub = "".join(link(*x) for x in NAV if x[1] in FOOT)              # proof and method sit at the foot of the sidebar
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{D}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{D}">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0a0c0f">
<script>try{{var d=document.documentElement;if(localStorage.getItem("rail")==="1")d.classList.add("rail");if(localStorage.getItem("theme")==="light")d.dataset.theme="light"}}catch(e){{}}</script>
{FONTS}<link rel="stylesheet" href="style.css">
<script>window.va = window.va || function () {{ (window.vaq = window.vaq || []).push(arguments); }};</script>
<script defer src="/_vercel/insights/script.js"></script>
</head>
<body data-page="{name}">
<a class="skip" href="#main">Skip to content</a>
<div class="shell">
<aside class="side" id="side">
  <div class="bar"><a class="wordmark" href="index.html">{MARK}<span>Hatchcast</span></a>
  <button class="rail-btn" type="button" aria-label="Collapse or expand sidebar" title="Collapse or expand sidebar" onclick="var r=document.documentElement.classList.toggle('rail');try{{localStorage.setItem('rail',r?'1':'0')}}catch(e){{}}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/></svg></button>
  <button class="menu-btn" type="button" aria-expanded="false" aria-controls="side-nav" onclick="var s=document.getElementById('side'),o=s.classList.toggle('open');this.setAttribute('aria-expanded',o);this.textContent=o?'Close':'Menu'">Menu</button></div>
  <form class="sbox" action="search.html" role="search"><button class="s-ico" type="button" aria-label="Search" title="Search" onclick="document.documentElement.classList.remove('rail');try{{localStorage.setItem('rail','0')}}catch(e){{}}this.nextElementSibling.focus()"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg></button><input name="q" type="search" placeholder="Search coins, words" aria-label="Search coins and narratives" autocomplete="off"></form>
  <nav id="side-nav" aria-label="Pages">{nav}</nav>
  <nav class="sub" aria-label="About the forecasts">{sub}{THEME}</nav>
  <div class="live" id="live" aria-live="polite" title="Connecting: loading the latest numbers"><b>Live<span class="dots" aria-hidden="true"></span></b></div>
  <div class="meta">On-chain data by <a href="https://www.geckoterminal.com" target="_blank" rel="noopener">GeckoTerminal</a>, via the <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>.</div>
</aside>
<div class="content">
<div class="strip" id="strip" aria-label="Market summary"></div>
<p class="status" id="status"></p>
<div id="notice"></div>
<main class="wrap" id="main">
{body}
</main>
<footer>
<p>On-chain data provided by <a href="https://www.geckoterminal.com" target="_blank" rel="noopener">GeckoTerminal</a>. Powered by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>. Forecasts and scores are our own model, not CoinGecko fields.</p>
<p>Launch counts cover GeckoTerminal's index. Anything involving trades uses a 12% sample. Not financial advice.</p>
<p><a href="scorecard.html">Proof</a> · <a href="method.html">Method</a> · <a href="https://github.com/owaisahmad870/hatchcast" target="_blank" rel="noopener">Source and pre-registrations</a></p>
</footer>
</div>
</div>
<noscript><p style="padding:20px">This page shows live numbers and needs JavaScript to load them. The method is readable without it on the Method page.</p></noscript>
<script src="app.js"></script>
</body>
</html>
'''

LOADING = '<div aria-busy="true" aria-label="Loading"><div class="skel h"></div><div class="skel w80"></div><div class="skel w50"></div><div class="skel w80"></div></div>'
for name, title in (("index", "Hatchcast: Solana launch radar"), ("live", "Launches, Hatchcast"), ("scorecard", "Proof, Hatchcast"),
                    ("themes", "Narratives, Hatchcast"), ("track", "Track record, Hatchcast"), ("search", "Search, Hatchcast"), ("pulse", "Pulse, Hatchcast"), ("t", "Token forecast, Hatchcast")):
    cur = {"index": "index.html", "live": "live.html", "scorecard": "scorecard.html", "themes": "themes.html", "pulse": "pulse.html", "track": "track.html", "search": "", "t": "live.html"}[name]
    (site / f"{name}.html").write_text(page(name, title, LOADING, cur), encoding="utf-8", newline="\n")
old = (site / "method.html").read_text(encoding="utf-8")
body = re.search(r'<main class="wrap" id="main">\n(.*?)\n</main>', old, re.S).group(1)
body = re.sub(r'<h1 class="[^"]*">', '<h1>', body)
if '<div class="read">' not in body:
    body = '<div class="read">\n' + body + '\n</div>'
(site / "method.html").write_text(page("method", "Method, Hatchcast", body, "method.html"), encoding="utf-8", newline="\n")
print("pages written:", sorted(p.name for p in site.glob("*.html")))
