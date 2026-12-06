// Hatchcast site. Static: every number on these pages is read from JSON the pipeline publishes on the data branch.
const REPO = "owaisahmad870/hatchcast";
// Local preview only: on localhost the pages read ./_data/ (a copy made by the developer). Never a URL parameter,
// so a link can never make this site show someone else's numbers.
const DATA = ["localhost", "127.0.0.1"].includes(location.hostname) ? "_data/" : `https://raw.githubusercontent.com/${REPO}/data/`;
const RPC = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const WALLET = "2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
  el.innerHTML = late ? `<b>Delayed</b>Last update ${mins(age)} ago. Updates usually arrive every ${mins(every)}.`
    : `<b>Live</b>Updated ${mins(age)} ago. ${next > 0.5 ? "Next in about " + mins(next) + "." : "Next update due now."}`;
  el.classList.toggle("late", late);
  const c = $("#clock"); if (c) c.textContent = new Date().toISOString().slice(11, 16) + " UTC";
}
setInterval(status, 15000);
// When new data is published the page redraws itself in place, keeping the reader's scroll position.
setInterval(async () => {
  if (document.hidden || !STATE) return;
  try {
    const d = await (await fetch(DATA + "scorecard.json?v=" + Date.now())).json();
    if (Date.parse(d.updated) > STATE.updated) { const y = scrollY; await pages[page](); scrollTo(0, y); }
  } catch (e) { /* keep showing what we have */ }
}, 60000);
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
const mcell = (f) => { const m = MKT[f.mint]; if (!m) return `<span class="muted">–</span>`;
  return `<div class="mk" title="FDV (price × supply) and 1-hour price change of the top pool, ${ago(m.at)}"><strong>${usd(m.fdv)}</strong><small>${chg(m.chg_h1)}</small></div>`; };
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
  out: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M17 14v5H5V7h5"/></svg>` };
// Outbound links: pump.fun only for pump.fun launches; GeckoTerminal for every token; the forecast's memo on Solscan.
const acts = (f, full) => `<div class="acts">${f.dex === "pump-fun" ? `<a class="act pump" href="https://pump.fun/coin/${encodeURIComponent(f.mint)}" target="_blank" rel="noopener" title="Open ${esc(f.symbol || "this token")} on pump.fun"><img src="${LOGO["pump-fun"]}" alt=""><span class="lbl">pump.fun</span></a>` : ""}
  <a class="act" href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(f.mint)}" target="_blank" rel="noopener" title="Price chart on GeckoTerminal">${ICON.chart}<span class="lbl">${full ? "GeckoTerminal" : "Chart"}</span></a>
  ${f.memo_sig ? `<a class="act" href="https://solscan.io/tx/${encodeURIComponent(f.memo_sig)}" target="_blank" rel="noopener" title="This forecast's memo on Solana, written before the outcome" aria-label="Forecast memo on Solana">${ICON.proof}${full ? "Memo on Solana" : ""}</a>` : ""}</div>`;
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
const raised = (g) => g ? Object.keys(FLAG).filter((k) => g[k]) : [];
// Narratives: the share of a word's sampled launches (24 h, at least 30) carrying each warning, tagged only where the
// share's 95% range lies wholly above the share across all launches, and only for warnings with a measured effect.
const SHORT = { f1_launch_heavy: "launch wallet bought half or more early", f2_launch_sold_out: "launch wallet sold out in 15 min",
  f3_concentrated: "top 5 wallets made 80%+ of buying", f4_repeat_launcher: "repeat launch wallet", f5_shared_funder: "shared funder" };
let THEMES = {}, WARN_BASE = null;
const setThemes = (t) => { THEMES = {}; WARN_BASE = (t && t.warnings_all_launches) || null;
  ((t && t.surging) || []).concat((t && t.biggest) || []).forEach((x) => { if (!THEMES[x.theme]) THEMES[x.theme] = x; }); };
const themeWarn = (x) => { const w = x && x.warnings; if (!w || !WARN_BASE) return [];
  return Object.keys(SHORT).filter((k) => telling(k) && w[k] && w[k].ci95 && WARN_BASE[k] && WARN_BASE[k].rate != null && w[k].ci95[0] > WARN_BASE[k].rate); };
const themeTagsWarn = (x) => themeWarn(x).map((k) => `<span class="tag warn" title="All launches: ${pct(WARN_BASE[k].rate, 0)}. Based on ${x.warnings.n} sampled launches in 24 h.">${pct(x.warnings[k].rate, 0)} of launches: ${SHORT[k]}</span>`).join(" ");
const warnTag = (f) => { const r = raised(f.flags).filter(telling); return r.length ? `<span class="tag warn" title="${esc(r.map((k) => FLAG[k](f.flags)).join("; "))}">${r.length} warning${r.length > 1 ? "s" : ""}</span>` : ""; };
const tokCell = (f) => `<div class="tok">${avatar(f)}<div class="nm"><div><a href="t.html?mint=${encodeURIComponent(f.mint)}">${esc(f.name || short(f.mint))}</a>${f.symbol ? `<span class="sym">${esc(f.symbol)}</span>` : ""}</div>
  <div class="sub" title="${pad(f.dex)}">${padIcon(f.dex)}<span class="hide-s">${pad(f.dex)} ·</span> ${ago(f.t0)} ${warnTag(f)}</div></div></div>`;
const odds = (p, typical) => `<div class="odds"><div class="track" role="img" aria-label="chance ${pct(p)}, typical ${pct(typical)}" title="our forecast ${pct(p)}; typical for this launchpad ${pct(typical)}"><div class="fill" style="width:${w(p || 0)}%"></div>${typical != null ? `<div class="tick" style="left:calc(${w(typical)}% - 1px)"></div>` : ""}</div><strong${typical && p / typical >= 3 ? ' class="hi"' : ""}>${pct(p)}</strong></div>`;
const mult = (p, b) => { if (!b || p == null) return `<span class="mult">–</span>`; const m = p / b; return `<span class="mult${m >= 3 ? " hi" : ""}" title="our forecast divided by the launchpad's typical rate">${m >= 10 ? Math.round(m) : m.toFixed(1)}×</span>`; };
// Status of the 2-hour call: open (outcome pending) with the time left, or what happened.
const state = (f) => { const y = (f.outcome || {}).y5;
  if (y === 1) return `<span class="tag hit">Still trading</span>`;
  if (y === 0) return `<span class="tag miss">Gone</span>`;
  const left = Math.round((f.t0 + 7200 - Date.now() / 1000) / 60);
  return left > 0 ? `<span class="tag open" title="Open call: graded at the 2-hour mark">${left < 60 ? left + "m" : Math.floor(left / 60) + "h " + (left % 60) + "m"} left</span>` : `<span class="tag open" title="Past the 2-hour mark; the outcome is being measured">Grading</span>`; };
