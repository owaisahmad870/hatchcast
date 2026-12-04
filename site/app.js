// Hatchcast site. Static: every number on these pages is read from JSON the pipeline publishes on the data branch.
const REPO = "owaisahmad870/hatchcast";
// Local preview only: on localhost the pages read ./_data/ (a copy made by the developer). Never a URL parameter,
// so a link can never make this site show someone else's numbers.
const DATA = ["localhost", "127.0.0.1"].includes(location.hostname) ? "_data/" : `https://raw.githubusercontent.com/${REPO}/data/`;
const RPC = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const WALLET = "2cTh276s6om5dxaZkLaWn4DRzxNQiTLiE4Nn1d5i8oQd";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const get = (f) => fetch(DATA + f + "?v=" + Math.floor(Date.now() / 120000)).then((r) => { if (!r.ok) throw new Error(f + " " + r.status); return r.json(); });
const pct = (x, d) => x == null ? "–" : (100 * x).toFixed(d ?? (x < 0.1 ? 1 : 0)) + "%";
const int = (n) => n == null ? "–" : Number(n).toLocaleString("en-US");
const ago = (s) => { const m = Math.max(0, Math.round((Date.now() / 1000 - s) / 60)); return m < 90 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
const utc = (s) => new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const ci = (r) => r && r.ci95 ? `${pct(r.ci95[0], 1)} to ${pct(r.ci95[1], 1)}` : "–";
const short = (a) => a ? a.slice(0, 4) + "…" + a.slice(-4) : "";
const tx = (sig) => sig ? `<a href="https://solscan.io/tx/${esc(sig)}" target="_blank" rel="noopener">memo</a>` : `<span class="muted">pending</span>`;
const PAD = { "pump-fun": "pump.fun", "meteora-dbc": "Meteora DBC", "raydium-launchlab": "Raydium LaunchLab", "letsbonk-fun": "LetsBonk", "bags-fm": "Bags", "stonkfun": "Stonk.fun", "moonshot": "Moonshot", "moonit": "Moonit" };
const pad = (d) => esc(PAD[d] || d);
const label = (f) => esc(f.name || short(f.mint)) + (f.symbol ? ` <span class="muted">${esc(f.symbol)}</span>` : "");

function shell(page, sample, updated) {
  const nav = [["index.html", "Today"], ["live.html", "Live"], ["scorecard.html", "Scorecard"], ["themes.html", "Themes"], ["method.html", "Method"]]
    .map(([h, t]) => `<a href="${h}"${h.startsWith(page) ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  document.body.insertAdjacentHTML("afterbegin", `<header class="site"><div class="wrap"><a class="brand" href="index.html">Hatchcast</a><nav aria-label="Pages">${nav}</nav></div></header>` +
    (sample ? `<div class="banner" role="note"><div class="wrap"><strong>SAMPLE</strong> · The forecasts shown come from a test model, not the frozen one. They exercise the pipeline and are never counted as results. The frozen model starts on 7 Dec 2026.</div></div>` : ""));
  document.body.insertAdjacentHTML("beforeend", `<footer><div class="wrap">
    <p>On-chain data provided by <a href="https://www.geckoterminal.com" target="_blank" rel="noopener">GeckoTerminal</a>. Powered by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">CoinGecko API</a>. Forecasts and scores are our own model, not CoinGecko fields.</p>
    <p>Counts cover launches in GeckoTerminal's index, a 12% sample of them for anything involving trades. Nothing here is financial advice. ${updated ? "Data updated " + esc(updated.replace("T", " ").replace("Z", " UTC")) + "." : ""}</p>
    <p><a href="https://github.com/${REPO}" target="_blank" rel="noopener">Source and pre-registrations</a></p></div></footer>`);
}
const isSample = (card) => { const m = Object.values(card.models || {}); return m.length === 0 || m.every((x) => x.sample); };
const fact = (big, text, src) => `<div class="fact"><div class="big">${big}</div><div class="label">${text}</div><div class="src">${src}</div></div>`;
const src = (r) => r && r.n ? `${int(r.k)} of ${int(r.n)} · 95% CI ${ci(r)}` : "no data yet";

function forecastRows(fs, n) {
  return fs.slice(0, n).map((f) => {
    const o = f.outcome || {};
    const out = o.y5 == null ? `<span class="pill">awaiting</span>` : o.y5 ? `<span class="pill hit">still trading at 2 h</span>` : `<span class="pill miss">gone by 2 h</span>`;
    return `<tr><td><a href="t.html?mint=${encodeURIComponent(f.mint)}">${label(f)}</a><div class="muted small">${pad(f.dex)} · ${ago(f.t0)}</div></td>
      <td class="r num"><strong>${pct(f.p_y5)}</strong><div class="muted small">typical ${pct(f.b0_y5)}</div></td>
      <td class="r num hide-s">${pct(f.p_y6)}</td><td>${out}</td><td class="r">${f.counted ? tx(f.memo_sig) : f.memo_sig ? '<span class="muted small">memo late</span>' : tx(null)}</td></tr>`;
  }).join("");
}
const forecastTable = (fs, n) => `<div class="scroll"><table><thead><tr><th>Launch</th><th class="r">Chance still trading at 2 h</th><th class="r hide-s">At 6 h</th><th>Outcome</th><th class="r">On Solana</th></tr></thead><tbody>${forecastRows(fs, n)}</tbody></table></div>`;

function reliability(bins) {
  if (!bins || !bins.length) return `<p class="muted">No graded forecasts yet. A forecast is graded two hours after launch, plus half an hour for the data to settle.</p>`;
  const W = 320, Hh = 320, m = 40, s = (v) => m + v * (W - m - 10), y = (v) => Hh - m - v * (Hh - m - 10);
  const pts = bins.map((b) => `<line x1="${s(b.mean_forecast)}" x2="${s(b.mean_forecast)}" y1="${y(b.ci95[0])}" y2="${y(b.ci95[1])}" stroke="var(--accent)" stroke-width="1.5"/>
    <circle cx="${s(b.mean_forecast)}" cy="${y(b.observed)}" r="${Math.min(9, 3 + Math.sqrt(b.n) / 3)}" fill="var(--accent)"><title>forecast ${pct(b.mean_forecast, 1)}, observed ${pct(b.observed, 1)}, n=${b.n}</title></circle>`).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${s(v)}" y="${Hh - m + 16}" text-anchor="middle">${v * 100}%</text><text x="${m - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${Hh}" width="100%" style="max-width:360px" role="img" aria-label="Forecast against what happened, by forecast band">
    <line x1="${s(0)}" y1="${y(0)}" x2="${s(1)}" y2="${y(1)}" stroke="var(--rule)" stroke-dasharray="4 4"/><line x1="${m}" y1="${y(0)}" x2="${s(1)}" y2="${y(0)}" stroke="var(--rule)"/><line x1="${m}" y1="${y(0)}" x2="${m}" y2="${y(1)}" stroke="var(--rule)"/>
    ${ticks}${pts}<text x="${s(0.5)}" y="${Hh - 4}" text-anchor="middle">what we forecast</text></svg>
    <div class="scroll"><table><thead><tr><th>We said</th><th class="r">Forecasts</th><th class="r">Average forecast</th><th class="r">Happened</th><th class="r hide-s">95% CI</th></tr></thead><tbody>${bins.map((b) =>
      `<tr><td>${pct(b.from, 0)} to ${pct(b.to, 0)}</td><td class="r num">${int(b.n)}</td><td class="r num">${pct(b.mean_forecast, 1)}</td><td class="r num"><strong>${pct(b.observed, 1)}</strong></td><td class="r num hide-s">${pct(b.ci95[0], 1)} to ${pct(b.ci95[1], 1)}</td></tr>`).join("")}</tbody></table></div>`;
}

async function sha256hex(buf) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function verify(file, sha, sig, out) {
  const line = (t, ok) => out.insertAdjacentHTML("beforeend", `<div>${ok == null ? "…" : ok ? "✓" : "✗"} ${t}</div>`);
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
const verifyBtn = (f) => f.memo_sig ? `<button class="btn ghost" data-file="${esc(f.batch_file)}" data-sha="${esc(f.batch_sha256)}" data-sig="${esc(f.memo_sig)}" onclick="hcVerify(this)">Verify in your browser</button><div class="verify-out" aria-live="polite"></div>` : "";

const pages = {
  async index() {
    const [card, themes, live] = await Promise.all([get("scorecard.json"), get("themes.json").catch(() => null), get("live.json").catch(() => ({ forecasts: [] }))]);
    shell("index", isSample(card), card.updated);
    const f = card.facts, o = f.outcomes_among_live, a = f.alive_at_minute_15, sil = card.silent_tokens.y5;
    const dead = a.rate == null ? null : 1 - a.rate;
    $("#main").innerHTML = `
      <h1>${pct(dead, 0)} of new Solana tokens are already silent 15 minutes after launch.</h1>
      <p class="lede">Hatchcast forecasts the rest: for every launch still trading at minute 15, the chance it is still trading two and six hours later. Each batch of forecasts is fingerprinted on Solana before the answer is known, then graded in public.</p>
      <p><a class="btn" href="scorecard.html#verify">Verify a forecast on Solana</a></p>
      <div class="facts">
        ${fact(int(f.launches_24h), "tokens launched on Solana launchpads in the last 24 hours", "GeckoTerminal index, 8 launchpads")}
        ${fact(pct(a.rate, 0), "were still trading at minute 15", src(a))}
        ${fact(pct(o.y5.rate, 1), "of those were still trading two hours after launch", src(o.y5))}
        ${fact(pct(sil.rate, 2), "of the silent ones ever traded again at two hours", `${int(sil.survived)} of ${int(sil.n)} · 95% CI ${pct(sil.ci95[0], 2)} to ${pct(sil.ci95[1], 2)}`)}
      </div>
      <p class="note">"Still trading" means at least 5 different wallets, not counting those that traded in the launch block, and at least $500 of volume in the hour before the two-hour mark. It says a market still exists. It does not say the price went up.</p>
      <h2>What happens to the price</h2>
      <p class="muted">Among launches still trading at minute 15, measured from one-minute prices on the launch pool. These are measured rates, not forecasts.</p>
      <div class="facts">
        ${fact(pct(o.r1.rate, 0), "lost half their price or more within two hours", src(o.r1))}
        ${fact(pct(o.r2.rate, 0), "at least doubled at some point within two hours", src(o.r2))}
        ${fact(pct(o.r3.rate, 1), "tripled, then gave back more than half, within six hours", src(o.r3))}
      </div>
      <h2>By launchpad</h2>
      <div class="scroll"><table><thead><tr><th>Launchpad</th><th class="r">Launches, 24 h</th><th class="r">Trading at minute 15</th><th class="r">Of those, trading at 2 h</th><th class="r hide-s">95% CI</th></tr></thead><tbody>
      ${f.by_launchpad.filter((p) => p.sample_tokens >= 20).map((p) => `<tr><td>${pad(p.launchpad)}</td><td class="r num">${int(p.launches_24h)}</td><td class="r num">${pct(p.alive_at_minute_15.rate, 0)} <span class="muted small">of ${int(p.alive_at_minute_15.n)}</span></td><td class="r num"><strong>${pct(p.alive_2h_among_live.rate, 1)}</strong> <span class="muted small">of ${int(p.alive_2h_among_live.n)}</span></td><td class="r num hide-s">${ci(p.alive_2h_among_live)}</td></tr>`).join("")}
      </tbody></table></div><p class="muted small">Launchpads with fewer than 20 sampled tokens are not shown.</p>
      ${themes && themes.surging.length ? `<h2>Surging themes</h2><p class="muted">Words appearing in new token names far more often than in the three days before. <a href="themes.html">All themes</a></p>
        <div class="cards">${themes.surging.slice(0, 3).map((t) => `<div class="card"><h3>${esc(t.theme)} <span class="pill state-${esc(t.state)}">${esc(t.state)}</span></h3><div class="num">${int(t.launches_24h)} launches in 24 h <span class="muted">(${int(t.launches_prior_72h)} in the 72 h before)</span></div><div class="muted small">e.g. ${t.examples.slice(0, 3).map(esc).join(", ")}</div></div>`).join("")}</div>` : ""}
      <h2>Latest forecasts</h2>${live.forecasts.length ? forecastTable(live.forecasts, 6) + `<p><a href="live.html">All recent forecasts</a></p>` : `<p class="muted">No forecasts yet.</p>`}`;
  },
  async live() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json")]);
    shell("live", isSample(card), live.updated);
    $("#main").innerHTML = `<h1 class="long">Launches still trading at minute 15, and their odds.</h1>
      <p class="lede">Each row is a forecast made 15 minutes after a token's first pool was created. "Typical" is the recent rate for that launchpad. A forecast counts on the scorecard only if its Solana memo landed within 45 minutes of launch.</p>
      ${forecastTable(live.forecasts, 300)}<p class="muted small">Showing the latest ${live.forecasts.length}. Forecasts cover a 12% sample of launches.</p>`;
  },
  async scorecard() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json").catch(() => ({ forecasts: [] }))]);
    shell("scorecard", isSample(card), card.updated);
    const m = (x, k, d) => x && x[k] != null ? x[k].toFixed(d ?? 3) : "–", c = (x, k) => x && x.ci95 && x.ci95[k] ? `${x.ci95[k][0].toFixed(3)} to ${x.ci95[k][1].toFixed(3)}` : "–";
    const model = ([sha, v]) => `<h2>Model ${esc(sha)} ${v.sample ? '<span class="pill">SAMPLE</span>' : ""}</h2>
      <div class="facts">${fact(int(v.forecasts), "forecasts made", `${int(v.batches)} batches`)}${fact(int(v.counted), "counted: memo on Solana within 45 minutes of launch", `${int(v.excluded_memo_after_deadline)} excluded as late · ${int(v.memo_pending)} memo pending`)}
        ${fact(v.memo_lag_seconds_after_T ? Math.round(v.memo_lag_seconds_after_T.p50 / 60) + " min" : "–", "typical time from forecast moment to Solana memo", v.memo_lag_seconds_after_T ? `slowest ${Math.round(v.memo_lag_seconds_after_T.max / 60)} min` : "")}</div>
      ${[["y5", "Still trading at 2 hours"], ["y6", "Still trading at 6 hours"]].map(([t, title]) => { const x = v.targets[t], a = x.all || {};
        return `<h3>${title}</h3><p class="muted small">${int(x.scored)} graded, ${int(x.positives)} still trading, ${int(x.awaiting_outcome)} awaiting their outcome.${x.degraded ? ' <strong>Degraded: 7-day skill is no longer clearly above zero or calibration left the 0.8 to 1.2 band.</strong>' : ""}</p>
        ${a.ci95 ? `<div class="scroll"><table><thead><tr><th>Compared with</th><th class="r">Brier skill</th><th class="r hide-s">95% CI</th><th class="r">Log-loss gain</th><th class="r hide-s">95% CI</th></tr></thead><tbody>
          ${[["b0", "Launchpad base rate"], ["b1", "Simple baseline"], ["b1r", "Recency baseline"]].map(([b, n]) => `<tr><td>${n}</td><td class="r num">${m(a, "brier_skill_vs_" + b)}</td><td class="r num hide-s">${c(a, "brier_skill_vs_" + b)}</td><td class="r num">${m(a, "logloss_gain_vs_" + b, 4)}</td><td class="r num hide-s">${c(a, "logloss_gain_vs_" + b)}</td></tr>`).join("")}</tbody></table></div>
          <p class="muted small">Calibration slope ${m(a, "calibration_slope", 2)} (1.00 is perfect; the bar is 0.80 to 1.20). ${a.n_blocks} six-hour blocks behind the intervals. ${a.passes_bar ? "Meets the pre-registered bar." : "Does not meet the pre-registered bar."}</p>` : `<p class="muted small">${esc(a.note || "Not enough graded forecasts to compute skill yet.")}</p>`}
        ${reliability(x.reliability)}`; }).join("")}`;
    const seen = new Set(), batches = live.forecasts.filter((f) => f.memo_sig && !seen.has(f.batch_id) && seen.add(f.batch_id)).slice(0, 25);
    $("#main").innerHTML = `<h1 class="long">The report card.</h1>
      <p class="lede">Every forecast is hashed into a Solana memo before its outcome exists. Only forecasts whose memo landed within 45 minutes of launch are graded; the rest are counted and shown.</p>
      <div class="facts">${fact(int(card.live_tokens_since_first_batch), "launches eligible for a forecast since the first batch", "")}${fact(int(card.live_tokens_without_counted_forecast), "of them got no counted forecast", "missed or memo late")}</div>
      ${Object.entries(card.models).map(model).join("") || `<p class="muted">No forecasts have been made yet.</p>`}
      <h2 id="verify">Verify a batch yourself</h2>
      <p>Your browser downloads the batch file, hashes it, then reads the memo straight from Solana. Nothing on this page is trusted for the check.</p>
      <div class="scroll"><table><thead><tr><th>Batch</th><th>Memo landed</th><th>Check</th></tr></thead><tbody>${batches.map((f) => `<tr><td class="num">${esc(f.batch_id)}<div class="mono muted">${esc((f.batch_sha256 || "").slice(0, 20))}…</div></td><td class="num small">${f.block_time ? utc(f.block_time) : "–"}<div>${tx(f.memo_sig)}</div></td><td>${verifyBtn(f)}</td></tr>`).join("")}</tbody></table></div>`;
    if (location.hash === "#verify") document.getElementById("verify").scrollIntoView();
  },
  async themes() {
    const [card, t] = await Promise.all([get("scorecard.json"), get("themes.json")]);
    shell("themes", false, t.updated);
    const rows = (list) => list.map((x) => `<tr><td><strong>${esc(x.theme)}</strong> <span class="pill state-${esc(x.state)}">${esc(x.state)}</span><div class="muted small">${x.examples.slice(0, 3).map(esc).join(", ")}</div></td>
      <td class="r num">${int(x.launches_24h)}<div class="muted small">${int(x.launches_prior_72h)} in prior 72 h</div></td><td class="r num hide-s">${int(x.launches_1h)}</td>
      <td class="r num">${x.sample_tokens ? pct(x.alive_at_minute_15 / x.sample_tokens, 0) : "–"}<div class="muted small">of ${int(x.sample_tokens)} sampled</div></td>
      <td class="r num">${x.alive_2h.of_live_labelled ? `${int(x.alive_2h.survived)} of ${int(x.alive_2h.of_live_labelled)}` : "–"}<div class="muted small">${x.alive_2h.ci95 ? pct(x.alive_2h.ci95[0], 0) + " to " + pct(x.alive_2h.ci95[1], 0) : ""}</div></td></tr>`).join("");
    const table = (list) => `<div class="scroll"><table><thead><tr><th>Theme</th><th class="r">Launches, 24 h</th><th class="r hide-s">Last hour</th><th class="r">Trading at minute 15</th><th class="r">Of those, trading at 2 h</th></tr></thead><tbody>${rows(list)}</tbody></table></div>`;
    $("#main").innerHTML = `<h1 class="long">What Solana is launching right now.</h1>
      <p class="lede">A theme is a word in new token names. It is surging when the last 24 hours ran at twice its own rate over the three days before, or more. ${int(t.launches_24h)} tokens launched in the last 24 hours.</p>
      <h2>Surging</h2>${t.surging.length ? table(t.surging) : `<p class="muted">Nothing is surging.</p>`}
      ${t.copycats_last_hour.length ? `<h2>Copycat storms, last hour</h2><p class="muted">The same name launched five times or more in the last hour.</p><p>${t.copycats_last_hour.map((c) => `<span class="pill">${esc(c.name)} × ${int(c.launches)}</span>`).join(" ")}</p>` : ""}
      <h2>Biggest</h2><p class="muted">The most common themes regardless of trend.</p>${table(t.biggest)}
      <p class="muted small">Born: almost never seen before. Rising, peaking, fading: the last 6 hours against the last 24. Survival figures come from the 12% sample and are small numbers; read the intervals.</p>`;
  },
  async t() {
    const [card, live] = await Promise.all([get("scorecard.json"), get("live.json")]);
    shell("live", isSample(card), live.updated);
    const mint = new URLSearchParams(location.search).get("mint"), f = live.forecasts.find((x) => x.mint === mint);
    if (!f) { $("#main").innerHTML = `<h1 class="long">No recent forecast for this token.</h1><p class="lede">Hatchcast forecasts a 12% sample of launches, and only those still trading 15 minutes after launch. This page covers the latest ${live.forecasts.length} forecasts.</p>`; return; }
    const o = f.outcome || {}, yn = (v, yes, no) => v == null ? `<span class="pill">not known yet</span>` : v ? `<span class="pill hit">${yes}</span>` : `<span class="pill miss">${no}</span>`;
    $("#main").innerHTML = `<h1 class="long">${esc(f.name || "Unnamed token")}</h1>
      <p class="lede">${f.symbol ? esc(f.symbol) + " · " : ""}${pad(f.dex)} · launched ${utc(f.t0)} · <span class="mono">${esc(f.mint)}</span></p>
      <div class="facts">${fact(pct(f.p_y5), "chance of still trading two hours after launch", `typical for this launchpad: ${pct(f.b0_y5)}`)}${fact(pct(f.p_y6), "chance of still trading six hours after launch", `typical for this launchpad: ${pct(f.b0_y6)}`)}</div>
      <p class="muted">Forecast frozen 15 minutes after launch by model ${esc(f.model_sha)}${f.sample ? " (SAMPLE)" : ""}. ${f.counted ? "Its memo landed inside the 45-minute deadline, so it counts on the scorecard." : "Its memo did not land inside the 45-minute deadline, so it is not graded."}</p>
      <h2>What happened</h2>
      <table><tbody><tr><td>Two hours after launch</td><td>${yn(o.y5, "still trading", "no longer trading")}</td></tr><tr><td>Six hours after launch</td><td>${yn(o.y6, "still trading", "no longer trading")}</td></tr>
      <tr><td>Price within two hours</td><td>${yn(o.r1, "lost half or more", "did not halve")} ${yn(o.r2, "at least doubled at some point", "never doubled")}</td></tr>
      <tr><td>Price within six hours</td><td>${yn(o.r3, "tripled, then gave back more than half", "no pump-and-dump pattern")}</td></tr></tbody></table>
      <h2>Proof</h2><p class="small">Batch ${esc(f.batch_id)} · hash <span class="mono">${esc(f.batch_sha256 || "")}</span><br>${f.block_time ? "Memo landed " + utc(f.block_time) + " · " : ""}${tx(f.memo_sig)}</p>${verifyBtn(f)}`;
  },
  async method() { const card = await get("scorecard.json").catch(() => ({ models: {} })); shell("method", false, card.updated); },
};
const page = document.body.dataset.page;
pages[page]().catch((e) => { if (!document.querySelector("header.site")) shell(page, false); $("#main").insertAdjacentHTML("afterbegin", `<p class="note">The data could not be loaded (${esc(e.message)}). It is published every few minutes; try again shortly.</p>`); });
