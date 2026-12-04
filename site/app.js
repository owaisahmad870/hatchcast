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
  const el = $("#status");
  if (!el || !STATE || !STATE.updated) return;
  const age = (Date.now() - STATE.updated) / 60000, every = STATE.every || 5, late = age > Math.max(20, 4 * every);
  const mins = (m) => m < 1 ? "under a minute" : Math.round(m) + (Math.round(m) === 1 ? " minute" : " minutes");
  const next = every - age;
  el.innerHTML = late ? `<strong>Delayed.</strong> Last update ${mins(age)} ago; updates usually arrive every ${mins(every)}.`
    : `<strong>Live.</strong> Updated ${mins(age)} ago. ${next > 0.5 ? "Next update in about " + mins(next) + "." : "Next update due any moment."}`;
  el.classList.toggle("late", late);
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

function shell(page, sample, updated) {
  if (sample) $("#notice").innerHTML = `<p class="notice" role="note"><strong>Sample forecasts.</strong> These come from a test model, not the frozen one, and never count as results.</p>`;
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

function spark(counts) {
  const W = 300, Hh = 44, n = counts.length, max = Math.max(...counts, 1);
  const x = (i) => 4 + (i * (W - 8)) / (n - 1), y = (v) => Hh - 5 - (v / max) * (Hh - 10);
  const pts = counts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Launches per hour over the last 48 hours, from ${int(Math.min(...counts))} to ${int(max)}">
    <polygon points="4,${Hh - 5} ${pts} ${W - 4},${Hh - 5}" fill="var(--accent)" opacity="0.1"/>
    <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(n - 1)}" cy="${y(counts[n - 1])}" r="4" fill="var(--accent)" stroke="var(--panel)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

// One forecast as a meter: bar = the forecast, tick = what is typical for that launchpad. Scale is always 0 to 100%.
const meter = (p, typical) => `<div class="mini"><div class="track" role="img" aria-label="forecast ${pct(p)}, typical ${pct(typical)}" title="forecast ${pct(p)}, typical for this launchpad ${pct(typical)}">
  <div class="fill" style="width:${w(p || 0)}%"></div>${typical != null ? `<div class="tick" style="left:calc(${w(typical)}% - 1px)"></div>` : ""}</div><strong class="num">${pct(p)}</strong></div>`;

function forecastTable(fs, n) {
  const rows = fs.slice(0, n).map((f) => {
    const o = f.outcome || {};
    const out = o.y5 == null ? `<span class="tag">awaiting</span>` : o.y5 ? `<span class="tag hit">still trading</span>` : `<span class="tag miss">gone</span>`;
    return `<tr><td><a href="t.html?mint=${encodeURIComponent(f.mint)}">${label(f)}</a><div class="muted small">${pad(f.dex)}, ${ago(f.t0)}</div></td>
      <td>${meter(f.p_y5, f.b0_y5)}</td><td class="r num hide-s">${pct(f.p_y6)}</td><td>${out}</td>
      <td class="r">${f.counted ? tx(f.memo_sig) : f.memo_sig ? '<span class="muted small">memo late</span>' : tx(null)}</td></tr>`;
  }).join("");
  return `<div class="scroll"><table><thead><tr><th>Launch</th><th>Chance still trading at 2 h</th><th class="r hide-s">At 6 h${Y6_BASELINE ? "<br><span class=\"muted\">not yet validated</span>" : ""}</th><th>Outcome at 2 h</th><th class="r">Proof</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${legend(["k-fill", "our forecast"], ["k-tick", "typical for that launchpad"])}`;
}

function reliability(bins) {
  if (!bins || !bins.length) return `<p class="muted">No graded forecasts yet. A forecast is graded two and a half hours after launch.</p>`;
  const W = 340, Hh = 320, m = 44, s = (v) => m + v * (W - m - 12), y = (v) => Hh - m - v * (Hh - m - 12);
  const grid = [0.25, 0.5, 0.75, 1].map((v) => `<line x1="${m}" x2="${s(1)}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/>`).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${s(v)}" y="${Hh - m + 16}" text-anchor="middle">${v * 100}%</text><text x="${m - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join("");
  const pts = bins.map((b) => `<line x1="${s(b.mean_forecast)}" x2="${s(b.mean_forecast)}" y1="${y(b.ci95[0])}" y2="${y(b.ci95[1])}" stroke="var(--ink)" stroke-opacity="0.55" stroke-width="2"/>
    <circle cx="${s(b.mean_forecast)}" cy="${y(b.observed)}" r="5" fill="var(--accent)" stroke="var(--paper)" stroke-width="2"><title>We said ${pct(b.mean_forecast, 1)}; ${pct(b.observed, 1)} happened (${b.n} forecasts)</title></circle>`).join("");
  return `<div class="two"><div><svg viewBox="0 0 ${W} ${Hh}" width="100%" style="max-width:380px" role="img" aria-label="What we forecast against what happened, by forecast band">
    ${grid}<line x1="${m}" y1="${y(0)}" x2="${s(1)}" y2="${y(0)}" stroke="var(--rule)"/><line x1="${s(0)}" y1="${y(0)}" x2="${s(1)}" y2="${y(1)}" stroke="var(--muted)" stroke-width="1"/>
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
    [L + pw - 4, T + ph - 6, "end", o.corners[3]], [L + pw, cy - 6, "end", "average " + pct(o.y.avg)]].map(([x, y, anchor, t]) => ({ x, y, anchor, w: t.length * 6.6, fixed: true }));
  const span = (l) => l.anchor === "start" ? [l.x, l.x + l.w] : l.anchor === "middle" ? [l.x - l.w / 2, l.x + l.w / 2] : [l.x - l.w, l.x];
  const all = lab.concat(fixed);
  for (let pass = 0; pass < 60; pass++) for (const a of all) for (const b of all) {
    if (a === b || (a.fixed && b.fixed)) continue;
    const ax = span(a), bx = span(b);
    const gap = a.pill || b.pill ? 24 : 16;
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
const MARK = { forecast: "F", outcome: "O", theme: "T", copycat: "C", launchpad: "L" };
const tok = (e) => `<a href="t.html?mint=${encodeURIComponent(e.mint)}">${esc(e.name || short(e.mint))}</a>${e.symbol ? ` <span class="muted">${esc(e.symbol)}</span>` : ""}`;
const themeTags = (e) => (e.themes || []).map((t) => `<a class="chip" href="themes.html">${esc(t)}</a>`).join("");
function message(e) {
  let head = "", body = "", meta = [];
  if (e.kind === "forecast") {
    head = `${tok(e)} on ${pad(e.dex)}: <strong>${pct(e.p)}</strong> chance of still trading at 2 h`;
    body = `Typical for ${pad(e.dex)} is ${pct(e.typical)}.${e.p >= 3 * (e.typical || 1) ? " Well above typical." : ""}`;
    meta.push(`<a href="https://solscan.io/tx/${esc(e.sig)}" target="_blank" rel="noopener">memo on Solana</a>`);
  } else if (e.kind === "outcome") {
    head = e.hit ? `${tok(e)} is still trading 2 h after launch` : `${tok(e)} stopped trading within 2 h`;
    body = `We said ${pct(e.p)}. In the hour before the 2 h mark: ${int(e.wallets)} wallets, $${int(e.usd)} of volume.`;
  } else if (e.kind === "theme") {
    head = `<strong>${esc(e.theme)}</strong> is surging in new token names`;
    body = `${int(e.launches_24h)} launches in 24 h, ${e.usual < 1 ? "a word almost never used before" : "usually " + int(e.usual) + " a day"}. For example ${e.examples.map(esc).join(", ")}.`;
  } else if (e.kind === "copycat") {
    head = `The name <strong>${esc(e.name)}</strong> launched ${int(e.launches)} times in the last hour`;
  } else if (e.kind === "launchpad") {
    head = `${pad(e.dex)} took <strong>${pct(e.share_1h, 0)}</strong> of launches in the last hour`;
    body = `${int(e.launches_1h)} launches. Its share over the day before was ${pct(e.share_day, 0)}.`;
  }
  return `<li class="msg k-${e.kind}" data-id="${esc(e.id)}"><span class="mark" aria-hidden="true">${MARK[e.kind]}</span>
    <div class="msg-main"><div class="msg-head">${head}</div>${body ? `<div class="msg-body">${body}</div>` : ""}
    <div class="msg-meta"><time datetime="${new Date(e.ts * 1000).toISOString()}" title="${utc(e.ts)}">${ago(e.ts)}</time>${e.dex && e.kind !== "launchpad" ? `<span>${pad(e.dex)}</span>` : ""}${themeTags(e)}${meta.join("")}</div></div></li>`;
}
let SEEN = null;   // ids already on screen, so fresh ones can be marked as they arrive
function pulse(feed, el, opts) {
  const now = Date.now() / 1000, q = new URLSearchParams(location.search);
  const st = { w: +(q.get("w") || opts.w || 2), kind: q.get("kind") || "", pad: q.get("pad") || "" };
  const pads = [...new Set(feed.events.map((e) => e.dex).filter(Boolean))].sort();
  const render = () => {
    const inWin = feed.events.filter((e) => e.ts >= now - st.w * 3600);
    const counts = Object.fromEntries(Object.keys(KINDS).map((k) => [k, inWin.filter((e) => e.kind === k).length]));
    const list = inWin.filter((e) => (!st.kind || e.kind === st.kind) && (!st.pad || e.dex === st.pad)).slice(0, opts.limit || 400);
    const fresh = SEEN ? new Set(list.map((e) => e.id).filter((id) => !SEEN.has(id))) : new Set();
    SEEN = new Set(feed.events.map((e) => e.id));
    el.innerHTML = `<div class="pulse-head"><div class="pulse-title">Pulse<span class="muted small"> ${int(inWin.length)} events in the last ${st.w} h</span></div>
      <div class="seg" role="group" aria-label="Time window">${WINDOWS.map(([h, t]) => `<button type="button" data-w="${h}" aria-pressed="${h === st.w}">${t}</button>`).join("")}</div></div>
      ${opts.compact ? "" : `<div class="pulse-tools"><div class="seg wrap" role="group" aria-label="Kind"><button type="button" data-k="" aria-pressed="${!st.kind}">All</button>${Object.entries(KINDS).map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${st.kind === k}">${t} <span class="n">${counts[k]}</span></button>`).join("")}</div>
        <label class="pad-pick">Launchpad<select name="pad"><option value="">All</option>${pads.map((d) => `<option value="${esc(d)}"${d === st.pad ? " selected" : ""}>${esc(PAD[d] || d)}</option>`).join("")}</select></label></div>`}
      ${list.length ? `<ol class="stream" aria-live="polite">${list.map(message).join("")}</ol>` : `<p class="empty">Nothing in the last ${st.w} h${st.kind || st.pad ? " for this filter" : ""}. Events appear as launches are forecast and graded.</p>`}
      ${opts.compact ? `<a class="more" href="pulse.html">Open the full stream</a>` : ""}`;
    el.querySelectorAll(".stream .msg").forEach((m) => fresh.has(m.dataset.id) && m.classList.add("fresh"));
    el.querySelectorAll("[data-w]").forEach((b) => b.onclick = () => { st.w = +b.dataset.w; sync(); });
    el.querySelectorAll("[data-k]").forEach((b) => b.onclick = () => { st.kind = b.dataset.k; sync(); });
    const sel = el.querySelector("select[name=pad]"); if (sel) sel.onchange = () => { st.pad = sel.value; sync(); };
  };
  const sync = () => { if (!opts.compact) { const u = new URLSearchParams(Object.entries({ w: st.w, kind: st.kind, pad: st.pad }).filter(([, v]) => v)); history.replaceState(null, "", location.pathname + "?" + u); } render(); };
  render();
}