const callRank = (f) => { const y = (f.outcome || {}).y5; return y === 1 ? 1e9 : y === 0 ? -1e9 : f.t0 + 7200 - Date.now() / 1000; };
// The forecast table used on Radar and Launches. cols: rank, mult, six, links.
function tokenTable(fs, o = {}) {
  if (!fs.length) return `<p class="empty">${o.empty || "No forecasts match."}</p>`;
  return `<div class="scroll"><table class="tt"><thead><tr>${o.rank ? `<th class="rank">#</th>` : ""}<th>Token</th><th class="r"><span class="hide-s">Chance still trading at </span><span class="show-s">Chance at </span>2 h</th>${o.mult === false ? "" : `<th class="r hide-s" title="our chance divided by the launchpad's typical rate">× typical</th>`}<th class="r hide-s">FDV · 1 h</th>${fs.some((f) => f.p_r2 != null) ? `<th class="r hide-s" title="our chance the price at least doubles, and at least halves, within 2 hours of minute 15">Doubles · halves</th>` : ""}${o.six === false ? "" : `<th class="r hide-s">At 6 h${Y6_BASELINE ? " <span title=\"served by the simple recency baseline; not yet validated\">(baseline)</span>" : ""}</th>`}<th${o.rank ? ' class="hide-s"' : ""}>Call</th><th class="r nosort">Go to</th></tr></thead><tbody>
    ${fs.map((f, i) => `<tr>${o.rank ? `<td class="rank">${i + 1}</td>` : ""}<td>${tokCell(f)}</td><td class="r">${odds(f.p_y5, f.b0_y5)}<div class="show-s">${state(f)}</div></td>${o.mult === false ? "" : `<td class="r hide-s">${mult(f.p_y5, f.b0_y5)}</td>`}
      <td class="r hide-s">${mcell(f)}</td>${fs.some((x) => x.p_r2 != null) ? `<td class="r hide-s num">${pct(f.p_r2)} · ${pct(f.p_r1)}</td>` : ""}
      ${o.six === false ? "" : `<td class="r num hide-s">${pct(f.p_y6)}</td>`}<td${o.rank ? ' class="hide-s"' : ""} data-v="${callRank(f)}">${state(f)}${f.counted ? "" : ` <span class="tag" title="memo landed after the 45-minute deadline, so this call is not graded">not graded</span>`}</td><td>${acts(f)}</td></tr>`).join("")}</tbody></table></div>`;
}
// Calls whose token was still trading at 6 hours (or 7 days): what we said at minute 15, and the market now.
const survivorTable = (fs) => `<div class="scroll"><table class="tt"><thead><tr><th>Token</th><th class="r">We said (2 h)</th><th>6 h</th><th class="hide-s">7 d</th><th class="r hide-s">FDV · 1 h</th><th class="r nosort">Go to</th></tr></thead><tbody>
  ${fs.map((f) => { const o = f.outcome || {}; return `<tr><td>${tokCell(f)}</td><td class="r num">${pct(f.p_y5)}</td><td><span class="tag hit">Still trading</span></td>
    <td class="hide-s">${o.y3 == null ? `<span class="muted small">–</span>` : o.y3 ? `<span class="tag hit">Still trading</span>` : `<span class="tag miss">Gone</span>`}</td><td class="r hide-s">${mcell(f)}</td><td>${acts(f)}</td></tr>`; }).join("")}</tbody></table></div>`;
// Click-to-sort: clicking any header of a table on the page sorts its rows by that column, highest first; clicking
// again flips the order. A cell's data-v is its sort value; otherwise the first number in its text (K, M, B scaled),
// otherwise its text. Blank cells ("–") always go last. The choice survives the page's live redraws.
const SORTED = {};
const cellVal = (td) => { if (!td) return null; if (td.dataset.v != null) return +td.dataset.v;
  const name = td.querySelector(".nm a, .tok"); if (name) return name.innerText.trim().toLowerCase();   // token column: by name
  const t = td.innerText.trim(), m = t.match(/-?[\d,]*\.?\d+\s*([KMB])?/);
  return m ? parseFloat(m[0].replace(/[,KMB\s]/g, "")) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[1]] || 1) : (t && t !== "–" ? t.toLowerCase() : null); };
const tableKey = (t) => page + ":" + [...document.querySelectorAll("#main table")].indexOf(t);
function sortBy(t, col, dir) {
  const body = t.tBodies[0]; if (!body) return;
  const rows = [...body.rows], v = (r) => cellVal(r.cells[col]);
  const cmp = (a, b) => { const x = v(a), y = v(b); if (x == null || y == null) return (x == null) - (y == null);
    return (typeof x === typeof y ? (x < y ? -1 : x > y ? 1 : 0) : typeof x === "number" ? -1 : 1) * dir; };
  const out = rows.slice().sort(cmp);
  if (out.some((r, i) => r !== rows[i])) out.forEach((r) => body.appendChild(r));
  t.querySelectorAll("th").forEach((th, i) => th.setAttribute("aria-sort", i === col ? (dir > 0 ? "ascending" : "descending") : "none"));
}
const sortClick = (th) => { const t = th.closest("table"), col = [...th.parentNode.children].indexOf(th), k = tableKey(t);
  const dir = SORTED[k] && SORTED[k][0] === col ? -SORTED[k][1] : -1; SORTED[k] = [col, dir]; sortBy(t, col, dir); };
document.addEventListener("click", (e) => { const th = e.target.closest("#main thead th:not(.nosort)"); if (th) sortClick(th); });
document.addEventListener("keydown", (e) => { const th = e.target.closest && e.target.closest("#main thead th:not(.nosort)"); if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sortClick(th); } });
// headers become focusable sort controls, and a redrawn table gets its chosen order back
const prepSort = () => document.querySelectorAll("#main table").forEach((t) => { const k = tableKey(t);
  t.querySelectorAll("thead th:not(.nosort)").forEach((th) => { th.tabIndex = 0; if (!th.hasAttribute("aria-sort")) th.setAttribute("aria-sort", "none"); });
  if (SORTED[k]) sortBy(t, ...SORTED[k]); });
new MutationObserver(() => prepSort()).observe(document.getElementById("main"), { childList: true, subtree: true });
let SURV_ALL = false;   // the reader opened the full survivors list: keep it open across live redraws
const panel = (title, sub, body, tools, foot, id) => `<section class="panel"${id ? ` id="${id}"` : ""}><div class="panel-h"><h2>${title}${sub ? ` <small>${sub}</small>` : ""}</h2>${tools || ""}</div>${body}${foot ? `<div class="panel-f">${foot}</div>` : ""}</section>`;

// Top strip: the market in one line, on every page.
function strip(card) {
  TRACK = ((card && card.facts && card.facts.creator_flags) || {}).track || {};
  const el = $("#strip"); if (!el || !card || !card.facts) return;
  const f = card.facts, o = f.outcomes_among_live, ph = f.launches_per_hour && f.launches_per_hour.counts, m = (card.models || {})[card.active_model] || {};
  const y5 = ((m.targets || {}).y5) || {};
  el.innerHTML = `<div><span>New tokens, last 24 h</span><strong>${int(f.launches_24h)}</strong></div>
    ${ph ? `<div class="pace"><span>New tokens per hour, last 48 h</span><div class="pace-row"><strong>${int(ph[ph.length - 1])}<small>last hour</small></strong>
      <small class="range">quietest hour ${int(Math.min(...ph))}<br>busiest ${int(Math.max(...ph))}</small>${spark(ph, f.launches_per_hour.first_hour_start)}</div></div>` : ""}
    <div><span>Still trading at 15 min</span><strong>${pct(f.alive_at_minute_15.rate, 1)}<small>of launches</small></strong></div>
    <div><span>Of those, still trading at 2 h</span><strong>${pct(o.y5.rate, 1)}</strong></div>
    <div><span>Calls on-chain / graded</span><strong>${int(m.counted)}<small>/ ${int(y5.scored)}</small></strong></div>
    <div class="grow"><span>Solana · UTC</span><strong class="mono" id="clock">${new Date().toISOString().slice(11, 16)} UTC</strong></div>`;
}
function shell(page, sample, updated, card) {
  $("#notice").innerHTML = sample ? `<p class="notice" role="note"><strong>Sample forecasts.</strong> These come from a test model, not the frozen one, and never count as results.</p>` : "";
  strip(card);
  status();
}
let Y6_BASELINE = false;   // set when the active model publishes the recency baseline as its 6-hour forecast
const isSample = (card) => { const am = (card.models || {})[card.active_model]; Y6_BASELINE = !!(am && (am.served_as_baseline || []).includes("y6"));
  return !am || am.sample; };
const isSampleUnused = (card) => { const m = (card.models || {})[card.active_model]; return !m || m.sample; };

// ---- charts -------------------------------------------------------------------------------------------------------
// Bar list: one row per item = name, a thin bar on a shared scale, and the figure printed at the end.
// r: {name (safe HTML), sub, v, text, small, lo, hi (confidence range), tick (reference mark), tip, dim}; max = scale end.
const w = (x) => Math.max(0, Math.min(100, 100 * x)).toFixed(2);
function barlist(rows, max, plain) {
  return `<div class="rows">` + rows.map((r) => `<div class="name">${r.name}${r.sub ? `<small>${r.sub}</small>` : ""}</div>
    <div class="track${plain ? " plain" : ""}" role="img" aria-label="${esc(r.tip || "")}" title="${esc(r.tip || "")}">
      <div class="fill${r.dim ? " dim" : ""}" style="width:${w((r.v || 0) / max)}%"></div>
      ${r.lo != null ? `<div class="ci" style="left:${w(r.lo / max)}%;width:${w((r.hi - r.lo) / max)}%"></div>` : ""}
      ${r.tick != null ? `<div class="tick" style="left:calc(${w(r.tick / max)}% - 1px)"></div>` : ""}</div>
    <div class="fig">${r.text}${r.small ? `<small>${r.small}</small>` : ""}</div>`).join("") + `</div>`;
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
    <polygon points="4,${Hh - 5} ${pts} ${W - 4},${Hh - 5}" fill="var(--yolk)" opacity="0.1"/>
    <polyline points="${pts}" fill="none" stroke="var(--yolk)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(n - 1)}" cy="${y(counts[n - 1])}" r="4" fill="var(--yolk)" stroke="var(--panel)" stroke-width="2" vector-effect="non-scaling-stroke"/>
    ${start != null ? counts.map((v, i) => `<rect class="hr" x="${(x(i) - (W - 8) / (n - 1) / 2).toFixed(1)}" y="0" width="${((W - 8) / (n - 1)).toFixed(1)}" height="${Hh}"><title>${when(i)}: ${int(v)} new tokens</title></rect>`).join("") : ""}</svg>`;
}

