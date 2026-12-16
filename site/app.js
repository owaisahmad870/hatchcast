// Hatchcast site. Static: every number on these pages is read from JSON the pipeline publishes on the data branch.
const REPO = "owaisahmad870/hatchcast";
// Local preview only: on localhost the pages read ./_data/ (a copy made by the developer). Never a URL parameter,
// so a link can never make this site show someone else's numbers.
const DATA = ["localhost", "127.0.0.1"].includes(location.hostname) ? "_data/" : `https://raw.githubusercontent.com/${REPO}/data/`;
const RPC = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const WALLET = "2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd";

const $ = (s) => document.querySelector(s);
// token names arrive from GeckoTerminal already HTML-escaped ("Nixy &amp; Summer"): undo that once, then escape
const esc = (s) => String(s ?? "").replace(/&(amp|lt|gt|quot|#39);/g, (m, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[k])).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const get = (f) => fetch(DATA + f + "?v=" + Math.floor(Date.now() / 60000)).then((r) => { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); })
  .then((d) => { if (f === "scorecard.json") STATE = { updated: Date.parse(d.updated), every: d.typical_minutes_between_updates }; return d; });
let STATE = null;   // when the data was last published and how often it usually is

// Live status, in words: how fresh the numbers are and when the next update is due. It ticks without reloading.
function status() {
  const el = $("#live");
  if (!el || !STATE || !STATE.updated) return;
  const age = (Date.now() - STATE.updated) / 60000, every = STATE.every || 5, late = age > Math.max(20, 4 * every);
  const mins = (m) => m < 1 ? "under a minute" : Math.round(m) + (Math.round(m) === 1 ? " minute" : " minutes");
  const next = every - age;
  // one word on screen; the details are in the tooltip.
  el.innerHTML = late ? `<b>Delayed</b>` : `<b>Live</b>`;
  el.title = late ? `Last update ${mins(age)} ago. Updates usually arrive every ${mins(every)}.`
    : `Updated ${mins(age)} ago. ${next > 0.5 ? "Next in about " + mins(next) + "." : "Next update due now."}`;
  el.classList.toggle("late", late);
  const c = $("#clock"); if (c) c.textContent = new Date().toISOString().slice(11, 16) + " UTC";
}
setInterval(() => { status(); tickLeft(); }, 15000);
// When new data is published the page redraws itself in place, keeping the reader's scroll position.
setInterval(async () => {
  if (document.hidden || !STATE) return;
  try {
    const d = await (await fetch(DATA + "scorecard.json?v=" + Date.now())).json();
    if (Date.parse(d.updated) > STATE.updated) { const y = scrollY; await pages[page](); markFresh(); land(); scrollTo(0, y); }
    await liveMarket(); liveNet(); liveWatch(); liveTop();
  } catch (e) { /* keep showing what we have */ }
}, 60000);
setInterval(() => { if (!document.hidden && STATE) liveMarket().then(() => { liveNet(); liveWatch(); liveTop(); }).catch(() => {}); }, 30000);   // market cells once a minute (liveMarket's own gap); holders and last trades fill the calls between
let SCROLL_T; addEventListener("scroll", () => { clearTimeout(SCROLL_T); SCROLL_T = setTimeout(() => {   // rows scrolled into view: fill within ~10 s
  if ([...document.querySelectorAll("[data-nv]")].some((e) => e.querySelector(".sk") && dist(e) === 0))
    liveMarket(10000).then(liveNet).catch(() => {}); }, 800); }, { passive: true });
const pct = (x, d) => x == null ? "–" : (100 * x).toFixed(d ?? (x < 0.1 ? 1 : 0)) + "%";
const int = (n) => n == null ? "–" : Math.round(Number(n)).toLocaleString("en-US");
const ago = (s) => { const m = Math.max(0, Math.round((Date.now() / 1000 - s) / 60)); return m < 1 ? "just now" : m < 90 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
const utc = (s) => new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const range = (c, d) => c ? `${pct(c[0], d ?? 1)} to ${pct(c[1], d ?? 1)}` : "–";
const short = (a) => a ? a.slice(0, 4) + "…" + a.slice(-4) : "";
const tx = (sig) => sig ? `<a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noopener">memo</a>` : `<span class="muted">pending</span>`;
const PAD = { "pump-fun": "pump.fun", "meteora-dbc": "Meteora DBC", "raydium-launchlab": "Raydium LaunchLab", "letsbonk-fun": "LetsBonk", "bags-fm": "Bags", "stonkfun": "Stonk.fun", "moonshot": "Moonshot", "moonit": "Moonit" };
const pad = (d) => esc(PAD[d] || d);
// Launchpad marks: the CoinGecko-hosted logo of the launchpad's own token (from /search, 4 Dec 2026), where one exists.
// Launchpads without their own token get their initials, never a borrowed or look-alike logo.
const LOGO = {"pump-fun": "https://coin-images.coingecko.com/coins/images/67164/large/pump.jpg", "meteora-dbc": "https://coin-images.coingecko.com/coins/images/69110/large/meteora.png", "raydium-launchlab": "https://coin-images.coingecko.com/coins/images/13928/large/PSigc4ie_400x400.jpg"};
const initials = (name) => name.replace(/[^A-Za-z ]/g, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const label = (f) => esc(f.name || short(f.mint)) + (f.symbol ? ` <span class="muted">${esc(f.symbol)}</span>` : "");

// Live market snapshot (data/market.json, from GeckoTerminal via the CoinGecko API): display only, never a model input.
let MKT = {}, MKT_AT = null;
const loadMarket = () => get("market.json").then((d) => { MKT = d.tokens || {}; MKT_AT = Date.parse(d.updated); }).catch(() => { MKT = {}; MKT_AT = null; });
const IMG_OK = (u) => { try { const h = new URL(u).hostname; return /^https:/.test(u) && (h === "assets.geckoterminal.com" || h === "coin-images.coingecko.com"); } catch (e) { return false; } };
const usd = (x) => x == null ? "–" : x >= 1e9 ? "$" + (x / 1e9).toFixed(2) + "B" : x >= 1e6 ? "$" + (x / 1e6).toFixed(2) + "M" : x >= 1e3 ? "$" + (x / 1e3).toFixed(1) + "K" : "$" + x.toFixed(0);
const chg = (x) => x == null ? `<span class="muted">–</span>` : `<span class="${x >= 0 ? "up" : "down"}">${x >= 0 ? "+" : ""}${Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1)}%</span>`;
// a top pool under $1,000 (m.thin) cannot be traded at size, so its FDV is greyed: price x supply means little there
const mkIn = (m) => m ? `<strong${m.thin ? ' class="thin" title="Under $1,000 in the top pool: this price cannot be traded at size"' : ""}>${usd(m.fdv)}</strong><small>${m.thin ? "thin pool" : chg(m.chg_h1)}</small>` : `<span class="muted">–</span>`;
const mcell = (f) => { const m = MKT[f.mint];
  return `<div class="mk" data-mk="${esc(f.mint)}" title="FDV (price × supply) and 1-hour price change of the top pool${m ? ", " + ago(m.at) : ""}">${mkIn(m)}</div>`; };
// Price since launch: the live price against the coin's first trade (p0, from the pipeline). No extra request.
const PS_TIP = "Live price from GeckoTerminal against the coin's first trade (the dotted line). The small chart joins the first trade, minute 15 and the last hour, refreshed about once a minute";
const sinceLaunch = (f) => { const m = MKT[f.mint]; return f.p0 && m && m.price != null ? m.price / f.p0 - 1 : null; };
// Small live chart: the first trade, minute 15, then the last hour's prices up to now. Drawn once the live price is in.
const psLine = (f) => { const m = MKT[f.mint]; if (!m || !m.was || !m.price || !f.p0 || !f.t0) return "";
  const t15 = f.t0 + 900, pts = [[f.t0, f.p0], ...(f.r15 == null ? [] : [[t15, f.p0 * (1 + f.r15)]]), ...m.was.filter((x) => x[0] > (f.r15 == null ? f.t0 : t15)), [m.at, m.price]].sort((a, b) => a[0] - b[0]);
  const v = pts.map((x) => x[1]), hi = Math.max(...v), lo = Math.min(...v), W = 64, H = 20, t0 = pts[0][0], span = pts[pts.length - 1][0] - t0 || 1;
  const x = (t) => 2 + (t - t0) / span * (W - 4), y = (q) => hi === lo ? H / 2 : 2 + (hi - q) / (hi - lo) * (H - 4), q = pts[pts.length - 1];
  return `<svg class="psl ${q[1] >= f.p0 ? "up" : "down"}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(f.p0).toFixed(1)}" y2="${y(f.p0).toFixed(1)}"/><polyline points="${pts.map((k) => x(k[0]).toFixed(1) + "," + y(k[1]).toFixed(1)).join(" ")}"/><circle cx="${x(q[0]).toFixed(1)}" cy="${y(q[1]).toFixed(1)}" r="1.8"/></svg>`; };
const psIn = (f) => { const v = sinceLaunch(f); return psLine(f) + chg(v == null ? null : 100 * v); };
const pcell = (f) => { const r15 = ((f.life || {}).m15 || {}).ret; return `<td class="r num c-ps"><span class="ps" data-ps="${esc(f.mint)}" data-p0="${f.p0 || ""}" data-t0="${f.t0 || ""}" data-r15="${r15 ?? ""}">${psIn({ ...f, r15 })}</span></td>`; };
// The visitor's browser refreshes the market cells on screen from GeckoTerminal's free API (1 call: the 30 tokens
// nearest the screen, once a minute, sooner after a scroll; the free API caches for 60 s), so the server's
// market.json only needs a slow refresh: it saves our CoinGecko budget.
// Same rules as lt/market.py: the top pool's 1 h change is withheld until that pool is an hour old.
let MK_LIVE_AT = 0, MK_LIVE_OK = false;
// A live cell whose data just changed glows briefly (not on its first fill). sig: the values shown, without the
// "N min ago" text, which changes every minute on its own.
const bump = (e, sig) => { if (e.dataset.sig && e.dataset.sig !== sig) { e.classList.remove("bump"); void e.offsetWidth; e.classList.add("bump"); } e.dataset.sig = sig; };
// Table rows new since the reader last looked (an earlier draw of this visit, or a visit in the last day) get a soft light.
let SEEN_ROWS = null;
// Tables: hide a column that is blank on every row (live columns excepted: they fill in later), and mark a table box
// that still scrolls sideways so its right edge fades.
const LIVE_COL = ["c-ps", "c-fdv", "c-now", "c-top"];
function layoutTables() {
  document.querySelectorAll("#main table.tt").forEach((t) => { const head = t.tHead && t.tHead.rows[0], rows = t.tBodies[0] ? [...t.tBodies[0].rows] : [];
    if (!head || !rows.length || rows.some((r) => r.cells.length !== head.cells.length)) return;
    [...head.cells].forEach((th, i) => { if (th.classList.contains("nosort") || LIVE_COL.some((c) => th.classList.contains(c))) return;
      const blank = rows.every((r) => /^[–-]?$/.test(r.cells[i].innerText.trim()));
      th.classList.toggle("col-empty", blank); rows.forEach((r) => r.cells[i].classList.toggle("col-empty", blank)); }); });
  scrollCues();
}
const scrollCues = () => document.querySelectorAll("#main .scroll").forEach((b) => {
  b.dataset.more = b.scrollWidth > b.clientWidth + 2 && b.scrollLeft + b.clientWidth < b.scrollWidth - 2 ? "1" : ""; });
addEventListener("resize", scrollCues, { passive: true });
document.addEventListener("scroll", (e) => { if (e.target.classList && e.target.classList.contains("scroll")) scrollCues(); }, { capture: true, passive: true });
// The theme button names the theme it switches to, and says so to screen readers.
const themeBtn = document.querySelector(".theme-btn");
const syncThemeBtn = () => { if (!themeBtn) return; const light = document.documentElement.dataset.theme === "light", span = themeBtn.querySelector("span");
  if (span) span.textContent = light ? "Dark theme" : "Light theme"; themeBtn.setAttribute("aria-label", light ? "Switch to the dark theme" : "Switch to the light theme"); };
// The new theme opens as a circle from the theme icon (View Transitions); per-element transitions are frozen meanwhile so nothing changes in patches.
const setTheme = (light) => { const d = document.documentElement; if (light) d.dataset.theme = "light"; else delete d.dataset.theme;
  try { localStorage.setItem("theme", light ? "light" : "dark"); } catch (e) {} syncThemeBtn(); };
let themeVT = null;
if (themeBtn) { syncThemeBtn(); themeBtn.onclick = null; themeBtn.addEventListener("click", () => {
  const d = document.documentElement, light = !(themeVT ? themeVT.light : d.dataset.theme === "light");   // fast clicks: flip the pending target
  if (themeVT) themeVT.vt.skipTransition();
  d.classList.add("theme-swap");
  const svg = themeBtn.querySelector("svg"); if (svg) { svg.classList.remove("theme-spin"); void svg.getBoundingClientRect(); svg.classList.add("theme-spin"); }
  const done = () => setTimeout(() => { if (!themeVT) d.classList.remove("theme-swap"); }, 50);
  if (document.startViewTransition && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const vt = document.startViewTransition(() => setTheme(light)), me = { vt, light }; themeVT = me;
    const b = (svg || themeBtn).getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    vt.ready.then(() => d.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
      { duration: 520, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
    vt.finished.finally(() => { if (themeVT === me) themeVT = null; done(); });
  } else { setTheme(light); done(); }
}); }
function markFresh() {
  layoutTables();
  clearTimeout(markFresh.t); markFresh.t = setTimeout(() => document.querySelectorAll("#main .sk").forEach((e) => {
    e.outerHTML = `<span class="muted" title="Not loaded yet: the free GeckoTerminal API allows a few calls a minute, so it fills in over the next minutes">–</span>`; }), 120000);
  const rows = [...document.querySelectorAll("#main tr")].map((tr) => { const c = tr.querySelector("[data-mk],[data-nv]"), h = tr.closest("section") && tr.closest("section").querySelector("h2");
    return c ? [tr, `${h && h.firstChild ? h.firstChild.textContent.trim() : ""}|${c.dataset.mk || c.dataset.nv}`] : null; }).filter(Boolean);
  if (!rows.length) return;
  if (!SEEN_ROWS) { try { const st = JSON.parse(localStorage.getItem("hc_rows_" + page) || "null"); if (st && Date.now() - st.at < 864e5) SEEN_ROWS = new Set(st.keys); } catch (e) { /* storage off */ } }
  if (SEEN_ROWS) rows.forEach(([tr, k]) => { if (!SEEN_ROWS.has(k)) tr.classList.add("fresh"); });
  SEEN_ROWS = new Set([...(SEEN_ROWS || []), ...rows.map((r) => r[1])].slice(-3000));
  try { localStorage.setItem("hc_rows_" + page, JSON.stringify({ at: Date.now(), keys: [...SEEN_ROWS] })); } catch (e) { /* storage off */ }
}
// "Now · last hour" cells ([data-nv]): the top pool's last-hour volume, trades and traders from that same multi-token
// call, every row at once. Rows with no trade this hour get "last trade X ago" from the trade feed (at most 5 calls a minute).
// GeckoTerminal's free API with an 8-second timeout: a hung request must not block the loaders behind it
// The free API serves a browser about 5-10 calls a minute and refuses bursts (notes 6 Dec; 8 Dec probes failed
// at 6.5-s spacing, so one call every 10 s), so
// every call waits for its slot in one queue. gtQueued() = calls already waiting; background loaders only start a
// call when the queue is short, so the market refresh and the visitor's own lookups are never stuck behind them.
let GT_NEXT = 0;
const GT_GAP = 10000;
const gtQueued = () => Math.max(0, Math.ceil((GT_NEXT - Date.now()) / GT_GAP));
const gtFetch = async (url, opt = {}) => { const wait = Math.max(0, GT_NEXT - Date.now()); GT_NEXT = Date.now() + wait + GT_GAP;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return fetch(url, { ...opt, signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); };
const NV = {}; let NV_BUSY = false;
// Top-10 holder share from GeckoTerminal's free token info (it reports holders.distribution_percentage.top_10 and when
// it last updated them): top 8 rows refresh every 10 minutes, after net volume, within the same call budget.
const TH = {};
const top10 = (mint) => `<span class="nv muted" data-th="${esc(mint)}"><span class="sk" role="img" aria-label="loading"></span></span>`;
function paintTop() {
  const main = $("#main"); if (main && [...document.querySelectorAll("[data-th]")].filter((e) => TH[e.dataset.th] && TH[e.dataset.th].top10 != null).length >= 3 && !main.classList.contains("th-ready")) { main.classList.add("th-ready"); prepResize(); }
  document.querySelectorAll("[data-th]").forEach((e) => { const v = TH[e.dataset.th]; if (!v) return;
    e.textContent = v.top10 == null ? "–" : pct(v.top10 / 100, 0);
    e.title = v.top10 == null ? "GeckoTerminal has no holder data for this coin" : `Top 10 holders own ${v.top10.toFixed(1)}% of supply (${int(v.count)} holders). GeckoTerminal, updated ${v.upd ? utc(Date.parse(v.upd) / 1000) : "–"}.`; }); }
function paintNet() {
  const sn = document.getElementById("surv-now");
  if (sn) { const vs = [...document.querySelectorAll("#surv [data-nv]")].map((e) => NV[e.dataset.nv]).filter((v) => v && !v.none);
    if (vs.length) { const on = vs.filter((v) => v.n), at = Math.max(...vs.map((v) => v.at || 0));
      sn.innerHTML = `Live now: <strong>${on.length} of ${vs.length}</strong> listed traded in the last hour · <strong>${usd(on.reduce((a, v) => a + (v.vol || 0), 0))}</strong> volume · <strong>${int(on.reduce((a, v) => a + v.n, 0))}</strong> trades${at ? ` · refreshed ${ago(at)}` : ""}`; } }
  // trades/min now = trades in the last hour / 60, from the same GeckoTerminal call (no extra request), under the minute-15 figure
  document.querySelectorAll("[data-tpm]").forEach((e) => { const v = NV[e.dataset.tpm]; if (!v || v.none) return; const r = (v.n || 0) / 60;
    e.textContent = `now ${r === 0 ? "0" : r < 0.1 ? "<0.1" : r < 10 ? r.toFixed(1) : Math.round(r)}/min`;
    e.title = `Live: ${v.n || 0} trades in the last hour on the top pool (GeckoTerminal), refreshed ${ago(v.at)}. The figure above is the first 15 minutes, fixed when the forecast was made.`; });
  document.querySelectorAll("[data-nv]").forEach((e) => { const v = NV[e.dataset.nv]; if (!v) return;
    e.className = "nv" + (v.none || !v.n ? " muted" : "");
    e.innerHTML = v.none ? "–" : !v.n ? "No trades" + (v.last ? `<small><i class="sepdot"> · </i>last ${ago(v.last)}</small>` : "") : `${usd(v.vol)}<small><i class="sepdot"> · </i>${int(v.n)} trade${v.n === 1 ? "" : "s"}</small>`;   // the small part drops to its own line in narrow tables
    bump(e, `${v.none}|${v.n}|${usd(v.vol)}`); e.title = v.none ? "No pool data from GeckoTerminal" : `Last hour on the top pool, live from GeckoTerminal: ${v.n} trade${v.n === 1 ? "" : "s"} (${v.buys} buy${v.buys === 1 ? "" : "s"}, ${v.sells} sell${v.sells === 1 ? "" : "s"}) by ${v.traders} wallet${v.traders === 1 ? "" : "s"}, volume ${usd(v.vol)}${v.last ? `; last trade ${ago(v.last)}` : ""}. Refreshed ${ago(v.at)}.`; }); }
async function liveNet() {
  const now = Date.now() / 1000, all = [...new Set([...document.querySelectorAll("[data-nv],[data-tpm]")].map((e) => e.dataset.nv || e.dataset.tpm))];
  for (const m of all) { const mk = MKT[m];         // every row at once, from liveMarket's multi-token call
    if (!mk || !mk.pool) { if (MK_LIVE_OK) NV[m] = { none: true, at: now }; continue; }
    if (!mk.tx) continue;
    const old = NV[m] || {}, n = mk.tx.buys + mk.tx.sells;
    NV[m] = { vol: mk.vol_h1 || 0, n, ...mk.tx, last: n ? undefined : old.last, at: mk.at }; }   // undefined: look the last trade up
  paintNet(); paintTop();
  if (NV_BUSY) return; NV_BUSY = true;
  try {
    let calls = 0;
    const near = [...document.querySelectorAll("[data-nv]")].sort((x, y) => dist(x) - dist(y)).map((e) => e.dataset.nv);
    for (const m of new Set(near)) { const v = NV[m], pool = (MKT[m] || {}).pool;
      if (!v || v.none || v.n || v.last !== undefined || !pool) continue;
      if (calls++ >= 3 || gtQueued() > 0) break;     // lowest priority: only when nothing else is waiting
      let d; try { const r = await gtFetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(pool)}/trades`, { headers: { Accept: "application/json" } });
        if (!r.ok) break; d = await r.json(); } catch (e) { break; }          // rate limit or offline: try next round
      const ts = (d.data || []).map((x) => x.attributes).filter((a) => !a.is_anomalous).map((a) => Date.parse(a.block_timestamp) / 1000);
      const cur = NV[m]; if (cur && !cur.n) cur.last = ts.length ? Math.max(...ts) : null;
      paintNet();
    }
  } finally { NV_BUSY = false; }
}
// Top-10 holder share: GeckoTerminal gives it only one token per call (/info), so rows nearest the screen go first,
// up to 3 lookups per 30-s round within the free budget; results stay valid 10 minutes, across pages (sessionStorage).
let TH_BUSY = false;
try { Object.assign(TH, JSON.parse(sessionStorage.getItem("hc_th") || "{}")); } catch (e) { /* storage off */ }
async function liveTop() {
  if (TH_BUSY) return; TH_BUSY = true;
  try {
    const now = Date.now() / 1000; paintTop();
    const tt = [...new Set([...document.querySelectorAll("[data-th]")].map((e) => [dist(e.closest("tr") || e), e.dataset.th]).filter((x) => x[0] < Infinity)
      .sort((a, b) => a[0] - b[0]).map((x) => x[1]))].filter((m) => !TH[m] || now - TH[m].at > 600);
    let hcalls = 0;
    for (const m of tt) {
      if (hcalls++ >= 3 || gtQueued() > 1) break;    // after the market refresh, before "last trade" lookups
      let d; try { const r = await gtFetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${encodeURIComponent(m)}/info`, { headers: { Accept: "application/json" } });
        if (!r.ok) break; d = await r.json(); } catch (e) { break; }
      const h = ((d.data || {}).attributes || {}).holders || {}, t10 = h.distribution_percentage && h.distribution_percentage.top_10;
      TH[m] = { top10: t10 == null ? null : Number(t10), count: h.count, upd: h.last_updated, at: Date.now() / 1000 };
      paintTop(); try { sessionStorage.setItem("hc_th", JSON.stringify(TH)); } catch (e) { /* storage off */ }
    }
  } finally { TH_BUSY = false; }
}
// distance of an element from the screen (0 = on screen; hidden = Infinity)
const dist = (e) => { const r = e.getClientRects()[0]; return !r ? Infinity : r.bottom < 0 ? -r.bottom : Math.max(0, r.top - innerHeight); };
async function liveMarket(gap = 55000) {
  if (Date.now() - MK_LIVE_AT < gap) return; MK_LIVE_AT = Date.now();
  // rows on screen first, then the nearest ones; hidden (filtered-out) rows last
  const els = [...document.querySelectorAll("[data-mk],[data-nv],[data-tpm],[data-ps]")].map((e) => [dist(e), e.dataset.mk || e.dataset.nv || e.dataset.tpm || e.dataset.ps]).sort((a, b) => a[0] - b[0]);
  const mints = [...new Set(els.map((x) => x[1]))].slice(0, 30), now = Date.now() / 1000;
  for (let i = 0; i < mints.length; i += 30) {
    let d; try { const r = await gtFetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(",")}?include=top_pools`, { headers: { Accept: "application/json" } });
      if (!r.ok) return; d = await r.json(); } catch (e) { return; }      // rate limit or offline: keep the server snapshot
    MK_LIVE_OK = true;
    const pools = Object.fromEntries((d.included || []).filter((p) => p.type === "pool").map((p) => [p.id, p.attributes]));
    for (const t of d.data || []) { const a = t.attributes, top = (((t.relationships || {}).top_pools || {}).data || [])[0], p = top && pools[top.id];
      const age = p && p.pool_created_at ? now - Date.parse(p.pool_created_at) / 1000 : null, ch = (p && p.price_change_percentage) || {};
      const num = (x) => x == null || x === "" ? null : Number(x), old = MKT[a.address] || {};
      MKT[a.address] = { ...old, price: num(a.price_usd), fdv: num(a.fdv_usd), chg_h1: age != null && age >= 3600 ? num(ch.h1) : null, img: old.img || a.image_url,
        vol_h1: p && p.volume_usd ? num(p.volume_usd.h1) : old.vol_h1, pool: (p && p.address) || old.pool, at: now,
        // what the price was 60, 30, 15 and 5 minutes ago, from the same answer; only windows the pool has lived through
        was: [["h1", 3600], ["m30", 1800], ["m15", 900], ["m5", 300]].filter(([k, w]) => age >= w && num(ch[k]) != null && num(ch[k]) > -100).map(([k, w]) => [now - w, num(a.price_usd) / (1 + num(ch[k]) / 100)]),
        thin: p && p.reserve_in_usd != null ? Number(p.reserve_in_usd) < 1000 : old.thin,
        tx: p && p.transactions && p.transactions.h1 ? { buys: p.transactions.h1.buys || 0, sells: p.transactions.h1.sells || 0, traders: p.transactions.h1.unique_traders || 0 } : old.tx }; }
  }
  document.querySelectorAll("[data-ps]").forEach((e) => { e.innerHTML = psIn({ mint: e.dataset.ps, p0: +e.dataset.p0, t0: +e.dataset.t0, r15: e.dataset.r15 === "" ? null : +e.dataset.r15 }); }); paintWatch();
  setTimeout(scrollCues, 50);
  document.querySelectorAll("[data-mk]").forEach((e) => { const m = MKT[e.dataset.mk]; if (m && m.at >= now - 5) { e.innerHTML = mkIn(m); bump(e, mkIn(m)); e.title = "FDV (price × supply) and 1-hour price change of the top pool, live from GeckoTerminal"; } });
}
// Token avatar: the token's GeckoTerminal image when one is listed (allowlisted hosts only), else a hue from the mint
// and the ticker's first letter. A broken image falls back to the letter.
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
const avatar = (f, big) => { const img = (MKT[f.mint] || {}).img;
  return `<span class="av${big ? " big" : ""}" style="background:oklch(74% 0.11 ${hue(f.mint)})" aria-hidden="true">${esc(((f.symbol || f.name || "?").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase())}${img && IMG_OK(img) ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>`; };
const padIcon = (d) => LOGO[d] ? `<img class="pad-ic" src="${LOGO[d]}" alt="" loading="lazy">` : `<span class="pad-ic txt" aria-hidden="true">${esc(initials(PAD[d] || d || "?"))}</span>`;
const ICON = {
  chart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16M6 15l4-4 3 3 5-6"/></svg>`,
  proof: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>`,
  next: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`,
  out: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M17 14v5H5V7h5"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></svg>` };
// Outbound links: pump.fun only for pump.fun launches; GeckoTerminal for every token; the forecast's memo on Solscan.
// The token's own launchpad page where its link format was checked on a live token (7 Dec 2026); Jupiter otherwise.
const LP_LINK = { "pump-fun": [(m) => `https://pump.fun/coin/${m}`, "pump.fun"], "bags-fm": [(m) => `https://bags.fm/${m}`, "bags.fm"],
  "raydium-launchlab": [(m) => `https://raydium.io/launchpad/token/?mint=${m}`, "LaunchLab"], "letsbonk-fun": [(m) => `https://bonk.fun/token/${m}`, "bonk.fun"] };
const lpAct = (f) => { const m = encodeURIComponent(f.mint), lp = LP_LINK[f.dex];
  if (lp) return `<a class="act${f.dex === "pump-fun" ? " pump" : ""}" href="${lp[0](m)}" target="_blank" rel="noopener" title="Open ${esc(f.symbol || "this coin")} on ${lp[1]}">${LOGO[f.dex] ? `<img src="${LOGO[f.dex]}" alt="">` : ICON.out}<span class="lbl">${lp[1]}</span></a>`;
  return `<a class="act" href="https://jup.ag/tokens/${m}" target="_blank" rel="noopener" title="Trade ${esc(f.symbol || "this coin")} on Jupiter">${ICON.out}<span class="lbl">Jupiter</span></a>`; };
const acts = (f, full, noLp) => `<div class="acts">${noLp ? "" : lpAct(f)}
  <a class="act" href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(f.mint)}" target="_blank" rel="noopener" title="Price chart on GeckoTerminal">${ICON.chart}<span class="lbl">${full ? "GeckoTerminal" : "Chart"}</span></a>
  ${f.memo_sig ? `<a class="act" href="https://solscan.io/tx/${encodeURIComponent(f.memo_sig)}" target="_blank" rel="noopener" title="This forecast's memo on Solana, written before the outcome" aria-label="Forecast memo on Solana">${ICON.proof}${full ? "Solana record" : ""}</a>` : ""}</div>`;
// Launch-wallet warnings (prereg/creator_flags_v1.md): facts about the first 15 minutes, never about a person.
const FLAG = {
  f1_launch_heavy: (g) => `Launch wallet bought ${g.launch_share != null ? pct(g.launch_share, 0) : "half or more"} of early buying`,
  f2_launch_sold_out: () => "Launch wallet sold out within 15 minutes",
  f3_concentrated: () => "Top 5 wallets made 80%+ of buying",
  f4_repeat_launcher: (g) => `Launch wallet opened ${g.prior_launches ?? "3+"} earlier launches in our sample`,
  f5_shared_funder: (g) => `Funded by the same wallet as ${g.funder_prior_launches ?? "2+"} earlier sampled launches` };
// Table tags carry only warnings whose launches measurably did worse: with the warning, the 95% range of "still
// trading at 2 h" sits wholly below the range without it. The token page always lists all five.
let TRACK = {};
const telling = (k) => { const t = TRACK[k]; return !!(t && t.shown && t.with.ci95 && t.without.ci95 && t.with.ci95[1] < t.without.ci95[0]); };
// One meaning everywhere: a "warning" is a check whose launches measurably did worse (telling); anything else that fired is "noted".
const NOTED = `<span class="tag" title="This happened, but launches with it did not do measurably worse, so it is not counted as a warning">Noted</span>`;
const raised = (g) => g ? Object.keys(FLAG).filter((k) => g[k]) : [];
// Narratives: the share of a word's sampled launches (24 h, at least 30) carrying each warning, tagged only where the
// share's 95% range lies wholly above the share across all launches, and only for warnings with a measured effect.
const SHORT = { f1_launch_heavy: "launch wallet bought half or more early", f2_launch_sold_out: "launch wallet sold out in 15 min",
  f3_concentrated: "top 5 wallets made 80%+ of buying", f4_repeat_launcher: "repeat launch wallet", f5_shared_funder: "shared funder" };
const TAGF = { b2_mayhem: "Mayhem", b1_bot_heavy: "Bot volume", f6_factory: "Factory" };   // the tags Search can filter by (?tag=)
let THEMES = {}, WARN_BASE = null;
const setThemes = (t) => { THEMES = {}; WARN_BASE = (t && t.warnings_all_launches) || null;
  ((t && t.surging) || []).concat((t && t.biggest) || []).forEach((x) => { if (!THEMES[x.theme]) THEMES[x.theme] = x; }); };
const themeWarn = (x) => { const w = x && x.warnings; if (!w || !WARN_BASE || w.n < 30) return [];
  return Object.keys(SHORT).filter((k) => telling(k) && w[k] && w[k].ci95 && WARN_BASE[k] && WARN_BASE[k].rate != null && w[k].ci95[0] > WARN_BASE[k].rate); };
// Instant pattern check for an address outside the sample: the frozen launch-wallet rules (prereg/creator_flags_v1.md,
// computed as lt/features.py and lt/creators.py do) applied in the reader's browser to GeckoTerminal's free trade feed.
// That feed holds only a pool's latest 300 trades from the last 24 h, so the check runs only when every trade of the
// first 15 minutes is still in it, and says why when it is not. Never a forecast, never graded.
const T15 = 900;
function patternsFrom(mint, t0, raw) {
  const T = t0 + T15;
  const tr = raw.map((x) => { const a = x.attributes, buy = a.to_token_address === mint;
      if (!buy && a.from_token_address !== mint) return null;
      return { w: a.tx_from_address, blk: Number(a.block_number), tx16: String(a.tx_hash).slice(0, 16), idx: Number(String(x.id).split("_").slice(-2)[0]),
        ts: Date.parse(a.block_timestamp) / 1000, buy, tok: Number(buy ? a.to_token_amount : a.from_token_amount) || 0, usd: Number(a.volume_in_usd) || 0, anom: !!a.is_anomalous }; })
    .filter((t) => t && t.ts >= t0 && t.ts <= T && !t.anom)
    .sort((a, b) => a.blk - b.blk || (a.tx16 < b.tx16 ? -1 : a.tx16 > b.tx16 ? 1 : 0) || a.idx - b.idx);   // same order as the pipeline
  if (!tr.length) return { n: 0 };
  const lw = tr[0].w, buys = tr.filter((t) => t.buy), sum = (L, k) => L.reduce((s, t) => s + t[k], 0);
  const byw = new Map(); buys.forEach((t) => byw.set(t.w, (byw.get(t.w) || 0) + t.usd));
  const top = [...byw.values()].sort((a, b) => b - a), topSum = top.reduce((s, v) => s + v, 0);
  const allTok = sum(buys, "tok"), lwB = sum(buys.filter((t) => t.w === lw), "tok"), lwSells = tr.filter((t) => !t.buy && t.w === lw), lwS = sum(lwSells, "tok");
  const top5 = top.length && topSum ? top.slice(0, 5).reduce((s, v) => s + v, 0) / topSum : null;
  const share = allTok ? lwB / allTok : null, kept = lwB ? (lwB - lwS) / lwB : null;
  return { n: tr.length, buyers: byw.size, top5, share, kept, live: tr.some((t) => t.ts > T - 300),
    f1_launch_heavy: share != null && share >= 0.5, f2_launch_sold_out: lwSells.length > 0 && kept != null && kept <= 0.10, f3_concentrated: top5 != null && top5 >= 0.80 };
}
async function patternCheck(mint, pools, nowS) {
  const born = (p) => Date.parse(p.attributes.pool_created_at) / 1000;
  const t0s = pools.map(born).filter((x) => x > 0);
  if (!t0s.length) return { status: "nopool" };
  const t0 = Math.min(...t0s), T = t0 + T15;
  if (nowS < T) return { status: "young", t0, T };
  if (nowS - t0 > 86400 - 600) return { status: "old", t0 };             // the free feed keeps 24 h at most
  const raw = [];
  for (const p of pools.filter((p) => born(p) <= T)) {
    let r; try { r = await gtFetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(p.attributes.address)}/trades`, { headers: { Accept: "application/json" } }); } catch (e) { return { status: "error", t0 }; }
    if (!r.ok) return { status: "error", t0 };
    const rows = (await r.json()).data || [];
    const oldest = rows.length ? Math.min(...rows.map((x) => Date.parse(x.attributes.block_timestamp) / 1000)) : Infinity;
    if (rows.length >= 300 && oldest > born(p)) return { status: "busy", t0, pool: (p.relationships && p.relationships.dex && p.relationships.dex.data && p.relationships.dex.data.id) || p.attributes.name, since: oldest };   // trades older than `oldest` are not served
    raw.push(...rows);
  }
  return { status: "ok", t0, ...patternsFrom(mint, t0, raw) };
}
// Call Check share card: a 1200x675 PNG drawn in the browser from the facts shown on the page, nothing else.
async function shareCard(S) {
  try { await document.fonts.ready; } catch (e) { /* draw with the fallback font */ }
  const W = 1200, H = 675, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d"), F = (w, px) => `${w} ${px}px Geist, "Segoe UI", system-ui, sans-serif`;
  const BG = "#0a0c0f", INK = "#f4eee2", MUTE = "#8b929c", YOLK = "#f2b33d", RED = "#f0616d", PANEL = "#12161c", LINE = "#262c36";
  const fit = (t, w, px, max) => { g.font = F(w, px); while (px > 14 && g.measureText(t).width > max) g.font = F(w, --px); return t; };
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  g.fillStyle = YOLK; g.font = F(700, 20); g.fillText("CALL CHECK", 56, 70);
  g.fillStyle = INK; const title = (S.name.length > 34 ? S.name.slice(0, 33) + "…" : S.name) + (S.sym ? `  ${S.sym}` : "");
  fit(title, 750, 50, W - 112); g.fillText(title, 56, 128);
  const pc = S.pc, ok = pc && pc.status === "ok" && pc.n, yn = (v) => v ? "Yes" : "No";
  const tiles = [["Market cap", usd(S.fdv), S.grad == null ? "" : S.grad ? "graduated" : "on its bonding curve", INK],
    ["Age", S.t0 ? ago(S.t0).replace(" ago", "") : "–", "since its first pool", INK],
    ["Traders, 24 h", int(S.t24), `${int(S.b24)} buying · ${int(S.s24)} selling`, INK],
    ["Pool reserves", S.liqPct == null ? "–" : pct(S.liqPct, 1), "of market cap, both sides", INK],
    ["Volume per trader", usd(S.vpt), "last 24 hours", INK],
    ok ? ["Top 5 wallets, 80%+ of buying", yn(pc.f3_concentrated), `first 15 min · launch wallet half+: ${yn(pc.f1_launch_heavy)}`, pc.f3_concentrated || pc.f1_launch_heavy ? RED : INK]
       : ["First 15 minutes", "not checkable", pc && pc.status === "young" ? "too new: check after minute 15" : "too busy or too old for the free feed", MUTE]];
  tiles.forEach(([k, v, sub, col], i) => { const x = 56 + (i % 3) * 368, y = 170 + Math.floor(i / 3) * 196;
    g.fillStyle = PANEL; g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.roundRect(x, y, 344, 172, 14); g.fill(); g.stroke();
    g.fillStyle = MUTE; fit(k, 500, 19, 312); g.fillText(k, x + 24, y + 40);
    g.fillStyle = col; fit(v, 800, 44, 312); g.fillText(v, x + 24, y + 100);
    g.fillStyle = MUTE; fit(sub, 400, 17, 312); g.fillText(sub, x + 24, y + 140); });
  g.fillStyle = YOLK; g.beginPath(); g.ellipse(72, 618, 14, 17, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = INK; g.font = F(700, 22); g.fillText("Hatchcast", 98, 626);
  g.fillStyle = MUTE; fit(`hatchcast-sol.vercel.app · checked ${utc(Date.now() / 1000)} · data: GeckoTerminal · not financial advice`, 400, 17, W - 300);
  g.fillText(`hatchcast-sol.vercel.app · checked ${utc(Date.now() / 1000)} · data: GeckoTerminal · not financial advice`, 230, 625);
  const blob = await new Promise((r) => c.toBlob(r, "image/png")), name = `hatchcast-call-check-${(S.sym || S.mint.slice(0, 6)).replace(/[^\w-]/g, "")}.png`;
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: `Call Check: ${S.name}`, url: `${location.origin}/search.html?q=${S.mint}` }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// One compact line per narrative: the two warnings with a measured effect, the word's share vs all launches.
// Red only with 30+ sampled launches and a share clearly above all launches; smaller samples say so.
const TINY = { f3_concentrated: "top-5 buying", f1_launch_heavy: "early launch wallet" };
const themeWarnLine = (x) => { const w = x && x.warnings; if (!w || !w.n || !WARN_BASE) return "";
  const hot = themeWarn(x), ks = ["f3_concentrated", "f1_launch_heavy"].filter((k) => telling(k) && w[k] && WARN_BASE[k]);
  if (!ks.length) return "";
  const tip = `Share of this word's ${w.n} sampled launches (last 24 h) carrying each warning, against all sampled launches. ${ks.map((k) => `${SHORT[k]}: ${w[k].k} of ${w.n}`).join("; ")}.${w.n < 30 ? " Small sample: never highlighted below 30 launches." : ""}`;
  return `<span title="${esc(tip)}">Warnings: ${ks.map((k) => `<span class="${hot.includes(k) ? "down" : ""}">${TINY[k]} ${pct(w[k].rate, 0)}</span> (avg ${pct(WARN_BASE[k].rate, 0)})`).join(" · ")}${w.n < 30 ? ` · ${w.n} launches, small sample` : ""}</span>`; };
const themeTagsWarn = (x) => themeWarn(x).map((k) => `<span class="tag warn" title="All launches: ${pct(WARN_BASE[k].rate, 0)}. Based on ${x.warnings.n} sampled launches in 24 h.">${pct(x.warnings[k].rate, 0)} of launches: ${SHORT[k]}</span>`).join(" ");
const warnTag = (f) => { const r = raised(f.flags).filter(telling); return r.length ? `<a class="tag warn fac" href="${coinHref(f.mint, "#wallet-check")}" title="${esc(r.map((k) => FLAG[k](f.flags)).join("; "))}. Open the check.">${r.length} warning${r.length > 1 ? "s" : ""}</a>` : ""; };
// Launch-wallet history (prereg/launch_history_v1.md): what the launch wallet's earlier sampled launches did, as known at minute 15.
const histLine = (g) => !g || g.h_prior == null ? "" : !g.h_prior ? "First launch from this launch wallet in our sample"
  : `Launch wallet's ${int(g.h_prior)} earlier launch${g.h_prior > 1 ? "es" : ""}: ${int(g.h_grad)} graduated${g.h_r_n ? `, ${int(g.h_fell90)} of ${int(g.h_r_n)} fell 90%+ in 6 h` : ""}${g.h_y5_n ? `, ${int(g.h_y5)} of ${int(g.h_y5_n)} active at 2 h` : ""}`;
// Words of a coin's name, the same cut as lt/themes.py terms(), matched to the tracked narratives.
const STOPW = new Set("the of and coin token sol solana pump fun official inu for you new meme this that with from not are was has its our your one all day www com http https".split(" "));
const wordsOf = (f) => { const out = new Set(); for (const t of [f.name || "", f.symbol || ""])
  for (const w of t.replace(/([a-z])(?=[A-Z])/g, "$1 ").normalize("NFKC").toLowerCase().match(/[a-z0-9]+|[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+|[\u{1f300}-\u{1faff}\u2600-\u27bf]/gu) || [])
    if (!STOPW.has(w) && !/^\d+$/.test(w) && !(/^[\x00-\x7f]+$/.test(w) && w.length < 3)) out.add(w);
  return [...out]; };
const themeHref = (w) => `themes.html?w=${encodeURIComponent(w)}`;
const themeChip = (w, label = "") => `<a class="chip" href="${themeHref(w)}" title="Narrative: “${esc(w)}”${THEMES[w] ? `, ${int(THEMES[w].launches_24h)} launches in 24 h` : ""}. Open it on Narratives.">${label}${esc(w)}</a>`;
const narTags = (f, max = 1, label = "Narrative: ") => wordsOf(f).filter((w) => Object.hasOwn(THEMES, w)).sort((a, b) => THEMES[b].lift_vs_own_history - THEMES[a].lift_vs_own_history).slice(0, max).map((w) => themeChip(w, label)).join("");
const coinHref = (m, at = "") => `t.html?mint=${encodeURIComponent(m)}${at}`;
// Rows of search.json (24 h sample) as coins; idx.top names the busiest wallet only where it is a listed bot or the launch wallet.
const decodeRow = (idx) => (r) => { const b = (idx.top || {})[r[0]], flags = Object.fromEntries(idx.flags.map((k, i) => [k, !!(r[8] & (1 << i))]));
  if (b) Object.assign(flags, { top_wallet: b[0], top_share: b[1], top_avg_usd: b[2], top_is_launch: b[3] });
  return { mint: r[0], name: r[1], symbol: r[2], dex: r[3], t0: r[4], live: r[5], p_y5: r[6], y5: r[7], p0: r[9], flags }; };
// A narrative whose sampled launches mostly come from one launch wallet (half or more, 5+ sampled).
const oneWallet = (x) => { const h = x && x.who, t = h && h.launchers[0]; return t && h.sampled >= 5 && t.coins / h.sampled >= 0.5 ? t : null; };
const oneTag = (x) => { const t = oneWallet(x); return t ? ` <a class="tag warn fac" href="${themeHref(x.theme)}" title="One launch wallet opened ${int(t.coins)} of the ${int(x.who.sampled)} sampled coins with this word, last 4 days. See which.">One wallet: ${int(t.coins)} of ${int(x.who.sampled)}</a>` : ""; };
// A link that names an element (#id) lands on it: scrolled to once, and kept lit until another one is opened.
let LANDED = "";
const hashId = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch (e) { return ""; } };
function land() {
  document.querySelectorAll(".lit").forEach((e) => e.classList.remove("lit"));
  const id = hashId(), el = id && document.getElementById(id); if (!el) return;
  el.classList.add("lit");
  if (LANDED === id) return; LANDED = id;
  requestAnimationFrame(() => el.scrollIntoView({ block: el.matches("tr") && !el.classList.contains("open") ? "center" : "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
}
addEventListener("hashchange", () => { LANDED = ""; (page === "bots" || page === "factories" ? pages[page]().then(markFresh) : Promise.resolve()).then(land); });
const facHref = (w) => w ? `factories.html#w-${encodeURIComponent(w)}` : "factories.html";
const facTag = (f) => f.flags && f.flags.f6_factory ? `<a class="tag warn fac" href="${facHref(f.flags.wallet)}" title="${esc(histLine(f.flags))}. Factory pattern: 5+ earlier launches, half or more graduated. Open its factory.">Factory</a>` : "";
// Bot share (prereg/bot_share_v1.md): first 15 minutes only.
const botHref = (w) => w ? `bots.html#w-${encodeURIComponent(w)}` : "bots.html";
const botTags = (f) => { const g = f.flags; if (!g) return "";
  return (g.b2_mayhem ? `<a class="tag fac" href="bots.html#mayhem" title="pump.fun's Mayhem Mode agent traded it in its first 15 minutes${g.mayhem_share != null ? `: ${pct(g.mayhem_share, 0)} of trades` : ""}. Opt-in machine trading.">Mayhem</a>` : "")
    + (g.b1_bot_heavy ? `<a class="tag warn fac" href="${g.top_wallet && !g.top_is_launch ? botHref(g.top_wallet) : `bots.html#coin-${encodeURIComponent(f.mint)}`}" title="One wallet made ${g.top_share != null ? pct(g.top_share, 0) : "20%+"} of the first 15 minutes' trades${g.top_avg_usd != null ? `, about $${g.top_avg_usd < 10 ? g.top_avg_usd.toFixed(2) : Math.round(g.top_avg_usd)} a trade` : ""}${g.top_is_launch ? " (the launch wallet)" : ""}.">Bot volume</a>` : ""); };
// A wallet address: short form, full on hover, a copy button and a Solscan link.
const addr = (a, label) => a ? `<span class="addr"><span class="mono" title="${esc(a)}">${esc(short(a))}</span><button type="button" class="copy" data-copy="${esc(a)}" aria-label="Copy ${esc(label || "address")}" title="Copy full address">${ICON.copy}</button><a href="https://solscan.io/account/${encodeURIComponent(a)}" target="_blank" rel="noopener" title="Open on Solscan">Solscan</a><a href="https://pump.fun/profile/${encodeURIComponent(a)}" target="_blank" rel="noopener" title="Open its pump.fun profile">pump.fun</a></span>` : "";
document.addEventListener("click", async (e) => { const b = e.target.closest("[data-copy]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  try { await navigator.clipboard.writeText(b.dataset.copy); b.classList.add("done"); b.title = "Copied"; setTimeout(() => { b.classList.remove("done"); b.title = "Copy full address"; }, 1400); }
  catch (err) { b.title = "Copy failed"; } });
const NAR_IC = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h13"/></svg>`;
const coinTags = (f, col) => `${facTag(f)}${botTags(f)}${warnTag(f)}${col ? narTags(f, 1, `${NAR_IC}<span class="vh">Narrative: </span>`) : narTags(f)}`;
// ---- coin page: a plain summary and a price chart --------------------------------------------------------------------
// The summary is fixed sentences filled with this coin's numbers: no language model writes any of it.
function coinSummary(f) {
  const nm = esc(f.name || "This coin"), g = f.flags, y = (f.outcome || {}).y5, p = f.p_y5, b = f.b0_y5, at = new Date((f.t0 + 9000) * 1000).toISOString().slice(11, 16), past = f.t0 + 7200 < Date.now() / 1000;
  const vs = !b || p == null ? "" : p / b >= 1.5 ? `, ${p / b >= 10 ? Math.round(p / b) : (p / b).toFixed(1)} times the typical ${pct(b)} for ${pad(f.dex)}` : p / b >= 0.67 ? `, close to the typical ${pct(b)} for ${pad(f.dex)}` : `, below the typical ${pct(b)} for ${pad(f.dex)}`;
  const head = p == null ? `We have no 2-hour forecast for ${nm}.` : `We gave ${nm} a <strong>${pct(p)} chance</strong> of being active 2 hours after launch${vs}.`;
  const res = y === 1 ? `It was <strong class="up">active at 2 hours</strong>.` : y === 0 ? `It was <strong class="down">no longer active at 2 hours</strong>.` : past ? `Its 2-hour result is being measured now, due about ${at} UTC.` : `Its 2-hour result is due about ${at} UTC.`;
  if (!g) return { head, res, warns: null, notes: [] };
  const item = (k) => `<a href="#wallet-check">${esc(FLAG[k](g))}</a>`, warns = raised(g).filter(telling).map(item), n = raised(g).filter((k) => !telling(k)).map(item);
  if (g.f6_factory) n.push(`<a href="${facHref(g.wallet)}">Its launch wallet fits the factory pattern</a>`);
  if (g.f7_sold_unbought) n.push(`<a href="#wallet-history">${g.unbought_share != null ? pct(g.unbought_share, 0) : "30% or more"} of early selling came from wallets that never bought</a>`);
  if (g.f8_handoff) n.push(`<a href="#wallet-history">The launch wallet split its supply to other wallets</a>`);
  if (g.b1_bot_heavy) n.push(`<a href="#trading">One wallet made ${g.top_share != null ? pct(g.top_share, 0) : "20% or more"} of early trades</a>`);
  if (g.b2_mayhem) n.push(`<a href="#trading">pump.fun's Mayhem agent made ${g.mayhem_share != null ? pct(g.mayhem_share, 0) : "some"} of early trades</a>`);
  return { head, res, warns, notes: n };
}
// Price from GeckoTerminal's one-minute candles, launch to hour 6, as a change from the minute-15 price: the moment the
// forecast was fixed is 0%. A coin that moved to a new pool is joined from both pools.
// Loaded prices are kept for the visit: final once hour 6 has passed, otherwise good for 5 minutes.
let PX = {}; try { PX = JSON.parse(sessionStorage.getItem("hc_px") || "{}") || {}; } catch (e) { PX = {}; }
const pxEnd = (f) => f.t0 + 6.25 * 3600, pxFresh = (f) => { const c = PX[f.mint]; return !!c && (c.at > pxEnd(f) + 120 || Date.now() / 1000 - c.at < 300); };
async function loadPrice(f) {   // -> { pts: [[time, change from minute 15, price]], t1, at }; pts is empty when there is too little data
  if (pxFresh(f)) return PX[f.mint];
  const H = { headers: { Accept: "application/json" } }, B = "https://api.geckoterminal.com/api/v2/networks/solana/", end = pxEnd(f), now = Date.now() / 1000;
  const bars = async (pool) => { const r = await gtFetch(`${B}pools/${encodeURIComponent(pool)}/ohlcv/minute?aggregate=1&limit=400&currency=usd&token=${encodeURIComponent(f.mint)}&before_timestamp=${Math.floor(Math.min(end, now + 60))}`, H);
    if (!r.ok) throw new Error("http " + r.status); return (((await r.json()).data || {}).attributes || {}).ohlcv_list || []; };
  let L = []; const pool = (MKT[f.mint] || {}).pool;
  try { if (pool) L = await bars(pool);
    if (!L.length || Math.min(...L.map((x) => x[0])) > f.t0 + 900) {      // no pool known, or the top pool opened after minute 15: add the launch pool
      const r = await gtFetch(`${B}tokens/${encodeURIComponent(f.mint)}/pools?page=1`, H); if (!r.ok) throw new Error("http " + r.status);
      const ps = ((await r.json()).data || []).map((x) => x.attributes).sort((a, b) => Date.parse(a.pool_created_at) - Date.parse(b.pool_created_at));
      if (ps.length && ps[0].address !== pool) { const a = await bars(ps[0].address), from = L.length ? Math.min(...L.map((x) => x[0])) : Infinity; L = a.filter((x) => x[0] < from).concat(L); } }
  } catch (e) { if (!L.length) throw e; }
  L = L.filter((x) => x[0] >= f.t0 - 60 && x[0] <= end && x[4] > 0).sort((a, b) => a[0] - b[0]);
  const base = (L.filter((x) => x[0] <= f.t0 + 900).pop() || L[0] || [])[4];
  PX[f.mint] = { pts: L.length < 2 || !base ? [] : L.map((x) => [x[0], +(x[4] / base - 1).toFixed(4), +x[4].toPrecision(4)]), t1: Math.min(end, Math.max(now, f.t0 + 1800)), at: now };
  const keep = Object.entries(PX).sort((a, b) => b[1].at - a[1].at).slice(0, 35); PX = Object.fromEntries(keep);
  try { sessionStorage.setItem("hc_px", JSON.stringify(PX)); } catch (e) { /* storage off or full: kept in memory */ }
  return PX[f.mint];
}
async function priceChart(f, again = true) {
  const el = $("#pchart"); if (!el) return; let P;
  try { P = await loadPrice(f); } catch (e) {
    if (again) { setTimeout(() => { if ($("#pchart") === el) priceChart(f, false); }, 12000); return; }   // the free feed refuses bursts: one quiet retry
    if (!el.isConnected) return; el.innerHTML = `<p class="empty">The price chart could not load: GeckoTerminal's free feed is busy. <button class="btn small" type="button" id="pc-again">Try again</button></p>`;
    $("#pc-again").onclick = () => { el.innerHTML = PC_WAIT; priceChart(f); }; return; }
  if (!P.pts.length) { if (el.isConnected) el.innerHTML = `<p class="empty">GeckoTerminal has too few price points for this coin to draw a chart.</p>`; return; }
  PC = { f, pts: P.pts, t1: P.t1 }; drawPrice();
}
// The same chart, small, for each watchlist row: price line, 0% at minute 15, and marks at minute 15 and hour 2.
function paintWatch() {
  document.querySelectorAll("#watch [data-px]").forEach((el) => { const f = COINS[el.dataset.px] || watchGet().find((x) => x.mint === el.dataset.px), P = PX[el.dataset.px]; if (!f) return;
    if (!P || !P.pts.length) { const v = sinceLaunch(f);      // no chart (yet): the live figure alone
      el.innerHTML = `<span class="muted small">${P ? "No chart data" : "Loading chart…"}</span>${v == null ? "" : `<span class="${v >= 0 ? "up" : "down"}">${v > 0 ? "+" : ""}${Math.round(100 * v).toLocaleString("en-US")}%</span>`}`; return; }
    const W = Math.max(120, Math.round(el.clientWidth) - 58), HH = 50, vs = P.pts.map((p) => p[1]), hi = Math.max(0.1, ...vs), lo = Math.min(-0.1, ...vs), last = sinceLaunch(f) ?? P.pts[P.pts.length - 1][2] / P.pts[0][2] - 1;
    const x = (t) => (t - f.t0) / (P.t1 - f.t0) * W, y = (v) => 4 + (hi - v) / (hi - lo) * (HH - 8), y5 = (f.outcome || {}).y5;
    const d = P.pts.map((p, i) => i ? `H${x(p[0]).toFixed(1)}V${y(p[1]).toFixed(1)}` : `M${Math.max(0, x(p[0])).toFixed(1)},${y(p[1]).toFixed(1)}`).join("") + `H${W}`;
    const mark = (t, c) => t > P.t1 ? "" : `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="0" y2="${HH}" class="pc-mark ${c}"/>`, sg = `${last > 0 ? "+" : ""}${Math.round(100 * last).toLocaleString("en-US")}%`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${HH}" width="${W}" height="${HH}" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="lc-axis"/>${mark(f.t0 + 900, "")}${mark(f.t0 + 7200, y5 === 1 ? "up" : y5 === 0 ? "down" : "")}<path d="${d}" class="pc-line"/></svg><span class="${last >= 0 ? "up" : "down"}">${sg}</span>`;
    el.title = `Price ${sg} since its first trade. Dashed lines: our forecast at minute 15, then the 2-hour mark. Open the full chart.`; el.setAttribute("aria-label", `Price ${sg} since launch. Open the full chart`); });
}
let PX_BUSY = false;
async function liveWatch() {     // up to 3 charts a round, only while the shared request queue is short
  if (PX_BUSY || !document.querySelector("#watch [data-px]")) return; PX_BUSY = true;
  try { for (const m of [...document.querySelectorAll("#watch [data-px]")].map((e) => e.dataset.px).filter((m, i, a) => a.indexOf(m) === i)) {
      const f = COINS[m] || watchGet().find((x) => x.mint === m); if (!f || !f.t0 || pxFresh(f)) continue;
      if (gtQueued() > 1) break;
      try { await loadPrice(f); paintWatch(); } catch (e) { break; } }       // busy or offline: the next round tries again
  } finally { PX_BUSY = false; }
}
addEventListener("resize", () => { clearTimeout(paintWatch.t); paintWatch.t = setTimeout(paintWatch, 150); });
let PC = null;
const PC_WAIT = `<div class="pc-wait" role="status">Loading price from GeckoTerminal…</div>`;
function drawPrice() {
  const el = $("#pchart"); if (!el || !PC) return;
  const { f, pts, t1 } = PC, W = Math.round(el.clientWidth); if (!W) return;
  const HH = 250, L = 52, R = 14, T = 34, Bm = 24, x = (t) => L + (t - f.t0) / (t1 - f.t0) * (W - L - R);
  const vs = pts.map((p) => p[1]), hi = Math.max(0.1, ...vs), lo = Math.min(-0.1, ...vs), y = (v) => T + (hi - v) / (hi - lo) * (HH - T - Bm);
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((k) => (hi - lo) / k <= 5) || 1000, sg = (v) => `${v > 0 ? "+" : ""}${Math.round(100 * v).toLocaleString("en-US")}%`;
  let g = ""; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${Math.abs(v) < 1e-9 ? "lc-axis" : "lc-grid"}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="lc-t">${sg(Math.abs(v) < 1e-9 ? 0 : v)}</text>`;
  const hs = t1 - f.t0 > 2.5 * 3600 ? 3600 : 1800; for (let t = 0; t <= t1 - f.t0; t += hs) g += `<text x="${x(f.t0 + t)}" y="${HH - 6}" text-anchor="${t ? "middle" : "start"}" class="lc-t">${t ? (t / 3600) + " h" : "launch"}</text>`;
  const o = f.outcome || {}, mark = (t, l, c) => t > t1 ? "" : `<line x1="${x(t)}" x2="${x(t)}" y1="${T - 8}" y2="${HH - Bm}" class="pc-mark"/><text x="${x(t) + (x(t) > W - 120 ? -4 : 4)}" y="${T - 14}" text-anchor="${x(t) > W - 120 ? "end" : "start"}" class="pc-l ${c || ""}">${l}</text>`;
  const said = (v, h) => v === 1 ? `${h} h: active` : v === 0 ? `${h} h: gone` : `${h} h`;
  // the price holds between trades, so the line steps
  const d = pts.map((p, i) => i ? `H${x(p[0]).toFixed(1)}V${y(p[1]).toFixed(1)}` : `M${x(Math.max(p[0], f.t0)).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${HH}" width="${W}" height="${HH}" role="img" aria-label="Price of ${esc(f.name || "this coin")} from launch, as a change from its price at minute 15. Last point ${sg(vs[vs.length - 1])}.">${g}${mark(f.t0 + 900, W < 520 ? `15 min: ${pct(f.p_y5)}` : `15 min: our forecast, ${pct(f.p_y5)}`)}${mark(f.t0 + 7200, said(o.y5, 2), o.y5 === 1 ? "up" : o.y5 === 0 ? "down" : "")}${W < 520 ? "" : mark(f.t0 + 21600, said(o.y6, 6), o.y6 === 1 ? "up" : o.y6 === 0 ? "down" : "")}
    <path d="${d}" class="pc-line"/><line class="lc-cross" y1="${T}" y2="${HH - Bm}" style="display:none"/><circle r="4" class="lc-hdot" style="display:none"/></svg><div class="lc-tip" hidden></div>`;
  const sv = el.querySelector("svg"), tip = el.querySelector(".lc-tip"), cr = sv.querySelector(".lc-cross"), dot = sv.querySelector("circle");
  const hide = () => { cr.style.display = dot.style.display = "none"; tip.hidden = true; };
  const show = (ev) => { const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - sv.getBoundingClientRect().left, t = f.t0 + (px - L) / (W - L - R) * (t1 - f.t0);
    const p = pts.filter((q) => q[0] <= t).pop() || pts[0], X = Math.max(L, Math.min(W - R, px)), m = Math.max(0, Math.round((t - f.t0) / 60));
    cr.style.display = dot.style.display = ""; cr.setAttribute("x1", X); cr.setAttribute("x2", X); dot.setAttribute("cx", X); dot.setAttribute("cy", y(p[1]));
    tip.hidden = false; tip.innerHTML = `<strong>${m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"} after launch</strong><span>${sg(p[1])} from minute 15</span><span><small>$${p[2].toPrecision(3)}</small></span>`;
    tip.style.left = Math.min(Math.max(X - tip.offsetWidth / 2, 0), W - tip.offsetWidth) + "px"; };
  sv.addEventListener("mousemove", show); sv.addEventListener("touchstart", show, { passive: true }); sv.addEventListener("touchmove", show, { passive: true }); sv.addEventListener("mouseleave", hide);
}
addEventListener("resize", () => { clearTimeout(drawPrice.t); drawPrice.t = setTimeout(drawPrice, 120); });
// The full public record as a file. The server sends it as plain text, so it is fetched and saved under a name.
document.addEventListener("click", async (e) => { const b = e.target.closest("[data-csv]"); if (!b) return; b.disabled = true; const was = b.textContent; b.textContent = "Preparing…";
  try { const r = await fetch(DATA + "track_calls.csv?v=" + Math.floor(Date.now() / 60000)); if (!r.ok) throw new Error(r.status);
    const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = `hatchcast-forecasts-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); b.textContent = was; }
  catch (err) { b.textContent = "Could not download. Try again"; } b.disabled = false; });
// ---- watchlist: starred coins, kept in this browser only. What we know is stored with the star, so a coin that has left
// the recent list still shows its last known result.
const COINS = {}, WATCH_MAX = 30;
const watchGet = () => { try { const w = JSON.parse(localStorage.getItem("hc_watch") || "[]"); return Array.isArray(w) ? w.filter((x) => x && typeof x.mint === "string") : []; } catch (e) { return []; } };
const watchSet = (w) => { try { localStorage.setItem("hc_watch", JSON.stringify(w.slice(0, WATCH_MAX))); return true; } catch (e) { return false; } };
const watchRow = (f) => ({ mint: f.mint, name: f.name, symbol: f.symbol, dex: f.dex, t0: f.t0, p_y5: f.p_y5, b0_y5: f.b0_y5, label_usd: f.label_usd, p0: f.p0, flags: f.flags || null, outcome: { y5: f.outcome ? f.outcome.y5 : f.y5 } });
const star = (f) => { COINS[f.mint] = f; const on = watchGet().some((x) => x.mint === f.mint);
  return `<button type="button" class="star" data-star="${esc(f.mint)}" aria-pressed="${on}" aria-label="Watch ${esc(f.name || short(f.mint))}" title="${on ? "Remove from" : "Add to"} your watchlist"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.600 9.700l5.800-.8z"/></svg></button>`; };
document.addEventListener("click", (e) => { const b = e.target.closest("[data-star]"); if (!b) return; e.preventDefault(); e.stopPropagation();
  const m = b.dataset.star, w = watchGet(), had = w.some((x) => x.mint === m);
  if (!watchSet(had ? w.filter((x) => x.mint !== m) : [watchRow(COINS[m] || { mint: m }), ...w])) { b.title = "Your browser is blocking storage, so the watchlist cannot be saved"; return; }
  document.querySelectorAll(`[data-star="${CSS.escape(m)}"]`).forEach((x) => { x.setAttribute("aria-pressed", !had); x.title = had ? "Add to your watchlist" : "Remove from your watchlist"; });
  drawWatch(); });
function drawWatch() {
  const el = $("#watch"); if (!el) return;
  const w = watchGet(); el.hidden = !w.length; if (!w.length) { el.innerHTML = ""; return; }
  const rows = w.map((x) => COINS[x.mint] && COINS[x.mint].outcome ? COINS[x.mint] : x), now = Date.now() / 1000;
  const res = (f) => { const y = (f.outcome || {}).y5; return y === 1 || y === 0 ? graded(y, f.mint, "2 h", f.label_usd)
    : !f.t0 ? `<span class="muted small">–</span>` : f.t0 + 7200 > now ? `<span class="small" data-left="${f.t0 + 7200}" title="Graded 2 hours after launch">${leftText(f.t0 + 7200)}</span>`
    : f.t0 + 4 * 3600 > now ? `<span class="tag open">Grading</span>` : `<a class="small" href="search.html?q=${encodeURIComponent(f.mint)}">Look it up</a>`; };
  el.innerHTML = panel("Your watchlist", `${rows.length} coin${rows.length > 1 ? "s" : ""}, saved in this browser only`, `<div class="scroll"><table class="tt"><thead><tr><th>Coin</th><th class="nosort c-px" title="Price since launch, from GeckoTerminal. Dashed lines: our forecast at minute 15 and the 2-hour mark">Price since launch</th><th class="r">Our chance, 2 h</th><th class="nosort c-tags">Tags</th><th>Result at 2 h</th><th class="r">FDV · 1 h</th></tr></thead><tbody>${rows.map((f) =>
    `<tr><td>${tokCell(f, "", true)}</td><td class="c-px">${f.t0 ? `<a class="wpx" data-px="${esc(f.mint)}" href="${coinHref(f.mint, "#price")}" aria-label="Open the price chart"><span class="muted small">Loading…</span></a>` : `<span class="muted">–</span>`}</td><td class="r num">${f.p_y5 == null ? `<span class="muted small">no forecast</span>` : pct(f.p_y5)}</td><td class="c-tags"><div class="tagcol">${coinTags(f, true) || `<span class="muted">${f.flags ? "None" : "–"}</span>`}</div></td><td>${res(f)}</td><td class="r">${mcell(f)}</td></tr>`).join("")}</tbody></table></div>`);
  paintWatch(); liveWatch();
}
const tokCell = (f, extra = "", bare = false) => `<div class="tok">${star(f)}${avatar(f)}<div class="nm"><div><a href="t.html?mint=${encodeURIComponent(f.mint)}">${esc(f.name || short(f.mint))}</a>${f.symbol ? `<span class="sym">${esc(f.symbol)}</span>` : ""}</div>
  <div class="sub">${lpLink(f)}<span class="hide-s">·</span> ${f.t0 ? ago(f.t0) : ""}${extra} ${bare ? "" : coinTags(f)}</div></div></div>`;
// the launchpad mark and name open the token on its launchpad (Jupiter where we have no launchpad link)
const lpLink = (f) => { const m = encodeURIComponent(f.mint), lp = LP_LINK[f.dex];
  return `<a class="padlink" href="${lp ? lp[0](m) : "https://jup.ag/tokens/" + m}" target="_blank" rel="noopener" title="Open ${esc(f.symbol || "this coin")} on ${lp ? lp[1] : "Jupiter"}">${padIcon(f.dex)}<span>${pad(f.dex)}</span></a>`; };
const odds = (p, typical) => `<div class="odds"><div class="track" role="img" aria-label="chance ${pct(p)}, typical ${pct(typical)}" title="our forecast ${pct(p)}; typical for this launchpad ${pct(typical)}"><div class="fill" style="width:${w(p || 0)}%"></div>${typical != null ? `<div class="tick" style="left:calc(${w(typical)}% - 1px)"></div>` : ""}</div><strong${typical && p / typical >= 3 ? ' class="hi"' : ""}>${pct(p)}</strong></div>`;
const mult = (p, b) => { if (!b || p == null) return `<span class="mult">–</span>`; const m = p / b; return `<span class="mult${m >= 3 ? " hi" : ""}" title="our forecast divided by the launchpad's typical rate">${m >= 10 ? Math.round(m) : m.toFixed(1)}×</span>`; };
// Live net volume (buy $ minus sell $, last hour) from GeckoTerminal's free trade feed, filled in by liveNet().
// The dot keeps the graded 2-hour result visible: green = active at 2 h, red = gone (the frozen rule).
const nv = (mint) => `<span class="nv" data-nv="${esc(mint)}" title="Trading in the last hour, live from GeckoTerminal"><span class="sk" role="img" aria-label="loading"></span></span>`;
// The rule a call is graded on (prereg/labels_v1_4.md): $500 for models v0 and v1, $1,000 for v2. Never pooled.
const money = (u) => "$" + Number(u).toLocaleString("en-US");
const ruleTag = (u) => u ? `<span class="tag rule" title="Graded: 5+ wallets and ${money(u)} of volume in the hour before the mark (prereg/${u >= 1000 ? "labels_v1_4" : "labels_v1_1"}.md)">${money(u)} rule</span>` : "";
const graded = (y, mint, what = "2 h", u) => `<span class="dot ${y ? "hit" : "miss"}" title="Graded at ${what}: ${y ? `active (5+ wallets and ${u ? money(u) : "$1,000 ($500 for v0 and v1 forecasts)"} of volume in the hour before)` : "gone"}"></span><span class="small">${y ? "Active" : "Gone"} at ${what}</span> ${ruleTag(u)}`;
// Status of the 2-hour call: open (outcome pending) with the time left, or the live net volume once graded.
const state = (f) => { const y = (f.outcome || {}).y5;
  if (y === 1 || y === 0) return graded(y, f.mint, "2 h", f.label_usd);
  // open call: live net volume now, and a countdown to its 2-hour grade that ticks every 15 s (tickLeft)
  return `${nv(f.mint)}<div class="muted small" data-left="${f.t0 + 7200}" title="graded 2 hours after launch">${leftText(f.t0 + 7200)}</div>`; };
const leftText = (end) => { const left = Math.round((end - Date.now() / 1000) / 60);
  return left > 0 ? `in ${left < 60 ? left + "m" : Math.floor(left / 60) + "h " + (left % 60) + "m"}` : "due now"; };
// Open forecast in a table: the countdown to its 2-hour grade sits under the token name (tickLeft keeps it current).
const minsLeft = (end) => { const m = Math.ceil((end - Date.now() / 1000) / 60); return m > 0 ? `${m}m` : "grading now"; };
const leftSub = (f) => !f.counted ? ` · <span class="tag" title="Recorded on Solana after the 45-minute deadline, so this forecast is not graded">not graded</span>`
  : (f.outcome || {}).y5 != null ? ` · ${result(f)}` : ` · <span class="cd" title="Time left until its 2-hour result" style="font-variant-numeric:tabular-nums;white-space:nowrap"><svg viewBox="0 0 24 24" aria-hidden="true" style="width:11px;height:11px;vertical-align:-1px;margin-right:3px;fill:none;stroke:currentColor;stroke-width:2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg><span data-cd="${f.t0 + 7200}">${minsLeft(f.t0 + 7200)}</span></span>`;
// Net volume in the first 15 minutes (buys minus sells, frozen at the call). Bands measured on model v2's 7,341
// training coins (build/dataset_v2, $1,000 rule): over $2,000 -> 36.7% active at 2 h; $500-2,000 8.8%; $100-500 3.3%; $100 or less under 1%.
const NET_TIP = "Buys minus sells, in dollars, during the coin's first 15 minutes: fixed when the forecast was made. Among 7,341 earlier launches still trading at 15 minutes: over $2,000 net in, 36.7% were active at 2 h; $500 to $2,000, 8.8%; $100 to $500, 3.3%; $100 or less, under 1%.";
const net15 = (f) => { const n = ((f.life || {}).m15 || {}).net;
  if (n == null) return `<td class="r num" data-v="-1e12"><span class="muted">–</span></td>`;
  return `<td class="r num${n > 2000 ? " net-hi" : n <= 100 ? " muted" : ""}" data-v="${n}">${Math.abs(n) < 0.5 ? "$0" : n < 0 ? "−" + usd(-n) : "+" + usd(n)}</td>`; };
const VOL_TIP = "All trading in the coin's first 15 minutes, buys plus sells, in dollars: fixed when the forecast was made.";
const vol15 = (f) => { const v = ((f.life || {}).m15 || {}).usd;
  return v == null ? `<td class="r num" data-v="-1"><span class="muted">–</span></td>` : `<td class="r num" data-v="${v}">${usd(v)}</td>`; };
const MOM_TIP = "Trades per minute in minutes 5 to 15, fixed when the forecast was made. Arrow: faster (▲) or slower (▼) than in minutes 0 to 5, by a quarter or more.";
const mom15 = (f, cls = "") => { const m = (f.life || {}).m15 || {}, b = m.tpm, a = m.tpm0;
  if (b == null) return `<td class="r num ${cls}" data-v="-1"><span class="muted">–</span></td>`;
  const r = a ? b / a : null, arr = r == null ? "" : r >= 1.25 ? ' <span class="up">▲</span>' : r <= 0.8 ? ' <span class="down">▼</span>' : "";
  return `<td class="r num nw ${cls}" data-v="${b}">${b < 10 ? b.toFixed(1) : Math.round(b)}/min${arr}<small class="tpm-now" data-tpm="${esc(f.mint)}"></small></td>`; };
setInterval(() => document.querySelectorAll("[data-cd]").forEach((e) => { e.textContent = minsLeft(+e.dataset.cd); }), 10000);
const tickLeft = () => document.querySelectorAll("[data-left]").forEach((e) => { e.textContent = leftText(+e.dataset.left); });
// What happened at the 2-hour mark, in plain words (the forecast is the "We said" column); open calls count down.
const result = (f) => { const y = (f.outcome || {}).y5, u = f.label_usd;
  if (y === 1 || y === 0) return `<span class="tag ${y ? "hit" : "miss"}" title="${y ? "Active" : "Gone"} at 2 h: ${y ? "had" : "did not have"} 5+ wallets and ${u ? money(u) : "$1,000"} of volume in the hour before the mark. Not a live status: see Now">${y ? "Active" : "Gone"} at 2 h</span>`;
  return `<span class="muted" title="Not graded yet: its 2-hour result is due at the time shown under the coin name">–</span>`; };
// The forecast table used on Radar and Launches. cols: rank, mult, six, links.
function tokenTable(fs, o = {}) {
  if (!fs.length) return `<p class="empty">${o.empty || "No forecasts match."}</p>`;
  return `<div class="scroll"><table class="tt"><thead><tr>${o.rank ? `<th class="rank">#</th>` : ""}<th data-col="Token">Coin</th><th data-col="Now · last hour" class="hide-s c-now" title="Trades and volume in the last hour, live from GeckoTerminal. This is now, not at the graded mark">Now<br>last hour</th><th data-col="Chance active at Chance, 2 h" class="r" title="Our model's chance that this coin has 5+ wallets and $1,000 of volume in the hour before its 2-hour mark, scored from 64 signals in its first 15 minutes: trading activity, who's buying, the launch wallet, the price path and market context."><span class="hide-s">Chance active<br>at </span><span class="show-s">Chance, </span>2 h</th><th class="nosort c-tags">Tags</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th><th class="r hide-s c-fdv">FDV · 1 h</th><th data-col="Trades/min · 15 minTrades/m" class="r" title="${MOM_TIP}"><span class="hide-s">Trades/min<br>15 min</span><span class="show-s">Trades/m</span></th><th data-col="Net vol in · 15 minNet in, 15m" class="r" title="${NET_TIP}"><span class="hide-s">Net vol in<br>15 min</span><span class="show-s">Net in, 15m</span></th><th data-col="Vol · 15 minVol 15m" class="r" title="${VOL_TIP}"><span class="hide-s">Vol<br>15 min</span><span class="show-s">Vol 15m</span></th><th data-col="Top 10 hold" class="r hide-s c-top" title="Share of supply held by the 10 largest holders, as GeckoTerminal reports it, refreshed live for the top rows">Top 10<br>hold</th>${o.mult === false ? "" : `<th class="r hide-s c-mult" title="our chance divided by the launchpad's typical rate">vs typical</th>`}${fs.some((f) => f.p_r2 != null) ? `<th class="r hide-s c-r" title="our chance the price at least doubles, and at least halves, within 2 hours of minute 15">Doubles · halves</th>` : ""}${o.six === false ? "" : `<th class="r hide-s c-six"${Y6_BASELINE ? ' title="Chance active at 6 h, served by the simple recency baseline: not yet validated"' : Y6_NOTVAL ? ' title="Chance active at 6 h: shown, but not yet validated (fails the pre-registered bar or has fewer than 150 positives)"' : ""}>At 6 h${Y6_BASELINE || Y6_NOTVAL ? "<span class=\"muted\">*</span>" : ""}</th>`}<th class="r nosort c-acts">Go to</th></tr></thead><tbody>
    ${fs.map((f, i) => `<tr>${o.rank ? `<td class="rank">${i + 1}</td>` : ""}<td>${tokCell(f, leftSub(f), true)}</td><td class="hide-s nw c-now">${nv(f.mint)}</td><td class="r">${odds(f.p_y5, f.b0_y5)}</td><td class="c-tags"><div class="tagcol">${coinTags(f, true) || `<span class="muted" title="${f.flags ? "No warning, narrative, factory or bot tag" : "Its checks are still running"}">${f.flags ? "None" : "Checking"}</span>`}</div></td>${pcell(f)}<td class="r hide-s c-fdv">${mcell(f)}</td>${mom15(f)}${net15(f)}${vol15(f)}<td class="r hide-s c-top">${top10(f.mint)}</td>${o.mult === false ? "" : `<td class="r hide-s c-mult">${mult(f.p_y5, f.b0_y5)}</td>`}
      ${fs.some((x) => x.p_r2 != null) ? `<td class="r hide-s num c-r">${pct(f.p_r2)} · ${pct(f.p_r1)}</td>` : ""}
      ${o.six === false ? "" : `<td class="r num hide-s c-six">${pct(f.p_y6)}</td>`}<td class="c-acts">${acts(f, false, true)}</td></tr>`).join("")}</tbody></table></div>`;
}
// Calls whose token was active at 6 hours (or 7 days): what we said at minute 15, and the market now.
const lifeW = (w) => w ? `${int(w.wallets)}${w.full === false ? "+" : ""} wallets · ${usd(w.usd)}${w.full === false ? "+" : ""}` : "–";
// One volume window of a call's life: "+" = counting stopped at the strict bar (10 wallets, $2,000), so a lower bound.
const volW = (w) => w ? `${usd(w.usd)}${w.full === false ? `<span class="muted" title="at least: counting stopped once 10 wallets and $2,000 were met">+</span>` : ""}` : `<span class="muted">–</span>`;
const survivorTable = (fs) => `<div class="scroll"><table class="tt"><thead><tr><th data-col="Token">Coin</th><th class="c-now" title="Trades and volume in the last hour, live from GeckoTerminal: now, not at the graded mark">Now · last hour</th><th class="r">Chance, 2 h</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th><th class="r hide-s c-fdv">FDV · 1 h</th><th class="r" title="${MOM_TIP}"><span class="hide-s">Trades/min · 15 m</span><span class="show-s">Trades/m</span></th>
  
  <th class="r" title="Volume traded in the first 15 minutes"><span class="hide-s">Vol · 15 m</span><span class="show-s">Vol 15m</span></th><th class="r hide-s c-vol" title="Volume traded in hours 1 to 2">Vol · 1–2 h</th>
  <th class="r hide-s c-vol" title="Volume traded in hours 4 to 6">Vol · 4–6 h</th><th class="r hide-s c-vol" title="Price at hour 6 vs minute 15 (launch-pool candles)">Price 6 h</th>
  <th class="r nosort c-acts">Go to</th></tr></thead><tbody>
  ${fs.map((f) => { const o = f.outcome || {}, l = f.life || {};
    return `<tr><td>${tokCell(f, o.y3 != null ? ` · <span class="tag ${o.y3 ? "hit" : "miss"}" title="Graded at 7 days: ${o.y3 ? "active" : "gone"}">${o.y3 ? "Active" : "Gone"} 7 d</span>` : "")}</td>
    
    <td class="nw c-now">${nv(f.mint)}</td><td class="r num">${pct(f.p_y5)}</td>${pcell(f)}<td class="r hide-s c-fdv">${mcell(f)}</td>${mom15(f)}<td class="r num nw">${volW(l.m15)}</td><td class="r num nw hide-s c-vol">${volW(l.h2)}</td><td class="r num nw hide-s c-vol">${volW(l.h6)}</td>
    <td class="r num hide-s c-vol">${l.h6 && l.h6.px != null ? chg(100 * l.h6.px) : `<span class="muted">–</span>`}</td>
    <td class="c-acts">${acts(f, false, true)}</td></tr>`; }).join("")}</tbody></table></div>`;
// Click-to-sort: clicking any header of a table on the page sorts its rows by that column, highest first; clicking
// again flips the order. A cell's data-v is its sort value; otherwise the first number in its text (K, M, B scaled),
// otherwise its text. Blank cells ("–") always go last. The choice survives the page's live redraws.
const SORTED = {};
const cellVal = (td) => { if (!td) return null; if (td.dataset.v != null) return +td.dataset.v;
  const name = td.querySelector(".nm a, .tok"); if (name) return name.innerText.trim().toLowerCase();   // token column: by name
  const t = td.innerText.trim(), m = t.match(/-?[\d,]*\.?\d+\s*([KMB])?/);
  return m ? parseFloat(m[0].replace(/[,KMB\s]/g, "")) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[1]] || 1) : (t && t !== "–" ? t.toLowerCase() : null); };
// the watchlist and the lists inside opened rows come and go, so they never shift the numbering of the page's own tables
const tableKey = (t) => { const own = (x) => !x.closest("#watch, .fac-in"), all = [...document.querySelectorAll("#main table")];
  return own(t) ? page + ":" + all.filter(own).indexOf(t) : t.closest("#watch") ? page + ":watch" : page + ":in" + all.filter((x) => x.closest(".fac-in")).indexOf(t); };
function sortBy(t, col, dir) {
  const body = t.tBodies[0]; if (!body) return;
  const rows = [...body.rows].filter((x) => !x.classList.contains("fac-coins")), v = (r) => cellVal(r.cells[col]);
  const cmp = (a, b) => { const x = v(a), y = v(b); if (x == null || y == null) return (x == null) - (y == null);
    return (typeof x === typeof y ? (x < y ? -1 : x > y ? 1 : 0) : typeof x === "number" ? -1 : 1) * dir; };
  const out = rows.slice().sort(cmp);
  if (out.some((r, i) => r !== rows[i])) out.forEach((r) => { const d = r.nextElementSibling; body.appendChild(r); if (d && d.classList.contains("fac-coins")) body.appendChild(d); });
  t.querySelectorAll("th").forEach((th, i) => th.setAttribute("aria-sort", i === col ? (dir > 0 ? "ascending" : "descending") : "none"));
}
const sortClick = (th) => { const t = th.closest("table"), col = [...th.parentNode.children].indexOf(th), k = tableKey(t);
  const dir = SORTED[k] && SORTED[k][0] === col ? -SORTED[k][1] : -1; SORTED[k] = [col, dir]; sortBy(t, col, dir); };
document.addEventListener("click", (e) => { if (e.target.closest(".col-rs") || Date.now() < NOSORT) return; const th = e.target.closest("#main thead th:not(.nosort)"); if (th) sortClick(th); });
document.addEventListener("keydown", (e) => { const th = e.target.closest && e.target.closest("#main thead th:not(.nosort)"); if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sortClick(th); } });
// headers become focusable sort controls, and a redrawn table gets its chosen order back
const prepSort = () => document.querySelectorAll("#main table").forEach((t) => { const k = tableKey(t);
  t.querySelectorAll("thead th:not(.nosort)").forEach((th) => { th.tabIndex = 0; if (!th.hasAttribute("aria-sort")) th.setAttribute("aria-sort", "none"); });
  if (SORTED[k]) sortBy(t, ...SORTED[k]); });
// Column resizing, like a spreadsheet: drag a header's right edge; double-click it to reset that table.
// Widths are kept per table in localStorage, so they survive live redraws and reloads.
let NOSORT = 0;
const colKey = (t) => "colw:" + tableKey(t);
const visTh = (t) => [...(t.tHead ? t.tHead.rows[0].cells : [])].filter((th) => th.offsetParent !== null);
const colName = (th) => th.dataset.col || th.textContent.trim();   // data-col: the name saved orders and widths use, so a header can be reworded
const loadW = (t) => { try { return JSON.parse(localStorage.getItem(colKey(t))) || null; } catch { return null; } };
function fixCols(t, saved) {   // freeze every visible column at its saved or current width, then switch to fixed layout
  const ths = visTh(t), w = ths.map((th) => (saved && saved[colName(th)]) || th.getBoundingClientRect().width);
  ths.forEach((th, i) => { th.style.width = w[i] + "px"; });
  t.style.tableLayout = "fixed"; t.style.width = w.reduce((a, b) => a + b, 0) + "px"; t.classList.add("rs");
}
const prepResize = () => document.querySelectorAll("#main table").forEach((t) => {
  if (!t.tHead || t.offsetParent === null) return;   // hidden (another section is showing): measured when it is shown
  t.querySelectorAll("thead th").forEach((th) => { if (!th.querySelector(".col-rs")) th.insertAdjacentHTML("beforeend", '<span class="col-rs" aria-hidden="true" title="Drag to resize. Double-click to reset this table"></span>'); });
  const saved = loadW(t); if (saved && !t.classList.contains("rs")) fixCols(t, saved);
  if (t.classList.contains("rs")) { const late = visTh(t).filter((th) => !th.style.width); if (late.length) { let add = 0; late.forEach((th) => { const w = (saved && saved[colName(th)]) || 80; th.style.width = w + "px"; add += w; }); t.style.width = parseFloat(t.style.width) + add + "px"; } } });
document.addEventListener("pointerdown", (e) => {
  const h = e.target.closest(".col-rs"); if (!h) return;
  e.preventDefault(); e.stopPropagation();
  const th = h.parentNode, t = th.closest("table"); if (!t.classList.contains("rs")) fixCols(t, loadW(t));
  const x0 = e.clientX, w0 = th.getBoundingClientRect().width, tw0 = t.getBoundingClientRect().width; h.classList.add("on"); h.setPointerCapture(e.pointerId);
  const move = (ev) => { const w = Math.max(40, w0 + ev.clientX - x0); th.style.width = w + "px"; t.style.width = tw0 + w - w0 + "px"; };
  const up = () => { h.removeEventListener("pointermove", move); h.classList.remove("on"); NOSORT = Date.now() + 300;
    const ws = loadW(t) || {}; visTh(t).forEach((x) => { ws[colName(x)] = Math.round(x.getBoundingClientRect().width); });
    try { localStorage.setItem(colKey(t), JSON.stringify(ws)); } catch {} };
  h.addEventListener("pointermove", move); h.addEventListener("pointerup", up, { once: true }); h.addEventListener("pointercancel", up, { once: true });
});
document.addEventListener("dblclick", (e) => { const h = e.target.closest(".col-rs"); if (!h) return;
  const t = h.closest("table"); try { localStorage.removeItem(colKey(t)); } catch {}
  t.classList.remove("rs"); t.style.tableLayout = t.style.width = ""; t.querySelectorAll("thead th").forEach((th) => { th.style.width = ""; });
  let moved = null; try { moved = localStorage.getItem(ordKey(t)); localStorage.removeItem(ordKey(t)); } catch {}
  if (moved) location.reload(); });   // the original column order comes back with a fresh draw
// Column moving, like a spreadsheet: drag a header sideways to move its column. The first column (the token) stays put.
// The order is kept per table by header name, so it survives live redraws and reloads.
// colo2: the default order changed on 15 Dec 2026, so orders saved before it start over once
const ordKey = (t) => "colo2:" + tableKey(t);
const heads = (t) => t.tHead && t.tHead.rows.length === 1 ? [...t.tHead.rows[0].cells] : null;
const movable = (t) => { const h = heads(t); return h && h.length > 2 && h.every((th) => th.colSpan === 1) && new Set(h.map(colName)).size === h.length; };
function moveCol(t, i, j) {   // move column i to position j in every full row
  const n = heads(t).length;
  [...t.rows].forEach((r) => { if (r.cells.length !== n) return; const c = r.cells[i]; r.insertBefore(c, r.cells[j > i ? j + 1 : j] || null); });
}
const prepMove = () => document.querySelectorAll("#main table").forEach((t) => {
  if (!movable(t)) return; let want; try { want = JSON.parse(localStorage.getItem(ordKey(t))); } catch {} if (!want) return;
  const at = new Map(); let prev = -1; heads(t).forEach((th) => { const i = want.indexOf(colName(th)); prev = i < 0 ? prev + 0.01 : i; at.set(th, prev); });
  const rank = (th) => at.get(th);
  for (let j = 1; j < heads(t).length; j++) {   // selection sort by saved rank; only moves what is out of place
    const h = heads(t); let m = j; for (let i = j + 1; i < h.length; i++) if (rank(h[i]) < rank(h[m])) m = i;
    if (m !== j) moveCol(t, m, j);
  } });
document.addEventListener("pointerdown", (e) => {
  const th = e.target.closest("#main thead th"); if (!th || e.button > 0 || e.target.closest(".col-rs")) return;
  const t = th.closest("table"); if (!movable(t) || th.cellIndex === 0) return;
  const x0 = e.clientX; let on = false, to = -1;
  const mark = () => heads(t).forEach((x, i) => { x.classList.toggle("drop-l", i === to && to < th.cellIndex); x.classList.toggle("drop-r", i === to && to > th.cellIndex); });
  const move = (ev) => {
    if (!on && Math.abs(ev.clientX - x0) < 8) return;
    if (!on) { on = true; th.classList.add("drag"); document.body.classList.add("moving"); }
    ev.preventDefault();
    const vis = heads(t).filter((x, i) => i > 0 && x.offsetParent !== null);   // never drop onto the token column
    const hit = vis.find((x) => { const b = x.getBoundingClientRect(); return ev.clientX >= b.left && ev.clientX < b.right; })
      || (ev.clientX < vis[0].getBoundingClientRect().left ? vis[0] : vis[vis.length - 1]);
    to = hit.cellIndex; mark();
  };
  const up = () => { document.removeEventListener("pointermove", move); th.classList.remove("drag"); document.body.classList.remove("moving");
    heads(t).forEach((x) => x.classList.remove("drop-l", "drop-r"));
    if (!on) return; NOSORT = Date.now() + 300;
    if (to > 0 && to !== th.cellIndex) {
      const k = tableKey(t), sorted = SORTED[k] && heads(t)[SORTED[k][0]];
      moveCol(t, th.cellIndex, to);
      if (sorted) SORTED[k][0] = sorted.cellIndex;   // the sort follows its column
      try { localStorage.setItem(ordKey(t), JSON.stringify(heads(t).map(colName))); } catch {}
    } };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up, { once: true }); document.addEventListener("pointercancel", up, { once: true });
});
// columns whose values are fixed at the call (minute 15) and never change afterwards: a yolk dot marks their header
const FIX15 = /^(Chance|vs typical|Doubles|At 6 h|Vol · 15|Trades\/min · 15|Net vol in · 15)/;
const T15_TIP = "Fixed at minute 15, when the forecast was made: it does not change afterwards.";
const prepT15 = () => document.querySelectorAll("#main table.tt thead th:not(.t15)").forEach((th) => { if (FIX15.test(colName(th))) {
  th.classList.add("t15"); th.title = th.title ? th.title + " " + T15_TIP : T15_TIP; } });
new MutationObserver(() => { prepMove(); prepSort(); prepResize(); prepT15(); drawClock(); }).observe(document.getElementById("main"), { childList: true, subtree: true });
let OUT_SEC = "resolved";   // Outcomes panel: the section the reader picked, kept across live redraws
const OUT_SUB = { resolved: "what happened 2 hours after launch", six: "coins that were active between hours 4 and 6. “Now” shows the last hour. In our 18-month history, 44.6% of such launches still had $1,000+ of volume in hours 12–16", grading: "past the 2-hour mark, result being measured" };
let HOT_F = "all";         // the Hot now filter, kept across live redraws
let SURV_ALL = false;   // the reader opened the full survivors list: keep it open across live redraws
const panel = (title, sub, body, tools, foot, id) => `<section class="panel"${id ? ` id="${id}"` : ""}><div class="panel-h"><h2>${title}${sub ? ` <small>${sub}</small>` : ""}</h2>${tools || ""}</div>${body}${foot ? `<div class="panel-f">${foot}</div>` : ""}</section>`;

// Top strip: the market in one line, on every page.
// hours far below the median are capture gaps (our pipeline was down), not quiet markets: left out of "quietest"
const phOk = (ph) => { const m = ph.slice().sort((a, b) => a - b)[ph.length >> 1]; const ok = ph.filter((v) => v >= 0.2 * m); return ok.length ? ok : ph; };
// Launch clock (research/hours_v1): the next 24 hours of new tokens, forecast as the typical daily pattern (exact
// pump.fun creates on 64 random days over 18 months, read from Solana) times the level of the last 24 complete hours.
// Capture gaps are left out of the level. Shown in the visitor's own time.
function launchClock(card, P) {
  const f = card && card.facts, lp = f && f.launches_per_hour;
  if (!P || !lp || !lp.counts || lp.counts.length < 24) return "";
  const shape = (t) => { const d = new Date(t * 1000); return ([0, 6].includes(d.getUTCDay()) ? P.weekend : P.weekday)[d.getUTCHours()]; };
  const n = lp.counts.length, med = lp.counts.slice().sort((a, b) => a - b)[n >> 1];
  const past = lp.counts.map((v, i) => [lp.first_hour_start + i * 3600, v >= 0.2 * med ? v : null]).slice(-24);   // null: capture gap
  const ok = past.filter(([, v]) => v != null);
  if (ok.length < 12) return "";
  const level = ok.reduce((a, [, v]) => a + v, 0) / ok.reduce((a, [t]) => a + shape(t), 0);
  const h0 = Math.floor(Date.now() / 3.6e6) * 3600, fc = [...Array(24).keys()].map((k) => [h0 + k * 3600, level * shape(h0 + k * 3600)]);
  LC = { l: { past, fc, e: P.test.mape_24h_profile_x_level, name: "New coins per hour", short: "New coins" } };
  // trades per minute on new tokens = the launch forecast x trades per launch (top 2% of tokens capped), over the last 24 h
  const tp = f.trades_per_min_by_hour;
  if (tp && tp.values && tp.per_launch_trimmed) {
    const tpast = tp.values.map((v, i) => [tp.first_hour_start + i * 3600, v]).slice(-24);
    if (tpast.filter(([, v]) => v != null).length >= 12)
      LC.t = { past: tpast, fc: fc.map(([t, v]) => [t, v * tp.per_launch_trimmed / 60]), e: 0.23, name: "Trades per minute on new coins (busiest 2% capped)", short: "Trades/min" };
  }
  return panel("Launch clock", "all times UTC", `<div class="panel-b"><div id="lc-k"></div>
    <div id="lc-chart" class="lc-chart"></div></div>`, "", `<span id="lc-foot"></span>`);
}
let LC = null, LC_P = null;
const hhU = (t) => new Date(t * 1000).toISOString().slice(11, 16);
function paintClock() {
  const c = LC && LC.l; if (!c || !document.getElementById("lc-k")) return;
  const hi = c.fc.reduce((a, b) => b[1] > a[1] ? b : a), lo = c.fc.reduce((a, b) => b[1] < a[1] ? b : a);
  const st = (label, val, sub) => `<div class="lc-s"><span>${label}</span><b>${val}</b><em>${sub}</em></div>`;
  document.getElementById("lc-k").innerHTML = `<div class="lc-head"><div class="lc-stats">${st("This hour", `~${int(c.fc[0][1])}<i>/h</i>`, LC.t ? `~${int(LC.t.fc[0][1])} trades/min` : `±${Math.round(100 * c.e)}%`)}${st("Busiest ahead", hhU(hi[0]), `~${int(hi[1])}/h`)}${st("Quietest ahead", hhU(lo[0]), `~${int(lo[1])}/h`)}</div>
    <div class="lc-legend"><span><i class="ln"></i>Last 24 h</span><span><i class="ln fc"></i>Forecast</span><span><i class="band"></i>Typical error</span></div></div>`;
  const P = LC_P, foot = [`New coins: the typical daily pattern from ${int(P.launches)} pump.fun launches counted on Solana (${P.days} random days, May 2025 to Nov 2026), scaled to the last 24 hours; off by ${Math.round(100 * c.e)}% on average a day ahead (22–28 Nov test).`];
  if (LC.t) foot.push(`Trades/min: trades in new tokens' first 15 minutes from our 12% sample, busiest 2% of tokens capped so one token cannot double an hour; forecast = the launch forecast × trades per launch; off by 23% on average (5–9 Dec test).`);
  document.getElementById("lc-foot").textContent = foot.join(" ");
  const ch = document.getElementById("lc-chart"); ch.setAttribute("role", "img");
  ch.setAttribute("aria-label", `New coins per hour${LC.t ? " and trades per minute" : ""}: last 24 hours and a forecast for the next 24, busiest ahead ${hhU(hi[0])} UTC, quietest ${hhU(lo[0])} UTC`);
  drawClock();
}
// drawn after the panel is in the page, at its real width, so text keeps its size on a phone. One chart per measure,
// stacked on a shared time axis (two units never share a y-axis); one "now" line and one hover readout for both.
function drawClock() {
  const el = document.getElementById("lc-chart"); if (!el || !LC) return;
  if (!document.querySelector("#lc-k .lc-head")) { paintClock(); return; }
  const W = Math.round(el.clientWidth); if (!W || el.dataset.w === String(W) && el.firstChild) return; el.dataset.w = W;
  const S = [LC.l, LC.t].filter(Boolean), PH = 118, G = 16, L = 44, R = 12, T = 22, B = 24, H = T + S.length * PH + (S.length - 1) * G + B;
  const now = Date.now() / 1000, t0 = S[0].past[0][0], t1 = S[0].fc[S[0].fc.length - 1][0] + 3600;
  const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R), mid = (t) => x(t + 1800);
  const nice = (v) => [5, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000].find((s) => v / s <= 3) || 50000;
  let svg = "";
  S.forEach((c, k) => {
    const top0 = T + k * (PH + G) + 22, bot = T + k * (PH + G) + PH;
    const vmax = Math.max(...c.past.map(([, v]) => v || 0), ...c.fc.map(([, v]) => v * (1 + c.e))), step = nice(vmax), top = Math.ceil(vmax / step) * step;
    c.y = (v) => top0 + (1 - v / top) * (bot - top0);
    const seg = (pts) => pts.map(([t, v], i) => `${i ? "L" : "M"}${mid(t).toFixed(1)},${c.y(v).toFixed(1)}`).join("");
    let past = "", run = [];
    for (const p of c.past) { if (p[1] == null) { if (run.length) past += seg(run); run = []; } else run.push(p); }
    if (run.length) past += seg(run);
    const last = c.past.filter(([, v]) => v != null).pop(), band = c.fc.map(([t, v]) => `${mid(t).toFixed(1)},${c.y(v * (1 + c.e)).toFixed(1)}`).join(" ") + " " +
      c.fc.slice().reverse().map(([t, v]) => `${mid(t).toFixed(1)},${c.y(Math.max(0, v * (1 - c.e))).toFixed(1)}`).join(" ");
    svg += `<text x="${L}" y="${top0 - 10}" class="lc-title">${W < 520 ? c.short + (k ? " (busiest 2% capped)" : " per hour") : c.name}</text>`;
    for (let v = 0; v <= top; v += step) svg += `<line x1="${L}" x2="${W - R}" y1="${c.y(v)}" y2="${c.y(v)}" class="${v ? "lc-grid" : "lc-axis"}"/><text x="${L - 6}" y="${c.y(v) + 4}" text-anchor="end" class="lc-t">${v >= 1000 ? v / 1000 + "k" : v}</text>`;
    svg += `<polygon points="${band}" class="lc-band"/><path d="${past}" class="lc-past"/><path d="${seg((last ? [last] : []).concat(c.fc))}" class="lc-fc"/>`;
    if (last) svg += `<circle cx="${mid(last[0])}" cy="${c.y(last[1])}" r="3.5" class="lc-dot"/>`;
    svg += `<circle r="4" class="lc-hdot" data-k="${k}" style="display:none"/>`;
  });
  const xs = (W < 520 ? 6 : 3) * 3600;   // fewer time labels on a phone
  for (let t = Math.ceil(t0 / xs) * xs; t <= t1; t += xs) svg += `<text x="${x(t)}" y="${H - 6}" text-anchor="middle" class="lc-t">${hhU(t)}</text>`;
  const xn = x(now);
  svg += `<line x1="${xn}" x2="${xn}" y1="${T - 6}" y2="${H - B}" class="lc-now"/><text x="${xn}" y="${T - 10}" text-anchor="${xn > W - 90 ? "end" : xn < L + 50 ? "start" : "middle"}" class="lc-nowt">Now ${hhU(now)} UTC</text>
    <line class="lc-cross" y1="${T}" y2="${H - B}" style="display:none"/>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${svg}</svg><div class="lc-tip" hidden></div>`;
  const sv = el.querySelector("svg"), tip = el.querySelector(".lc-tip"), cross = sv.querySelector(".lc-cross"), dots = [...sv.querySelectorAll(".lc-hdot")];
  const pts = (c) => c.past.map(([t, v]) => [t, v, false]).concat(c.fc.map(([t, v]) => [t, v, true]));
  const rows = S.map(pts);
  const hide = () => { cross.style.display = "none"; dots.forEach((d) => { d.style.display = "none"; }); tip.hidden = true; };
  const show = (ev) => {
    const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - sv.getBoundingClientRect().left;
    const i = rows[0].reduce((a, p, j) => Math.abs(mid(p[0]) - px) < Math.abs(mid(rows[0][a][0]) - px) ? j : a, 0), t = rows[0][i][0], f = rows[0][i][2];
    cross.style.display = ""; cross.setAttribute("x1", mid(t)); cross.setAttribute("x2", mid(t));
    const lines = S.map((c, k) => { const v = rows[k][i] && rows[k][i][1], d = dots[k];
      if (v == null) { d.style.display = "none"; return `<span>${c.short}: <small>no data</small></span>`; }
      d.style.display = ""; d.setAttribute("cx", mid(t)); d.setAttribute("cy", c.y(v));
      return `<span>${c.short}: ${f ? "~" : ""}${int(v)}${f ? ` <small>(${int(v * (1 - c.e))}–${int(v * (1 + c.e))})</small>` : ""}</span>`; });
    tip.hidden = false; tip.innerHTML = `<strong>${hhU(t)}–${hhU(t + 3600)} UTC · ${f ? "forecast" : "measured"}</strong>${lines.join("")}`;
    tip.style.left = Math.min(Math.max(mid(t) - tip.offsetWidth / 2, 0), W - tip.offsetWidth) + "px"; };
  sv.addEventListener("mousemove", show); sv.addEventListener("touchstart", show, { passive: true }); sv.addEventListener("touchmove", show, { passive: true });
  sv.addEventListener("mouseleave", hide);
}
window.addEventListener("resize", () => { clearTimeout(drawClock.t); drawClock.t = setTimeout(drawClock, 120); });
function strip(card) {
  TRACK = ((card && card.facts && card.facts.creator_flags) || {}).track || {};
  const el = $("#strip"); if (!el || !card || !card.facts) return;
  const f = card.facts, o = f.outcomes_among_live, ph = f.launches_per_hour && f.launches_per_hour.counts, m = (card.models || {})[card.active_model] || {};
  const y5 = ((m.targets || {}).y5) || {};
  el.innerHTML = `<div><span>New coins, 24 h</span><strong>${int(f.launches_24h)}</strong></div>
    ${ph ? `<div class="pace"><span title="New coins per hour over the last 48 hours">Per hour, 48 h</span><div class="pace-row"><strong>${int(ph[ph.length - 1])}<small>last hour</small></strong>
      <small class="range" title="Quietest and busiest hour in the last 48 hours">low ${int(Math.min(...phOk(ph)))} · high ${int(Math.max(...ph))}</small>${spark(ph, f.launches_per_hour.first_hour_start)}</div></div>` : ""}
    <div><span title="Share of new launches with a trade in minutes 10 to 15">Trading at 15 min</span><strong>${pct(f.alive_at_minute_15.rate, 1)}<small>of launches</small></strong></div>
    <div><span title="Of launches still trading at 15 minutes: 5+ wallets and ${money(card.label_usd || 500)} of volume in the hour before the 2-hour mark">Active at 2 h</span><strong>${pct(o.y5.rate, 1)}</strong></div>
    <div><span title="Forecasts written to Solana before their outcome / forecasts graded so far">Forecasts · graded</span><strong>${int(m.counted)}<small>/ ${int(y5.scored)}</small></strong></div>
    <div class="grow"><span>Solana · UTC</span><strong class="mono" id="clock">${new Date().toISOString().slice(11, 16)} UTC</strong></div>`;
}
function shell(page, sample, updated, card) {
  $("#notice").innerHTML = sample ? `<p class="notice" role="note"><strong>Sample forecasts.</strong> These come from a test model, not the frozen one, and never count as results.</p>` : "";
  strip(card);
  status();
}
let Y6_BASELINE = false, Y6_NOTVAL = false;   // set when the active model publishes the recency baseline as its 6-hour forecast
const isSample = (card) => { const am = (card.models || {})[card.active_model]; Y6_BASELINE = !!(am && (am.served_as_baseline || []).includes("y6")); Y6_NOTVAL = !!(am && (am.not_validated || []).includes("y6"));
  return !am || am.sample; };
const isSampleUnused = (card) => { const m = (card.models || {})[card.active_model]; return !m || m.sample; };

// ---- charts -------------------------------------------------------------------------------------------------------
// Bar list: one row per item = name, a thin bar on a shared scale, and the figure printed at the end.
// r: {name (safe HTML), sub, v, text, small, lo, hi (confidence range), tick (reference mark), tip, dim}; max = scale end.
const w = (x) => Math.max(0, Math.min(100, 100 * x)).toFixed(2);
// Links that name one word (?w=) land on it: filters cleared so it is listed, the row scrolled to and lit for a moment.
function pointAt(word, showAll) {
  if (!word) return;
  const href = `search.html?q=${encodeURIComponent(word)}`, find = () => [...document.querySelectorAll("#main a[href]")].find((a) => a.getAttribute("href") === href);
  let a = find(); if (!a && showAll) { showAll(); a = find(); }
  if (!a) { const h = $(".page-h"); if (h) h.insertAdjacentHTML("afterend", `<p class="notice">“${esc(word)}” is not among the surging or biggest narratives right now. <a href="${href}">See every launch named with it${ICON.next}</a></p>`); return; }
  const cells = [a.closest(".name") || a];
  for (let n = cells[0].nextElementSibling; n && !n.classList.contains("name") && cells[0].classList.contains("name"); n = n.nextElementSibling) cells.push(n);
  cells.forEach((c) => { c.classList.add("target"); const d = c.querySelector("details"); if (d) d.open = true; });
  cells[0].scrollIntoView({ block: "center" }); a.focus({ preventScroll: true });
}
function barlist(rows, max, plain) {
  const x4 = rows.some((r) => r.extra != null);       // optional 4th column (e.g. launches since a word was first seen)
  return `<div class="rows${x4 ? " x4" : ""}">` + rows.map((r) => `<div class="name">${r.name}${r.sub ? `<small>${r.sub}</small>` : ""}</div>
    <div class="track${plain ? " plain" : ""}" role="img" aria-label="${esc(r.tip || "")}" title="${esc(r.tip || "")}">
      <div class="fill${r.dim ? " dim" : ""}" style="width:${w((r.v || 0) / max)}%"></div>
      ${r.lo != null ? `<div class="ci" style="left:${w(r.lo / max)}%;width:${w((r.hi - r.lo) / max)}%"></div>` : ""}
      ${r.tick != null ? `<div class="tick" style="left:calc(${w(r.tick / max)}% - 1px)"></div>` : ""}</div>
    <div class="fig">${r.text}${r.small ? `<small>${r.small}</small>` : ""}</div>${x4 ? `<div class="fig">${r.extra ?? ""}</div>` : ""}${r.after ? `<div class="rows-full">${r.after}</div>` : ""}`).join("") + `</div>`;
}
const niceMax = (v) => { const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1]; return steps.find((s) => s >= v) || 1; };
const rateRow = (name, r, sub) => ({ name, sub, v: r.rate || 0, lo: r.ci95 && r.ci95[0], hi: r.ci95 && r.ci95[1], text: pct(r.rate, 1), small: `${int(r.k)} of ${int(r.n)}`,
  tip: `${pct(r.rate, 1)} (${int(r.k)} of ${int(r.n)}), 95% confidence range ${range(r.ci95)}` });
const legend = (...keys) => `<div class="legend">${keys.map(([k, t]) => `<span><i class="${k}"></i>${t}</span>`).join("")}</div>`;
const CI = ["k-ci", "95% confidence range"];

// Launches per clock hour: one line, the latest hour dotted; each hour has a hover target with its exact count.
function spark(counts, start) {
  const W = 300, Hh = 44, n = counts.length, max = Math.max(...counts, 1);
  const when = (i) => { const d = new Date((start + i * 3600) * 1000); return d.toUTCString().slice(0, 3) + " " + d.toISOString().slice(11, 16) + " UTC"; };
  const x = (i) => 4 + (i * (W - 8)) / (n - 1), y = (v) => Hh - 5 - (v / max) * (Hh - 10);
  const pts = counts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Launches per hour over the last 48 hours, from ${int(Math.min(...counts))} to ${int(max)}">
    <polygon points="4,${Hh - 5} ${pts} ${W - 4},${Hh - 5}" fill="var(--yolk-fill)" opacity="0.1"/>
    <polyline points="${pts}" fill="none" stroke="var(--yolk-fill)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(n - 1)}" cy="${y(counts[n - 1])}" r="4" fill="var(--yolk-fill)" stroke="var(--panel)" stroke-width="2" vector-effect="non-scaling-stroke"/>
    ${start != null ? counts.map((v, i) => `<rect class="hr" x="${(x(i) - (W - 8) / (n - 1) / 2).toFixed(1)}" y="0" width="${((W - 8) / (n - 1)).toFixed(1)}" height="${Hh}"><title>${when(i)}: ${int(v)} new coins</title></rect>`).join("") : ""}</svg>`;
}

function reliability(bins) {
  if (!bins || !bins.length) return `<p class="muted">No graded forecasts yet. A forecast is graded two and a half hours after launch.</p>`;
  const W = 340, Hh = 320, m = 44, s = (v) => m + v * (W - m - 12), y = (v) => Hh - m - v * (Hh - m - 12);
  const grid = [0.25, 0.5, 0.75, 1].map((v) => `<line x1="${m}" x2="${s(1)}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${s(v)}" y="${Hh - m + 16}" text-anchor="middle">${v * 100}%</text><text x="${m - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join("");
  const pts = bins.map((b) => `<line x1="${s(b.mean_forecast)}" x2="${s(b.mean_forecast)}" y1="${y(b.ci95[0])}" y2="${y(b.ci95[1])}" stroke="var(--ink)" stroke-opacity="0.55" stroke-width="2"/>
    <circle cx="${s(b.mean_forecast)}" cy="${y(b.observed)}" r="5" fill="var(--yolk-fill)" stroke="var(--panel)" stroke-width="2"><title>We said ${pct(b.mean_forecast, 1)}; ${pct(b.observed, 1)} happened (${b.n} forecasts)</title></circle>`).join("");
  return `<div class="two"><div><svg class="reliab" viewBox="0 0 ${W} ${Hh}" width="100%" style="max-width:380px" role="img" aria-label="What we forecast against what happened, by forecast band">
    ${grid}<line x1="${m}" y1="${y(0)}" x2="${s(1)}" y2="${y(0)}" stroke="var(--line)"/><line x1="${s(0)}" y1="${y(0)}" x2="${s(1)}" y2="${y(1)}" stroke="var(--muted)" stroke-width="1"/>
    ${ticks}${pts}<text x="${s(0.5)}" y="${Hh - 6}" text-anchor="middle">what we forecast</text><text x="12" y="${y(0.5)}" text-anchor="middle" transform="rotate(-90 12 ${y(0.5)})">what happened</text></svg>
    <p class="muted small">Dots on the diagonal mean the forecast was right on average. Lines show the 95% confidence range.</p></div>
    <div class="scroll"><table><thead><tr><th>We said</th><th class="r">Forecasts</th><th class="r">Happened</th></tr></thead><tbody>${bins.map((b) =>
      `<tr><td>${pct(b.from, 0)} to ${pct(b.to, 0)}</td><td class="r num">${int(b.n)}</td><td class="r num"><strong>${pct(b.observed, 1)}</strong> <span class="muted small">${range(b.ci95, 0)}</span></td></tr>`).join("")}</tbody></table></div></div>`;
}

async function sha256hex(buf) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function verify(file, sha, sig, out) {
  const line = (t, ok) => out.insertAdjacentHTML("beforeend", `<div><strong>${ok == null ? "Not checked." : ok ? "Match." : "Mismatch."}</strong> ${t}</div>`);
  out.innerHTML = "";
  try {
    const buf = await (await fetch(DATA + file)).arrayBuffer();
    const mine = await sha256hex(buf);
    line(`Your browser hashed the batch file: <span class="mono">${mine.slice(0, 16)}…</span> ${mine === sha ? "matches the published hash" : "DOES NOT match " + esc(sha.slice(0, 16))}`, mine === sha);
    let memo = null;
    for (const url of RPC) {
      try {
        const r = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [sig, { encoding: "json", maxSupportedTransactionVersion: 0 }] }) })).json();
        const logs = r.result && r.result.meta.logMessages.find((l) => l.startsWith("Program log: Memo"));
        if (logs) { memo = { text: logs, time: r.result.blockTime, signer: r.result.transaction.message.accountKeys[0] }; break; }
      } catch (e) { /* try the next endpoint */ }
    }
    if (memo) {
      line(`Solana memo read from the chain contains that hash`, memo.text.includes(mine));
      line(`Signed by our wallet <span class="mono">${short(WALLET)}</span> at ${utc(memo.time)}`, memo.signer === WALLET);
    } else line(`Your browser could not reach a Solana RPC. Check the memo yourself: <a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noopener">open the transaction</a> and compare the hash above.`, null);
  } catch (e) { line("Could not fetch the batch file: " + esc(e.message), false); }
}
window.hcVerify = (btn) => verify(btn.dataset.file, btn.dataset.sha, btn.dataset.sig, btn.parentElement.querySelector(".verify-out"));
const verifyBtn = (f) => f.memo_sig ? `<button class="btn small" data-file="${esc(f.batch_file)}" data-sha="${esc(f.batch_sha256)}" data-sig="${esc(f.memo_sig)}" onclick="hcVerify(this)">Verify in your browser</button><div class="verify-out" aria-live="polite"></div>` : "";
const chart = (title, sub, body) => `<div class="chart"><p class="chart-title">${title}</p>${sub ? `<p class="chart-sub">${sub}</p>` : ""}${body}</div>`;

// A chart that throws becomes a quiet note; the rest of the page still renders.
const safe = (fn) => { try { return fn(); } catch (e) { console.warn("chart skipped:", e); return `<p class="muted small">This chart could not be drawn from the current data.</p>`; } };
// ---- Quadrant chart: two measures at once, split at the average, each corner named in words ---------------------
// pts: [{label, x, y, n, tip}]; o: {x: {name, lo, hi, avg, low, high}, y: {...}, corners: [tl, tr, bl, br], bad: "tl"|"tr"|"bl"|"br"}
// Axes run from 0 to a clean maximum; the crossing lines sit at the all-launch average. Dot area = sample size.
// Labels sit beside their dot and are nudged apart so no two overlap.
function quad(pts, o) {
  const narrow = innerWidth < 640, W = narrow ? 360 : 680, Hh = narrow ? 400 : 460, L = 34, R = narrow ? 10 : 26, T = 40, B = 46, pw = W - L - R, ph = Hh - T - B;
  const nice = (v) => [0.05, 0.1, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1].find((s) => s >= v) || 1;
  const xmax = o.x.max || nice(Math.max(...pts.map((p) => p.x), o.x.avg) * 1.12), ymax = o.y.max || nice(Math.max(...pts.map((p) => p.y), o.y.avg) * 1.12);
  const X = (v) => L + (v / xmax) * pw;
  // o.y.split: the average sits at mid-height, 0..average in the lower half and average..max in the upper half
  const Y = o.y.split ? (v) => T + ph - (v <= o.y.avg ? (v / o.y.avg) * ph / 2 : ph / 2 + ((v - o.y.avg) / Math.max(ymax - o.y.avg, 1e-9)) * ph / 2)
                      : (v) => T + ph - (v / ymax) * ph;
  const cx = X(o.x.avg), cy = Y(o.y.avg), nmax = Math.max(...pts.map((p) => p.n), 1);
  const rr = o.marker === "pill" ? () => 0 : (n) => 11 + 9 * Math.sqrt(n / nmax);
  const box = { tl: [L, T, cx - L, cy - T], tr: [cx, T, L + pw - cx, cy - T], bl: [L, cy, cx - L, T + ph - cy], br: [cx, cy, L + pw - cx, T + ph - cy] }[o.bad];
  // labels: to the right of the dot, or to the left near the right edge; then push overlapping labels apart vertically
  const lab = pts.map((p) => { const r = rr(p.n), w = p.label.length * 7.4;
    if (o.marker === "pill") return { p, r, x: Math.max(L + (w + 18) / 2, Math.min(L + pw - (w + 18) / 2, X(p.x))), y: Y(p.y) + 4, anchor: "middle", w: w + 18, pill: true };   // kept inside the plot
    const right = X(p.x) + r + 6 + w < W - 4;
    return { p, r, x: right ? X(p.x) + r + 6 : X(p.x) - r - 6, y: Y(p.y) + 4, anchor: right ? "start" : "end", w }; })
    .sort((a, b) => a.y - b.y);
  // corner names and the average label are fixed: point labels move around them, never the other way
  const fixed = [[L + 4, T + 12, "start", o.corners[0]], [L + pw - 4, T + 12, "end", o.corners[1]], [L + 4, T + ph - 6, "start", o.corners[2]],
    [L + pw - 4, T + ph - 6, "end", o.corners[3]], [L + pw, cy - 6, "end", "average " + pct(o.y.avg)]].map(([x, y, anchor, t]) => ({ x, y, anchor, w: t.length * 6.6, fixed: true }))
    .concat(o.marker === "pill" ? [] : lab.map((l) => ({ x: X(l.p.x) - l.r, y: Y(l.p.y) + 4, anchor: "start", w: 2 * l.r, h: l.r, fixed: true })));
  const span = (l) => l.anchor === "start" ? [l.x, l.x + l.w] : l.anchor === "middle" ? [l.x - l.w / 2, l.x + l.w / 2] : [l.x - l.w, l.x];
  const all = lab.concat(fixed);
  for (let pass = 0; pass < 60; pass++) for (const a of all) for (const b of all) {
    if (a === b || (a.fixed && b.fixed)) continue;
    const ax = span(a), bx = span(b);
    const gap = a.pill || b.pill ? 24 : Math.max(16, (a.h || b.h || 0) + 10);   // a marker needs its radius of clearance
    if (ax[0] < bx[1] && bx[0] < ax[1] && Math.abs(a.y - b.y) < gap) {
      const d = gap - Math.abs(a.y - b.y) + 0.5, up = a.y <= b.y;
      if (a.fixed) b.y += up ? d : -d; else if (b.fixed) a.y += up ? -d : d; else { a.y += up ? -d / 2 : d / 2; b.y += up ? d / 2 : -d / 2; }
    }
    if (!a.fixed) a.y = Math.max(T + 26, Math.min(T + ph - 18, a.y));
  }
  const corner = (t, x, y, a) => `<text class="q-corner" x="${x}" y="${y}" text-anchor="${a}">${esc(t)}</text>`;
  return `<figure class="quad"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(o.aria)}">
    <defs><pattern id="hatch-${o.id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" class="q-hatch"/></pattern></defs>
    <rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="url(#hatch-${o.id})" class="q-bad"/>
    <line x1="${L}" x2="${L + pw}" y1="${cy}" y2="${cy}" class="q-axis"/><line x1="${cx}" x2="${cx}" y1="${T}" y2="${T + ph}" class="q-axis"/>
    <text class="q-avg" x="${L + pw}" y="${cy - 6}" text-anchor="end">average ${pct(o.y.avg)}</text>
    <text class="q-avg" x="${cx}" y="${T + ph + 16}" text-anchor="middle">${esc(o.x.avgLabel || "average " + pct(o.x.avg))}</text>
    ${corner(o.corners[0], L + 4, T + 12, "start")}${corner(o.corners[1], L + pw - 4, T + 12, "end")}${corner(o.corners[2], L + 4, T + ph - 6, "start")}${corner(o.corners[3], L + pw - 4, T + ph - 6, "end")}
    <text class="q-end" x="${L + pw / 2}" y="${Hh - 10}" text-anchor="middle">${esc(o.x.name)}</text>
    <text class="q-end" x="${L + 2}" y="${T - 14}">${esc(o.y.name)}</text>
    <text class="q-tick" x="${L}" y="${T + ph + 16}" text-anchor="middle">${esc(o.x.lo || "0")}</text><text class="q-tick" x="${L + pw}" y="${T + ph + 16}" text-anchor="end">${esc(o.x.hi || pct(xmax, 0))}</text>
    <text class="q-tick" x="${L - 6}" y="${T + ph}" text-anchor="end">0</text><text class="q-tick" x="${L - 6}" y="${T + 8}" text-anchor="end">${pct(ymax, 0)}</text>
    ${o.marker === "pill" ? lab.map((l, i) => { const px = X(l.p.x), py = Y(l.p.y), moved = Math.abs(l.y - 4 - py) > 6;
        return `<g class="q-pt" tabindex="0"><title>${esc(l.p.tip)}</title>${moved ? `<line x1="${px}" y1="${py}" x2="${px}" y2="${l.y - 4}" class="q-lead"/><circle cx="${px}" cy="${py}" r="2.5" class="q-anchor"/>` : ""}
          <rect x="${l.x - l.w / 2}" y="${l.y - 16}" width="${l.w}" height="22" rx="11" class="q-pill"/><text class="q-pill-t" x="${l.x}" y="${l.y}" text-anchor="middle">${esc(l.p.label)}</text></g>`; }).join("")
      : pts.map((p, i) => { const r = rr(p.n), x = X(p.x), y = Y(p.y), id = `c-${o.id}-${i}`;
        return `<g class="q-pt" tabindex="0"><title>${esc(p.tip)}</title><circle cx="${x}" cy="${y}" r="${r + 8}" class="q-hit"/>
          ${p.logo ? `<clipPath id="${id}"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath><circle cx="${x}" cy="${y}" r="${r}" class="q-badge"/>
            <image href="${esc(p.logo)}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/>`
          : `<circle cx="${x}" cy="${y}" r="${r}" class="q-badge"/><text class="q-init" x="${x}" y="${y + 4}" text-anchor="middle">${esc(initials(p.label))}</text>`}
          <circle cx="${x}" cy="${y}" r="${r}" class="q-ring"/></g>`; }).join("")}
    ${o.marker === "pill" ? "" : lab.map((l) => `<text class="q-label" x="${l.x}" y="${l.y}" text-anchor="${l.anchor}">${esc(l.p.label)}</text>`).join("")}
  </svg><figcaption class="legend"><span>${o.marker === "pill" ? "" : "mark size: " + esc(o.size)}</span><span><i class="k-hatch"></i>${esc(o.badName)}</span></figcaption></figure>`;
}

// ---- Pulse: the live stream -------------------------------------------------------------------------------------
const WINDOWS = [[1, "1 h"], [2, "2 h"], [6, "6 h"], [24, "24 h"]];
const KINDS = { forecast: "Forecasts", outcome: "Outcomes", theme: "Narratives", copycat: "Copycats", launchpad: "Launchpads" };
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const MARK = { forecast: svg(`<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>`), outcome: svg(`<path d="M5 12l5 5 9-10"/>`), theme: svg(`<path d="M4 7h16M4 12h10M4 17h13"/>`),
  copycat: svg(`<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>`), launchpad: svg(`<path d="M5 19c2-6 6-10 14-14"/><path d="M14 5h5v5"/>`) };
const MISS = svg(`<path d="M6 6l12 12M18 6L6 18"/>`);
const tok = (e) => `<a href="t.html?mint=${encodeURIComponent(e.mint)}">${esc(e.name || short(e.mint))}</a>${e.symbol ? ` <span class="muted">${esc(e.symbol)}</span>` : ""}`;
const themeTags = (e) => (e.themes || []).map((w) => themeChip(w, "Narrative: ")).join("");
// One event as a row: what happened in plain words on the left, the one figure that matters on the right, and the
// token's links. Launch-wallet warnings ride on token events when the launch carries them.
const FLAGS = {};   // mint -> flag row, from live.json (the feed itself carries no flags)
// Links for events that are not one token: the word or name in Search, the launchpad's calls on Launches.
const evLinks = (e) => { const go = (href, label, tip) => `<a class="act" href="${href}" title="${tip}">${ICON.next}<span class="lbl">${label}</span></a>`;
  const q = e.kind === "theme" ? e.theme : e.kind === "copycat" ? e.name : null;
  if (q) return `<div class="acts">${go(`search.html?q=${encodeURIComponent(q)}`, "See launches", `Every sampled launch named with ${esc(q)} in the last 24 hours`)}${e.kind === "theme" ? go(`themes.html?w=${encodeURIComponent(q)}`, "Narratives", `${esc(q)} among the surging and biggest narratives`) : ""}</div>`;
  if (e.kind === "launchpad" && e.dex) return `<div class="acts">${go(`live.html?pad=${encodeURIComponent(e.dex)}`, "See forecasts", `Our recent forecasts on ${esc(PAD[e.dex] || e.dex)}`)}${lpHome(e.dex)}</div>`;
  return ""; };
const LP_HOME = { "pump-fun": "https://pump.fun", "bags-fm": "https://bags.fm", "raydium-launchlab": "https://raydium.io/launchpad/", "letsbonk-fun": "https://bonk.fun", "meteora-dbc": "https://www.meteora.ag" };
const lpHome = (d) => LP_HOME[d] ? `<a class="act" href="${LP_HOME[d]}" target="_blank" rel="noopener" title="${esc(PAD[d] || d)} website">${LOGO[d] ? `<img src="${LOGO[d]}" alt="">` : ICON.out}<span class="lbl">${esc(PAD[d] || d)}</span></a>` : "";
function message(e) {
  const g = FLAGS[e.mint], f = { mint: e.mint, name: e.name, symbol: e.symbol, dex: e.dex, memo_sig: e.sig, flags: g };
  const warn = g ? raised(g).filter(telling) : [];
  let head = "", body = "", fig = "", left = "";
  if (e.kind === "forecast" || e.kind === "outcome") left = avatar(f);
  if (e.kind === "forecast") {
    head = `New forecast: ${tok(e)}`;
    body = `Our chance it is active 2 hours after launch. Typical for ${pad(e.dex)}: ${pct(e.typical)}.`;
    fig = `<strong class="fig${e.typical && e.p / e.typical >= 3 ? " hi" : ""}">${pct(e.p)}</strong><small>${e.typical ? (e.p / e.typical).toFixed(1) + "× typical" : ""}</small>`;
  } else if (e.kind === "outcome") {
    head = e.hit ? `${tok(e)} is active at 2 hours` : `${tok(e)} stopped trading before 2 hours`;
    body = `In the hour before the mark: ${int(e.wallets)} wallet${e.wallets === 1 ? "" : "s"}, $${int(e.usd)} of volume.`;
    fig = `${graded(e.hit ? 1 : 0, e.mint, "2 h", e.label_usd)}<small>we said ${pct(e.p)}</small>`;
  } else if (e.kind === "theme") {
    left = `<span class="mark" aria-hidden="true">${MARK.theme}</span>`;
    head = `Narrative surging: <a class="stretch" href="search.html?q=${encodeURIComponent(e.theme)}" title="See every sampled launch with “${esc(e.theme)}” in its name"><strong>${esc(e.theme)}</strong></a>`;
    body = `${e.usual < 1 ? "A word almost never used before." : "Usually " + int(e.usual) + " launches a day."} For example ${e.examples.map(esc).join(", ")}.`;
    fig = `<strong class="fig">${int(e.launches_24h)}</strong><small>launches, 24 h</small>`;
    const tw = [oneTag(THEMES[e.theme]), themeWarnLine(THEMES[e.theme])].filter(Boolean).join(" "); if (tw) body += `<div class="msg-warn">${tw}</div>`;
  } else if (e.kind === "copycat") {
    left = `<span class="mark" aria-hidden="true">${MARK.copycat}</span>`;
    head = `Copycat name: <a class="stretch" href="search.html?q=${encodeURIComponent(e.name)}" title="See the launches with this name"><strong>${esc(e.name)}</strong></a>`;
    body = "The same name launched again and again in one hour.";
    fig = `<strong class="fig">×${int(e.launches)}</strong><small>in the last hour</small>`;
  } else if (e.kind === "launchpad") {
    left = `<span class="mark" aria-hidden="true">${padIcon(e.dex)}</span>`;
    head = e.dex ? `<a class="stretch" href="live.html?pad=${encodeURIComponent(e.dex)}" title="Our recent forecasts on ${esc(PAD[e.dex] || e.dex)}">${pad(e.dex)}</a> share of launches moved` : `${pad(e.dex)} share of launches moved`;
    body = `${int(e.launches_1h)} launches in the last hour. Its share over the day before was ${pct(e.share_day, 0)}.`;
    fig = `<strong class="fig">${pct(e.share_1h, 0)}</strong><small>of launches, last hour</small>`;
  }
  const token = e.kind === "forecast" || e.kind === "outcome";
  return `<li class="msg k-${e.kind}${e.kind === "outcome" && !e.hit ? " miss" : ""}${warn.length ? " warned" : ""}" data-id="${esc(e.id)}">${left || `<span class="mark" aria-hidden="true">${MARK[e.kind]}</span>`}
    <div class="msg-main"><div class="msg-head">${head}</div>${body ? `<div class="msg-body">${body}</div>` : ""}
      ${warn.length ? `<div class="msg-warn">${warn.map((k) => `<a class="tag warn fac" href="${coinHref(e.mint, "#wallet-check")}">${esc(FLAG[k](g))}</a>`).join("")}</div>` : ""}
      <div class="msg-meta"><time datetime="${new Date(e.ts * 1000).toISOString()}" title="${utc(e.ts)}">${ago(e.ts)}</time>${e.dex && token ? `<span>${padIcon(e.dex)} ${pad(e.dex)}</span>` : ""}${token ? facTag(f) + botTags(f) : ""}${themeTags(e)}</div></div>
    <div class="msg-side"><div class="msg-fig">${fig}</div>${token ? acts(f) : evLinks(e)}</div></li>`;
}
const BUCKETS = [[15 * 60, "Last 15 minutes"], [3600, "15 to 60 minutes ago"], [6 * 3600, "1 to 6 hours ago"], [Infinity, "Earlier"]];
const FILTERS = [["", "Everything"], ["forecast", "New forecasts"], ["hit", "Active"], ["miss", "Gone"], ["warned", "With warnings"],
  ["theme", "Narratives"], ["copycat", "Copycats"], ["launchpad", "Launchpads"]];
const match = (e, k) => !k || (k === "hit" ? e.kind === "outcome" && e.hit : k === "miss" ? e.kind === "outcome" && !e.hit
  : k === "warned" ? (e.kind === "forecast" || e.kind === "outcome") && FLAGS[e.mint] && raised(FLAGS[e.mint]).some(telling) : e.kind === k);
let SEEN = null;   // ids already on screen, so fresh ones can be marked as they arrive
function pulse(feed, el, opts) {
  const now = Date.now() / 1000, q = new URLSearchParams(location.search);
  const st = { w: +(q.get("w") || opts.w || 2), kind: q.get("kind") || "", pad: q.get("pad") || "" };
  const pads = [...new Set(feed.events.map((e) => e.dex).filter(Boolean))].sort();
  const render = () => {
    const inWin = feed.events.filter((e) => e.ts >= now - st.w * 3600 && (!st.pad || e.dex === st.pad));
    const list = inWin.filter((e) => match(e, st.kind)).slice(0, opts.limit || 400);
    // fresh = arrived since the last draw; on the first draw, anything from the last 5 minutes
    const fresh = new Set(list.filter((e) => SEEN ? !SEEN.has(e.id) : now - e.ts < 300).map((e) => e.id));
    SEEN = new Set(feed.events.map((e) => e.id));
    const groups = opts.compact ? [["", list]] : BUCKETS.map(([s, t], i) => [t, list.filter((e) => now - e.ts < s && (i === 0 || now - e.ts >= BUCKETS[i - 1][0]))]).filter(([, l]) => l.length);
    el.innerHTML = `<div class="pulse-head"><div class="pulse-title">Pulse<span class="muted small"> ${int(inWin.length)} events in the last ${st.w} h</span></div>
      <div class="tools">${opts.compact ? "" : `<label class="pad-pick">Launchpad<select name="pad"><option value="">All</option>${pads.map((d) => `<option value="${esc(d)}"${d === st.pad ? " selected" : ""}>${esc(PAD[d] || d)}</option>`).join("")}</select></label>`}
      <div class="seg" role="group" aria-label="Time window">${WINDOWS.map(([h, t]) => `<button type="button" data-w="${h}" aria-pressed="${h === st.w}">${t}</button>`).join("")}</div></div></div>
      ${opts.compact ? "" : `<div class="pulse-sum" role="group" aria-label="Show">${FILTERS.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${st.kind === k}"><strong>${int(inWin.filter((e) => match(e, k)).length)}</strong><span>${t}</span></button>`).join("")}</div>`}
      ${list.length ? groups.map(([t, l]) => `${t ? `<h2 class="bucket">${t}</h2>` : ""}<ol class="stream" aria-live="polite">${l.map(message).join("")}</ol>`).join("")
        : `<p class="empty">Nothing in the last ${st.w} h${st.kind || st.pad ? " for this filter" : ""}. Events appear as launches are forecast and graded.</p>`}
      ${opts.compact ? `<a class="more" href="pulse.html">Open the full stream${ICON.next}</a>` : ""}`;
    el.querySelectorAll(".stream .msg").forEach((m) => fresh.has(m.dataset.id) && m.classList.add("fresh"));
    el.querySelectorAll("[data-w]").forEach((b) => b.onclick = () => { st.w = +b.dataset.w; sync(); });
    el.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => { st.kind = b.dataset.k; sync(); });
    const sel = el.querySelector("select[name=pad]"); if (sel) sel.onchange = () => { st.pad = sel.value; sync(); };
  };
  const sync = () => { if (!opts.compact) { const u = new URLSearchParams(Object.entries({ w: st.w, kind: st.kind, pad: st.pad }).filter(([, v]) => v)); history.replaceState(null, "", location.pathname + "?" + u); } render(); };
  render();
}

const DEF = `"Active" means at least 5 different wallets and $1,000 of volume in the hour before the mark (model v2, from 7 Dec 2026, <a href="https://solscan.io/tx/J7aQhj61CqbCdmT1L7ix3MXR8MC1qSsQkhi1XY8wkXphSVdyTx9jxK4XdeRW8mQCoZZrMgBLcTfG1fFgeGgtbfV" target="_blank" rel="noopener">rule on Solana</a>; forecasts by v0 and v1 were graded at $500 and keep that grade). It does not mean the price went up. Not financial advice.`;
const SORTS = { odds: [(a, b) => b.p_y5 - a.p_y5, "Highest chance"], new: [(a, b) => b.t0 - a.t0, "Newest"] };
const SIDE_TABS = [["pulse", "Pulse"], ["nar", "Narratives"], ["pads", "Launchpads"]];
// Radar's right panel can be folded to a slim strip (wide screens only); the choice is kept for the next visit
const rpMin = () => document.documentElement.classList.contains("rp-min");
try { if (localStorage.getItem("hc_rp") === "1") document.documentElement.classList.add("rp-min"); } catch (e) { /* private mode */ }
const rpBtn = () => `<button type="button" class="rp-btn" aria-expanded="${!rpMin()}" aria-label="${rpMin() ? "Show" : "Hide"} the side panel" title="${rpMin() ? "Show" : "Hide"} panel"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/><path class="rp-chev" d="M8 9.5l2.5 2.5L8 14.5"/></svg><span class="rp-lbl">Pulse · Narratives · Launchpads</span></button>`;
document.addEventListener("click", (e) => { const b = e.target.closest(".rp-btn"); if (!b) return;
  const min = document.documentElement.classList.toggle("rp-min"); try { localStorage.setItem("hc_rp", min ? "1" : "0"); } catch (e2) { /* private mode */ }
  b.setAttribute("aria-expanded", !min); b.setAttribute("aria-label", `${min ? "Show" : "Hide"} the side panel`); b.title = `${min ? "Show" : "Hide"} panel`; });
const segBtns = (opts, cur, key) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button type="button" data-${key}="${v}" aria-pressed="${v === cur}">${t}</button>`).join("")}</div>`;

let FAC_ALL = false;   // factories page: the full list once asked for
const pages = {
  async index() {
    const [card, themes, live, feed, , hours] = await Promise.all([get("scorecard.json"), get("themes.json").catch(() => null), get("live.json").catch(() => ({ forecasts: [] })), get("feed.json").catch(() => null), loadMarket(),
      fetch("hours_v1.json").then((r) => r.ok ? r.json() : null).catch(() => null)]);
    shell("index", isSample(card), card.updated, card);
    const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, s5 = card.silent_tokens.y5, s6 = card.silent_tokens.y6;
    const now = Date.now() / 1000, all = live.forecasts;
    const open = all.filter((x) => x.outcome.y5 == null && x.t0 + 7200 > now);   // still before its 2-hour mark
    const resolved = all.filter((x) => x.outcome.y5 != null).sort((x, y) => y.t0 - x.t0);
    const grading = all.filter((x) => x.counted && x.outcome.y5 == null && x.t0 + 7200 <= now).sort((x, y) => y.t0 - x.t0);   // past 2 h, grade not in yet
    // the record in plain words, from the published calls themselves (counts shown, nothing estimated)
    const band = (lo, hi) => { const g = resolved.filter((x) => x.counted && x.p_y5 >= lo && x.p_y5 < hi); return { n: g.length, k: g.filter((x) => x.outcome.y5 === 1).length }; };
    const hiB = band(0.2, 1.01), loB = band(0, 0.05);
    const record = hiB.n >= 5 && loB.n >= 5 ? `Forecasts at 20% or more: <strong>${hiB.k} of ${hiB.n}</strong> active at 2 h. Under 5%: <strong>${loB.k} of ${loB.n}</strong>. Base rate ${pct(o.y5.rate, 1)}.` : "Forecasts recorded late are shown but never graded.";
    // right column: narratives and launchpads
    setThemes(themes);                    // before the list: its warning lines need the all-launch baseline
    const surging = themes ? themes.surging.slice(0, 6) : [];
    const nar = surging.length ? `<ul class="nar">${surging.map((t) => `<li><div class="w"><a class="stretch" href="search.html?q=${encodeURIComponent(t.theme)}" title="See every sampled launch with “${esc(t.theme)}” in its name, last 24 h"><span>${esc(t.theme)}</span></a><span class="tag state-${esc(t.state)}">${esc(t.state)}</span>${oneTag(t)}</div>
        <div class="x">${t.launches_prior_72h ? Math.round(t.lift_vs_own_history) + "×" : "new"}<div class="n">${int(t.launches_24h)} launches</div></div>
        <div class="ex">${esc(t.examples.slice(0, 3).join(" · "))}</div>${themeWarnLine(t) ? `<div class="ex">${themeWarnLine(t)}</div>` : ""}</li>`).join("")}</ul>` : `<p class="empty">No word is running at twice its usual rate right now.</p>`;
    const pads = f.by_launchpad.slice(0, 6);
    const padTable = `<div class="scroll"><table class="tt"><thead><tr><th>Launchpad</th><th class="r">24 h</th><th class="r">At 15 min</th><th class="r">Then 2 h</th></tr></thead><tbody>${pads.map((p) =>
      `<tr><td><a class="tok" href="live.html?pad=${encodeURIComponent(p.launchpad)}" title="Our recent forecasts on ${pad(p.launchpad)}">${padIcon(p.launchpad)}${pad(p.launchpad)}</a></td><td class="r">${int(p.launches_24h)}</td><td class="r">${pct(p.alive_at_minute_15.rate, 1)}</td>
       <td class="r" title="${p.alive_2h_among_live.k} of ${p.alive_2h_among_live.n} graded">${p.alive_2h_among_live.n >= 20 ? pct(p.alive_2h_among_live.rate, 1) : `<span class="muted">${p.alive_2h_among_live.n ? "few" : "–"}</span>`}</td></tr>`).join("")}</tbody></table></div>`;

    const q = new URLSearchParams(location.search);
    let sort = SORTS[q.get("sort")] ? q.get("sort") : "odds";
    $("#main").innerHTML = `
      <h1 class="vh">Which new Solana coins will still be trading in 2 hours?</h1>
      <div class="grid home">
        <div class="stack">
          <div id="watch" hidden></div>
          ${panel("Hot now", `${open.length} open forecasts, highest chance first. Each is recorded on Solana before its result is known.`, `<div class="hotf" id="hotf"></div><div id="hot"></div>`, `<div class="tools"><div id="sort"></div><a class="btn small sep" href="live.html">All launches${ICON.next}</a></div>`, `<span class="muted small">Active = 5+ wallets and $1,000 of volume in the hour before the 2-hour mark. <span class="t15-key">Fixed at minute 15</span>. Not financial advice.</span><a href="live.html">All ${all.length} recent forecasts${ICON.next}</a>`, "p-hot")}
          ${panel("Outcomes", `<span id="out-sub">${OUT_SUB[OUT_SEC]}</span>`,
            `<div data-sec="resolved"${OUT_SEC === "resolved" ? "" : " hidden"}>${tokenTable(resolved.slice(0, 8), { mult: false, six: false, empty: "No forecast has reached its 2-hour mark yet." })}</div>
            <div data-sec="six"${OUT_SEC === "six" ? "" : " hidden"}>${(live.survivors || []).length ? `<div id="surv"${SURV_ALL ? ' class="tall"' : ""}>${survivorTable((SURV_ALL ? live.survivors : live.survivors.slice(0, 10)).slice().sort((a, b) => ((MKT[b.mint] || {}).vol_h1 || 0) - ((MKT[a.mint] || {}).vol_h1 || 0)))}</div>${!SURV_ALL && live.survivors.length > 10 ? `<button class="more btn-more" type="button" id="surv-all">Show all ${live.survivors.length}${ICON.next}</button>` : ""}` : `<p class="empty">No forecast has reached 6 hours active yet. Survivors appear here as they are measured.</p>`}</div>
            <div data-sec="grading"${OUT_SEC === "grading" ? "" : " hidden"}>${tokenTable(grading.slice(0, 12), { mult: false, six: false, empty: "No forecast is waiting for its grade right now." })}</div>`,
            `<div class="tools"><div id="out-seg">${segBtns([["resolved", "Just resolved"], ["six", `Active at 6 h <span class="muted">${(live.survivors || []).length}</span>`], ["grading", `Grading now <span class="muted">${grading.length}</span>`]], OUT_SEC, "out")}</div></div>`,
            `<span data-secf="resolved"${OUT_SEC === "resolved" ? "" : " hidden"}>${record}</span><span data-secf="six"${OUT_SEC === "six" ? "" : " hidden"} id="surv-now">Live numbers loading from GeckoTerminal…</span><span data-secf="grading"${OUT_SEC === "grading" ? "" : " hidden"}>Graded about 30 minutes after the 2-hour mark, once late trades have settled.</span><span class="t15-key">Fixed at minute 15</span><a href="scorecard.html">See the full record${ICON.next}</a>`, "p-out")}
          ${(LC_P = hours, launchClock(card, hours))}
        </div>
        <section class="panel tabbox">
          <div class="tabtop"><div class="tabbar" role="tablist" aria-label="Pulse, narratives and launchpads">${SIDE_TABS.map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" aria-controls="tp-${k}" data-tab="${k}">${l}</button>`).join("")}</div>${rpBtn()}</div>
          <div role="tabpanel" id="tp-pulse" aria-labelledby="tab-pulse"><section class="panel pulse" id="pulse-mini"></section></div>
          <div role="tabpanel" id="tp-nar" aria-labelledby="tab-nar">${panel("", "words appearing more often in new coin names", nar, "", `<span>×: last 24 h against its usual day</span><a href="themes.html">All narratives${ICON.next}</a>`)}</div>
          <div role="tabpanel" id="tp-pads" aria-labelledby="tab-pads">${panel("", "share still active, by launchpad", padTable, "", `<span>Then 2 h: of those trading at 15 min</span>`)}</div>
        </section>
      </div>
`;
    const HOTF = { all: ["All", () => true], clean: ["No warnings", (f) => f.flags && !f.flags.b1_bot_heavy && !f.flags.f6_factory && !raised(f.flags).some(telling)],
      nar: [NAR_IC + "Narrative", (f) => narTags(f) !== ""], bot: ["Bot volume", (f) => f.flags && f.flags.b1_bot_heavy], fac: ["Factory", (f) => f.flags && f.flags.f6_factory] };
    const drawHot = () => {
      const pick = open.filter(HOTF[HOT_F][1]);
      $("#hotf").innerHTML = Object.entries(HOTF).map(([k, [l, t]]) => { const n = open.filter(t).length; return `<button type="button" data-hotf="${k}" aria-pressed="${k === HOT_F}"${n || k === HOT_F ? "" : " disabled"}>${l} <small>${n}</small></button>`; }).join("");
      $("#hotf").querySelectorAll("[data-hotf]").forEach((b) => b.onclick = () => { HOT_F = b.dataset.hotf; drawHot(); layoutTables(); paintNet(); paintTop(); });
      if (!pick.length && open.length) $("#hot").innerHTML = `<p class="empty">No open forecast matches this filter right now.</p>`; else
      $("#hot").innerHTML = tokenTable(pick.sort(SORTS[sort][0]).slice(0, 12), { rank: true, six: false, mult: false, empty: "No open forecasts right now. New launches get a forecast 15 minutes after they start trading." });
      $("#sort").innerHTML = segBtns(Object.entries(SORTS).map(([k, v]) => [k, v[1]]), sort, "sort");
      $("#sort").querySelectorAll("[data-sort]").forEach((b) => b.onclick = () => { sort = b.dataset.sort; history.replaceState(null, "", location.pathname + (sort === "odds" ? "" : "?sort=" + sort)); drawHot(); });
    };
    drawHot(); all.concat(live.survivors || []).forEach((f) => { COINS[f.mint] = f; });
    { const w = watchGet(); if (w.length) watchSet(w.map((x) => COINS[x.mint] ? watchRow(COINS[x.mint]) : x)); }   // keep the stored results current
    drawWatch();
    // one box, three tabs (Pulse first); the reader's last tab is kept for the next visit
    const setTab = (k) => { SIDE_TABS.forEach(([t]) => { $("#tab-" + t).setAttribute("aria-selected", t === k); $("#tp-" + t).hidden = t !== k; });
      try { localStorage.setItem("hc_tab", k); } catch (e) { /* private mode */ } prepResize(); };
    let tab = "pulse"; try { tab = localStorage.getItem("hc_tab") || "pulse"; } catch (e) { /* private mode */ }
    if (!feed && tab === "pulse") tab = "nar";
    setTab(SIDE_TABS.some(([k]) => k === tab) ? tab : "pulse");
    document.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => setTab(b.dataset.tab));
    all.concat(live.survivors || []).forEach((f) => { if (f.flags) FLAGS[f.mint] = f.flags; });
    setThemes(themes);
    if (feed) pulse(feed, $("#pulse-mini"), { w: 2, compact: true, limit: 10 });
    const sb = $("#surv-all");          // every survivor, in a scrolling table, sortable like the rest; 7-day results appear as they mature
    if (sb) sb.onclick = () => { SURV_ALL = true; $("#surv").innerHTML = survivorTable(live.survivors); $("#surv").classList.add("tall"); sb.remove(); };
    document.querySelectorAll("[data-out]").forEach((b) => b.onclick = () => { OUT_SEC = b.dataset.out;
      document.querySelectorAll("[data-out]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      document.querySelectorAll("[data-sec]").forEach((x) => x.hidden = x.dataset.sec !== OUT_SEC);
      document.querySelectorAll("[data-secf]").forEach((x) => x.hidden = x.dataset.secf !== OUT_SEC);
      $("#out-sub").textContent = OUT_SUB[OUT_SEC]; prepResize(); });
    if (!feed) { $("#tab-pulse").remove(); $("#tp-pulse").remove(); }
  },
  async pulse() {
    const [card, feed, live] = await Promise.all([get("scorecard.json"), get("feed.json"), get("live.json").catch(() => ({ forecasts: [] })), loadMarket(), get("themes.json").then(setThemes).catch(() => null)]);
    shell("pulse", isSample(card), feed.updated, card);
    live.forecasts.concat(live.survivors || []).forEach((f) => { if (f.flags) FLAGS[f.mint] = f.flags; });
    $("#main").innerHTML = `<div class="page-h"><div><h1>Pulse</h1><p class="lede">New forecasts, results, surging narratives and copycat names, newest first. Select a number to filter.</p></div></div>
      <section class="panel pulse" id="pulse"></section>`;
    pulse(feed, $("#pulse"), { w: 2 });
  },
  // Launch factories (prereg/launch_history_v1.md): launch wallets that open many coins and graduate almost all of them.
  async factories() {
    const [card, F] = await Promise.all([get("scorecard.json"), get("factories.json"), get("themes.json").then(setThemes).catch(() => null)]);
    shell("factories", isSample(card), F.updated, card);
    const T = F.totals, fac = F.factories, kn = (r) => r && r.n ? `${int(r.k)} of ${int(r.n)}` : "–";
    const want = decodeURIComponent((location.hash.match(/^#w-(.+)$/) || [])[1] || "");
    if (want && fac.findIndex((x) => x.wallet === want) >= 12) FAC_ALL = true;
    const GBL = T.graduated_by_launchpad || {}, padRate = (d) => GBL[d] && GBL[d].n ? pct(GBL[d].rate, 0) : "";
    const dbc = GBL["meteora-dbc"], pf = GBL["pump-fun"], nDbc = fac.filter((x) => x.launchpad === "meteora-dbc").length;
    const yn = (v, yes, no) => v == null ? `<span class="muted">–</span>` : v ? yes : no;
    const coinRows = (x) => (x.coins || []).map((c) => `<tr><td><div class="tok">${avatar({ mint: c.mint, name: c.name, symbol: c.symbol })}<div class="nm"><div><a href="${coinHref(c.mint)}">${esc(c.name || short(c.mint))}</a>${c.symbol ? `<span class="sym">${esc(c.symbol)}</span>` : ""}</div>
        <div class="sub">${c.dex ? pad(c.dex) + " · " : ""}<span title="${esc(utc(c.t0))}">${ago(c.t0)}</span> ${narTags(c)}</div></div></div></td>
      <td>${yn(c.graduated, `<span class="tag hit">Graduated</span>`, `<span class="muted">No</span>`)}</td>
      <td>${yn(c.fell90, `<span class="down">Yes</span>`, "No")}</td><td>${yn(c.alive_2h, `<span class="up">Active</span>`, "Gone")}</td>
      <td class="r">${acts({ mint: c.mint, dex: c.dex, symbol: c.symbol }, false)}</td></tr>`).join("");
    const ci = (r) => r && r.ci95 ? `95% range ${pct(r.ci95[0], 1)} to ${pct(r.ci95[1], 1)}` : "";
    const facAlive = fac.reduce((a, x) => [a[0] + x.alive_2h.k, a[1] + x.alive_2h.n], [0, 0]);
    const facFell = fac.reduce((a, x) => [a[0] + x.fell90.k, a[1] + x.fell90.n], [0, 0]);
    const rr = (k, n) => ({ k, n, rate: n ? k / n : null });
    const fa = rr(...facAlive), ff = rr(...facFell);
    const cmp = (name, all, fx, max) => barlist([
      { name: "All sampled launches", v: all.rate, text: pct(all.rate, 1), small: kn(all), tip: `${name}, all sampled launches: ${kn(all)}`, dim: true },
      { name: "Factory launches", v: fx.rate, text: pct(fx.rate, 1), small: kn(fx), tip: `${name}, factory launches: ${kn(fx)}` }], max);
    const tr = (F.track || {}), per = tr.graded && Object.values(tr.graded).some((x) => x.with.n) ? "graded" : "design";
    const TRK = { f6_factory: "Factory pattern", f7_sold_unbought: "Sellers who never bought (30%+ of early selling)", f8_handoff: "Launch wallet split its supply to 3+ wallets" };
    const trackRows = Object.entries(TRK).map(([k, l]) => { const t = (tr[per] || {})[k]; if (!t) return "";
      const clear = t.shown && t.with.ci95 && t.without.ci95 && (t.with.ci95[1] < t.without.ci95[0] || t.with.ci95[0] > t.without.ci95[1]);
      const verdict = !t.shown ? `<span class="muted">needs 30 graded launches (${int(t.with.n)} so far)</span>`
        : clear ? (t.with.rate < t.without.rate ? `<span class="down">clearly lower</span>` : `<span class="up">clearly higher</span>`) : `<span class="muted">no clear difference</span>`;
      return `<tr><td>${l}</td><td class="r" title="${esc(ci(t.with))}">${t.with.n ? pct(t.with.rate, 1) : "–"} <small class="muted">${kn(t.with)}</small></td>
        <td class="r" title="${esc(ci(t.without))}">${t.without.n ? pct(t.without.rate, 1) : "–"} <small class="muted">${kn(t.without)}</small></td><td>${verdict}</td></tr>`; }).join("");
    const hc = F.handoff_coverage || {};
    const big = fac.length ? fac[0].launches : 0;
    const steps = [["Launch repeatedly", `One launch wallet opens coin after coin: ${int(fac.length)} of them reached 5 to ${int(big)} launches in our 12% sample alone.`],
      ["Graduate almost every time", `${pct(T.factory_graduated.rate, 0)} of their launches graduate, against ${pct(T.graduated.rate, 1)} of all launches. A fresh graduate looks like strength.`],
      ["Hand off the supply", "Public reports describe the launch wallet sending supply to fresh wallets, which then sell. We check both on every coin: sellers who never bought, and a supply split by the launch wallet."],
      ["Fall sharply", `${pct(ff.rate, 0)} close their first 6 hours 90%+ below their high, against ${pct(T.fell90_all.rate, 0)} of all launches. ${pct(fa.rate, 1)} are still active at 2 hours.`]];
    $("#main").innerHTML = `<div class="page-h"><div><h1>Launch factories</h1><p class="lede">Launch wallets that open many coins and graduate almost all of them. A graduation usually looks like strength; here it is routine, and most of these coins lose 90% or more within 6 hours.</p></div></div>
      <div class="fac-page"><section class="panel"><div class="kpis">
        <div><span>Sampled launches that graduate</span><strong>${pct(T.graduated.rate, 1)}</strong><small>${kn(T.graduated)}, at least 1 day old</small></div>
        <div><span>Factory launches that graduate</span><strong>${pct(T.factory_graduated.rate, 0)}</strong><small>${kn(T.factory_graduated)}</small></div>
        <div><span>Graduates from factories</span><strong>${pct(T.share_of_graduates_from_factories, 0)}</strong><small>from ${fac.length} of ${int(T.launch_wallets_5plus)} wallets with 5+ launches</small></div>
        <div><span>Factory launches active at 2 h</span><strong>${pct(fa.rate, 1)}</strong><small>${kn(fa)} graded; all launches ${pct(T.alive_2h_all.rate, 1)}</small></div></div></section>
      <div class="grid halves">
        ${panel("How it plays out", "the pattern in four steps", `<ol class="steps">${steps.map(([h, t]) => `<li><strong>${h}</strong><span>${t}</span></li>`).join("")}</ol>`, "",
          `<span>Every coin page shows its launch wallet's earlier launches and both selling checks.</span>`)}
        ${panel("Against every launch", "same sample, same rules", `<div class="panel-b">
          <h3 class="sub-h">Graduated</h3>${cmp("Graduated", T.graduated, T.factory_graduated, 1)}
          <h3 class="sub-h">Fell 90%+ from its 6-hour high</h3>${cmp("Fell 90%+", T.fell90_all, ff, 1)}
          <h3 class="sub-h">Still active at 2 hours</h3>${cmp("Active at 2 h", T.alive_2h_all, fa, niceMax(Math.max(T.alive_2h_all.rate || 0, fa.rate || 0) * 1.2))}</div>`, "",
          `<span>Active = 5+ wallets and $${int(F.label_usd)} volume in the hour before the 2-hour mark.</span>`)}
      </div>
      ${dbc && pf && nDbc ? `<p class="notice fac-why" role="note"><strong>Read by launchpad.</strong> ${int(nDbc)} of ${int(fac.length)} factories launch on Meteora DBC, where ${pct(dbc.rate, 0)} of all launches get a second pool within a day, against ${pct(pf.rate, 1)} on pump.fun. So a DBC factory graduating almost every coin is close to normal for DBC; the same rate on pump.fun is rare. Compare each factory with its launchpad's rate.</p>` : ""}
      ${panel("Factories", `${fac.length} launch wallets; select one to see its coins`, `<div class="scroll"><table class="tt fac-t"><thead><tr><th>Factory</th><th>Launch wallet</th><th>Launchpad</th><th class="r">Sampled launches</th><th class="r">Graduated</th><th class="r">Fell 90%+ in 6 h</th><th class="r">Active at 2 h</th><th class="r">Days active</th><th>Last 24 h</th></tr></thead><tbody>${fac.slice(0, FAC_ALL ? fac.length : 12).map((x) => `<tr class="fac-row${x.wallet === want ? " open" : ""}" id="w-${esc(x.wallet)}" data-w="${esc(x.wallet)}">
        <td><button type="button" class="fac-x" aria-expanded="${x.wallet === want}" aria-controls="c-${esc(x.wallet)}" title="Show its ${(x.coins || []).length} coins"><span class="chev" aria-hidden="true">${ICON.next}</span><span class="fac-nm">${esc(x.name)}${x.pump_name ? `<small title="Its pump.fun profile name, checked ${esc((F.pump_names_checked_utc || "").slice(0, 10))}">${esc(x.pump_name)}</small>` : ""}</span></button></td>
        <td>${addr(x.wallet, x.name + " launch wallet")}</td>
        <td>${x.launchpad ? `<span class="tok">${padIcon(x.launchpad)}${pad(x.launchpad)}</span>${padRate(x.launchpad) ? `<small class="muted pad-r">${padRate(x.launchpad)} of all its launches graduate</small>` : ""}` : "–"}</td><td class="r">${int(x.launches)}</td>
        <td class="r"><span class="gcell"><span class="gbar" style="--v:${w(x.graduated.rate || 0)}%" aria-hidden="true"></span><span>${pct(x.graduated.rate, 0)} <small class="muted">${kn(x.graduated)}</small></span></span></td>
        <td class="r">${x.fell90.n ? pct(x.fell90.rate, 0) : "–"} <small class="muted">${kn(x.fell90)}</small></td>
        <td class="r">${x.alive_2h.n ? pct(x.alive_2h.rate, 0) : "–"} <small class="muted">${kn(x.alive_2h)}</small></td>
        <td class="r">${int(x.days)}</td><td>${x.last_24h ? `<span class="tag warn" title="Last sampled launch ${esc(utc(x.last))}">Launching</span>` : `<span class="muted" title="Last sampled launch ${esc(utc(x.last))}">Quiet</span>`}</td></tr>
        <tr class="fac-coins" id="c-${esc(x.wallet)}"${x.wallet === want ? "" : " hidden"}><td colspan="9"><div class="fac-in">
          <p class="small muted">${esc(x.name)}: ${int((x.coins || []).length)} sampled coins, ${esc(utc(x.first))} to ${esc(utc(x.last))}. Newest first. Gone = under 5 wallets or $${int(F.label_usd)} in the hour before 2 h.</p>
          <div class="scroll tall"><table class="tt"><thead><tr><th>Coin</th><th>Graduated</th><th>Fell 90%+ in 6 h</th><th>At 2 h</th><th class="r"><span class="vh">Links</span></th></tr></thead><tbody>${coinRows(x)}</tbody></table></div></div></td></tr>`).join("")}</tbody></table></div>${!FAC_ALL && fac.length > 12 ? `<button class="more btn-more" type="button" id="fac-all">Show all ${fac.length}${ICON.next}</button>` : ""}`, "",
        `<span>A factory: 5+ sampled launches at least a day old, half or more graduated; numbered by first launch. Updated every few minutes: new launches join their factory as they are sampled. Select a factory to see its coins.</span>`)}
      ${panel("Do these checks predict the result?", per === "graded" ? "launches after the rules were frozen" : "measured while designing the checks, not yet a graded test", `<div class="scroll"><table class="tt"><thead><tr><th>Check at minute 15</th><th class="r">With it, active at 2 h</th><th class="r">Without</th><th>Difference</th></tr></thead><tbody>${trackRows}</tbody></table></div>`, "",
        `<span>${per === "graded" ? "Graded only on launches after the rules were recorded on Solana." : "The factory rule was chosen after seeing these outcomes, so this table is not evidence yet. Launches after the rules were recorded on Solana get their own table here."} Sellers check: ${pct(F.sold_unbought_share_of_sample, 0)} of sampled launches carry it. Supply split: looked up live for ${int(hc.looked)} launches, answered for ${int(hc.answered)}, found ${int(hc.found)}.</span><a href="method.html#factories">Method${ICON.next}</a>`)}
      <p class="muted small fac-note">Updated ${esc(F.updated.replace("T", " ").slice(0, 16))} UTC from our 12% sample. Graduated = the coin got a pool outside its launchpad. Descriptions of trading, not claims about any person. Not financial advice.</p></div>`;
    const fb = $("#fac-all"); if (fb) fb.onclick = () => { FAC_ALL = true; pages.factories(); };
    // the coin list stays inside the visible width even when the factory table scrolls sideways
    const fitIn = () => document.querySelectorAll(".fac-in").forEach((el) => { el.style.width = el.closest(".scroll").clientWidth + "px"; });
    fitIn(); window.onresize = fitIn;
    document.querySelectorAll(".fac-x").forEach((b) => b.onclick = () => { const row = b.closest("tr"), open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", open); row.classList.toggle("open", open); $("#c-" + CSS.escape(row.dataset.w)).hidden = !open; fitIn();
      LANDED = open ? "w-" + row.dataset.w : ""; history.replaceState(null, "", open ? "#w-" + encodeURIComponent(row.dataset.w) : location.pathname); });
    if (want) { if (!document.getElementById("w-" + want)) $(".fac-page").insertAdjacentHTML("afterbegin", `<p class="notice" role="note">This launch wallet is not on the factory list yet: it needs 5 sampled launches at least a day old.</p>`); }
  },
  // Bots (prereg/bot_share_v1.md): how much early trading is one machine, and which machines.
  async bots() {
    const [card, D, idx] = await Promise.all([get("scorecard.json"), get("bots.json"), get("search.json").catch(() => null), get("themes.json").then(setThemes).catch(() => null), loadMarket()]);
    shell("bots", isSample(card), D.updated, card);
    const T = D.totals, S = D.sample, kn = (r) => r && r.n ? `${int(r.k)} of ${int(r.n)}` : "–";
    const mtr = (D.track.design || {}).b2_mayhem || {}, btr = (D.track.design || {}).b1_bot_heavy || {};
    const want = decodeURIComponent((location.hash.match(/^#w-(.+)$/) || [])[1] || "");
    const agentW = Object.keys(D.known || {})[0], agent = (D.known || {})[agentW] || {};
    // last 24 h of sampled coins: whose busiest wallet each bot was, and every coin with bot volume
    const coins = idx ? idx.rows.map(decodeRow(idx)) : [], nameOf = (b) => b.pump_name || b.label || short(b.wallet), BOT = Object.fromEntries(D.bots.map((b) => [b.wallet, b]));
    const res = (c) => c.y5 != null ? graded(c.y5, c.mint, "2 h", D.label_usd) : c.live ? `<span class="tag open">Open</span>` : `<span class="muted small">Quiet by 15 min</span>`;
    const mine = (b) => b.wallet === agentW ? coins.filter((c) => c.flags.b2_mayhem) : coins.filter((c) => c.flags.top_wallet === b.wallet && !c.flags.top_is_launch);
    const topWords = (cs) => { const n = {}; cs.forEach((c) => wordsOf(c).forEach((w) => { if (Object.hasOwn(THEMES, w)) n[w] = (n[w] || 0) + 1; })); return Object.entries(n).filter(([, k]) => k > 1).sort((a, b) => b[1] - a[1]).slice(0, 6); };
    const share = (c) => `<td class="r">${c.flags.top_share != null ? pct(c.flags.top_share, 0) : "–"}</td><td class="r">${c.flags.top_avg_usd == null ? "–" : c.flags.top_avg_usd < 0.01 ? "under $0.01" : "$" + c.flags.top_avg_usd.toFixed(2)}</td>`;
    const detail = (b, cs) => { const ag = b.wallet === agentW, ws = topWords(cs); return `<p class="small muted">${ag ? `Traded ${int(cs.length)} sampled coins` : `The busiest wallet on ${int(cs.length)} sampled coins`} in the last 24 h${cs.length > 30 ? ", newest 30 shown" : ""}.</p>
          ${ws.length ? `<p class="small"><span class="muted">Narratives among them:</span> ${ws.map(([w, n]) => `${themeChip(w)} <span class="muted">${int(n)}</span>`).join(" ")}</p>` : ""}
          ${cs.length ? `<div class="scroll tall"><table class="tt"><thead><tr><th>Coin</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th>${ag ? "" : `<th class="r">Its share of trades</th><th class="r">Average trade</th>`}<th>At 2 h</th></tr></thead><tbody>${cs.slice(0, 30).map((c) => `<tr><td>${tokCell(c)}</td>${pcell(c)}${ag ? "" : share(c)}<td>${res(c)}</td></tr>`).join("")}</tbody></table></div>` : ""}`; };
    const heavy = coins.filter((c) => c.flags.b1_bot_heavy), wantCoin = hashId().replace(/^coin-/, "");
    const whoTop = (c) => { const g = c.flags, b = BOT[g.top_wallet]; return g.top_is_launch ? `Its launch wallet ${addr(g.top_wallet, "launch wallet address")}` : g.top_wallet ? `<a href="${botHref(g.top_wallet)}"><strong>${esc(b ? nameOf(b) : short(g.top_wallet))}</strong></a> ${addr(g.top_wallet, "bot address")}` : `<span class="muted" title="It trades on fewer than 100 sampled coins, so we do not publish its address">A wallet not on the bot list</span>`; };
    const usdK = (v) => v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + Math.round(v);
    const per = D.track.graded && Object.values(D.track.graded).some((x) => x.with.n) ? "graded" : "design";
    const trk = Object.entries({ b2_mayhem: "Mayhem agent traded it", b1_bot_heavy: "One wallet made 20%+ of trades" }).map(([k, l]) => { const t = (D.track[per] || {})[k]; if (!t) return "";
      const clear = t.shown && t.with.ci95 && t.without.ci95 && (t.with.ci95[1] < t.without.ci95[0] || t.with.ci95[0] > t.without.ci95[1]);
      return `<tr><td>${l}</td><td class="r">${t.with.n ? pct(t.with.rate, 1) : "–"} <small class="muted">${kn(t.with)}</small></td><td class="r">${t.without.n ? pct(t.without.rate, 1) : "–"} <small class="muted">${kn(t.without)}</small></td>
        <td>${!t.shown ? `<span class="muted">needs 30 graded launches</span>` : clear ? (t.with.rate < t.without.rate ? `<span class="down">clearly lower</span>` : `<span class="up">clearly higher</span>`) : `<span class="muted">no clear difference</span>`}</td></tr>`; }).join("");
    const fc = D.forecast_check || {}, fcRow = (k, l) => { const x = fc[k]; return x ? `<tr><td>${l}</td><td class="r">${int(x.n)}</td><td class="r">${pct(x.forecast_mean, 2)}</td><td class="r" title="${esc(x.actual.ci95 ? `95% range ${pct(x.actual.ci95[0], 1)} to ${pct(x.actual.ci95[1], 1)}` : "")}">${pct(x.actual.rate, 2)} <small class="muted">${kn(x.actual)}</small></td></tr>` : ""; };
    const lo = D.live_by_outcome || {}, a2 = lo.active_2h || {}, g2 = lo.gone_2h || {};
    const steps = [["Count wallets, not trades", "Open the coin's top traders. One wallet with thousands of trades is a machine."],
      ["Compare its buys and sells", "If they are almost equal, it adds volume without adding new money."],
      ["Watch for tiny repeat buys", "The same wallet buying $0.30 over and over raises the trade count, not the price."],
      ["Check for Mayhem Mode", "pump.fun's own agent trades opted-in coins for 24 hours. Its trades are not buyers."]];
    $("#main").innerHTML = `<div class="page-h"><div><h1>Bots</h1><p class="lede">A busy chart is not always a busy market. This page shows how much of a coin's first 15 minutes of trading comes from a single automated wallet, and which wallets they are.</p></div></div>
      <div class="fac-page"><section class="panel"><div class="kpis">
        <div><span>Early trades by pump.fun's Mayhem agent</span><strong>${pct(T.mayhem_trade_share, 1)}</strong><small>${pct(T.mayhem_usd_share, 1)} of the volume, ${int(T.trades)} trades stored</small></div>
        <div><span>Sampled coins it traded</span><strong>${pct(S.mayhem.rate, 0)}</strong><small>${kn(S.mayhem)} in their first 15 minutes</small></div>
        <div><span>Of those, active at 2 h</span><strong>${pct(mtr.with && mtr.with.rate, 1)}</strong><small>${kn(mtr.with)}; others ${pct(mtr.without && mtr.without.rate, 1)}</small></div>
        <div><span>One wallet 20%+ of trades</span><strong>${pct(S.bot_heavy.rate, 1)}</strong><small>of sampled coins; active at 2 h ${pct(btr.with && btr.with.rate, 1)} vs ${pct(btr.without && btr.without.rate, 1)}</small></div></div></section>
      <div class="grid halves">
        ${panel("The largest bot: pump.fun's Mayhem agent", "identified on chain", `<div class="panel-b">
          <p>${agentW ? addr(agentW, "Mayhem agent address") : ""}</p>
          <p class="small">Mayhem Mode is an opt-in pump.fun setting: its AI agent buys and sells a new coin for its first 24 hours. This one wallet made <strong>${int((D.bots[0] || {}).trades)}</strong> trades on <strong>${int((D.bots[0] || {}).tokens)}</strong> sampled coins, buying ${usdK((D.bots[0] || {}).buy_usd || 0)} and selling ${usdK((D.bots[0] || {}).sell_usd || 0)}: a median ${"$" + ((D.bots[0] || {}).median_usd || 0).toFixed(2)} a trade.</p>
          <p class="small muted">${esc(agent.evidence || "")}</p></div>`, "", `<span>Its trades raise the trade count, but they are not new buyers.</span>${agentW ? `<a href="${botHref(agentW)}">Its coins${ICON.next}</a>` : ""}`, "mayhem")}
        ${panel("How to recognise bot trading", "four checks for any coin", `<ol class="steps">${steps.map(([h, t]) => `<li><strong>${h}</strong><span>${t}</span></li>`).join("")}</ol>`, "", `<span>Every coin page shows who made its first 15 minutes of trading.</span>`)}
      </div>
      ${panel("Busiest bots", `wallets on ${int(100)}+ sampled coins, about the last 6 days`, `<div class="scroll"><table class="tt fac-t"><thead><tr><th>#</th><th>Wallet</th><th class="r" title="Sampled coins of the last 24 h where it was the busiest wallet (for the Mayhem agent: coins it traded)">Coins, 24 h</th><th class="r">Trades</th><th class="r">Coins</th><th class="r">Bought</th><th class="r">Sold</th><th class="r">Median trade</th><th class="r">Share of all trades</th></tr></thead><tbody>${D.bots.map((b, i) => { const cs = mine(b), op = b.wallet === want; return `<tr class="fac-row${op ? " open" : ""}" id="w-${esc(b.wallet)}" data-w="${esc(b.wallet)}">
        <td class="muted">${i + 1}</td><td><span class="bot-c"><button type="button" class="fac-x" aria-expanded="${op}" aria-controls="c-${esc(b.wallet)}" aria-label="Show the coins of ${esc(nameOf(b))}" title="Show its coins"><span class="chev" aria-hidden="true">${ICON.next}</span></button><span class="fac-nm">${b.pump_name ? `<span class="bot-nm" title="Its pump.fun profile name, checked ${esc((D.pump_names_checked_utc || "").slice(0, 10))}">${esc(b.pump_name)}</span>` : ""}${addr(b.wallet, "bot address")}${b.label ? `<small>${esc(b.label)}</small>` : ""}</span></span></td><td class="r">${idx ? int(cs.length) : "–"}</td>
        <td class="r">${int(b.trades)}</td><td class="r">${int(b.tokens)}</td><td class="r">${usdK(b.buy_usd)}</td><td class="r">${usdK(b.sell_usd)}</td><td class="r">$${b.median_usd < 10 ? b.median_usd.toFixed(2) : int(b.median_usd)}</td>
        <td class="r"><span class="gcell"><span class="gbar" style="--v:${w(Math.min(1, b.share_of_trades / Math.max(D.bots[0].share_of_trades, 1e-9)))}%" aria-hidden="true"></span><span>${pct(b.share_of_trades, 1)}</span></span></td></tr>
        <tr class="fac-coins" id="c-${esc(b.wallet)}"${op ? "" : " hidden"}><td colspan="9"><div class="fac-in">${detail(b, cs)}</div></td></tr>`; }).join("")}</tbody></table></div>`, "",
        `<span>Together these ${int(D.bots.length)} wallets made ${pct(T.listed_bots_trade_share, 0)} of all early trades and ${pct(T.listed_bots_usd_share, 0)} of the volume. Only the Mayhem agent is identified. Select a wallet to see its coins.</span>`, "busiest")}
      ${idx ? panel("Coins with bot volume", `${int(heavy.length)} sampled coins in the last 24 h where one wallet made 20%+ of the first 15 minutes' trades`, heavy.length ? `<div class="scroll tall-t"><table class="tt fac-t"><thead><tr><th>Coin</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th><th>Busiest wallet</th><th class="r">Its share of trades</th><th class="r">Average trade</th><th>At 2 h</th></tr></thead><tbody>${heavy.map((c) => `<tr id="coin-${esc(c.mint)}"><td>${tokCell(c)}</td>${pcell(c)}<td><span class="who-w">${whoTop(c)}</span></td>${share(c)}<td>${res(c)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">None in the last 24 hours.</p>`, "", `<span>Newest first. A bot's address is shown only when it trades on 100+ sampled coins.</span>`, "bot-coins") : ""}
      <div class="stack-2">
        ${panel("Effect on our forecasts", "our average chance against what happened", `<div class="scroll"><table class="tt"><thead><tr><th>Coins</th><th class="r">Forecasts</th><th class="r">We forecast</th><th class="r">Active at 2 h</th></tr></thead><tbody>${fcRow("mayhem", "Mayhem agent traded")}${fcRow("bot_heavy", "One wallet 20%+")}${fcRow("neither", "Neither")}</tbody></table></div>`, "",
          `<span>If the two rates are close, bot trading did not inflate our chance. Our "active" rule counts each wallet once, so one bot cannot pass it alone; its dollars do count toward the $${int(D.label_usd)}.</span>`)}
        ${panel("Do these checks predict the result?", per === "graded" ? "launches after the rules were frozen" : "measured while designing the checks, not yet a graded test", `<div class="scroll"><table class="tt"><thead><tr><th>At minute 15</th><th class="r">With it, active at 2 h</th><th class="r">Without</th><th>Difference</th></tr></thead><tbody>${trk}</tbody></table></div>
          <p class="small muted" style="padding:0 16px 12px">Coins active at 2 h: Mayhem agent made ${pct(a2.mayhem_share_mean, 1)} of their early trades on average; coins gone by 2 h: ${pct(g2.mayhem_share_mean, 1)}.</p>`, "",
          `<span>${per === "graded" ? "Graded only on launches after the rules were recorded on Solana." : "Graded only on launches after the rules were recorded on Solana; until then, this is what we measured while designing them."}</span><a href="method.html#bots">Method${ICON.next}</a>`)}
      </div>
      <p class="muted small fac-note">Updated ${esc(D.updated.replace("T", " ").slice(0, 16))} UTC from first-15-minute trades of our 12% sample. Descriptions of trading, not claims about any person. Not financial advice.</p></div>`;
    const fitIn = () => document.querySelectorAll(".fac-in").forEach((el) => { el.style.width = el.closest(".scroll").clientWidth + "px"; });
    fitIn(); window.onresize = fitIn;
    document.querySelectorAll(".fac-x").forEach((b) => b.onclick = () => { const row = b.closest("tr"), open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", open); row.classList.toggle("open", open); $("#c-" + CSS.escape(row.dataset.w)).hidden = !open; fitIn();
      LANDED = open ? "w-" + row.dataset.w : ""; history.replaceState(null, "", open ? "#w-" + encodeURIComponent(row.dataset.w) : location.pathname); });
    if (want && !document.getElementById("w-" + want)) $(".fac-page").insertAdjacentHTML("afterbegin", `<p class="notice" role="note">This wallet ${addr(want, "wallet address")} is not among the busiest bots below: it trades on fewer than 100 sampled coins. Its share of one coin's trading is on that coin's page.</p>`);
    if (location.hash.startsWith("#coin-") && !heavy.some((c) => c.mint === wantCoin)) $(".fac-page").insertAdjacentHTML("afterbegin", `<p class="notice" role="note">That coin launched more than 24 hours ago, so it is not in the list below. <a href="${coinHref(wantCoin, "#trading")}">See who traded it${ICON.next}</a></p>`);
  },
  async live() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json"), loadMarket(), get("themes.json").then(setThemes).catch(() => null)]);
    shell("live", isSample(card), live.updated, card);
    const q = new URLSearchParams(location.search), all = live.forecasts;
    const pads = [...new Set(all.map((f) => f.dex))].sort();
    const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
    const f0 = { pad: q.get("pad") || "", band: q.get("band") || "", out: q.get("out") || "", find: q.get("find") || "" };
    $("#main").innerHTML = `<div class="page-h"><div><h1>Launches</h1><p class="lede">Every recent forecast: our chance that a coin is active at 2 and 6 hours, and what happened.</p></div></div>
      <section class="panel">
      <form class="filters" id="filters" role="search" aria-label="Filter forecasts" onsubmit="return false">
        <label>Launchpad<select name="pad">${opt("", "All", f0.pad)}${pads.map((d) => opt(d, PAD[d] || d, f0.pad)).join("")}</select></label>
        <label>Chance at 2 h<select name="band">${opt("", "Any", f0.band)}${opt("5", "5% or more", f0.band)}${opt("20", "20% or more", f0.band)}${opt("50", "50% or more", f0.band)}</select></label>
        <label>Status<select name="out">${opt("", "Any", f0.out)}${opt("awaiting", "Open", f0.out)}${opt("alive", "Active", f0.out)}${opt("gone", "Gone", f0.out)}</select></label>
        <label>Name<input name="find" type="search" value="${esc(f0.find)}" placeholder="Name, symbol or address" autocomplete="off"></label>
        <button class="btn small" type="reset">Clear</button><span class="muted small" id="count" aria-live="polite" style="margin-left:auto;align-self:center"></span>
      </form>
      <div id="table"></div>
      <div class="panel-f"><span>${DEF}</span><span>Latest ${all.length} forecasts, from a 12% sample of launches. We grade only forecasts recorded on Solana within 45 minutes of launch.</span></div></section>`;
    const form = $("#filters");
    const draw = () => {
      const v = Object.fromEntries(new FormData(form)), needle = v.find.trim().toLowerCase();
      const rows = all.filter((f) => (!v.pad || f.dex === v.pad) && (!v.band || (f.p_y5 || 0) >= v.band / 100)
        && (!v.out || (v.out === "awaiting" ? f.outcome.y5 == null : v.out === "alive" ? f.outcome.y5 === 1 : f.outcome.y5 === 0))
        && (!needle || `${f.name || ""} ${f.symbol || ""} ${f.mint}`.toLowerCase().includes(needle)));
      $("#table").innerHTML = tokenTable(rows, { empty: "No forecast matches these filters." });
      $("#count").textContent = rows.length === all.length ? `${all.length} forecasts` : `${rows.length} of ${all.length} forecasts`;
      const u = new URLSearchParams(Object.entries(v).filter(([, x]) => x)); history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : ""));
    };
    form.addEventListener("input", draw);
    form.addEventListener("reset", () => setTimeout(draw, 0));
    draw();
  },
  async scorecard() {
    const [card, live, T] = await Promise.all([get("scorecard.json"), get("live.json").catch(() => ({ forecasts: [] })), get("track.json").catch(() => null), loadMarket()]);
    shell("scorecard", isSample(card), card.updated, card);
    const tr = T ? await pages.track(card, T) : { a: "", b: "" };
    const skill = (a) => { const B = [["b0", "Launchpad base rate"], ["b1", "Simple model"], ["b1r", "Model that knows recency"]];
      const rows = B.map(([b, n]) => { const v = a["brier_skill_vs_" + b], c = a.ci95["brier_skill_vs_" + b];
        return { name: n, v: Math.max(0, v), lo: Math.max(0, c[0]), hi: Math.max(0, c[1]), text: (v >= 0 ? "+" : "") + v.toFixed(3), small: `${c[0].toFixed(3)} to ${c[1].toFixed(3)}`, dim: c[0] <= 0,
                 tip: `Brier skill ${v.toFixed(3)} against ${n.toLowerCase()}, 95% confidence range ${c[0].toFixed(3)} to ${c[1].toFixed(3)}` }; });
      return chart("How much better than each baseline", "Skill score (Brier): how much closer our chance came than each baseline. 0 is no better, 1 is perfect; a grey bar's range still includes zero.", barlist(rows, niceMax(Math.max(0.1, ...rows.map((r) => r.hi))), true) + legend(CI, ["k-dim", "not clearly above zero"])); };
    const model = ([sha, v]) => panel(`${esc(v.name)} · graded at ${money(v.label_usd || 500)}`, `model ${esc(sha)} · ${v.sample ? "sample, never counted" : sha === card.active_model ? "active" : "retired"}`, `<div class="panel-b">
      ${chart("Forecasts made, and how many count", "A forecast counts only if it was recorded on Solana within 45 minutes of launch.", barlist([
        { name: "Made", v: v.forecasts, text: int(v.forecasts), small: `${int(v.batches)} batches`, tip: `${int(v.forecasts)} forecasts in ${int(v.batches)} batches` },
        { name: "Counted", v: v.counted, text: int(v.counted), small: v.memo_lag_seconds_after_T ? `memo typically ${Math.round(v.memo_lag_seconds_after_T.p50 / 60)} min after the forecast` : "", tip: `${int(v.counted)} recorded on Solana before the deadline` },
        { name: "Excluded", v: v.excluded_memo_after_deadline + v.memo_pending, dim: true, text: int(v.excluded_memo_after_deadline + v.memo_pending), small: `${int(v.excluded_memo_after_deadline)} late, ${int(v.memo_pending)} pending`, tip: "memo after the deadline, or not yet confirmed" }], Math.max(v.forecasts, 1)))}
      ${[["y5", "Active at 2 hours"], ["y6", "Active at 6 hours"]].map(([t, title]) => { const x = v.targets[t], a = x.all || {};
        return `<h3>${title}</h3><p class="muted small">${int(x.scored)} graded, ${int(x.positives)} active, ${int(x.awaiting_outcome)} awaiting their outcome.${x.degraded ? ' <strong>Degraded: 7-day skill is no longer clearly above zero, or calibration left the 0.8 to 1.2 band.</strong>' : ""}</p>
        ${a.ci95 ? skill(a) + `<p class="muted small">Calibration slope ${a.calibration_slope.toFixed(2)} (1.00 is perfect; the bar is 0.80 to 1.20). ${a.n_blocks} six-hour blocks behind the ranges. ${a.passes_bar ? "Meets the pre-registered bar." : "Does not meet the pre-registered bar."}</p>` : `<p class="muted small">${esc(a.note || "Not enough graded forecasts to measure skill yet.")}</p>`}
        ${reliability(x.reliability)}`; }).join("")}</div>`);
    const seen = new Set(), batches = live.forecasts.filter((f) => f.memo_sig && !seen.has(f.batch_id) && seen.add(f.batch_id)).slice(0, 25);
    const models = Object.entries(card.models).sort(([a], [b]) => (b === card.active_model) - (a === card.active_model));
    $("#main").innerHTML = `<div class="page-h"><div><h1>Proof: every forecast, graded in public</h1>
        <p class="lede">We record every forecast on Solana before its result is known, then grade it here, right or wrong. Forecasts recorded late are shown but not graded.</p></div>
        <div class="tools"><button class="btn" type="button" data-csv title="Every counted forecast with its result and Solana record, as a CSV file">Download the full record</button><a class="btn primary" href="#verify">Verify a forecast batch</a></div></div>
      ${tr.a}
      ${(() => { const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, s5 = card.silent_tokens.y5, s6 = card.silent_tokens.y6;
        const k = (liveRate, silent) => 1000 * (a.rate * (liveRate || 0) + (1 - a.rate) * ((silent && silent.rate) || 0));
        return `<div class="section" style="margin:0 0 14px">${panel("Out of every 1,000 launches", "how many are active as time passes", barlist([
          { name: "Launched", v: 1000, text: "1,000", tip: "1,000 launches" },
          { name: "Trading at 15 min", v: 1000 * a.rate, text: int(1000 * a.rate), small: `${int(a.k)} of ${int(a.n)} sampled`, tip: `${pct(a.rate, 1)} of sampled launches had a trade in minutes 10 to 15` },
          { name: "Trading at 2 h", v: k(o.y5.rate, s5), text: k(o.y5.rate, s5).toFixed(0), small: `${int(o.y5.k + s5.survived)} seen`, tip: `${pct(o.y5.rate, 1)} of those alive at minute 15, plus ${pct(s5.rate, 2)} of the silent ones, under the ${money(card.label_usd || 500)} rule` },
          { name: "Trading at 6 h", v: k(o.y6.rate, s6), text: k(o.y6.rate, s6).toFixed(0), small: `${int(o.y6.k + s6.survived)} seen`, tip: "per 1,000 launches" }], 1000).replace('<div class="rows">', '<div class="rows panel-b">'))}</div>`; })()}
      <p class="muted small">${int(card.live_tokens_since_first_batch)} launches were eligible for a forecast since the active model's first batch; ${int(card.live_tokens_without_counted_forecast)} got none that counts.</p>
      <div class="stack">${models.map(model).join("") || `<p class="empty">No forecasts have been made yet.</p>`}</div>
      ${tr.b}
      <div class="section">${panel("Verify a forecast batch", "an independent check that runs in your browser", `<p class="panel-b" style="margin:0">Your browser downloads the batch file, hashes it, then reads the memo straight from Solana.</p>
        <div class="scroll"><table class="tt"><thead><tr><th>Batch</th><th>Recorded on Solana</th><th class="nosort">Check</th></tr></thead><tbody>${batches.map((f) => `<tr><td class="num">${esc(f.batch_id)}<div class="mono muted">${esc((f.batch_sha256 || "").slice(0, 20))}…</div></td><td class="num small">${f.block_time ? utc(f.block_time) : "–"}<div>${tx(f.memo_sig)}</div></td><td>${verifyBtn(f)}</td></tr>`).join("")}</tbody></table></div>`, "", "", "verify")}</div>`;
  },
  async themes() {
    const [card, t, idx, B, F] = await Promise.all([get("scorecard.json"), get("themes.json"), get("search.json").catch(() => null), get("bots.json").catch(() => ({ bots: [] })), get("factories.json").catch(() => ({ factories: [] }))]);
    shell("themes", false, t.updated, card);
    setThemes(t);
    // per word, over the 24 h sample: coins the Mayhem agent traded, coins with bot volume, factory coins. Each opens in Search, filtered the same way.
    const CNT = {}; (idx ? idx.rows.map(decodeRow(idx)) : []).forEach((c) => wordsOf(c).forEach((w) => { if (!Object.hasOwn(THEMES, w)) return; const n = CNT[w] = CNT[w] || { n: 0, b2_mayhem: 0, b1_bot_heavy: 0, f6_factory: 0 };
      n.n++; for (const k of Object.keys(TAGF)) if (c.flags[k]) n[k]++; }));
    const tagLine = (x) => { const n = CNT[x.theme]; return n ? Object.entries(TAGF).filter(([k]) => n[k]).map(([k, l]) => `<a class="tag${k === "b2_mayhem" ? "" : " warn"} fac" href="search.html?q=${encodeURIComponent(x.theme)}&tag=${k}" title="${int(n[k])} of ${int(n.n)} sampled coins with this word in the last 24 h. Open them.">${l} ${int(n[k])} of ${int(n.n)}</a>`).join(" ") : ""; };
    const BOT = Object.fromEntries(B.bots.map((b) => [b.wallet, b])), FAC = Object.fromEntries(F.factories.map((x) => [x.wallet, x])), AGENT = Object.keys(B.known || {})[0];
    const coinA = (c) => `<a href="${coinHref(c.mint)}">${esc(c.name || short(c.mint))}</a> <span class="muted" title="${utc(c.t0)}">${ago(c.t0)}</span>`;
    const lw = (a) => `${addr(a, "launch wallet address")}${FAC[a] ? ` <a class="tag warn fac" href="${facHref(a)}">${esc(FAC[a].name)}</a>` : ""}${BOT[a] ? ` <a class="tag warn fac" href="${botHref(a)}">Also a listed bot</a>` : ""}`;
    const whoBox = (x) => { const h = x.who; if (!h) return ""; const old = x.first_seen_utc && Date.now() / 1000 - x.first_seen_utc > 95 * 3600, s = h.first_sampled, same = s && s.mint === h.first.mint;
      const rows = [[old ? "Earliest launch, last 4 days" : "First launch", `${coinA(h.first)}${same ? " " + lw(s.wallet) : ""}`]];
      if (s && !same) rows.push(["First we sampled", `${coinA(s)} ${lw(s.wallet)}`]);
      h.launchers.forEach((l, i) => rows.push([i ? "" : "Launched it most", `${lw(l.wallet)} <span>${int(l.coins)} of ${int(h.sampled)} sampled coins</span>`]));
      h.bots.forEach((b, i) => rows.push([i ? "" : "Bots trading it", `<a href="${botHref(b.wallet)}"><strong>${esc((BOT[b.wallet] || {}).pump_name || short(b.wallet))}</strong></a> ${addr(b.wallet, "bot address")} <span>busiest wallet on ${int(b.coins)} coin${b.coins === 1 ? "" : "s"}</span>`]));
      if (h.mayhem && AGENT) rows.push([h.bots.length ? "" : "Bots trading it", `<a href="${botHref(AGENT)}"><strong>pump.fun's Mayhem agent</strong></a> <span>traded ${int(h.mayhem)} of ${int(h.bots_checked)} coins</span>`]);
      return `<details class="who"><summary>Who launched and traded it</summary><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl><p>Launch wallets are known only for our 12% sample. Launching first is a fact about timing, not proof of who made the word popular.</p></details>`; };
    // c: the counts to show (all launchpads, or one launchpad's from by_launchpad); on: that launchpad's name
    const surge = (list, total, c = (x) => x, on = "") => barlist(list.map((x) => ({ name: `<a href="search.html?q=${encodeURIComponent(x.theme)}" title="See every sampled launch with this word"><strong>${esc(x.theme)}</strong></a> <span class="tag state-${esc(x.state)}">${esc(x.state)}</span>${oneTag(x)} ${tagLine(x)}`, after: whoBox(x), sub: `<span class="small muted" title="Earliest launch with this word in the last 4 days of launch data">${x.first_seen_utc ? (Date.now() / 1000 - x.first_seen_utc > 95 * 3600 ? "first seen over 4 days ago" : "first seen " + ago(x.first_seen_utc)) : ""}</span>${x.first_seen_utc ? " · " : ""}` + esc(x.examples.slice(0, 5).join(", ")) + (themeWarnLine(x) ? `<br>${themeWarnLine(x)}` : ""),
      extra: total ? `${int(c(x).launches_24h + c(x).launches_prior_72h)}<small>${x.first_seen_utc && Date.now() / 1000 - x.first_seen_utc > 95 * 3600 ? "last 4 days" : "since first seen"}</small>` : undefined,
      v: c(x).launches_24h, tick: c(x).launches_prior_72h / 3, text: int(c(x).launches_24h), small: c(x).launches_prior_72h ? `usually ${int(c(x).launches_prior_72h / 3)} a day` : on ? "new on " + esc(on) : "new word",
      tip: `${int(c(x).launches_24h)} launches in 24 h${on ? " on " + on : ""}; ${int(c(x).launches_prior_72h / 3)} a day over the 3 days before${on ? "" : `; ${int(x.launches_1h)} in the last hour`}` })), Math.max(...list.map((x) => c(x).launches_24h), 1), true);
    const tp = t.surging.concat(t.biggest).filter((x, i, arr) => x.alive_2h.of_live_labelled >= 20 && arr.findIndex((y) => y.theme === x.theme) === i).slice(0, 12);
    const liveRate = card.facts.outcomes_among_live.y5.rate;
    // log scale: 0.5x its usual rate (or less) = left edge, 1x = the dividing line, 10x or more = right edge
    const heat = (x) => Math.max(0, Math.min(1, Math.log(Math.max(x.lift_vs_own_history, 1e-6) / 0.1) / Math.log(100)));   // 0.1x left, 1x middle, 10x right
    const themeQuad = tp.length >= 2 ? safe(() => quad(tp.map((x) => ({ label: x.theme, x: heat(x), y: x.alive_2h.survived / x.alive_2h.of_live_labelled, n: x.alive_2h.of_live_labelled,
        tip: `${x.theme}: ${int(x.launches_24h)} launches in 24 h (${x.lift_vs_own_history}x its usual rate); ${x.alive_2h.survived} of ${x.alive_2h.of_live_labelled} graded launches active at 2 h` })),
      { id: "theme", marker: "pill", aria: "Themes by how fast they are surging and how many of their launches last two hours", x: { name: "launched less ← than usual → launched more (log scale)", avg: heat({ lift_vs_own_history: 1 }), max: 1, avgLabel: "usual rate", lo: "0.1x", hi: "10x+" },
        y: { name: "active at 2 hours", avg: liveRate, split: true }, corners: ["Cooling, still lasting", "Surging and lasting", "Cooling and fading", "Surging, not lasting"], bad: "br", badName: "surging, but launches do not last", size: "launches graded" })) : "";
    $("#main").innerHTML = `<div class="page-h"><div><h1>Narratives</h1><p class="lede">The words showing up in new coin names, which of them are surging, and who launched them. ${int(t.launches_24h)} coins launched in the last 24 hours.</p></div></div>
      <div class="grid split">
        <div class="stack">
          ${panel("Surging", `${int(t.surging.length)} words at twice their usual rate or more, grouped by trend`, `<div class="panel-b" id="surge"></div>`,
            `<div class="tools" id="tfilters"></div>`, `<span>Born: almost never seen before. Rising, peaking, fading: the last 6 hours against the last 24.<strong id="tpadnote"></strong></span>`)}
          ${themeQuad ? panel("Which narratives last", "narratives with at least 20 graded launches", `<div class="panel-b">${themeQuad}</div>`) : ""}
        </div>
        <div class="stack">
          ${panel("Copycat names", "the same name launched 5+ times in the last hour", t.copycats_last_hour.length ? `<ul class="nar">${t.copycats_last_hour.map((c) => `<li><div class="w"><a class="stretch" href="search.html?q=${encodeURIComponent(c.name)}" title="See the launches with this name"><span>${esc(c.name)}</span></a></div><div class="x">× ${int(c.launches)}</div></li>`).join("")}</ul>` : `<p class="empty">No name was launched 5 or more times in the last hour.</p>`)}
          ${panel("Biggest", "most common words, last 24 hours", `<div class="panel-b">${surge(t.biggest.slice(0, Math.max(10, 1 + t.biggest.findIndex((x) => x.theme === new URLSearchParams(location.search).get("w"))))) + legend(["k-tick", "its usual day"])}</div>`)}
        </div>
      </div>`;
    // every surging word, one group per trend, filters as buttons, the list scrolls inside its panel
    // Launchpad filter (?pad=): only words launched on that launchpad in the last 24 h, counted there. The control is
    // hidden when themes.json predates by_launchpad. Trend state stays computed over all launchpads.
    const q = new URLSearchParams(location.search), PADS = [...new Set(t.surging.flatMap((x) => Object.keys(x.by_launchpad || {})))].sort();
    const STATES = [["born", "Born"], ["rising", "Rising"], ["peaking", "Peaking"], ["fading", "Fading"]], tv = { state: "", min: 0, sort: "d", desc: true, pad: PADS.includes(q.get("pad")) ? q.get("pad") : "" };
    const pc = (x) => !tv.pad ? x : (x.by_launchpad || {})[tv.pad] || { launches_24h: 0, launches_prior_72h: 0 };
    const setPad = (d, dropW) => { tv.pad = d; const u = new URLSearchParams(location.search); d ? u.set("pad", d) : u.delete("pad"); if (dropW) u.delete("w");
      history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : "")); };
    const w0 = q.get("w"), hit = w0 && t.surging.find((x) => x.theme === w0);
    if (hit && tv.pad && !pc(hit).launches_24h) setPad("");      // the linked word is not on this launchpad: show every launchpad
    const tdraw = () => {
      const key = (x) => tv.sort === "seen" ? x.first_seen_utc || 0 : tv.sort === "all" ? pc(x).launches_24h + pc(x).launches_prior_72h : pc(x).launches_24h;
      const colBtn = (k, txt) => `<button type="button" data-tsort="${k}" aria-pressed="${tv.sort === k}" title="Sort by this column">${txt}${tv.sort === k ? (tv.desc ? " ▼" : " ▲") : ""}</button>`;
      const keep = t.surging.filter((x) => pc(x).launches_24h >= Math.max(tv.min, 1)), n = (k) => keep.filter((x) => x.state === k).length;
      $("#tfilters").innerHTML = (PADS.length ? `<label class="pad-pick">Launchpad<select name="tpad"><option value="">All</option>${PADS.map((d) => `<option value="${esc(d)}"${d === tv.pad ? " selected" : ""}>${pad(d)}</option>`).join("")}</select></label>` : "") + segBtns([["", `All ${int(keep.length)}`], ...STATES.map(([k, l]) => [k, `${l} ${int(n(k))}`])], tv.state, "tstate")
        + segBtns([["0", "Any size"], ["100", "100+"], ["250", "250+"], ["500", "500+"]], String(tv.min), "tmin");
      const groups = STATES.filter(([k]) => !tv.state || tv.state === k).map(([k, l]) => [k, l, keep.filter((x) => x.state === k).sort((a, b) => (key(b) - key(a)) * (tv.desc ? 1 : -1))]).filter(([, , g]) => g.length);
      $("#surge").innerHTML = groups.length ? `<div class="surge-scroll">${groups.map(([k, l, g]) => `<h3 class="bucket"><button type="button" class="tag state-${k} seen-sort" data-tsort="seen" aria-pressed="${tv.sort === "seen"}" title="Sort by first seen: newest first, click again for oldest first">${l}${tv.sort === "seen" ? (tv.desc ? " · newest ▼" : " · oldest ▲") : ""}</button> ${int(g.length)} words<span class="cols">${colBtn("d", "Launched coins,<br>24 h")}${colBtn("all", "Launched coins,<br>since first seen")}</span></h3>${surge(g, true, pc, PAD[tv.pad] || tv.pad)}`).join("")}</div>` + legend(["k-tick", "its usual day"])
        : `<p class="empty">No surging narrative matches.</p>`;
      $("#tpadnote").textContent = tv.pad ? ` Showing ${PAD[tv.pad] || tv.pad} only: counts and bars are its launches; trend, first seen and warnings cover all launchpads.` : "";
      const sel = $("#tfilters").querySelector("select[name=tpad]"); if (sel) sel.onchange = () => { setPad(sel.value, true); tdraw(); };
      $("#tfilters").querySelectorAll("[data-tstate]").forEach((b) => b.onclick = () => { tv.state = b.dataset.tstate; tdraw(); });
      $("#tfilters").querySelectorAll("[data-tmin]").forEach((b) => b.onclick = () => { tv.min = +b.dataset.tmin; tdraw(); });
      $("#surge").querySelectorAll("[data-tsort]").forEach((b) => b.onclick = () => { const k = b.dataset.tsort; tv.desc = tv.sort === k ? !tv.desc : true; tv.sort = k; tdraw(); }); };
    tdraw();
    pointAt(w0, () => { tv.state = ""; tv.min = 0; if (tv.pad) setPad(""); tdraw(); });
  },
  async t() {
    const [card, live, clock] = await Promise.all([get("scorecard.json"), get("live.json"),
      fetch("clock_v1.json").then((r) => r.ok ? r.json() : null).catch(() => null), loadMarket(), get("themes.json").then(setThemes).catch(() => null)]);
    shell("live", isSample(card), live.updated, card);
    const mint = new URLSearchParams(location.search).get("mint"), f = live.forecasts.concat(live.survivors || []).find((x) => x.mint === mint);
    if (!f && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint || "")) { location.replace("search.html?q=" + mint); return new Promise(() => {}); }   // not a recent call: Search shows what we know, or its live market
    if (!f) { $("#main").innerHTML = `<div class="page-h"><div><h1>No recent forecast for this coin</h1><p class="lede">Hatchcast forecasts a 12% sample of launches, and only those active 15 minutes after launch. This page covers the latest ${live.forecasts.length} forecasts.</p></div><a class="btn" href="live.html">All launches</a></div>`; return; }
    // An outcome is measured once its window has closed plus 30 minutes for late trades (prereg/labels_v1.md).
    const due = (at) => at > Date.now() / 1000 ? `result about ${new Date(at * 1000).toISOString().slice(11, 16)} UTC${at - Date.now() / 1000 > 20 * 3600 ? " on " + new Date(at * 1000).toISOString().slice(5, 10) : ""}` : "being measured";
    const o = f.outcome || {}, yn = (v, yes, no, at, bad) => v == null ? `<span class="tag open" title="Measured once the window has closed, plus 30 minutes for late trades">${due(at)}</span>` : `<span class="tag ${!v !== !bad ? "hit" : "miss"}">${v ? yes : no}</span>`;   // bad: a "yes" is the bad outcome (a price crash)
    // the 7-day check covers a fixed 2% sample: int(sha256(mint)) % 100 < 2, the same rule the pipeline uses
    const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(f.mint)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const in2 = BigInt("0x" + hex) % 100n < 2n, H2 = 3600;
    const row = (name, p, b) => ({ name, v: p || 0, tick: b, text: pct(p), small: `typical ${pct(b)}`, tip: `forecast ${pct(p)}; typical for this launchpad ${pct(b)}` });
    $("#main").innerHTML = `<div class="page-h"><div class="tok" style="gap:14px">${star(f)}${avatar(f, true)}
        <div><h1>${esc(f.name || "Unnamed coin")} ${f.symbol ? `<span class="muted" style="font-weight:500">${esc(f.symbol)}</span>` : ""}</h1>
        <div class="sub" style="font-size:var(--t-s)">${padIcon(f.dex)}${pad(f.dex)} · launched ${utc(f.t0)} · ${state(f)}</div><div class="tagline">${facTag(f)}${botTags(f)}${warnTag(f)}${narTags(f, 4)}</div></div></div>${acts(f, true)}</div>
      <p class="mono muted small">${esc(f.mint)}</p>
      ${(() => { const c = coinSummary(f); return `<section class="panel sumup" aria-label="Summary"><p class="sum-h">${c.head} ${c.res}</p>${!c.warns ? `<p class="muted small sum-l">Our checks on its first 15 minutes are still running.</p>`
        : `<p class="small sum-l ${c.warns.length ? "down" : "muted"}">${c.warns.length ? `${c.warns.length} warning${c.warns.length > 1 ? "s" : ""} in its first 15 minutes` : "No warnings in its first 15 minutes"}</p>${c.warns.length ? `<ul>${c.warns.map((n) => `<li>${n}</li>`).join("")}</ul>` : ""}${c.notes.length ? `<p class="muted small sum-l">Also noted</p><ul>${c.notes.map((n) => `<li>${n}</li>`).join("")}</ul>` : ""}`}</section>`; })()}
      <div class="section" id="price">${panel("Price since launch", "0% is the price at minute 15, when our forecast was fixed", `<div class="panel-b"><div id="pchart" class="lc-chart">${PC && PC.f.mint === f.mint ? "" : PC_WAIT}</div></div>`, "", `<span>One-minute prices from GeckoTerminal, launch to hour 6. Forecasts are about trading activity, not price.</span><a href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(f.mint)}" target="_blank" rel="noopener">Full chart${ICON.out}</a>`)}</div>
      <div class="grid halves section">
        ${panel("Our forecast", `frozen 15 minutes after launch by model ${esc(f.model_sha)}${f.sample ? " (sample)" : ""}${f.label_usd ? ` · graded at ${money(f.label_usd)}` : ""}`, `<div class="panel-b">${barlist([row("Active at 2 h", f.p_y5, f.b0_y5), row("Active at 6 h" + (Y6_BASELINE ? " <small>simple baseline, not yet validated</small>" : Y6_NOTVAL ? " <small>not yet validated</small>" : ""), f.p_y6, f.b0_y6)], 1) + legend(["k-fill", "our forecast"], ["k-tick", "typical for this launchpad"])}
          <p class="note">${f.counted ? "It was recorded on Solana within 45 minutes of launch, so it counts in our record." : "It was recorded on Solana after the 45-minute deadline, so it is not graded."} ${DEF}</p></div>`)}
        ${panel("What happened", "", `<table class="tt"><tbody><tr><td>2 hours after launch</td><td>${yn(o.y5, "active", "no longer trading", f.t0 + 2.5 * H2)}</td></tr><tr><td>6 hours after launch</td><td>${yn(o.y6, "active", "no longer trading", f.t0 + 6.5 * H2)}</td></tr>
          <tr><td>Price within 2 hours</td><td>${o.r1 == null && o.r2 == null ? yn(null, "", "", f.t0 + 6.75 * H2) : `${yn(o.r1, "lost half or more", "did not halve", 0, true)} ${yn(o.r2, "at least doubled", "never doubled")}`}</td></tr>
          <tr><td>Price within 6 hours</td><td>${yn(o.r3, "tripled, then gave back over half", "no pump-and-dump pattern", f.t0 + 6.75 * H2, true)}</td></tr>
          <tr><td>7 days after launch</td><td>${o.y3 != null ? yn(o.y3, "active", "no longer trading") : in2 ? yn(null, "", "", f.t0 + 168 * H2 + 1800) : `<span class="tag" title="The 7-day check covers a fixed 2% sample of launches">not in the 7-day sample</span>`}</td></tr></tbody></table>`)}
      </div>
      ${(() => { const m = MKT[f.mint]; return m ? `<div class="section">${panel("Market now", `GeckoTerminal via the CoinGecko API, ${ago(m.at)}`, `<div class="kpis">
        <div><span>Price</span><strong>${m.price == null ? "–" : "$" + (m.price < 0.01 ? m.price.toPrecision(3) : m.price.toFixed(4))}</strong></div>
        <div><span>FDV</span><strong>${usd(m.fdv)}</strong><small>price × total supply</small></div>
        <div><span>Change, 1 h</span><strong>${chg(m.chg_h1)}</strong><small>24 h: ${chg(m.chg_h24)} (top pool)</small></div>
        <div><span>Volume, 24 h</span><strong>${usd(m.vol_h24)}</strong></div></div>`, "", `<span>A market snapshot, not our forecast. Not financial advice.</span>`)}</div>` : ""; })()}
      ${(() => { if (!f.life) return ""; const l = f.life, row = (name, w, px, res) => `<tr><td>${name}</td><td class="num">${lifeW(w)}</td><td class="num">${px == null ? "–" : chg(100 * px)}</td><td>${res}</td></tr>`;
        return `<div class="section">${panel("Activity over time", "each period we measured, then the last hour live", `<div class="scroll"><table class="tt"><thead><tr><th>Window</th><th>Traders · volume</th><th>Price</th><th>Result</th></tr></thead><tbody>
          ${row("First 15 minutes", l.m15, l.m15 && l.m15.ret, l.m15 && l.m15.off_high != null ? `<span class="small muted">${chg(100 * l.m15.off_high)} from its high at minute 15</span>` : "")}
          ${row("Hours 1–2", l.h2, l.h2 && l.h2.px, yn(o.y5, "active", "no longer trading", f.t0 + 2.5 * H2))}
          ${row("Hours 4–6", l.h6, l.h6 && l.h6.px, yn(o.y6, "active", "no longer trading", f.t0 + 6.5 * H2))}
          ${row("Hours 20–24", l.d1, null, l.d1 ? "" : `<span class="small muted">measured for a 2% sample only</span>`)}
          ${row("Day 7", l.d7, null, o.y3 != null ? yn(o.y3, "active", "no longer trading") : `<span class="small muted">${in2 ? "measured after day 7" : "not in the 7-day sample"}</span>`)}
          <tr><td>Last hour (live)</td><td colspan="3">${nv(f.mint)}</td></tr></tbody></table></div>`, "",
          `<span>Price: first 15 minutes vs the first trade; later windows vs minute 15. Traders in later windows exclude launch-block wallets. “+”: counting stopped once the strict bar (10 wallets, $2,000) was met.</span>`)}</div>`; })()}
      ${(() => { if (!clock || !f.life) return ""; const l = f.life, st = (w) => w.usd >= 1000 ? "k1" : w.usd > 0 ? "traded" : "quiet";
        const [cp, s] = l.h6 ? ["h6", st(l.h6)] : l.h2 ? ["h2", st(l.h2)] : ["m15", "live_at_15"], c = clock.table[cp][s];
        const said = { m15: "It was trading at minute 15", h2: { k1: "It had $1,000+ of volume in hours 1–2", traded: "It traded in hours 1–2, under $1,000", quiet: "It had no trades in hours 1–2" }[s],
                       h6: { k1: "It had $1,000+ of volume in hours 4–6", traded: "It traded in hours 4–6, under $1,000", quiet: "It had no trades in hours 4–6" }[s] }[cp];
        const cell = (x) => `<strong>${pct(x[0], 1)}</strong><small>range ${pct(x[1], 1)}–${pct(x[2], 1)} · ${int(x[3])} of ${int(x[4])}</small>`;
        return `<div class="section">${panel("Will it last?", `${said}. Of ${int(c.k1[4])} past launches in the same spot:`, `<div class="kpis">
          <div><span>$1,000+ volume in hours 12–16</span>${cell(c.k1)}</div><div><span>Any trade at all in hours 12–16</span>${cell(c.any)}</div></div>`, "",
          `<span>From 18 months of history, May 2025 to November 2026 (${int(clock.population)} launches that were trading at minute 15; volume from CoinGecko candles, no wallet count). Not a forecast for this token and not yet graded live. A single stray trade counts as “any trade”, so read the $1,000 line.</span>`)}</div>`; })()}
      ${(() => { const g = f.flags, tr = ((card.facts || {}).creator_flags || {}).track || {};
        if (!g) return `<div class="section" id="wallet-check">${panel("Launch wallet check", "first 15 minutes", `<p class="empty">Not computed yet for this launch.</p>`)}</div>`;
        const fs = { busy_wallet: "not linked: the launch wallet is a high-volume wallet", busy_funder: "not linked: funded by a high-volume wallet (an exchange or service)",
                     none: "no funder found", pending: "funder lookup pending", found: "funder found", no_wallet: "no trades in the first 15 minutes" }[g.funder_status] || g.funder_status;
        const rows = Object.keys(FLAG).map((k) => { const t = tr[k], on = g[k];
          return `<tr><td>${on ? telling(k) ? `<span class="tag warn">Warning</span>` : NOTED : `<span class="tag">Clear</span>`}</td><td>${on ? FLAG[k](g) : { f1_launch_heavy: "Launch wallet bought under half of early buying", f2_launch_sold_out: "Launch wallet did not sell out in 15 minutes", f3_concentrated: "Buying spread beyond 5 wallets", f4_repeat_launcher: `Launch wallet opened ${g.prior_launches} earlier launches in our sample`, f5_shared_funder: g.funder_status === "found" ? `Funder linked to ${g.funder_prior_launches} earlier sampled launches` : fs[0].toUpperCase() + fs.slice(1) }[k]}</td>
            <td class="r small muted">${t && t.shown ? `with this warning ${pct(t.with.rate, 1)} active at 2 h (${t.with.k} of ${t.with.n}); without ${pct(t.without.rate, 1)}` : "track record shown once 30 launches carry it"}</td></tr>`; }).join("");
        return `<div class="section" id="wallet-check">${panel("Launch wallet check", "how the first wallets traded in the first 15 minutes", `<div class="scroll"><table class="tt"><tbody>${rows}</tbody></table></div>`, "",
          `<span><strong>Warning</strong>: launches with it did measurably worse. <strong>Noted</strong>: it happened, but made no measurable difference. The launch wallet sent the first trade; it was the creator in 26 of 29 launches checked. Facts about trading, not about any person. Rules frozen on Solana before use.</span><a href="method.html#warnings">How it works${ICON.next}</a>`)}</div>`; })()}
      ${(() => { const g = f.flags; if (!g || g.h_prior == null) return "";
        const fr = (k, n) => n ? `${int(k)} <small>of ${int(n)}</small>` : "–";
        const ub = g.unbought_share, hs = g.handoff_status;
        const hand = { found: `Launch wallet sent the coin to ${int(g.handoff_n)} wallets in one transaction${g.handoff_sold ? ", and at least one of them sold in the first 15 minutes" : ""}`,
          none: "No supply split from the launch wallet in the first 15 minutes", too_busy: "Not checked: the launch wallet traded too often to read back to its launch",
          unavailable: "Not checked: Solana's public history was not reachable in time", pending: "Checking Solana now", not_looked: "Not checked (looked up live only, within 2 hours of launch)" }[hs] || "Not checked";
        const rows = [[g.f7_sold_unbought, ub == null ? "No sells in the first 15 minutes" : `${pct(ub, 0)} of the coins sold in the first 15 minutes came from wallets that never bought it`],
          [g.f8_handoff, hand]].map(([on, t]) => `<tr><td>${on ? NOTED : `<span class="tag">Clear</span>`}</td><td>${t}</td></tr>`).join("");
        return `<div class="section" id="wallet-history">${panel(`Launch wallet history${g.f6_factory ? ` <a class="tag warn fac" href="${facHref(g.wallet)}">Factory pattern</a>` : ""}`, "its earlier launches in our sample, as known at minute 15", `<div class="kpis">
          <div><span>Earlier launches</span><strong>${int(g.h_prior)}</strong><small>same launch wallet, 12% sample</small></div>
          <div><span>Graduated</span><strong>${fr(g.h_grad, g.h_prior)}</strong><small>sample average about 4%</small></div>
          <div><span>Fell 90%+ in 6 h</span><strong>${fr(g.h_fell90, g.h_r_n)}</strong><small>of those with a price result</small></div>
          <div><span>Active at 2 h</span><strong>${fr(g.h_y5, g.h_y5_n)}</strong><small>of those already graded</small></div></div>
          <div class="lw-line"><span class="muted">Launch wallet</span><span id="lw-name"></span>${addr(g.wallet, "launch wallet address")}${g.wallet ? `<a class="btn small" href="${facHref(g.f6_factory ? g.wallet : "")}">${g.f6_factory ? "All coins from this factory" : "Launch factories"}${ICON.next}</a>` : ""}</div>
          <div class="scroll"><table class="tt"><tbody>${rows}</tbody></table></div>`, "",
          `<span>Only results measured before this launch's minute 15 count. Rules frozen on Solana 12 Dec 2026, 10:16 UTC. Facts about trading, not about any person.</span><a href="factories.html">Launch factories${ICON.next}</a>`)}</div>`; })()}
      ${f.p_r2 != null ? `<div class="section">${panel("Chance of a price move", "our chance at minute 15", `<div class="panel-b">${barlist([row("Doubles within 2 h", f.p_r2, f.b0_r2), row("Halves within 2 h", f.p_r1, f.b0_r1)], 1)}</div>`)}</div>` : ""}
      ${(() => { const g = f.flags; if (!g || g.n_trades == null) return "";
        const kindT = { two_sided: "buys and sells about equal", buy_only: "buys only", sell_only: "sells only", mixed: "mostly one way" }[g.top_kind] || "–";
        const usd2 = (v) => v == null ? "–" : "$" + (v < 10 ? v.toFixed(2) : int(v));
        const rows = [[g.b2_mayhem && `<span class="tag">Mayhem</span>`, g.b2_mayhem ? `pump.fun's Mayhem Mode agent made ${pct(g.mayhem_share, 0)} of the trades and ${pct(g.mayhem_usd_share, 0)} of the volume` : "pump.fun's Mayhem Mode agent did not trade it"],
          [g.b1_bot_heavy && `<span class="tag warn">Bot volume</span>`, g.b1_bot_heavy ? `One wallet made ${pct(g.top_share, 0)} of the trades (${kindT}, ${usd2(g.top_avg_usd)} a trade)${g.top_is_launch ? ": the launch wallet" : ""}` : g.n_trades < 50 ? "Under 50 trades: not judged" : `No single wallet made 20% of the trades (top: ${pct(g.top_share, 0)})`]]
          .map(([on, t]) => `<tr><td>${on || `<span class="tag">Clear</span>`}</td><td>${t}</td></tr>`).join("");
        return `<div class="section" id="trading">${panel("Who made the trades", "first 15 minutes", `<div class="kpis">
          <div><span>Trades</span><strong>${int(g.n_trades)}</strong><small>first 15 minutes</small></div>
          <div><span>Mayhem agent</span><strong>${pct(g.mayhem_share, 0)}</strong><small>of trades; ${pct(g.mayhem_usd_share, 0)} of volume</small></div>
          <div><span>Busiest other wallet</span><strong>${pct(g.top_share, 0)}</strong><small>of trades; ${pct(g.top_usd_share, 0)} of volume</small></div>
          <div><span>Its trades</span><strong>${usd2(g.top_avg_usd)}</strong><small>average; ${kindT}</small></div></div>
          ${g.top_wallet ? `<div class="lw-line"><span class="muted">Busiest wallet</span>${addr(g.top_wallet, "busiest wallet address")}${g.top_is_launch ? `<span class="muted small">the launch wallet</span>` : `<a class="btn small" href="${botHref(g.top_wallet)}">See this bot${ICON.next}</a>`}</div>` : ""}
          <div class="scroll"><table class="tt"><tbody>${rows}</tbody></table></div>`, "",
          `<span>A high trade count can come from a single automated wallet. Rules frozen on Solana 13 Dec 2026, 14:28 UTC; facts about trading, not about any person.</span><a href="bots.html#busiest">Bots${ICON.next}</a>`)}</div>`; })()}
      <div class="section">${panel("Proof", `batch ${esc(f.batch_id)}`, `<div class="panel-b"><p class="small">Hash <span class="mono">${esc(f.batch_sha256 || "")}</span><br>${f.block_time ? "Recorded on Solana " + utc(f.block_time) + ", " : ""}${tx(f.memo_sig)}</p>${verifyBtn(f)}</div>`)}</div>`;
    if (PC && PC.f.mint === f.mint) { PC.f = f; drawPrice(); if (Date.now() / 1000 - PC.t1 > 120 && PC.t1 < f.t0 + 6.25 * 3600) priceChart(f); } else { PC = null; priceChart(f); }
    // the launch wallet's pump.fun name, when it is a listed factory (names are checked by hand, see factories.json)
    if (f.flags && f.flags.wallet && $("#lw-name")) get("factories.json").then((F) => { const x = (F.factories || []).find((y) => y.wallet === f.flags.wallet);
      if (x && x.pump_name) $("#lw-name").textContent = x.pump_name; }).catch(() => {});
  },
  // Track record now lives on the Proof page: called with the data it returns its two parts; opened directly it redirects.
  async track(card, T) {
    if (!card) { location.replace("scorecard.html" + (location.hash || "#record")); return; }
    // the record restarted with model v2 (7 Dec 2026): one record, under the current rule only
    const t = T, rule = `the $${int(T.rule_usd || 1000)} rule (model v2 onward)`, other = "";
    const since = t.since_utc ? new Date(t.since_utc * 1000).toUTCString().slice(5, 22) + " UTC" : "–";
    const kpi = `<div class="kpis">
      <div><span>Forecasts in this record</span><strong>${int(t.calls)}</strong><small>since ${since}</small></div>
      <div><span>Graded at 2 hours</span><strong>${int(t.graded_2h)}</strong><small>the rest are still inside their 2 hours</small></div>
      <div><span>Active at 2 h</span><strong>${int(t.still_trading_2h)}</strong><small>${pct(t.base_rate_2h, 1)} of graded forecasts</small></div>
      <div><span>On Solana before the outcome</span><strong>${int(t.calls)}</strong><small>every one, within 45 minutes of launch</small></div></div>`;
    const bands = barlist(t.bands.filter((b) => b.n).map((b) => ({ name: `We said ${b.band}`, sub: `${int(b.n)} forecasts, average ${pct(b.mean_forecast, 1)}`,
      v: b.rate || 0, lo: b.ci95 && b.ci95[0], hi: b.ci95 && b.ci95[1], tick: b.mean_forecast, text: pct(b.rate, 1), small: `${int(b.k)} of ${int(b.n)} active`,
      tip: `Forecasts we rated ${b.band}: ${b.k} of ${b.n} were active 2 hours after launch (${pct(b.rate, 1)}); we said ${pct(b.mean_forecast, 1)} on average` })), 1)
      + legend(["k-fill", "what happened"], ["k-tick", "what we said, on average"], CI);
    // newest day first; the scale always reaches the longest range, so no mark falls outside its bar
    const dayMax = Math.max(0.5, Math.ceil(10 * Math.max(...t.daily.map((d) => d.ci95 ? d.ci95[1] : 0))) / 10), today = new Date().toISOString().slice(0, 10);
    const daily = t.daily.length ? `<div class="day-scroll" tabindex="0" role="region" aria-label="Skill by day, newest first">${barlist(t.daily.slice().sort((a, b) => a.day < b.day ? 1 : -1).map((d) => { const v = d.brier_skill_vs_b0, c = d.ci95;
      return { name: new Date(d.day + "T00:00:00Z").toUTCString().slice(0, 11), sub: `${int(d.n)} graded forecasts, ${int(d.positives)} active${d.day === today ? " so far" : ""}`,
        v: Math.max(0, v || 0), lo: c ? Math.max(0, c[0]) : null, hi: c ? Math.max(0, c[1]) : null, dim: !c || c[0] <= 0,
        text: v == null ? "–" : (v >= 0 ? "+" : "") + v.toFixed(2), small: c ? `range ${c[0] < -1 ? "below -1" : c[0].toFixed(2)} to ${c[1].toFixed(2)}` : esc(d.note || "too few to measure"),
        tip: `Brier skill against the launchpad's typical rate: 0 is no better, 1 is perfect${c ? `. 95% range ${c[0].toFixed(2)} to ${c[1].toFixed(2)}` : ""}` }; }), dayMax, true)}</div>`
      + legend(CI, ["k-dim", "range includes zero"]) : `<p class="empty">The first day is still being graded.</p>`;
    const mini = (fs, empty) => fs.length ? `<div class="scroll"><table class="tt"><thead><tr><th data-col="Token">Coin</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th><th class="r">Chance, 2 h</th><th title="Graded by the rule shown: 5+ wallets and that much volume between hours 1 and 2">At 2 h (graded)</th><th class="hide-s c-now" title="Trades and volume in the last hour, live from GeckoTerminal. This is now, not at the graded mark">Now · last hour</th><th class="r nosort c-acts">Go to</th></tr></thead><tbody>
      ${fs.map((f) => { const o = f.outcome || {}; return `<tr><td>${tokCell(f)}</td>${pcell(f)}<td class="r num">${pct(f.p_y5)}</td><td>${graded(o.y5 ? 1 : 0, f.mint, "2 h", f.label_usd)}</td><td class="hide-s nw c-now">${nv(f.mint)}</td>
        <td class="c-acts">${acts(f, false, true)}</td></tr>`; }).join("")}</tbody></table></div>` : `<p class="empty">${empty}</p>`;
    const W = t.warnings || {};
    const warn = Object.keys(FLAG).filter((k) => W[k]).map((k) => { const x = W[k];
      return `<tr><td>${esc(SHORT[k][0].toUpperCase() + SHORT[k].slice(1))}</td><td class="r num">${x.of ? pct(x.fired / x.of, 0) : "–"}<div class="muted small">${int(x.fired)} of ${int(x.of)}</div></td>
        <td class="r num">${x.shown ? pct(x.with.rate, 1) : "–"}<div class="muted small">${x.shown ? `${x.with.k} of ${x.with.n}` : "fewer than 30"}</div></td>
        <td class="r num">${pct(x.without.rate, 1)}<div class="muted small">${x.without.k} of ${x.without.n}</div></td>
        <td>${telling(k) ? `<span class="tag warn">Clear effect</span>` : `<span class="tag">No clear effect</span>`}</td></tr>`; }).join("");
    return { a: `<div class="section" id="record">${panel("This record", `counted forecasts graded under ${rule}${other}`, kpi)}
      <div class="grid halves section">
        ${panel("Were our chances right?", "share active 2 hours after launch, by what we said", `<div class="panel-b">${bands}
          <p class="note">If our chances are accurate, each bar ends near its mark. For comparison, ${pct(t.base_rate_2h, 1)} of all graded launches were active.</p></div>`)}
        ${panel("Skill, day by day", "better than each launchpad's typical rate?", `<div class="panel-b">${daily}
          <p class="note">Skill (Brier score): how much closer our chances were than the launchpad's typical rate. 0 is no better, 1 is perfect. Grey means the range includes zero. Days are by launch date, UTC.</p></div>`)}
      </div></div>`, b: `
      <div class="section">${panel("Best forecasts", "our highest-rated forecasts that were active 6 hours (or 7 days) later", survivorTable(t.best || []))}</div>
      <div class="grid halves section">
        ${panel("Rated high, gone within 2 hours", "our most confident wrong forecasts", mini(t.missed_high || [], "No high-rated forecast has failed yet."))}
        ${panel("Rated low, active", "coins we gave a low chance that stayed active", mini(t.missed_low || [], "None yet."))}
      </div>
      <div class="section">${panel("Launch-wallet warnings", "how often each appeared, and the share active with and without it",
        warn ? `<div class="scroll"><table class="tt"><thead><tr><th>Warning</th><th class="r">Appeared on</th><th class="r">Active at 2 h, with it</th><th class="r">Without it</th><th>Effect</th></tr></thead><tbody>${warn}</tbody></table></div>` : `<p class="empty">Not enough graded launches yet.</p>`,
        "", `<span>Rules frozen on Solana before the first result. A clear effect means the 95% ranges do not overlap.</span><a href="method.html#warnings">How warnings work${ICON.next}</a>`)}</div>
      ${(() => { const S = ((card.facts || {}).creator_flags || {}).stability; if (!S) return "";
        const names = (S[Object.keys(S)[0]] || { slices: [] }).slices.map((r) => r.name);
        const cell = (r) => { const w = r.with, o = r.without, ok = w.n >= 20 && o.n >= 20, clear = ok && w.ci95 && o.ci95 && w.ci95[1] < o.ci95[0];
          return `<td class="r num" data-v="${ok ? w.rate - o.rate : 9}" title="with it: ${w.k} of ${w.n}; without: ${o.k} of ${o.n}${ok ? "" : " (fewer than 20 with it: not judged)"}">${ok ? `<strong class="${clear ? "down" : ""}">${pct(w.rate, 1)}</strong><div class="muted small">vs ${pct(o.rate, 1)}</div>` : `<span class="muted small">too few</span>`}</td>`; };
        const rows = Object.keys(FLAG).filter((k) => S[k]).map((k) => { const x = S[k];
          return `<tr><td>${esc(SHORT[k][0].toUpperCase() + SHORT[k].slice(1))}</td>${x.slices.map(cell).join("")}
            <td data-v="${x.judged ? x.clearly_worse_in / x.judged : -1}">${x.judged ? `<span class="tag ${x.clearly_worse_in === x.judged ? "warn" : ""}">${x.clearly_worse_in} of ${x.judged}</span>` : `<span class="muted small">–</span>`}</td></tr>`; }).join("");
        return `<div class="section">${panel("Does each warning hold up?", "the same comparison in separate groups of graded launches",
          `<div class="scroll"><table class="tt"><thead><tr><th>Warning</th>${names.map((n) => `<th class="r">${esc(n)}</th>`).join("")}<th title="slices where launches with it clearly did worse (95% ranges apart)">Holds in</th></tr></thead><tbody>${rows}</tbody></table></div>`,
          "", `<span>Red: launches with the warning clearly did worse in that slice (95% ranges apart). A slice is judged only when 20+ launches carry the warning. Recomputed on every update.</span>`)}</div>`; })()}
      ${(() => { const P = (card.facts || {}).pairing; if (!P) return "";
        const by = P.by_pairing, g = P.graduated_24h_among_live_at_15min, since = new Date(P.since_utc * 1000).toUTCString().slice(5, 16);
        const row = (k, name) => `<tr><td>${name}</td><td class="r num">${int(by[k].launches)}<div class="muted small">${pct(by[k].share, 1)} of launches</div></td>
          <td class="r num">${g[k].n ? pct(g[k].rate, 1) : "–"}<div class="muted small">${int(g[k].k)} of ${int(g[k].n)}${g[k].ci95 ? `, range ${pct(g[k].ci95[0], 1)} to ${pct(g[k].ci95[1], 1)}` : ""}</div></td></tr>`;
        return `<div class="section">${panel("What pump.fun curves are paired to", `every pump.fun launch since ${since}`, `<div class="scroll"><table class="tt"><thead><tr><th>Curve paired to</th><th class="r">Launches</th><th class="r">Graduated within 24 h</th></tr></thead>
          <tbody>${row("SOL", "SOL")}${row("token", "Another coin")}${row("USDC", "USDC")}</tbody></table></div>`, "",
          `<span>Launch counts cover every pump.fun launch in GeckoTerminal's index. Graduation counts our 12% sample, among launches active at 15 minutes, from pump.fun's own completed flag. Examples paired to another coin: ${P.examples_token_paired.slice(0, 3).map((m, i) => `<a href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(m)}" target="_blank" rel="noopener">${i + 1}</a>`).join(", ")}. Recompute it: <a href="https://github.com/owaisahmad870/hatchcast/blob/main/lt/pairing.py" target="_blank" rel="noopener">lt/pairing.py</a>.</span>`)}</div>`; })()}
` };
  },
  async search() {
    const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
    // a pasted link (pump.fun/coin/<mint>, GeckoTerminal, Solscan...) becomes its address
    const mintOf = (s) => { if (ADDR.test(s)) return s; const m = /[/:=]/.test(s) && s.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/); return m ? m[0] : s; };
    // An address outside our sample: the reader's browser asks GeckoTerminal's public API directly (no key, none of our
    // budget). Nothing here is a Hatchcast forecast; the sample rule (sha256(mint) % 100 < 12) is frozen and never bent.
    const gtSnap = async (mint) => {
      const box = () => { const b = document.getElementById("gtsnap"); return b && b.dataset.mint === mint ? b : null; };
      let bucket = null; const b0 = box();
      try { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(mint)));
        bucket = Number(BigInt("0x" + [...h].map((b) => b.toString(16).padStart(2, "0")).join("")) % 100n); } catch (e) { /* older browser: skip the reason */ }
      let d = null;
      try { const r = await gtFetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`, { headers: { Accept: "application/json" } });
        if (r.ok) d = await r.json(); } catch (e) { /* network or rate limit: say so below */ }
      const b = box(); if (!b) return;
      const a = d && d.data && d.data.attributes, pools = ((d && d.included) || []).filter((p) => p.type === "pool");
      const born = pools.map((p) => Date.parse(p.attributes.pool_created_at) / 1000).filter((x) => x > 0);
      const t0 = born.length ? Math.min(...born) : null, old = t0 && Date.now() / 1000 - t0 > 86400;
      const sampled = b0 && b0.dataset.sampled;
      const why = sampled ? "This coin is in our 12% sample: our forecast on it is in the table above."
        : bucket == null ? "Hatchcast forecasts a fixed 12% of launches, chosen by a hash of the token address so nobody picks them."
        : bucket >= 12 ? "Hatchcast forecasts a fixed 12% of launches, chosen by a hash of the token address so nobody picks them. This address falls outside that 12%."
        : old ? "This address is in our 12% sample, but it launched more than 24 hours ago and search covers the last 24 hours. Its forecast, if it had one, is in the full record on the Proof page."
        : "This address is in our 12% sample but not in the index yet. New launches appear here about 15 minutes after their first trade; try again shortly.";
      const links = acts({ mint, dex: mint.endsWith("pump") ? "pump-fun" : "" }, true);
      if (!a) { b.innerHTML = `<p class="empty">${why}<br><br>GeckoTerminal has no data for this address right now, or could not be reached.<br><br>${links}</p>`; return; }
      const n = (x) => x == null || x === "" ? null : Number(x), lp = a.launchpad_details || {};
      const price = n(a.price_usd), cell = (k, v, s) => `<div><span>${k}</span><strong>${v}</strong>${s ? `<small>${s}</small>` : ""}</div>`;
      // "right now": the busiest pool's trader counts, and liquidity across the listed pools
      const main = pools.slice().sort((x, y) => (n(y.attributes.volume_usd && y.attributes.volume_usd.h24) || 0) - (n(x.attributes.volume_usd && x.attributes.volume_usd.h24) || 0))[0];
      const tx = (main && main.attributes.transactions) || {}, h1 = tx.h1 || {}, h24 = tx.h24 || {};
      const fdv = n(a.fdv_usd), liq = pools.reduce((s, p) => s + (n(p.attributes.reserve_in_usd) || 0), 0), vol24 = main ? n(main.attributes.volume_usd.h24) : null;
      const S = { mint, name: a.name || "Unnamed", sym: a.symbol || "", fdv, t0, grad: lp.completed, t1: h1.unique_traders, b1: h1.buyers, s1: h1.sellers,
        t24: h24.unique_traders, b24: h24.buyers, s24: h24.sellers, vpt: vol24 != null && h24.unique_traders ? vol24 / h24.unique_traders : null, liqPct: fdv ? liq / fdv : null, liq, pc: null };
      const nowRow = main ? `<p class="small muted" style="margin:14px 0 6px">Right now, on its busiest pool (${esc(main.attributes.name)}):</p>
        <div class="kpis">${cell("Traders, last hour", int(S.t1), `${int(S.b1)} buying · ${int(S.s1)} selling`)}${cell("Traders, 24 h", int(S.t24), `${int(S.b24)} buying · ${int(S.s24)} selling`)}
          ${cell("Volume per trader, 24 h", usd(S.vpt))}${cell("Liquidity", S.liqPct == null ? "–" : pct(S.liqPct, 1), `${usd(liq)} in pool reserves (both sides) vs market cap`)}</div>` : "";
      b.innerHTML = `<p class="muted small">${why}${sampled ? "" : " So there is no forecast here, only GeckoTerminal's live market for it."}</p>
        <h3>Call Check: ${esc(a.name || "Unnamed")} <span class="muted">${esc(a.symbol || "")}</span></h3>
        <div class="kpis">${cell("Price", price == null ? "–" : "$" + (price < 1 ? price.toPrecision(3) : price.toFixed(2)))}${cell("FDV", usd(n(a.fdv_usd)))}
          ${cell("Volume, 24 h", usd(n(a.volume_usd && a.volume_usd.h24)))}${cell("Oldest pool listed", t0 ? ago(t0) : "–", t0 ? utc(t0) : "")}</div>${nowRow}
        ${lp.completed != null ? `<p class="small">${lp.completed ? `<span class="tag hit">Graduated</span> ${lp.completed_at ? "at " + utc(Date.parse(lp.completed_at) / 1000) : ""}` : `<span class="tag open">On its bonding curve</span> ${lp.graduation_percentage != null ? Math.round(lp.graduation_percentage) + "% of the way" : ""}`}</p>` : ""}
        ${pools.length ? `<div class="scroll"><table class="tt"><thead><tr><th>Pool</th><th>Exchange</th><th class="r">Liquidity</th><th class="r">Opened</th></tr></thead><tbody>${pools.map((p) => { const pa = p.attributes, dx = p.relationships && p.relationships.dex && p.relationships.dex.data;
          return `<tr><td>${esc(pa.name)}</td><td>${esc(dx ? dx.id : "")}</td><td class="r">${usd(n(pa.reserve_in_usd))}</td><td class="r small">${utc(Date.parse(pa.pool_created_at) / 1000)}</td></tr>`; }).join("")}</tbody></table></div>` : ""}
        <p class="muted small">Live from GeckoTerminal, read ${utc(Date.now() / 1000)}. Not a Hatchcast forecast; not financial advice.</p>${links}
        <div class="tools" style="margin-top:12px"><button class="btn small primary" type="button" id="sh-card">Share card</button><button class="btn small" type="button" id="sh-link">Copy link</button><span class="small muted" id="sh-msg" aria-live="polite"></span></div>
        <div id="pcheck"><p class="muted small">Checking its first 15 minutes…</p></div>`;
      $("#sh-link").onclick = async () => { try { await navigator.clipboard.writeText(`${location.origin}/search.html?q=${mint}`); $("#sh-msg").textContent = "Link copied."; } catch (e) { $("#sh-msg").textContent = "Copy failed: select the address bar instead."; } };
      $("#sh-card").onclick = () => shareCard(S).catch(() => { $("#sh-msg").textContent = "Could not make the card in this browser."; });
      const pc = await patternCheck(mint, pools, Date.now() / 1000), pb = box() && document.getElementById("pcheck"); if (!pb) return;
      S.pc = pc;
      const hhmm = (s) => new Date(s * 1000).toISOString().slice(11, 16);
      const msg = { nopool: "", young: `Its first 15 minutes end at ${pc.T ? hhmm(pc.T) : ""} UTC. Search again after that to see how it traded.`,
        old: "It launched more than 24 hours ago, and GeckoTerminal's free trade feed no longer holds its first 15 minutes.",
        busy: `Its first 15 minutes can't be checked any more. GeckoTerminal's free trade feed keeps only each pool's latest 300 trades, and its ${esc(pc.pool || "")} pool has traded 300+ times since ${pc.since ? hhmm(pc.since) + " UTC" : "then"}, so its earliest trades are gone. A coin can be checked from minute 15 until it gets that busy.`,
        error: "GeckoTerminal's trade feed could not be reached (it allows about 30 requests a minute per visitor). Try again shortly." }[pc.status];
      const head = `<h3>How it traded in its first 15 minutes</h3>`;
      if (pc.status !== "ok") { pb.innerHTML = msg ? head + `<p class="muted small">${msg}</p>` : ""; return; }
      if (!pc.n) { pb.innerHTML = head + `<p class="muted small">No trades in its first 15 minutes.</p>`; return; }
      const pctx = (x) => x == null ? "–" : pct(x, 0);
      const rows = [["f3_concentrated", "Top 5 wallets made 80%+ of buying", pctx(pc.top5) + " of buying"],
                    ["f1_launch_heavy", "Launch wallet bought half or more of early buying", pctx(pc.share) + " of tokens bought"],
                    ["f2_launch_sold_out", "Launch wallet sold out within 15 minutes", pc.kept == null ? "bought none" : pctx(Math.max(0, pc.kept)) + " kept"]]
        .map(([k, label, val]) => { const t = TRACK[k], yes = pc[k];
          const rec = t && t.shown ? `with it ${pct(t.with.rate, 1)} active at 2 h (${int(t.with.k)} of ${int(t.with.n)}); without ${pct(t.without.rate, 1)}${telling(k) ? "" : ". No measurable difference"}` : "track record shown once 30 sampled launches have it";
          return `<tr><td>${label}</td><td class="r"><strong class="${yes && telling(k) ? "down" : ""}">${yes ? "Yes" : "No"}</strong><div class="small muted">${val}</div></td><td class="small muted">${rec}</td></tr>`; }).join("");
      pb.innerHTML = head + `<p class="muted small">From ${int(pc.n)} trades by ${int(pc.buyers)} buying wallets, ${utc(pc.t0)} to ${hhmm(pc.t0 + T15)} UTC, using the same frozen rules as our sampled launches.
          ${pc.live ? "" : " It had no trade in its last 5 of those minutes, so it was already quiet; the records below are for launches active at minute 15."}</p>
        <div class="scroll"><table class="tt"><thead><tr><th>Pattern</th><th class="r">This coin</th><th>How sampled launches with it did</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="muted small">Launch wallet = the sender of its first trade, usually the creator. A description of trading, not of anyone's intent. Instant check in your browser from GeckoTerminal's free data: not a forecast, not on-chain, not graded.</p>`;
    };
    const [card, idx, themes] = await Promise.all([get("scorecard.json"), get("search.json"), get("themes.json").catch(() => null), loadMarket()]);
    shell("search", false, idx.updated, card);
    setThemes(themes);
    const q0 = (new URLSearchParams(location.search).get("q") || "").trim();
    $("#main").innerHTML = `<div class="page-h"><div><h1>Search</h1><p class="lede">Find a word, a narrative or a coin across every launch we sampled in the last 24 hours.</p></div></div>
      <form class="panel sform" id="sform" role="search" onsubmit="return false"><input id="sq" type="search" value="${esc(q0)}" placeholder="quantum, cat, $SYMBOL, or a token address" autocomplete="off" aria-label="Search"><button class="btn primary" type="submit">Search</button></form>
      <div id="sres"></div>`;
    const decode = decodeRow(idx), tag0 = new URLSearchParams(location.search).get("tag");
    let tag = Object.hasOwn(TAGF, tag0 || "") ? tag0 : "";
    const draw = () => {
      const q = mintOf($("#sq").value.trim()), ql = q.toLowerCase().replace(/^\$/, "");
      if (q !== $("#sq").value.trim()) $("#sq").value = q;
      history.replaceState(null, "", location.pathname + (q ? "?q=" + encodeURIComponent(q) + (tag ? "&tag=" + tag : "") : ""));
      if (ql.length < 2) { $("#sres").innerHTML = `<p class="empty">Type at least two letters.</p>`; return; }
      const words = Object.values(THEMES).filter((t) => t.theme.includes(ql) || ql.includes(t.theme)).sort((a, b) => b.launches_24h - a.launches_24h).slice(0, 8);
      // a tag filter counts the word as Narratives does (whole word), so the two pages show the same number
      const coins = idx.rows.map(decode).filter((c) => tag ? c.flags[tag] && wordsOf(c).includes(ql) : c.mint.toLowerCase() === ql || `${c.name || ""} ${c.symbol || ""}`.toLowerCase().includes(ql));
      const live = coins.filter((c) => c.live), gradedC = live.filter((c) => c.y5 != null), alive = gradedC.filter((c) => c.y5 === 1);
      const warned = live.filter((c) => raised(c.flags).some(telling));
      const sum = `<div class="kpis"><div><span>Sampled launches, 24 h</span><strong>${int(coins.length)}</strong><small>names or symbols matching "${esc(q)}"</small></div>
        <div><span>Active at 15 min</span><strong>${coins.length ? pct(live.length / coins.length, 0) : "–"}</strong><small>${int(live.length)} of ${int(coins.length)}</small></div>
        <div><span>Active at 2 h</span><strong>${gradedC.length ? pct(alive.length / gradedC.length, 0) : "–"}</strong><small>${int(alive.length)} of ${int(gradedC.length)} graded so far, at ${money(card.label_usd || 500)}</small></div>
        <div><span>With a warning</span><strong class="${warned.length ? "down" : ""}">${live.length ? pct(warned.length / live.length, 0) : "–"}</strong><small>${int(warned.length)} of ${int(live.length)} active at 15 min</small></div></div>`;
      const wordList = words.length ? `<ul class="nar">${words.map((t) => `<li><div class="w"><a class="stretch" href="search.html?q=${encodeURIComponent(t.theme)}" title="See every sampled launch with “${esc(t.theme)}” in its name, last 24 h"><span>${esc(t.theme)}</span></a><span class="tag state-${esc(t.state)}">${esc(t.state)}</span>${oneTag(t)}</div>
          <div class="x">${int(t.launches_24h)}<div class="n">launches, 24 h${t.launches_prior_72h ? ` · ${Math.round(t.lift_vs_own_history)}× usual` : " · new word"}</div></div>
          <div class="ex">${esc(t.examples.slice(0, 3).join(" · "))}</div>${themeWarnLine(t) ? `<div class="ex">${themeWarnLine(t)}</div>` : ""}</li>`).join("")}</ul>`
        : `<p class="empty">No tracked narrative matches "${esc(q)}". Narratives are words used in 15+ launches a day.</p>`;
      const order = coins.slice().sort((a, b) => (b.live - a.live) || ((b.p_y5 ?? -1) - (a.p_y5 ?? -1)) || (b.t0 - a.t0)).slice(0, 100);
      const out = (c) => c.y5 === 1 || c.y5 === 0 ? graded(c.y5, c.mint, "2 h", card.label_usd) : c.live ? (c.t0 + 7200 > Date.now() / 1000 ? `<span class="tag open">Open</span>` : `<span class="tag open">Grading</span>`) : `<span class="tag">Quiet by 15 min</span>`;
      const table = order.length ? `<div class="scroll"><table class="tt"><thead><tr><th data-col="Token">Coin</th><th class="r" title="Our model's chance that this coin has 5+ wallets and $1,000 of volume in the hour before its 2-hour mark, scored from 64 signals in its first 15 minutes: trading activity, who's buying, the launch wallet, the price path and market context.">Chance at 2 h</th><th>Status</th><th class="r c-ps" data-col="Price since launch" title="${PS_TIP}">Price<br>since launch</th><th class="r hide-s c-fdv">FDV · 1 h</th><th class="r nosort c-acts">Go to</th></tr></thead><tbody>
        ${order.map((c) => `<tr><td>${tokCell(c)}</td><td class="r">${c.p_y5 != null ? `<strong>${pct(c.p_y5)}</strong>` : `<span class="muted small">${c.live ? "not sampled for a forecast" : "no forecast: quiet by 15 min"}</span>`}</td>
          <td>${out(c)}</td>${pcell(c)}<td class="r hide-s c-fdv">${mcell(c)}</td><td class="c-acts">${acts(c, false, true)}</td></tr>`).join("")}</tbody></table></div>${ADDR.test(q) ? `<div id="gtsnap" data-mint="${esc(q)}" data-sampled="1"><p class="empty">Loading its Call Check…</p></div>` : ""}`
        : ADDR.test(q)      // a token address we did not sample: say why, and show its live market from GeckoTerminal
          ? `<div id="gtsnap" data-mint="${esc(q)}"><p class="empty">Hatchcast has no forecast on this address. Loading its live market from GeckoTerminal…</p></div>`
          : `<p class="empty">No launch in our 24-hour sample matches "${esc(q)}".</p>`;
      $("#sres").innerHTML = `<div class="section">${panel(`Results for "${esc(q)}"`, "12% sample of all launches, last 24 hours", sum)}</div>
        <div class="grid split section">${panel("Coins", (tag ? `${TAGF[tag]} only, ` : "") + (order.length < coins.length ? `top ${order.length} of ${coins.length}` : `${coins.length} found`), table, tag ? `<div class="tools"><button class="btn small" type="button" id="untag">Clear “${TAGF[tag]}”</button></div>` : "",
            `<span>${DEF} Warnings show only where launches with them measurably did worse.</span>`)}
          ${panel("Narratives", "words in coin names", wordList, "", `<a href="themes.html">All narratives${ICON.next}</a>`)}</div>`;
      const ut = $("#untag"); if (ut) ut.onclick = () => { tag = ""; draw(); };
      if (ADDR.test(q)) gtSnap(q);
    };
    $("#sform").addEventListener("submit", draw);
    let tmr; $("#sq").addEventListener("input", () => { tag = ""; clearTimeout(tmr); tmr = setTimeout(draw, 250); });
    if (q0) draw(); else $("#sres").innerHTML = `<p class="empty">Try a word from today's narratives, like ${Object.values(THEMES).slice(0, 3).map((t) => `<a href="search.html?q=${encodeURIComponent(t.theme)}">${esc(t.theme)}</a>`).join(", ")}.</p>`;
    $("#sq").focus();
  },
  async method() { const card = await get("scorecard.json").catch(() => ({ models: {} })); shell("method", false, card.updated, card); drawSignals(); },
};
// ---- Method page: what moves the model's chance (data/signals.json, lt/signals.py) ----
const SIG = { price_T: "Price at minute 15", buy_usd_median: "Typical buy size", net_usd: "Net money in", buy_usd: "Total buying", ret_t0_T: "Price change since launch", ret_last5: "Price change, last 5 min",
  buy_usd_p90: "Largest buys (top 10%)", accel: "Trading speeding up", trades_per_min_0_5: "Trades/min, first 5 min", trades_per_min_5_15: "Trades/min, 5 to 15 min", last5_vol_share: "Volume share, last 5 min", net_sol_in: "Net SOL in",
  dev_buy_usd: "Launch wallet's own buy", buy_size_gini: "Uneven buy sizes", realized_vol: "Price swings", sym_len: "Ticker length", flipper_share_min1: "Quick flippers, minute 1", sol_ret_24h: "SOL move, 24 h",
  sol_ret_1h: "SOL move, 1 h", top5_buyer_share: "Top 5 buyers' share", max_same_block_buyers: "Most buyers in one block" };
const sigName = (k) => esc(SIG[k] || k.replace(/_/g, " "));
const SIG_UP = "#257de0", SIG_DN = "#ec4647", SIG_MIX = "#9c9c9c", SIG_RAMP = ["#e4defc", "#d3c9f9", "#c2b4f6", "#b09ef2", "#9887ef", "#836ce9", "#6a4ce2", "#5a3ec4", "#4a32a3", "#3b2684"];
async function drawSignals() {
  const el = $("#sig-charts"); if (!el) return; let D;
  try { D = await get("signals.json"); } catch (e) { el.innerHTML = `<p class="muted small">The charts did not load. Try again shortly.</p>`; return; }
  const day = (t) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  $("#sig-n").textContent = `: ${int(D.n)} of them, for coins launched from ${day(D.from)} to ${day(D.to)}`;
  const W = 960, L = 270, R = 900, tx = (x, y, t, an = "start", size = 13, v = "--muted") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${an}" font-size="${size}" style="fill:var(${v})">${t}</text>`;
  const grid = (x, h, zero) => `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="6" y2="${h}" style="stroke:var(${zero ? "--muted" : "--line"})"/>`;
  const box = (h, label, body) => `<div class="scroll"><svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${label}" style="width:100%;height:auto;font-family:var(--font)">${body}</svg></div>`;
  const key = (c, t) => `<span style="display:inline-flex;align-items:center;gap:6px;margin-right:16px"><i style="display:inline-block;width:11px;height:11px;border-radius:2px;background:${c}"></i>${t}</span>`;
  const col = (d) => (d || 0) > 0.3 ? SIG_UP : (d || 0) < -0.3 ? SIG_DN : SIG_MIX, S = D.signals, dn = (s) => col(s.direction) === SIG_DN;
  // 1: share of the model's total weight; a signal whose higher values lower the chance points left
  const most = (f) => Math.max(0, ...S.filter(f).map((s) => 100 * s.share)), up = 2 * Math.ceil(most((s) => !dn(s)) / 2 + 0.5), low = -2 * Math.ceil(most(dn) / 2 + 0.5), k = (R - L) / (up - low), mid = L - low * k, h1 = 8 + S.length * 28;
  let b = ""; for (let t = low; t <= up; t += 2) b += grid(mid + t * k, h1, !t) + tx(mid + t * k, h1 + 18, Math.abs(t) + "%", "middle");
  b += tx(mid - 10, h1 + 38, "← lowers the chance", "end") + tx(mid + 10, h1 + 38, "raises the chance →");
  S.forEach((s, i) => { const y = 13 + i * 28, v = 100 * s.share, w = v * k, neg = dn(s), x = neg ? mid - w : mid, c = col(s.direction);
    b += tx(L - 10, y + 13, sigName(s.key), "end", 14, "--ink") + `<g><title>${sigName(s.key)}: ${v.toFixed(1)}% of the model's total SHAP weight. ${c === SIG_UP ? "Higher values raise the chance" : neg ? "Higher values lower the chance" : "Mixed: it depends on the coin"}.</title><rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="18" rx="2" fill="${c}"/></g>`
      + tx(neg ? x - 6 : x + w + 6, y + 13, v.toFixed(1) + "%", neg ? "end" : "start", 13, "--ink-2"); });
  // 2: one dot per sampled forecast; pushes beyond the axis sit on its edge
  const Q = S.filter((s) => s.dots), lo = -0.6, hi = 1.3, xs = (v) => L + 20 + (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo) * (R - L - 20), h2 = 10 + Q.length * 46;
  let d = [-0.5, 0, 0.5, 1].map((v) => grid(xs(v), h2, !v) + tx(xs(v), h2 + 20, (v > 0 ? "+" : "") + v, "middle")).join("") + tx(xs(0), h2 + 40, "push on the 2-hour chance (log-odds) →", "middle");
  Q.forEach((s, i) => { const cy = 33 + i * 46; d += tx(L - 10, cy + 5, sigName(s.key), "end", 14, "--ink") + `<g><title>${sigName(s.key)}: one dot per forecast. Light = low value for this signal, deep purple = high.</title>`
    + s.dots.map(([p, q], n) => `<circle cx="${xs(p).toFixed(1)}" cy="${(cy + ((n * 0.618034) % 1 - 0.5) * 29).toFixed(1)}" r="3" fill="${q == null ? SIG_MIX : SIG_RAMP[Math.min(9, Math.floor(q * 10))]}" opacity=".9"/>`).join("") + "</g>"; });
  el.innerHTML = `<figure class="chart-fig"><figcaption><strong>1 · Which signals move the 2-hour chance, and which way.</strong> Share of total SHAP weight, ${int(D.n)} forecasts. Updated ${esc(D.updated.slice(0, 16).replace("T", " "))} UTC, every 6 hours.</figcaption>
    <p class="small muted chart-key">${key(SIG_UP, "Higher value raises the chance")}${key(SIG_DN, "Higher value lowers the chance")}${key(SIG_MIX, "Mixed (depends on the coin)")}</p>${box(h1 + 48, "Which signals move the 2-hour chance, and which way", b)}
    <p class="small muted">A blue signal also lowers the chance when its value is low, and a red one raises it. ${D.count ? `These are the ${S.length} strongest of ${int(D.count.total)} signals: across all of them, higher values raise the chance for ${int(D.count.raise)}, lower it for ${int(D.count.lower)} and are mixed for ${int(D.count.mixed)}. ${pct(D.count.pushed_down, 0)} of the total push on our forecasts was downwards.` : ""}</p></figure>
    <figure class="chart-fig"><figcaption><strong>2 · How each forecast was pushed.</strong> Each dot is one forecast (${int(Q[0] ? Q[0].dots.length : 0)} sampled per signal). Right = pushed the chance up. Colour = the signal's value for that coin.</figcaption>
    <p class="small muted chart-key">Signal value: <span style="display:inline-flex;gap:2px;vertical-align:-1px;margin:0 6px">${SIG_RAMP.map((c) => `<i style="display:inline-block;width:11px;height:11px;border-radius:2px;background:${c}"></i>`).join("")}</span> low → high</p>${box(h2 + 50, "How each forecast was pushed: one dot per forecast, coloured by the signal's value", d)}</figure>`;
}
const page = document.body.dataset.page;
pages[page]().then(async () => { markFresh(); land(); await liveMarket(); liveNet(); liveWatch(); liveTop(); }).catch((e) => { $("#main").innerHTML = `<h1 class="long">The numbers did not load.</h1><p class="lede">They are published every few minutes. Try again shortly.</p><p class="muted small">${esc(e.message)}</p>`; });