const pages = {
  async index() {
    const [card, themes, live, feed] = await Promise.all([get("scorecard.json"), get("themes.json").catch(() => null), get("live.json").catch(() => ({ forecasts: [] })), get("feed.json").catch(() => null)]);
    shell("index", isSample(card), card.updated);
    const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, s5 = card.silent_tokens.y5, s6 = card.silent_tokens.y6;
    const all = (liveRate, silent) => 1000 * (a.rate * (liveRate || 0) + (1 - a.rate) * ((silent && silent.rate) || 0));
    const at15 = 1000 * a.rate, at2 = all(o.y5.rate, s5), at6 = all(o.y6.rate, s6);
    const funnel = barlist([
      { name: "Launched", v: 1000, text: "1,000", tip: "1,000 launches" },
      { name: "Trading at 15 min", v: at15, text: int(at15), small: `${int(a.k)} of ${int(a.n)} sampled`, tip: `${pct(a.rate, 1)} of sampled launches had a trade in minutes 10 to 15` },
      { name: "Trading at 2 h", v: at2, text: at2.toFixed(0), small: `${int(o.y5.k + s5.survived)} seen`, tip: `About ${at2.toFixed(1)} per 1,000: ${pct(o.y5.rate, 1)} of those alive at minute 15, plus ${pct(s5.rate, 2)} of the silent ones` },
      { name: "Trading at 6 h", v: at6, text: at6.toFixed(0), small: `${int(o.y6.k + s6.survived)} seen`, tip: `About ${at6.toFixed(1)} per 1,000` }], 1000);
    const pr = [rateRow("Lost half or more", o.r1, "within 2 hours"), rateRow("Fell 90% or more", o.r1b, "within 2 hours"), rateRow("At least doubled", o.r2, "at some point in 2 hours"), rateRow("Tripled, then gave back over half", o.r3, "within 6 hours")];
    const prMax = niceMax(Math.max(...pr.map((r) => r.hi || r.v)));
    const padPts = f.by_launchpad.filter((p) => p.alive_2h_among_live.n >= 20);
    const allLive = { x: a.rate, y: o.y5.rate };
    const padQuad = padPts.length >= 2 ? safe(() => quad(padPts.map((p) => ({ label: PAD[p.launchpad] || p.launchpad, logo: LOGO[p.launchpad], x: p.alive_at_minute_15.rate, y: p.alive_2h_among_live.rate, n: p.alive_2h_among_live.n,
        tip: `${PAD[p.launchpad] || p.launchpad}: ${pct(p.alive_at_minute_15.rate, 1)} still trading at 15 min; of those, ${pct(p.alive_2h_among_live.rate, 1)} still trading at 2 h (${p.alive_2h_among_live.k} of ${p.alive_2h_among_live.n}, 95% range ${range(p.alive_2h_among_live.ci95)})` })),
      { id: "pad", aria: "Launchpads by share still trading at 15 minutes and share of those still trading at 2 hours", x: { name: "still trading at 15 minutes", avg: allLive.x }, y: { name: "↑ of those, still trading at 2 hours", avg: allLive.y },
        corners: ["Few start, more last", "Start strong and last", "Quiet and gone", "Start strong, then fade"], bad: "br", badName: "busy at first, gone by 2 hours", size: "launches graded" })) : "";
    const riskPts = padPts.filter((p) => p.r1_among_live && p.r2_among_live && p.r1_among_live.n >= 20 && p.r2_among_live.n >= 20);   // older data may lack these
    const riskQuad = riskPts.length >= 2 ? safe(() => quad(riskPts.map((p) => ({ label: PAD[p.launchpad] || p.launchpad, logo: LOGO[p.launchpad], x: p.r1_among_live.rate, y: p.r2_among_live.rate, n: p.r1_among_live.n,
        tip: `${PAD[p.launchpad] || p.launchpad}: ${pct(p.r1_among_live.rate, 1)} lost half or more within 2 h; ${pct(p.r2_among_live.rate, 1)} at least doubled (of ${p.r1_among_live.n} launches trading at 15 min)` })),
      { id: "risk", aria: "Launchpads by share that halved and share that doubled within 2 hours", x: { name: "lost half or more within 2 hours →", avg: o.r1.rate }, y: { name: "↑ at least doubled within 2 hours", avg: o.r2.rate },
        corners: ["Upside, little downside", "Wild both ways", "Calm", "Mostly downside"], bad: "br", badName: "more halve than double", size: "launches measured" })) : "";
    const ph = f.launches_per_hour && f.launches_per_hour.counts;
    $("#main").innerHTML = `
      <h1>${pct(1 - a.rate, 0)} of new Solana tokens fall silent within 15 minutes.</h1>
      <p class="lede">We forecast which of the rest survive, and fingerprint every forecast on Solana before the answer exists.</p>
      <div class="actions"><a class="btn primary" href="live.html">See live forecasts</a><a class="btn" href="scorecard.html#verify">Verify one on Solana</a></div>
      <div class="two" style="margin-top:26px">
        <div class="panel">${chart("Out of every 1,000 launches", "How many are still trading as time passes.", funnel)}</div>
        <div class="stat panel"><div class="value">${int(f.launches_24h)}</div><div class="label">tokens launched on Solana launchpads in the last 24 hours</div>
          ${ph ? spark(ph) + `<div class="src">Launches per hour over 48 hours. Latest ${int(ph[ph.length - 1])}, peak ${int(Math.max(...ph))}.</div>` : ""}</div>
      </div>
      <p class="note">"Still trading" means at least 5 different wallets and $500 of volume in the hour before the mark. A market still exists; it does not mean the price went up.</p>
      <h2>If it is still trading at minute 15, what happens to the price?</h2>
      ${o.r1.n ? chart("Share of launches alive at minute 15", `Measured from one-minute prices. Scale: 0 to ${pct(prMax, 0)}.`, barlist(pr, prMax, true) + legend(CI)) : `<p class="muted">Price outcomes are being measured; first results appear within hours.</p>`}
      <h2>Which launchpads last?</h2>
      ${padQuad ? `<p class="chart-sub">Each mark is a launchpad. Right means more of its launches are still trading 15 minutes in; up means more of those are still trading at 2 hours. Lines cross at the average.</p>${padQuad}` : `<p class="muted">Not enough graded launches yet.</p>`}
      ${riskQuad ? `<h2>Where prices go after minute 15</h2><p class="chart-sub">Among launches still trading at 15 minutes, by launchpad. Right: more lost half their price within 2 hours. Up: more at least doubled.</p>${riskQuad}` : ""}
      ${themes && themes.surging.length ? `<h2>What is surging</h2>${chart("Launches in the last 24 hours, by word in the token name", `Words running at twice their usual rate or more. <a href="themes.html">All themes</a>`,
        barlist(themes.surging.slice(0, 5).map((t) => ({ name: `<strong>${esc(t.theme)}</strong>`, sub: esc(t.examples.slice(0, 2).join(", ")), v: t.launches_24h, tick: t.launches_prior_72h / 3, text: int(t.launches_24h),
          small: `usually ${int(t.launches_prior_72h / 3)} a day`, tip: `${int(t.launches_24h)} launches in 24 h; ${int(t.launches_prior_72h / 3)} a day over the 3 days before` })), Math.max(...themes.surging.slice(0, 5).map((t) => t.launches_24h)), true) + legend(["k-tick", "its usual day"]))}` : ""}
      <h2>Pulse</h2><section class="pulse" id="pulse-mini"></section>
      <h2>Latest forecasts</h2>${live.forecasts.length ? forecastTable(live.forecasts, 6) + `<p><a href="live.html">All recent forecasts</a></p>` : `<p class="muted">No forecasts yet.</p>`}`;
    if (feed) pulse(feed, $("#pulse-mini"), { w: 2, compact: true, limit: 6 });
  },
  async pulse() {
    const [card, feed] = await Promise.all([get("scorecard.json"), get("feed.json")]);
    shell("pulse", isSample(card), feed.updated);
    $("#main").innerHTML = `<h1>What just happened on Solana launchpads.</h1>
      <p class="lede">Forecasts as they go on-chain, outcomes as they are measured, themes and copycat names as they surge. Updated every few minutes.</p><section class="pulse" id="pulse"></section>`;
    pulse(feed, $("#pulse"), { w: 2 });
  },
  async live() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json")]);
    shell("live", isSample(card), live.updated);
    const q = new URLSearchParams(location.search), all = live.forecasts;
    const pads = [...new Set(all.map((f) => f.dex))].sort();
    const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`;
    const f0 = { pad: q.get("pad") || "", band: q.get("band") || "", out: q.get("out") || "", find: q.get("find") || "" };
    $("#main").innerHTML = `<h1>Launches still trading at minute 15, and their odds.</h1>
      <p class="lede">Each bar is our forecast, made 15 minutes after launch. The mark shows what is typical for that launchpad.</p>
      <form class="filters" id="filters" role="search" aria-label="Filter forecasts" onsubmit="return false">
        <label>Launchpad<select name="pad">${opt("", "All", f0.pad)}${pads.map((d) => opt(d, PAD[d] || d, f0.pad)).join("")}</select></label>
        <label>Chance at 2 h<select name="band">${opt("", "Any", f0.band)}${opt("5", "5% or more", f0.band)}${opt("20", "20% or more", f0.band)}${opt("50", "50% or more", f0.band)}</select></label>
        <label>Outcome<select name="out">${opt("", "Any", f0.out)}${opt("awaiting", "Awaiting", f0.out)}${opt("alive", "Still trading", f0.out)}${opt("gone", "Gone", f0.out)}</select></label>
        <label>Name<input name="find" type="search" value="${esc(f0.find)}" placeholder="Name or symbol" autocomplete="off"></label>
        <button class="btn small" type="reset">Clear</button>
      </form>
      <p class="muted small" id="count" aria-live="polite"></p><div id="table"></div>
      <p class="muted small">Latest ${all.length} forecasts, from a 12% sample of launches. Proof links each Solana memo; only forecasts memo'd within 45 minutes of launch are graded.</p>`;
    const form = $("#filters");
    const draw = () => {
      const v = Object.fromEntries(new FormData(form)), needle = v.find.trim().toLowerCase();
      const rows = all.filter((f) => (!v.pad || f.dex === v.pad) && (!v.band || (f.p_y5 || 0) >= v.band / 100)
        && (!v.out || (v.out === "awaiting" ? f.outcome.y5 == null : v.out === "alive" ? f.outcome.y5 === 1 : f.outcome.y5 === 0))
        && (!needle || `${f.name || ""} ${f.symbol || ""} ${f.mint}`.toLowerCase().includes(needle)));
      $("#table").innerHTML = rows.length ? forecastTable(rows, 300) : `<p class="muted">No forecast matches these filters.</p>`;
      $("#count").textContent = rows.length === all.length ? `${all.length} forecasts` : `${rows.length} of ${all.length} forecasts`;
      const u = new URLSearchParams(Object.entries(v).filter(([, x]) => x)); history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : ""));
    };
    form.addEventListener("input", draw);
    form.addEventListener("reset", () => setTimeout(draw, 0));
    draw();
  },
  async scorecard() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json").catch(() => ({ forecasts: [] }))]);
    shell("scorecard", isSample(card), card.updated);
    const skill = (a) => { const B = [["b0", "Launchpad base rate"], ["b1", "Simple model"], ["b1r", "Model that knows recency"]];
      const rows = B.map(([b, n]) => { const v = a["brier_skill_vs_" + b], c = a.ci95["brier_skill_vs_" + b];
        return { name: n, v: Math.max(0, v), lo: Math.max(0, c[0]), hi: Math.max(0, c[1]), text: (v >= 0 ? "+" : "") + v.toFixed(3), small: `${c[0].toFixed(3)} to ${c[1].toFixed(3)}`, dim: c[0] <= 0,
                 tip: `Brier skill ${v.toFixed(3)} against ${n.toLowerCase()}, 95% confidence range ${c[0].toFixed(3)} to ${c[1].toFixed(3)}` }; });
      return chart("How much better than each baseline", "Brier skill: 0 is no better than the baseline, 1 is perfect. Grey means the range includes zero.", barlist(rows, niceMax(Math.max(0.1, ...rows.map((r) => r.hi))), true) + legend(CI, ["k-dim", "not clearly above zero"])); };
    const model = ([sha, v]) => `<h2>Model ${esc(sha)} ${v.sample ? '<span class="tag">sample</span>' : ""}</h2>
      ${chart("Forecasts made, and how many count", "A forecast counts only if its Solana memo landed within 45 minutes of launch.", barlist([
        { name: "Made", v: v.forecasts, text: int(v.forecasts), small: `${int(v.batches)} batches`, tip: `${int(v.forecasts)} forecasts in ${int(v.batches)} batches` },
        { name: "Counted", v: v.counted, text: int(v.counted), small: v.memo_lag_seconds_after_T ? `memo typically ${Math.round(v.memo_lag_seconds_after_T.p50 / 60)} min after forecast` : "", tip: `${int(v.counted)} memo'd before the deadline` },
        { name: "Excluded", v: v.excluded_memo_after_deadline + v.memo_pending, dim: true, text: int(v.excluded_memo_after_deadline + v.memo_pending), small: `${int(v.excluded_memo_after_deadline)} late, ${int(v.memo_pending)} pending`, tip: "memo after the deadline, or not yet confirmed" }], Math.max(v.forecasts, 1)))}
      ${[["y5", "Still trading at 2 hours"], ["y6", "Still trading at 6 hours"]].map(([t, title]) => { const x = v.targets[t], a = x.all || {};
        return `<h3>${title}</h3><p class="muted small">${int(x.scored)} graded, ${int(x.positives)} still trading, ${int(x.awaiting_outcome)} awaiting their outcome.${x.degraded ? ' <strong>Degraded: 7-day skill is no longer clearly above zero, or calibration left the 0.8 to 1.2 band.</strong>' : ""}</p>
        ${a.ci95 ? skill(a) + `<p class="muted small">Calibration slope ${a.calibration_slope.toFixed(2)} (1.00 is perfect; the bar is 0.80 to 1.20). ${a.n_blocks} six-hour blocks behind the ranges. ${a.passes_bar ? "Meets the pre-registered bar." : "Does not meet the pre-registered bar."}</p>` : `<p class="muted small">${esc(a.note || "Not enough graded forecasts to measure skill yet.")}</p>`}
        ${reliability(x.reliability)}`; }).join("")}`;
    const seen = new Set(), batches = live.forecasts.filter((f) => f.memo_sig && !seen.has(f.batch_id) && seen.add(f.batch_id)).slice(0, 25);
    $("#main").innerHTML = `<h1>The report card.</h1>
      <p class="lede">Every forecast is hashed into a Solana memo before its outcome exists. Late ones are counted and shown, never graded.</p>
      <p class="muted small">${int(card.live_tokens_since_first_batch)} launches were eligible for a forecast since the first batch; ${int(card.live_tokens_without_counted_forecast)} got none that counts.</p>
      ${Object.entries(card.models).map(model).join("") || `<p class="muted">No forecasts have been made yet.</p>`}
      <h2 id="verify">Verify a batch yourself</h2>
      <p>Your browser downloads the batch file, hashes it, then reads the memo straight from Solana. Nothing on this page is trusted for the check.</p>
      <div class="scroll"><table><thead><tr><th>Batch</th><th>Memo landed</th><th>Check</th></tr></thead><tbody>${batches.map((f) => `<tr><td class="num">${esc(f.batch_id)}<div class="mono muted">${esc((f.batch_sha256 || "").slice(0, 20))}…</div></td><td class="num small">${f.block_time ? utc(f.block_time) : "–"}<div>${tx(f.memo_sig)}</div></td><td>${verifyBtn(f)}</td></tr>`).join("")}</tbody></table></div>`;
    if (location.hash === "#verify") document.getElementById("verify").scrollIntoView();
  },
  async themes() {
    const [card, t] = await Promise.all([get("scorecard.json"), get("themes.json")]);
    shell("themes", false, t.updated);
    const surge = (list) => barlist(list.map((x) => ({ name: `<strong>${esc(x.theme)}</strong> <span class="tag state-${esc(x.state)}">${esc(x.state)}</span>`, sub: esc(x.examples.slice(0, 2).join(", ")),
      v: x.launches_24h, tick: x.launches_prior_72h / 3, text: int(x.launches_24h), small: `usually ${int(x.launches_prior_72h / 3)} a day`,
      tip: `${int(x.launches_24h)} launches in 24 h; ${int(x.launches_prior_72h / 3)} a day over the 3 days before; ${int(x.launches_1h)} in the last hour` })), Math.max(...list.map((x) => x.launches_24h), 1), true);
    const tp = t.surging.concat(t.biggest).filter((x, i, arr) => x.alive_2h.of_live_labelled >= 20 && arr.findIndex((y) => y.theme === x.theme) === i).slice(0, 12);
    const liveRate = card.facts.outcomes_among_live.y5.rate;
    const heat = (x) => Math.min(1, (x.lift_vs_own_history - 1) / 9);   // 1x its usual rate = 0, 10x or more = the right edge
    const themeQuad = tp.length >= 2 ? safe(() => quad(tp.map((x) => ({ label: x.theme, x: heat(x), y: x.alive_2h.survived / x.alive_2h.of_live_labelled, n: x.alive_2h.of_live_labelled,
        tip: `${x.theme}: ${int(x.launches_24h)} launches in 24 h (${x.lift_vs_own_history}x its usual rate); ${x.alive_2h.survived} of ${x.alive_2h.of_live_labelled} graded launches still trading at 2 h` })),
      { id: "theme", marker: "pill", aria: "Themes by how fast they are surging and how many of their launches last two hours", x: { name: "surging harder →  (1x to 10x its usual rate)", avg: heat({ lift_vs_own_history: 2 }), max: 1, avgLabel: "2x usual" },
        y: { name: "↑ still trading at 2 hours", avg: liveRate }, corners: ["Steady and lasting", "Hot and lasting", "Steady and fading", "Hot air"], bad: "br", badName: "surging, but launches do not last", size: "launches graded" })) : "";
    $("#main").innerHTML = `<h1>What Solana is launching right now.</h1>
      <p class="lede">A theme is a word in new token names. ${int(t.launches_24h)} tokens launched in the last 24 hours.</p>
      <h2>Surging</h2>
      <form class="filters" id="tfilters" aria-label="Filter themes" onsubmit="return false">
        <label>Trend<select name="state"><option value="">All</option><option value="born">Born</option><option value="rising">Rising</option><option value="peaking">Peaking</option><option value="fading">Fading</option></select></label>
        <label>At least<select name="min"><option value="0">Any size</option><option value="100">100 launches</option><option value="500">500 launches</option></select></label>
      </form>
      <div id="surge"></div>
      ${themeQuad ? `<h2>Hype or staying power?</h2><p class="chart-sub">Themes with at least 20 graded launches. Right: surging harder against their own usual rate. Up: more launches still trading at 2 hours. The vertical line is twice the usual rate.</p>${themeQuad}` : ""}
      ${t.copycats_last_hour.length ? `<h2>Copycat storms, last hour</h2><p class="muted">The same name launched five times or more.</p><p>${t.copycats_last_hour.map((c) => `<span class="tag">${esc(c.name)} × ${int(c.launches)}</span>`).join(" ")}</p>` : ""}
      <h2>Biggest</h2>${chart("Most common words, last 24 hours", "Regardless of trend.", surge(t.biggest.slice(0, 10)) + legend(["k-tick", "its usual day"]))}`;
    const tf = $("#tfilters");
    const tdraw = () => { const v = Object.fromEntries(new FormData(tf)), list = t.surging.filter((x) => (!v.state || x.state === v.state) && x.launches_24h >= +v.min);
      $("#surge").innerHTML = list.length ? chart("Launches in the last 24 hours", "Words at twice their usual rate or more. Born: almost never seen before. Rising, peaking, fading: the last 6 hours against the last 24.", surge(list.slice(0, 15)) + legend(["k-tick", "its usual day"])) : `<p class="muted">No surging theme matches.</p>`; };
    tf.addEventListener("input", tdraw); tdraw();
  },
  async t() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json")]);
    shell("live", isSample(card), live.updated);
    const mint = new URLSearchParams(location.search).get("mint"), f = live.forecasts.find((x) => x.mint === mint);
    if (!f) { $("#main").innerHTML = `<h1>No recent forecast for this token.</h1><p class="lede">Hatchcast forecasts a 12% sample of launches, and only those still trading 15 minutes after launch. This page covers the latest ${live.forecasts.length} forecasts.</p>`; return; }
    const o = f.outcome || {}, yn = (v, yes, no) => v == null ? `<span class="tag">not known yet</span>` : v ? `<span class="tag hit">${yes}</span>` : `<span class="tag miss">${no}</span>`;
    const row = (name, p, b) => ({ name, v: p || 0, tick: b, text: pct(p), small: `typical ${pct(b)}`, tip: `forecast ${pct(p)}; typical for this launchpad ${pct(b)}` });
    $("#main").innerHTML = `<h1>${esc(f.name || "Unnamed token")}</h1>
      <p class="lede">${f.symbol ? esc(f.symbol) + ", " : ""}${pad(f.dex)}, launched ${utc(f.t0)}</p><p class="mono muted">${esc(f.mint)}</p>
      ${chart("Chance it is still trading", `Forecast frozen 15 minutes after launch by model ${esc(f.model_sha)}${f.sample ? " (sample model)" : ""}. Scale: 0 to 100%.`, barlist([row("Two hours after launch", f.p_y5, f.b0_y5), row("Six hours after launch" + (Y6_BASELINE ? " <small>simple baseline, not yet validated</small>" : ""), f.p_y6, f.b0_y6)], 1) + legend(["k-fill", "our forecast"], ["k-tick", "typical for this launchpad"]))}
      <p class="muted small">${f.counted ? "Its memo landed inside the 45-minute deadline, so it counts on the scorecard." : "Its memo did not land inside the 45-minute deadline, so it is not graded."}</p>
      <h2>What happened</h2>
      <table><tbody><tr><td>Two hours after launch</td><td>${yn(o.y5, "still trading", "no longer trading")}</td></tr><tr><td>Six hours after launch</td><td>${yn(o.y6, "still trading", "no longer trading")}</td></tr>
      <tr><td>Price within two hours</td><td>${yn(o.r1, "lost half or more", "did not halve")} ${yn(o.r2, "at least doubled", "never doubled")}</td></tr>
      <tr><td>Price within six hours</td><td>${yn(o.r3, "tripled, then gave back over half", "no pump-and-dump pattern")}</td></tr></tbody></table>
      <h2>Proof</h2><p class="small">Batch ${esc(f.batch_id)}, hash <span class="mono">${esc(f.batch_sha256 || "")}</span><br>${f.block_time ? "Memo landed " + utc(f.block_time) + ", " : ""}${tx(f.memo_sig)}</p>${verifyBtn(f)}`;
  },
  async method() { const card = await get("scorecard.json").catch(() => ({ models: {} })); shell("method", false, card.updated); },
};
const page = document.body.dataset.page;
pages[page]().catch((e) => { $("#main").innerHTML = `<h1 class="long">The numbers did not load.</h1><p class="lede">They are published every few minutes. Try again shortly.</p><p class="muted small">${esc(e.message)}</p>`; });