function reliability(bins) {
  if (!bins || !bins.length) return `<p class="muted">No graded forecasts yet. A forecast is graded two and a half hours after launch.</p>`;
  const W = 340, Hh = 320, m = 44, s = (v) => m + v * (W - m - 12), y = (v) => Hh - m - v * (Hh - m - 12);
  const grid = [0.25, 0.5, 0.75, 1].map((v) => `<line x1="${m}" x2="${s(1)}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${s(v)}" y="${Hh - m + 16}" text-anchor="middle">${v * 100}%</text><text x="${m - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join("");
  const pts = bins.map((b) => `<line x1="${s(b.mean_forecast)}" x2="${s(b.mean_forecast)}" y1="${y(b.ci95[0])}" y2="${y(b.ci95[1])}" stroke="var(--ink)" stroke-opacity="0.55" stroke-width="2"/>
    <circle cx="${s(b.mean_forecast)}" cy="${y(b.observed)}" r="5" fill="var(--yolk)" stroke="var(--panel)" stroke-width="2"><title>We said ${pct(b.mean_forecast, 1)}; ${pct(b.observed, 1)} happened (${b.n} forecasts)</title></circle>`).join("");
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
  const X = (v) => L + (v / xmax) * pw, Y = (v) => T + ph - (v / ymax) * ph;
  const cx = X(o.x.avg), cy = Y(o.y.avg), nmax = Math.max(...pts.map((p) => p.n), 1);
  const rr = o.marker === "pill" ? () => 0 : (n) => 11 + 9 * Math.sqrt(n / nmax);
  const box = { tl: [L, T, cx - L, cy - T], tr: [cx, T, L + pw - cx, cy - T], bl: [L, cy, cx - L, T + ph - cy], br: [cx, cy, L + pw - cx, T + ph - cy] }[o.bad];
  // labels: to the right of the dot, or to the left near the right edge; then push overlapping labels apart vertically
  const lab = pts.map((p) => { const r = rr(p.n), w = p.label.length * 7.4;
    if (o.marker === "pill") return { p, r, x: X(p.x), y: Y(p.y) + 4, anchor: "middle", w: w + 18, pill: true };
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
    <text class="q-tick" x="${L}" y="${T + ph + 16}" text-anchor="middle">0</text><text class="q-tick" x="${L + pw}" y="${T + ph + 16}" text-anchor="end">${pct(xmax, 0)}</text>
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
const KINDS = { forecast: "Forecasts", outcome: "Outcomes", theme: "Themes", copycat: "Copycats", launchpad: "Launchpads" };
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const MARK = { forecast: svg(`<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>`), outcome: svg(`<path d="M5 12l5 5 9-10"/>`), theme: svg(`<path d="M4 7h16M4 12h10M4 17h13"/>`),
  copycat: svg(`<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>`), launchpad: svg(`<path d="M5 19c2-6 6-10 14-14"/><path d="M14 5h5v5"/>`) };
const MISS = svg(`<path d="M6 6l12 12M18 6L6 18"/>`);
const tok = (e) => `<a href="t.html?mint=${encodeURIComponent(e.mint)}">${esc(e.name || short(e.mint))}</a>${e.symbol ? ` <span class="muted">${esc(e.symbol)}</span>` : ""}`;
const themeTags = (e) => (e.themes || []).map((t) => `<a class="chip" href="themes.html">${esc(t)}</a>`).join("");
// One event as a row: what happened in plain words on the left, the one figure that matters on the right, and the
// token's links. Launch-wallet warnings ride on token events when the launch carries them.
const FLAGS = {};   // mint -> flag row, from live.json (the feed itself carries no flags)
function message(e) {
  const g = FLAGS[e.mint], f = { mint: e.mint, name: e.name, symbol: e.symbol, dex: e.dex, memo_sig: e.sig, flags: g };
  const warn = g ? raised(g).filter(telling) : [];
  let head = "", body = "", fig = "", left = "";
  if (e.kind === "forecast" || e.kind === "outcome") left = avatar(f);
  if (e.kind === "forecast") {
    head = `New call: ${tok(e)}`;
    body = `Our chance it is still trading 2 hours after launch. Typical for ${pad(e.dex)}: ${pct(e.typical)}.`;
    fig = `<strong class="fig${e.typical && e.p / e.typical >= 3 ? " hi" : ""}">${pct(e.p)}</strong><small>${e.typical ? (e.p / e.typical).toFixed(1) + "× typical" : ""}</small>`;
  } else if (e.kind === "outcome") {
    head = e.hit ? `${tok(e)} is still trading at 2 hours` : `${tok(e)} stopped trading before 2 hours`;
    body = `In the hour before the mark: ${int(e.wallets)} wallet${e.wallets === 1 ? "" : "s"}, $${int(e.usd)} of volume.`;
    fig = `<span class="tag ${e.hit ? "hit" : "miss"}">${e.hit ? "Still trading" : "Gone"}</span><small>we said ${pct(e.p)}</small>`;
  } else if (e.kind === "theme") {
    left = `<span class="mark" aria-hidden="true">${MARK.theme}</span>`;
    head = `Narrative surging: <strong>${esc(e.theme)}</strong>`;
    body = `${e.usual < 1 ? "A word almost never used before." : "Usually " + int(e.usual) + " launches a day."} For example ${e.examples.map(esc).join(", ")}.`;
    fig = `<strong class="fig">${int(e.launches_24h)}</strong><small>launches, 24 h</small>`;
    const tw = themeTagsWarn(THEMES[e.theme]); if (tw) body += `<div class="msg-warn">${tw}</div>`;
  } else if (e.kind === "copycat") {
    left = `<span class="mark" aria-hidden="true">${MARK.copycat}</span>`;
    head = `Copycat name: <strong>${esc(e.name)}</strong>`;
    body = "The same name launched again and again in one hour.";
    fig = `<strong class="fig">×${int(e.launches)}</strong><small>in the last hour</small>`;
  } else if (e.kind === "launchpad") {
    left = `<span class="mark" aria-hidden="true">${padIcon(e.dex)}</span>`;
    head = `${pad(e.dex)} share of launches moved`;
    body = `${int(e.launches_1h)} launches in the last hour. Its share over the day before was ${pct(e.share_day, 0)}.`;
    fig = `<strong class="fig">${pct(e.share_1h, 0)}</strong><small>of launches, last hour</small>`;
  }
  const token = e.kind === "forecast" || e.kind === "outcome";
  return `<li class="msg k-${e.kind}${e.kind === "outcome" && !e.hit ? " miss" : ""}${warn.length ? " warned" : ""}" data-id="${esc(e.id)}">${left || `<span class="mark" aria-hidden="true">${MARK[e.kind]}</span>`}
    <div class="msg-main"><div class="msg-head">${head}</div>${body ? `<div class="msg-body">${body}</div>` : ""}
      ${warn.length ? `<div class="msg-warn">${warn.map((k) => `<span class="tag warn">${esc(FLAG[k](g))}</span>`).join("")}</div>` : ""}
      <div class="msg-meta"><time datetime="${new Date(e.ts * 1000).toISOString()}" title="${utc(e.ts)}">${ago(e.ts)}</time>${e.dex && token ? `<span>${padIcon(e.dex)} ${pad(e.dex)}</span>` : ""}${themeTags(e)}</div></div>
    <div class="msg-side"><div class="msg-fig">${fig}</div>${token ? acts(f) : ""}</div></li>`;
}
const BUCKETS = [[15 * 60, "Last 15 minutes"], [3600, "15 to 60 minutes ago"], [6 * 3600, "1 to 6 hours ago"], [Infinity, "Earlier"]];
const FILTERS = [["", "Everything"], ["forecast", "New calls"], ["hit", "Still trading"], ["miss", "Gone"], ["warned", "With warnings"],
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
    const fresh = SEEN ? new Set(list.map((e) => e.id).filter((id) => !SEEN.has(id))) : new Set();
    SEEN = new Set(feed.events.map((e) => e.id));
    const groups = opts.compact ? [["", list]] : BUCKETS.map(([s, t], i) => [t, list.filter((e) => now - e.ts < s && (i === 0 || now - e.ts >= BUCKETS[i - 1][0]))]).filter(([, l]) => l.length);
    el.innerHTML = `<div class="pulse-head"><div class="pulse-title">Pulse<span class="muted small"> ${int(inWin.length)} events in the last ${st.w} h</span></div>
      <div class="tools">${opts.compact ? "" : `<label class="pad-pick">Launchpad<select name="pad"><option value="">All</option>${pads.map((d) => `<option value="${esc(d)}"${d === st.pad ? " selected" : ""}>${esc(PAD[d] || d)}</option>`).join("")}</select></label>`}
      <div class="seg" role="group" aria-label="Time window">${WINDOWS.map(([h, t]) => `<button type="button" data-w="${h}" aria-pressed="${h === st.w}">${t}</button>`).join("")}</div></div></div>
      ${opts.compact ? "" : `<div class="pulse-sum" role="group" aria-label="Show">${FILTERS.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${st.kind === k}"><strong>${int(inWin.filter((e) => match(e, k)).length)}</strong><span>${t}</span></button>`).join("")}</div>`}
      ${list.length ? groups.map(([t, l]) => `${t ? `<h3 class="bucket">${t}</h3>` : ""}<ol class="stream" aria-live="polite">${l.map(message).join("")}</ol>`).join("")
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

const DEF = `"Still trading" means at least 5 different wallets and $500 of volume in the hour before the mark. It does not mean the price went up. Not financial advice.`;
const SORTS = { odds: [(a, b) => b.p_y5 - a.p_y5, "Highest chance"], edge: [(a, b) => b.p_y5 / (b.b0_y5 || 1) - a.p_y5 / (a.b0_y5 || 1), "Most above typical"], new: [(a, b) => b.t0 - a.t0, "Newest"] };
const segBtns = (opts, cur, key) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button type="button" data-${key}="${v}" aria-pressed="${v === cur}">${t}</button>`).join("")}</div>`;

const pages = {
  async index() {
    const [card, themes, live, feed] = await Promise.all([get("scorecard.json"), get("themes.json").catch(() => null), get("live.json").catch(() => ({ forecasts: [] })), get("feed.json").catch(() => null), loadMarket()]);
    shell("index", isSample(card), card.updated, card);
    const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, s5 = card.silent_tokens.y5, s6 = card.silent_tokens.y6;
    const now = Date.now() / 1000, all = live.forecasts;
    const open = all.filter((x) => x.outcome.y5 == null && x.t0 + 7200 > now);   // still before its 2-hour mark
    const resolved = all.filter((x) => x.outcome.y5 != null).sort((x, y) => y.t0 - x.t0);
    // the record in plain words, from the published calls themselves (counts shown, nothing estimated)
    const band = (lo, hi) => { const g = resolved.filter((x) => x.counted && x.p_y5 >= lo && x.p_y5 < hi); return { n: g.length, k: g.filter((x) => x.outcome.y5 === 1).length }; };
    const hiB = band(0.2, 1.01), loB = band(0, 0.05);
    const record = hiB.n >= 5 && loB.n >= 5 ? `Calls at 20% or more: <strong>${hiB.k} of ${hiB.n}</strong> still trading at 2 h. Under 5%: <strong>${loB.k} of ${loB.n}</strong>. Base rate ${pct(o.y5.rate, 1)}.` : "Late memos are shown but never graded.";
    // price outcomes
    const pr = [rateRow("Lost half or more", o.r1, "within 2 hours"), rateRow("Fell 90% or more", o.r1b, "within 2 hours"), rateRow("At least doubled", o.r2, "at some point in 2 hours"), rateRow("Tripled, then gave back over half", o.r3, "within 6 hours")];
    const prMax = niceMax(Math.max(...pr.map((r) => r.hi || r.v)));
    // launchpad quadrants
    const padPts = f.by_launchpad.filter((p) => p.alive_2h_among_live.n >= 20);
    const padQuad = padPts.length >= 2 ? safe(() => quad(padPts.map((p) => ({ label: PAD[p.launchpad] || p.launchpad, logo: LOGO[p.launchpad], x: p.alive_at_minute_15.rate, y: p.alive_2h_among_live.rate, n: p.alive_2h_among_live.n,
        tip: `${PAD[p.launchpad] || p.launchpad}: ${pct(p.alive_at_minute_15.rate, 1)} still trading at 15 min; of those, ${pct(p.alive_2h_among_live.rate, 1)} still trading at 2 h (${p.alive_2h_among_live.k} of ${p.alive_2h_among_live.n}, 95% range ${range(p.alive_2h_among_live.ci95)})` })),
      { id: "pad", aria: "Launchpads by share still trading at 15 minutes and share of those still trading at 2 hours", x: { name: "still trading at 15 minutes", avg: a.rate }, y: { name: "of those, still trading at 2 hours", avg: o.y5.rate },
        corners: ["Few start, more last", "Start strong and last", "Quiet and gone", "Start strong, then fade"], bad: "br", badName: "busy at first, gone by 2 hours", size: "launches graded" })) : "";
    const riskPts = padPts.filter((p) => p.r1_among_live && p.r2_among_live && p.r1_among_live.n >= 20 && p.r2_among_live.n >= 20);   // older data may lack these
    const riskQuad = riskPts.length >= 2 ? safe(() => quad(riskPts.map((p) => ({ label: PAD[p.launchpad] || p.launchpad, logo: LOGO[p.launchpad], x: p.r1_among_live.rate, y: p.r2_among_live.rate, n: p.r1_among_live.n,
        tip: `${PAD[p.launchpad] || p.launchpad}: ${pct(p.r1_among_live.rate, 1)} lost half or more within 2 h; ${pct(p.r2_among_live.rate, 1)} at least doubled (of ${p.r1_among_live.n} launches trading at 15 min)` })),
      { id: "risk", aria: "Launchpads by share that halved and share that doubled within 2 hours", x: { name: "lost half or more within 2 hours", avg: o.r1.rate }, y: { name: "at least doubled within 2 hours", avg: o.r2.rate },
        corners: ["Upside, little downside", "Wild both ways", "Calm", "Mostly downside"], bad: "br", badName: "more halve than double", size: "launches measured" })) : "";
    // right column: narratives and launchpads
    const surging = themes ? themes.surging.slice(0, 6) : [];
    const nar = surging.length ? `<ul class="nar">${surging.map((t) => `<li><div class="w"><span>${esc(t.theme)}</span><span class="tag state-${esc(t.state)}">${esc(t.state)}</span></div>
        <div class="x">${t.launches_prior_72h ? Math.round(t.lift_vs_own_history) + "×" : "new"}<div class="n">${int(t.launches_24h)} launches</div></div>
        <div class="ex">${esc(t.examples.slice(0, 3).join(" · "))}</div>${themeWarn(t).length ? `<div class="ex">${themeTagsWarn(t)}</div>` : ""}</li>`).join("")}</ul>` : `<p class="empty">No word is running at twice its usual rate right now.</p>`;
    const pads = f.by_launchpad.slice(0, 6);
    const padTable = `<div class="scroll"><table class="tt"><thead><tr><th>Launchpad</th><th class="r">24 h</th><th class="r">At 15 min</th><th class="r">Then 2 h</th></tr></thead><tbody>${pads.map((p) =>
      `<tr><td><span class="tok">${padIcon(p.launchpad)}${pad(p.launchpad)}</span></td><td class="r">${int(p.launches_24h)}</td><td class="r">${pct(p.alive_at_minute_15.rate, 1)}</td>
       <td class="r" title="${p.alive_2h_among_live.k} of ${p.alive_2h_among_live.n} graded">${p.alive_2h_among_live.n >= 20 ? pct(p.alive_2h_among_live.rate, 1) : `<span class="muted">${p.alive_2h_among_live.n ? "few" : "–"}</span>`}</td></tr>`).join("")}</tbody></table></div>`;

    const q = new URLSearchParams(location.search);
    let sort = SORTS[q.get("sort")] ? q.get("sort") : "odds";
    $("#main").innerHTML = `
      <h1 class="vh">Hatchcast radar: hot Solana launches, ranked by our chance they are still trading at 2 hours</h1>
      <div class="grid home">
        <div class="stack">
          ${panel("Hot now", `${open.length} open calls, ranked by our chance they are still trading at 2 h. Each call is on Solana before its outcome.`, `<div id="hot"></div>`, `<div class="tools"><div id="sort"></div><a class="btn small sep" href="live.html">All launches${ICON.next}</a></div>`, `<span>${DEF}</span><a href="live.html">All ${all.length} recent calls${ICON.next}</a>`)}
          ${panel("Just resolved", "what happened 2 hours after launch", tokenTable(resolved.slice(0, 8), { mult: false, six: false, empty: "No call has reached its 2-hour mark yet." }), "", `<span>${record}</span><a href="scorecard.html">Full scorecard${ICON.next}</a>`)}
          ${panel("Survivors", "our calls still trading 6 hours after launch", (live.survivors || []).length ? `<div id="surv"${SURV_ALL ? ' class="tall"' : ""}>${survivorTable(SURV_ALL ? live.survivors : live.survivors.slice(0, 10))}</div>${!SURV_ALL && live.survivors.length > 10 ? `<button class="more btn-more" type="button" id="surv-all">Show all ${live.survivors.length} survivors${ICON.next}</button>` : ""}` : `<p class="empty">No call has reached 6 hours still trading yet. Survivors appear here as they are measured.</p>`, "",
            `<span>${o.y3 && o.y3.n ? `7 days on: <strong>${o.y3.k} of ${o.y3.n}</strong> live launches still trading (2% sample).` : "7-day survival is measured for a 2% sample once launches are a week old."} ${DEF}</span>`)}
        </div>
        <div class="stack">
          ${panel("Narratives heating up", "words in new token names", nar, "", `<span>×: last 24 h against its usual day</span><a href="themes.html">All narratives${ICON.next}</a>`)}
          <section class="panel pulse" id="pulse-mini"></section>
          ${panel("Launchpads", "who lasts", padTable, "", `<span>Then 2 h: of those trading at 15 min</span>`)}
        </div>
      </div>
      <div class="grid halves section">
        ${padQuad ? panel("Which launchpads last", "lines cross at the average", `<div class="panel-b">${padQuad}</div>`) : ""}
        ${riskQuad ? panel("Where prices go after minute 15", "among launches still trading at 15 minutes", `<div class="panel-b">${riskQuad}</div>`) : ""}
      </div>
      ${o.r1.n ? `<div class="section">${panel("Price paths of live launches", `measured from one-minute prices, scale 0 to ${pct(prMax, 0)}`, `<div class="panel-b">${barlist(pr, prMax, true) + legend(CI)}</div>`)}</div>` : ""}`;
    const drawHot = () => {
      $("#hot").innerHTML = tokenTable(open.slice().sort(SORTS[sort][0]).slice(0, 12), { rank: true, six: false, mult: false, empty: "No open calls right now. New launches are forecast 15 minutes after they start trading." });
      $("#sort").innerHTML = segBtns(Object.entries(SORTS).map(([k, v]) => [k, v[1]]), sort, "sort");
      $("#sort").querySelectorAll("[data-sort]").forEach((b) => b.onclick = () => { sort = b.dataset.sort; history.replaceState(null, "", location.pathname + (sort === "odds" ? "" : "?sort=" + sort)); drawHot(); });
    };
    drawHot();
    all.concat(live.survivors || []).forEach((f) => { if (f.flags) FLAGS[f.mint] = f.flags; });
    setThemes(themes);
    if (feed) pulse(feed, $("#pulse-mini"), { w: 2, compact: true, limit: 6 });
    const sb = $("#surv-all");          // every survivor, in a scrolling table, sortable like the rest; 7-day results appear as they mature
    if (sb) sb.onclick = () => { SURV_ALL = true; $("#surv").innerHTML = survivorTable(live.survivors); $("#surv").classList.add("tall"); sb.remove(); }; else $("#pulse-mini").remove();
  },
  async pulse() {
    const [card, feed, live] = await Promise.all([get("scorecard.json"), get("feed.json"), get("live.json").catch(() => ({ forecasts: [] })), loadMarket(), get("themes.json").then(setThemes).catch(() => null)]);
    shell("pulse", isSample(card), feed.updated, card);
    live.forecasts.concat(live.survivors || []).forEach((f) => { if (f.flags) FLAGS[f.mint] = f.flags; });
    $("#main").innerHTML = `<div class="page-h"><div><h1>Pulse</h1><p class="lede">Everything that just happened, newest first: our new calls, which launches kept trading, surging narratives and copycat names. Tap a number to filter.</p></div></div>
      <section class="panel pulse" id="pulse"></section>`;
    pulse(feed, $("#pulse"), { w: 2 });
  },
  async live() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json"), loadMarket()]);
    shell("live", isSample(card), live.updated, card);
    const q = new URLSearchParams(location.search), all = live.forecasts;
    const pads = [...new Set(all.map((f) => f.dex))].sort();
    const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
    const f0 = { pad: q.get("pad") || "", band: q.get("band") || "", out: q.get("out") || "", find: q.get("find") || "" };
    $("#main").innerHTML = `<div class="page-h"><div><h1>Launches</h1><p class="lede">Every recent call: launches still trading 15 minutes in, our chance they are still trading at 2 and 6 hours, and what happened.</p></div></div>
      <section class="panel">
      <form class="filters" id="filters" role="search" aria-label="Filter calls" onsubmit="return false">
        <label>Launchpad<select name="pad">${opt("", "All", f0.pad)}${pads.map((d) => opt(d, PAD[d] || d, f0.pad)).join("")}</select></label>
        <label>Chance at 2 h<select name="band">${opt("", "Any", f0.band)}${opt("5", "5% or more", f0.band)}${opt("20", "20% or more", f0.band)}${opt("50", "50% or more", f0.band)}</select></label>
        <label>Call<select name="out">${opt("", "Any", f0.out)}${opt("awaiting", "Open", f0.out)}${opt("alive", "Still trading", f0.out)}${opt("gone", "Gone", f0.out)}</select></label>
        <label>Name<input name="find" type="search" value="${esc(f0.find)}" placeholder="Name, symbol or address" autocomplete="off"></label>
        <button class="btn small" type="reset">Clear</button><span class="muted small" id="count" aria-live="polite" style="margin-left:auto;align-self:center"></span>
      </form>
      <div id="table"></div>
      <div class="panel-f"><span>${DEF}</span><span>Latest ${all.length} calls, from a 12% sample of launches. Only calls memo'd within 45 minutes of launch are graded.</span></div></section>`;
    const form = $("#filters");
    const draw = () => {
      const v = Object.fromEntries(new FormData(form)), needle = v.find.trim().toLowerCase();
      const rows = all.filter((f) => (!v.pad || f.dex === v.pad) && (!v.band || (f.p_y5 || 0) >= v.band / 100)
        && (!v.out || (v.out === "awaiting" ? f.outcome.y5 == null : v.out === "alive" ? f.outcome.y5 === 1 : f.outcome.y5 === 0))
        && (!needle || `${f.name || ""} ${f.symbol || ""} ${f.mint}`.toLowerCase().includes(needle)));
      $("#table").innerHTML = tokenTable(rows, { empty: "No call matches these filters." });
      $("#count").textContent = rows.length === all.length ? `${all.length} calls` : `${rows.length} of ${all.length} calls`;
      const u = new URLSearchParams(Object.entries(v).filter(([, x]) => x)); history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : ""));
    };
    form.addEventListener("input", draw);
    form.addEventListener("reset", () => setTimeout(draw, 0));
    draw();
  },
  async scorecard() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json").catch(() => ({ forecasts: [] }))]);
    shell("scorecard", isSample(card), card.updated, card);
    const skill = (a) => { const B = [["b0", "Launchpad base rate"], ["b1", "Simple model"], ["b1r", "Model that knows recency"]];
      const rows = B.map(([b, n]) => { const v = a["brier_skill_vs_" + b], c = a.ci95["brier_skill_vs_" + b];
        return { name: n, v: Math.max(0, v), lo: Math.max(0, c[0]), hi: Math.max(0, c[1]), text: (v >= 0 ? "+" : "") + v.toFixed(3), small: `${c[0].toFixed(3)} to ${c[1].toFixed(3)}`, dim: c[0] <= 0,
                 tip: `Brier skill ${v.toFixed(3)} against ${n.toLowerCase()}, 95% confidence range ${c[0].toFixed(3)} to ${c[1].toFixed(3)}` }; });
      return chart("How much better than each baseline", "Brier skill: 0 is no better than the baseline, 1 is perfect. Grey means the range includes zero.", barlist(rows, niceMax(Math.max(0.1, ...rows.map((r) => r.hi))), true) + legend(CI, ["k-dim", "not clearly above zero"])); };
    const model = ([sha, v]) => panel(`Model ${esc(sha)}`, v.sample ? "sample, never counted" : sha === card.active_model ? "active" : "retired", `<div class="panel-b">
      ${chart("Calls made, and how many count", "A call counts only if its Solana memo landed within 45 minutes of launch.", barlist([
        { name: "Made", v: v.forecasts, text: int(v.forecasts), small: `${int(v.batches)} batches`, tip: `${int(v.forecasts)} forecasts in ${int(v.batches)} batches` },
        { name: "Counted", v: v.counted, text: int(v.counted), small: v.memo_lag_seconds_after_T ? `memo typically ${Math.round(v.memo_lag_seconds_after_T.p50 / 60)} min after the call` : "", tip: `${int(v.counted)} memo'd before the deadline` },
        { name: "Excluded", v: v.excluded_memo_after_deadline + v.memo_pending, dim: true, text: int(v.excluded_memo_after_deadline + v.memo_pending), small: `${int(v.excluded_memo_after_deadline)} late, ${int(v.memo_pending)} pending`, tip: "memo after the deadline, or not yet confirmed" }], Math.max(v.forecasts, 1)))}
      ${[["y5", "Still trading at 2 hours"], ["y6", "Still trading at 6 hours"]].map(([t, title]) => { const x = v.targets[t], a = x.all || {};
        return `<h3>${title}</h3><p class="muted small">${int(x.scored)} graded, ${int(x.positives)} still trading, ${int(x.awaiting_outcome)} awaiting their outcome.${x.degraded ? ' <strong>Degraded: 7-day skill is no longer clearly above zero, or calibration left the 0.8 to 1.2 band.</strong>' : ""}</p>
        ${a.ci95 ? skill(a) + `<p class="muted small">Calibration slope ${a.calibration_slope.toFixed(2)} (1.00 is perfect; the bar is 0.80 to 1.20). ${a.n_blocks} six-hour blocks behind the ranges. ${a.passes_bar ? "Meets the pre-registered bar." : "Does not meet the pre-registered bar."}</p>` : `<p class="muted small">${esc(a.note || "Not enough graded calls to measure skill yet.")}</p>`}
        ${reliability(x.reliability)}`; }).join("")}</div>`);
    const seen = new Set(), batches = live.forecasts.filter((f) => f.memo_sig && !seen.has(f.batch_id) && seen.add(f.batch_id)).slice(0, 25);
    const models = Object.entries(card.models).sort(([a], [b]) => (b === card.active_model) - (a === card.active_model));
    $("#main").innerHTML = `<div class="page-h"><div><h1>Proof: every call, graded in public</h1>
        <p class="lede">Every batch of calls is hashed into a Solana memo before its outcome exists. Late ones are counted and shown, never graded.</p></div>
        <a class="btn primary" href="#verify">Verify a batch yourself</a></div>
      ${(() => { const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, s5 = card.silent_tokens.y5, s6 = card.silent_tokens.y6;
        const k = (liveRate, silent) => 1000 * (a.rate * (liveRate || 0) + (1 - a.rate) * ((silent && silent.rate) || 0));
        return `<div class="section" style="margin:0 0 14px">${panel("Out of every 1,000 launches", "how many are still trading as time passes", barlist([
          { name: "Launched", v: 1000, text: "1,000", tip: "1,000 launches" },
          { name: "Trading at 15 min", v: 1000 * a.rate, text: int(1000 * a.rate), small: `${int(a.k)} of ${int(a.n)} sampled`, tip: `${pct(a.rate, 1)} of sampled launches had a trade in minutes 10 to 15` },
          { name: "Trading at 2 h", v: k(o.y5.rate, s5), text: k(o.y5.rate, s5).toFixed(0), small: `${int(o.y5.k + s5.survived)} seen`, tip: `${pct(o.y5.rate, 1)} of those alive at minute 15, plus ${pct(s5.rate, 2)} of the silent ones` },
          { name: "Trading at 6 h", v: k(o.y6.rate, s6), text: k(o.y6.rate, s6).toFixed(0), small: `${int(o.y6.k + s6.survived)} seen`, tip: "per 1,000 launches" }], 1000).replace('<div class="rows">', '<div class="rows panel-b">'))}</div>`; })()}
      <p class="muted small">${int(card.live_tokens_since_first_batch)} launches were eligible for a call since the active model's first batch; ${int(card.live_tokens_without_counted_forecast)} got none that counts.</p>
      <div class="stack">${models.map(model).join("") || `<p class="empty">No calls have been made yet.</p>`}
      ${panel("Verify a batch yourself", "nothing on this page is trusted for the check", `<p class="panel-b" style="margin:0">Your browser downloads the batch file, hashes it, then reads the memo straight from Solana.</p>
        <div class="scroll"><table class="tt"><thead><tr><th>Batch</th><th>Memo landed</th><th class="nosort">Check</th></tr></thead><tbody>${batches.map((f) => `<tr><td class="num">${esc(f.batch_id)}<div class="mono muted">${esc((f.batch_sha256 || "").slice(0, 20))}…</div></td><td class="num small">${f.block_time ? utc(f.block_time) : "–"}<div>${tx(f.memo_sig)}</div></td><td>${verifyBtn(f)}</td></tr>`).join("")}</tbody></table></div>`, "", "", "verify")}</div>`;
    if (location.hash === "#verify") document.getElementById("verify").scrollIntoView();
  },
  async themes() {
    const [card, t] = await Promise.all([get("scorecard.json"), get("themes.json")]);
    shell("themes", false, t.updated, card);
    setThemes(t);
    const surge = (list) => barlist(list.map((x) => ({ name: `<strong>${esc(x.theme)}</strong> <span class="tag state-${esc(x.state)}">${esc(x.state)}</span>`, sub: esc(x.examples.slice(0, 2).join(", ")) + (themeWarn(x).length ? `<br>${themeTagsWarn(x)}` : ""),
      v: x.launches_24h, tick: x.launches_prior_72h / 3, text: int(x.launches_24h), small: x.launches_prior_72h ? `usually ${int(x.launches_prior_72h / 3)} a day` : "new word",
      tip: `${int(x.launches_24h)} launches in 24 h; ${int(x.launches_prior_72h / 3)} a day over the 3 days before; ${int(x.launches_1h)} in the last hour` })), Math.max(...list.map((x) => x.launches_24h), 1), true);
    const tp = t.surging.concat(t.biggest).filter((x, i, arr) => x.alive_2h.of_live_labelled >= 20 && arr.findIndex((y) => y.theme === x.theme) === i).slice(0, 12);
    const liveRate = card.facts.outcomes_among_live.y5.rate;
    const heat = (x) => Math.min(1, (x.lift_vs_own_history - 1) / 9);   // 1x its usual rate = 0, 10x or more = the right edge
    const themeQuad = tp.length >= 2 ? safe(() => quad(tp.map((x) => ({ label: x.theme, x: heat(x), y: x.alive_2h.survived / x.alive_2h.of_live_labelled, n: x.alive_2h.of_live_labelled,
        tip: `${x.theme}: ${int(x.launches_24h)} launches in 24 h (${x.lift_vs_own_history}x its usual rate); ${x.alive_2h.survived} of ${x.alive_2h.of_live_labelled} graded launches still trading at 2 h` })),
      { id: "theme", marker: "pill", aria: "Themes by how fast they are surging and how many of their launches last two hours", x: { name: "surging harder (1x to 10x its usual rate)", avg: heat({ lift_vs_own_history: 2 }), max: 1, avgLabel: "2x usual" },
        y: { name: "still trading at 2 hours", avg: liveRate }, corners: ["Steady and lasting", "Hot and lasting", "Steady and fading", "Hot air"], bad: "br", badName: "surging, but launches do not last", size: "launches graded" })) : "";
    $("#main").innerHTML = `<div class="page-h"><div><h1>Narratives</h1><p class="lede">Words in new token names, and which ones are surging. ${int(t.launches_24h)} tokens launched in the last 24 hours.</p></div></div>
      <div class="grid split">
        <div class="stack">
          ${panel("Surging", "words at twice their usual rate or more", `<form class="filters" id="tfilters" aria-label="Filter narratives" onsubmit="return false">
            <label>Trend<select name="state"><option value="">All</option><option value="born">Born</option><option value="rising">Rising</option><option value="peaking">Peaking</option><option value="fading">Fading</option></select></label>
            <label>At least<select name="min"><option value="0">Any size</option><option value="100">100 launches</option><option value="500">500 launches</option></select></label></form>
            <div class="panel-b" id="surge"></div>`, "", `<span>Born: almost never seen before. Rising, peaking, fading: the last 6 hours against the last 24.</span>`)}
          ${themeQuad ? panel("Hype or staying power?", "narratives with at least 20 graded launches", `<div class="panel-b">${themeQuad}</div>`) : ""}
        </div>
        <div class="stack">
          ${panel("Copycat storms", "same name, 5+ launches in the last hour", t.copycats_last_hour.length ? `<ul class="nar">${t.copycats_last_hour.map((c) => `<li><div class="w"><span>${esc(c.name)}</span></div><div class="x">× ${int(c.launches)}</div></li>`).join("")}</ul>` : `<p class="empty">No copycat storm in the last hour.</p>`)}
          ${panel("Biggest", "most common words, last 24 hours", `<div class="panel-b">${surge(t.biggest.slice(0, 10)) + legend(["k-tick", "its usual day"])}</div>`)}
        </div>
      </div>`;
    const tf = $("#tfilters");
    const tdraw = () => { const v = Object.fromEntries(new FormData(tf)), list = t.surging.filter((x) => (!v.state || x.state === v.state) && x.launches_24h >= +v.min);
      $("#surge").innerHTML = list.length ? surge(list.slice(0, 15)) + legend(["k-tick", "its usual day"]) : `<p class="empty">No surging narrative matches.</p>`; };
    tf.addEventListener("input", tdraw); tdraw();
  },
  async t() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json"), loadMarket()]);
    shell("live", isSample(card), live.updated, card);
    const mint = new URLSearchParams(location.search).get("mint"), f = live.forecasts.concat(live.survivors || []).find((x) => x.mint === mint);
    if (!f) { $("#main").innerHTML = `<div class="page-h"><div><h1>No recent call for this token</h1><p class="lede">Hatchcast forecasts a 12% sample of launches, and only those still trading 15 minutes after launch. This page covers the latest ${live.forecasts.length} calls.</p></div><a class="btn" href="live.html">All launches</a></div>`; return; }
    // An outcome is measured once its window has closed plus 30 minutes for late trades (prereg/labels_v1.md).
    const due = (at) => at > Date.now() / 1000 ? `result about ${new Date(at * 1000).toISOString().slice(11, 16)} UTC${at - Date.now() / 1000 > 20 * 3600 ? " on " + new Date(at * 1000).toISOString().slice(5, 10) : ""}` : "being measured";
    const o = f.outcome || {}, yn = (v, yes, no, at) => v == null ? `<span class="tag open" title="Measured once the window has closed, plus 30 minutes for late trades">${due(at)}</span>` : v ? `<span class="tag hit">${yes}</span>` : `<span class="tag miss">${no}</span>`;
    // the 7-day check covers a fixed 2% sample: int(sha256(mint)) % 100 < 2, the same rule the pipeline uses
    const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(f.mint)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const in2 = BigInt("0x" + hex) % 100n < 2n, H2 = 3600;
    const row = (name, p, b) => ({ name, v: p || 0, tick: b, text: pct(p), small: `typical ${pct(b)}`, tip: `forecast ${pct(p)}; typical for this launchpad ${pct(b)}` });
    $("#main").innerHTML = `<div class="page-h"><div class="tok" style="gap:14px">${avatar(f, true)}
        <div><h1>${esc(f.name || "Unnamed token")} ${f.symbol ? `<span class="muted" style="font-weight:500">${esc(f.symbol)}</span>` : ""}</h1>
        <div class="sub" style="font-size:var(--t-s)">${padIcon(f.dex)}${pad(f.dex)} · launched ${utc(f.t0)} · ${state(f)}</div></div></div>${acts(f, true)}</div>
      <p class="mono muted small">${esc(f.mint)}</p>
      <div class="grid halves">
        ${panel("Our call", `frozen 15 minutes after launch by model ${esc(f.model_sha)}${f.sample ? " (sample)" : ""}`, `<div class="panel-b">${barlist([row("Still trading at 2 h", f.p_y5, f.b0_y5), row("Still trading at 6 h" + (Y6_BASELINE ? " <small>simple baseline, not yet validated</small>" : ""), f.p_y6, f.b0_y6)], 1) + legend(["k-fill", "our forecast"], ["k-tick", "typical for this launchpad"])}
          <p class="note">${f.counted ? "Its memo landed inside the 45-minute deadline, so it counts on the scorecard." : "Its memo did not land inside the 45-minute deadline, so it is not graded."} ${DEF}</p></div>`)}
        ${panel("What happened", "", `<table class="tt"><tbody><tr><td>2 hours after launch</td><td>${yn(o.y5, "still trading", "no longer trading", f.t0 + 2.5 * H2)}</td></tr><tr><td>6 hours after launch</td><td>${yn(o.y6, "still trading", "no longer trading", f.t0 + 6.5 * H2)}</td></tr>
          <tr><td>Price within 2 hours</td><td>${o.r1 == null && o.r2 == null ? yn(null, "", "", f.t0 + 6.75 * H2) : `${yn(o.r1, "lost half or more", "did not halve")} ${yn(o.r2, "at least doubled", "never doubled")}`}</td></tr>
          <tr><td>Price within 6 hours</td><td>${yn(o.r3, "tripled, then gave back over half", "no pump-and-dump pattern", f.t0 + 6.75 * H2)}</td></tr>
          <tr><td>7 days after launch</td><td>${o.y3 != null ? yn(o.y3, "still trading", "no longer trading") : in2 ? yn(null, "", "", f.t0 + 168 * H2 + 1800) : `<span class="tag" title="The 7-day check covers a fixed 2% sample of launches">not in the 7-day sample</span>`}</td></tr></tbody></table>`)}
      </div>
      ${(() => { const m = MKT[f.mint]; return m ? `<div class="section">${panel("Market now", `GeckoTerminal via the CoinGecko API, ${ago(m.at)}`, `<div class="kpis">
        <div><span>Price</span><strong>${m.price == null ? "–" : "$" + (m.price < 0.01 ? m.price.toPrecision(3) : m.price.toFixed(4))}</strong></div>
        <div><span>FDV</span><strong>${usd(m.fdv)}</strong><small>price × total supply</small></div>
        <div><span>Change, 1 h</span><strong>${chg(m.chg_h1)}</strong><small>24 h: ${chg(m.chg_h24)} (top pool)</small></div>
        <div><span>Volume, 24 h</span><strong>${usd(m.vol_h24)}</strong></div></div>`, "", `<span>A market snapshot, not our forecast. Not financial advice.</span>`)}</div>` : ""; })()}
      ${(() => { const g = f.flags, tr = ((card.facts || {}).creator_flags || {}).track || {};
        if (!g) return `<div class="section">${panel("Launch wallet check", "first 15 minutes", `<p class="empty">Not computed yet for this launch.</p>`)}</div>`;
        const fs = { busy_wallet: "not linked: the launch wallet is a high-volume wallet", busy_funder: "not linked: funded by a high-volume wallet (an exchange or service)",
                     none: "no funder found", pending: "funder lookup pending", found: "funder found", no_wallet: "no trades in the first 15 minutes" }[g.funder_status] || g.funder_status;
        const rows = Object.keys(FLAG).map((k) => { const t = tr[k], on = g[k];
          return `<tr><td>${on ? `<span class="tag warn">Warning</span>` : `<span class="tag">Clear</span>`}</td><td>${on ? FLAG[k](g) : { f1_launch_heavy: "Launch wallet bought under half of early buying", f2_launch_sold_out: "Launch wallet did not sell out in 15 minutes", f3_concentrated: "Buying spread beyond 5 wallets", f4_repeat_launcher: `Launch wallet opened ${g.prior_launches} earlier launches in our sample`, f5_shared_funder: g.funder_status === "found" ? `Funder linked to ${g.funder_prior_launches} earlier sampled launches` : fs[0].toUpperCase() + fs.slice(1) }[k]}</td>
            <td class="r small muted">${t && t.shown ? `with this warning ${pct(t.with.rate, 1)} still trading at 2 h (${t.with.k} of ${t.with.n}); without ${pct(t.without.rate, 1)}` : "track record shown once 30 launches carry it"}</td></tr>`; }).join("");
        return `<div class="section">${panel("Launch wallet check", "how the first wallets traded in the first 15 minutes", `<div class="scroll"><table class="tt"><tbody>${rows}</tbody></table></div>`, "",
          `<span>The launch wallet sent the first trade; it was the creator in 26 of 29 launches checked. Facts about trading, not about any person. Rules frozen on Solana before use.</span><a href="method.html">How it works${ICON.next}</a>`)}</div>`; })()}
      ${f.p_r2 != null ? `<div class="section">${panel("Price odds", "our chance at minute 15", `<div class="panel-b">${barlist([row("Doubles within 2 h", f.p_r2, f.b0_r2), row("Halves within 2 h", f.p_r1, f.b0_r1)], 1)}</div>`)}</div>` : ""}
      <div class="section">${panel("Proof", `batch ${esc(f.batch_id)}`, `<div class="panel-b"><p class="small">Hash <span class="mono">${esc(f.batch_sha256 || "")}</span><br>${f.block_time ? "Memo landed " + utc(f.block_time) + ", " : ""}${tx(f.memo_sig)}</p>${verifyBtn(f)}</div>`)}</div>`;
  },
  async track() {
    const [card, t] = await Promise.all([get("scorecard.json"), get("track.json"), loadMarket()]);
    shell("track", false, t.updated, card);
    const since = t.since_utc ? new Date(t.since_utc * 1000).toUTCString().slice(5, 22) + " UTC" : "–";
    const kpi = `<div class="kpis">
      <div><span>Calls since launch</span><strong>${int(t.calls)}</strong><small>since ${since}</small></div>
      <div><span>Graded at 2 hours</span><strong>${int(t.graded_2h)}</strong><small>the rest are still inside their 2 hours</small></div>
      <div><span>Still trading at 2 h</span><strong>${int(t.still_trading_2h)}</strong><small>${pct(t.base_rate_2h, 1)} of graded calls</small></div>
      <div><span>On Solana before the outcome</span><strong>${int(t.calls)}</strong><small>every counted call, memo within 45 min</small></div></div>`;
    const bands = barlist(t.bands.filter((b) => b.n).map((b) => ({ name: `We said ${b.band}`, sub: `${int(b.n)} calls, average ${pct(b.mean_forecast, 1)}`,
      v: b.rate || 0, lo: b.ci95 && b.ci95[0], hi: b.ci95 && b.ci95[1], tick: b.mean_forecast, text: pct(b.rate, 1), small: `${int(b.k)} of ${int(b.n)} still trading`,
      tip: `Calls we rated ${b.band}: ${b.k} of ${b.n} were still trading 2 hours after launch (${pct(b.rate, 1)}); we said ${pct(b.mean_forecast, 1)} on average` })), 1)
      + legend(["k-fill", "what happened"], ["k-tick", "what we said, on average"], CI);
    const daily = t.daily.length ? barlist(t.daily.map((d) => { const v = d.brier_skill_vs_b0, c = d.ci95;
      return { name: new Date(d.day + "T00:00:00Z").toUTCString().slice(0, 11), sub: `${int(d.n)} graded calls, ${int(d.positives)} still trading`,
        v: Math.max(0, v || 0), lo: c ? Math.max(0, c[0]) : null, hi: c ? Math.max(0, c[1]) : null, dim: !c || c[0] <= 0,
        text: v == null ? "–" : (v >= 0 ? "+" : "") + v.toFixed(2), small: c ? `range ${c[0].toFixed(2)} to ${c[1].toFixed(2)}` : esc(d.note || "too few to measure"),
        tip: "Brier skill against the launchpad's typical rate: 0 is no better, 1 is perfect" }; }), 0.5, true)
      + legend(CI, ["k-dim", "range includes zero"]) : `<p class="empty">The first day is still being graded.</p>`;
    const mini = (fs, empty) => fs.length ? `<div class="scroll"><table class="tt"><thead><tr><th>Token</th><th class="r">We said (2 h)</th><th>At 2 h</th><th class="r nosort">Go to</th></tr></thead><tbody>
      ${fs.map((f) => { const o = f.outcome || {}; return `<tr><td>${tokCell(f)}</td><td class="r num">${pct(f.p_y5)}</td><td>${o.y5 ? `<span class="tag hit">Still trading</span>` : `<span class="tag miss">Gone</span>`}</td>
        <td>${acts(f)}</td></tr>`; }).join("")}</tbody></table></div>` : `<p class="empty">${empty}</p>`;
    const W = t.warnings || {};
    const warn = Object.keys(FLAG).filter((k) => W[k]).map((k) => { const x = W[k];
      return `<tr><td>${esc(SHORT[k][0].toUpperCase() + SHORT[k].slice(1))}</td><td class="r num">${x.of ? pct(x.fired / x.of, 0) : "–"}<div class="muted small">${int(x.fired)} of ${int(x.of)}</div></td>
        <td class="r num">${x.shown ? pct(x.with.rate, 1) : "–"}<div class="muted small">${x.shown ? `${x.with.k} of ${x.with.n}` : "fewer than 30"}</div></td>
        <td class="r num">${pct(x.without.rate, 1)}<div class="muted small">${x.without.k} of ${x.without.n}</div></td>
        <td>${telling(k) ? `<span class="tag warn">Clear effect</span>` : `<span class="tag">No clear effect</span>`}</td></tr>`; }).join("");
    $("#main").innerHTML = `<div class="page-h"><div><h1>Track record</h1><p class="lede">How our calls turned out since we went live. Every call was written to Solana before its outcome existed, and every one is graded here, hits and misses alike.</p></div></div>
      ${panel("Since launch", "counted calls of every frozen model", kpi)}
      <div class="grid halves section">
        ${panel("Did our odds come true?", "share still trading 2 hours after launch, by what we said", `<div class="panel-b">${bands}
          <p class="note">If the odds are honest, each bar lands near its mark. For comparison, ${pct(t.base_rate_2h, 1)} of all graded launches were still trading.</p></div>`)}
        ${panel("Skill, day by day", "better than each launchpad's typical rate?", `<div class="panel-b">${daily}
          <p class="note">Brier skill: 0 means no better than the launchpad's usual survival rate, 1 means perfect. A grey bar's range still includes zero. Days are by launch date (UTC).</p></div>`)}
      </div>
      <div class="section">${panel("Best calls", "our highest-rated calls that were still trading 6 hours (or 7 days) later", survivorTable(t.best || []))}</div>
      <div class="grid halves section">
        ${panel("Rated high, gone within 2 hours", "our most confident misses", mini(t.missed_high || [], "No high-rated call has failed yet."))}
        ${panel("Rated low, still trading", "launches we gave little chance that kept going", mini(t.missed_low || [], "None yet."))}
      </div>
      <div class="section">${panel("Launch-wallet warnings", "how often each fired on live launches, and survival with and without it",
        warn ? `<div class="scroll"><table class="tt"><thead><tr><th>Warning</th><th class="r">Fired on</th><th class="r">Still trading at 2 h, with it</th><th class="r">Without it</th><th>Effect</th></tr></thead><tbody>${warn}</tbody></table></div>` : `<p class="empty">Not enough graded launches yet.</p>`,
        "", `<span>Rules frozen on Solana before the first result. A clear effect means the 95% ranges do not overlap.</span><a href="method.html">How warnings work${ICON.next}</a>`)}</div>
      ${(() => { const P = (card.facts || {}).pairing; if (!P) return "";
        const by = P.by_pairing, g = P.graduated_24h_among_live_at_15min, since = new Date(P.since_utc * 1000).toUTCString().slice(5, 16);
        const row = (k, name) => `<tr><td>${name}</td><td class="r num">${int(by[k].launches)}<div class="muted small">${pct(by[k].share, 1)} of launches</div></td>
          <td class="r num">${g[k].n ? pct(g[k].rate, 1) : "–"}<div class="muted small">${int(g[k].k)} of ${int(g[k].n)}${g[k].ci95 ? `, range ${pct(g[k].ci95[0], 1)} to ${pct(g[k].ci95[1], 1)}` : ""}</div></td></tr>`;
        return `<div class="section">${panel("What pump.fun curves are paired to", `every pump.fun launch since ${since}`, `<div class="scroll"><table class="tt"><thead><tr><th>Curve paired to</th><th class="r">Launches</th><th class="r">Graduated within 24 h</th></tr></thead>
          <tbody>${row("SOL", "SOL")}${row("token", "Another token")}${row("USDC", "USDC")}</tbody></table></div>`, "",
          `<span>Launch counts cover every pump.fun launch in GeckoTerminal's index. Graduation counts our 12% sample, among launches still trading at 15 minutes, from pump.fun's own completed flag. Examples paired to another token: ${P.examples_token_paired.slice(0, 3).map((m, i) => `<a href="https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(m)}" target="_blank" rel="noopener">${i + 1}</a>`).join(", ")}. Recompute it: <a href="https://github.com/owaisahmad870/hatchcast/blob/main/lt/pairing.py" target="_blank" rel="noopener">lt/pairing.py</a>.</span>`)}</div>`; })()}
`;
  },
  async search() {
    const [card, idx, themes] = await Promise.all([get("scorecard.json"), get("search.json"), get("themes.json").catch(() => null), loadMarket()]);
    shell("search", false, idx.updated, card);
    setThemes(themes);
    const q0 = (new URLSearchParams(location.search).get("q") || "").trim();
    $("#main").innerHTML = `<div class="page-h"><div><h1>Search</h1><p class="lede">Find a word, a narrative or a coin across every launch we sampled in the last 24 hours.</p></div></div>
      <form class="panel sform" id="sform" role="search" onsubmit="return false"><input id="sq" type="search" value="${esc(q0)}" placeholder="quantum, cat, $SYMBOL, or a token address" autocomplete="off" aria-label="Search"><button class="btn primary" type="submit">Search</button></form>
      <div id="sres"></div>`;
    const decode = (r) => ({ mint: r[0], name: r[1], symbol: r[2], dex: r[3], t0: r[4], live: r[5], p_y5: r[6], y5: r[7],
      flags: Object.fromEntries(idx.flags.map((k, i) => [k, !!(r[8] & (1 << i))])) });
    const draw = () => {
      const q = $("#sq").value.trim(), ql = q.toLowerCase().replace(/^\$/, "");
      history.replaceState(null, "", location.pathname + (q ? "?q=" + encodeURIComponent(q) : ""));
      if (ql.length < 2) { $("#sres").innerHTML = `<p class="empty">Type at least two letters.</p>`; return; }
      const words = Object.values(THEMES).filter((t) => t.theme.includes(ql) || ql.includes(t.theme)).sort((a, b) => b.launches_24h - a.launches_24h).slice(0, 8);
      const coins = idx.rows.map(decode).filter((c) => c.mint.toLowerCase() === ql || `${c.name || ""} ${c.symbol || ""}`.toLowerCase().includes(ql));
      const live = coins.filter((c) => c.live), graded = live.filter((c) => c.y5 != null), alive = graded.filter((c) => c.y5 === 1);
      const warned = live.filter((c) => raised(c.flags).some(telling));
      const sum = `<div class="kpis"><div><span>Sampled launches, 24 h</span><strong>${int(coins.length)}</strong><small>names or symbols matching "${esc(q)}"</small></div>
        <div><span>Still trading at 15 min</span><strong>${coins.length ? pct(live.length / coins.length, 0) : "–"}</strong><small>${int(live.length)} of ${int(coins.length)}</small></div>
        <div><span>Still trading at 2 h</span><strong>${graded.length ? pct(alive.length / graded.length, 0) : "–"}</strong><small>${int(alive.length)} of ${int(graded.length)} graded so far</small></div>
        <div><span>With a warning</span><strong class="${warned.length ? "down" : ""}">${live.length ? pct(warned.length / live.length, 0) : "–"}</strong><small>${int(warned.length)} of ${int(live.length)} still trading at 15 min</small></div></div>`;
      const wordList = words.length ? `<ul class="nar">${words.map((t) => `<li><div class="w"><span>${esc(t.theme)}</span><span class="tag state-${esc(t.state)}">${esc(t.state)}</span></div>
          <div class="x">${int(t.launches_24h)}<div class="n">launches, 24 h${t.launches_prior_72h ? ` · ${Math.round(t.lift_vs_own_history)}× usual` : " · new word"}</div></div>
          <div class="ex">${esc(t.examples.slice(0, 3).join(" · "))}</div>${themeWarn(t).length ? `<div class="ex">${themeTagsWarn(t)}</div>` : ""}</li>`).join("")}</ul>`
        : `<p class="empty">No tracked narrative matches "${esc(q)}". Narratives are words used in 15+ launches a day.</p>`;
      const order = coins.slice().sort((a, b) => (b.live - a.live) || ((b.p_y5 ?? -1) - (a.p_y5 ?? -1)) || (b.t0 - a.t0)).slice(0, 100);
      const out = (c) => c.y5 === 1 ? `<span class="tag hit">Still trading</span>` : c.y5 === 0 ? `<span class="tag miss">Gone</span>` : c.live ? (c.t0 + 7200 > Date.now() / 1000 ? `<span class="tag open">Open</span>` : `<span class="tag open">Grading</span>`) : `<span class="tag">Quiet by 15 min</span>`;
      const table = order.length ? `<div class="scroll"><table class="tt"><thead><tr><th>Token</th><th class="r">Our chance at 2 h</th><th>Status</th><th class="r hide-s">FDV · 1 h</th><th class="r nosort">Go to</th></tr></thead><tbody>
        ${order.map((c) => `<tr><td>${tokCell(c)}</td><td class="r">${c.p_y5 != null ? `<strong>${pct(c.p_y5)}</strong>` : `<span class="muted small">${c.live ? "not sampled for a call" : "no call: quiet by 15 min"}</span>`}</td>
          <td>${out(c)}</td><td class="r hide-s">${mcell(c)}</td><td>${acts(c)}</td></tr>`).join("")}</tbody></table></div>`
        : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)      // a token address we did not sample: still give the reader somewhere to go
          ? `<p class="empty">This address is not in our 12% sample of the last 24 hours, so Hatchcast has no call on it.<br><br>${acts({ mint: q, dex: q.endsWith("pump") ? "pump-fun" : "" }, true)}</p>`
          : `<p class="empty">No launch in our 24-hour sample matches "${esc(q)}".</p>`;
      $("#sres").innerHTML = `<div class="section">${panel(`Results for "${esc(q)}"`, "12% sample of all launches, last 24 hours", sum)}</div>
        <div class="grid split section">${panel("Coins", order.length < coins.length ? `top ${order.length} of ${coins.length}` : `${coins.length} found`, table, "",
            `<span>${DEF} Warnings show only where launches with them measurably did worse.</span>`)}
          ${panel("Narratives", "words in token names", wordList, "", `<a href="themes.html">All narratives${ICON.next}</a>`)}</div>`;
    };
    $("#sform").addEventListener("submit", draw);
    let tmr; $("#sq").addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(draw, 250); });
    if (q0) draw(); else $("#sres").innerHTML = `<p class="empty">Try a word from today's narratives, like ${Object.values(THEMES).slice(0, 3).map((t) => `<a href="search.html?q=${encodeURIComponent(t.theme)}">${esc(t.theme)}</a>`).join(", ")}.</p>`;
    $("#sq").focus();
  },
  async method() { const card = await get("scorecard.json").catch(() => ({ models: {} })); shell("method", false, card.updated, card); },
};
const page = document.body.dataset.page;
pages[page]().catch((e) => { $("#main").innerHTML = `<h1 class="long">The numbers did not load.</h1><p class="lede">They are published every few minutes. Try again shortly.</p><p class="muted small">${esc(e.message)}</p>`; });
