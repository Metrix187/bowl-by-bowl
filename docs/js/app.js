// Bowl by Bowl: page logic. No framework, no build step, no server.
import { forecast, whatIfs, sanitizeProfile } from "./model.js";
import { buildGoal, money, DEFAULT_COSTS, GOAL_NUDGE, MAX_PRICE_FACTOR, bowlPrice } from "./costs.js";
import { allocateMatch, allocateEvenly, shareToLongWaits } from "./match.js";
import { store, encodeCampaign, shortId } from "./store.js";
import { petAvatar } from "./avatar.js";
import { loadData, demoCampaigns, linkCampaign, applyMatch, stateName } from "./campaign.js";

const app = document.getElementById("app");
const dialog = document.getElementById("checkout");
const toastEl = document.getElementById("toast");
let DATA = null;
const ui = { filter: "all", sort: "wait", draft: null };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (v) => `${Math.round(v * 100)}%`;
const days = (v) => `${Math.round(v)} ${Math.round(v) === 1 ? "day" : "days"}`;
const cur = DEFAULT_COSTS.currency;
// Gifts come in weeks of bowls. A payment has a fixed fee, so very small gifts waste money.
const GIVE_OPTIONS = [{ bowls: 7, label: "A week of bowls" }, { bowls: 14, label: "Two weeks" }, { bowls: 30, label: "A month" }];
const MIN_BOWLS = 4;

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    window.prompt("Copy this:", text);
  }
}

const baseUrl = () => window.location.href.split("#")[0].replace(/index\.html$/, "");

function ageText(months) {
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"}`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y} ${y === 1 ? "year" : "years"}${m ? ` ${m} mo` : ""}`;
}

const YES_NO = { 1: "Yes", 2: "No", 3: "Not sure" };
const SIZE = { 0: "Not given", 1: "Small", 2: "Medium", 3: "Large", 4: "Extra large" };
const FUR = { 0: "Not given", 1: "Short", 2: "Medium", 3: "Long" };
const HEALTH = { 0: "Not given", 1: "Healthy", 2: "Minor injury", 3: "Serious injury" };
const GENDER = { 1: "Male", 2: "Female", 3: "Mixed group" };
const COLORS = { 1: "Black", 2: "Brown", 3: "Golden", 4: "Yellow", 5: "Cream", 6: "Gray", 7: "White" };

function allCampaigns() {
  return applyMatch(demoCampaigns(DATA.model, DATA.demo));
}

function modelNotice() {
  if (!DATA.model.meta?.synthetic) return "";
  return `<div class="notice warn" role="note"><strong>Placeholder forecast.</strong> The model file on this copy was fitted on made-up test rows, so the numbers are for trying the pages only. The published site carries the model trained in the Kaggle notebook.</div>`;
}

/* ---------- small pieces ---------- */

function probBar(fc) {
  const parts = [
    { label: "Home within 7 days", v: fc.within7, c: "var(--seg1)" },
    { label: "In 8 to 30 days", v: fc.probs[2], c: "var(--seg2)" },
    { label: "In 31 to 90 days", v: fc.probs[3], c: "var(--seg3)" },
    { label: `Still waiting at ${fc.horizon} days`, v: fc.longWait, c: "var(--seg4)" },
  ];
  return `<div class="probbar" role="img" aria-label="${parts.map((p) => `${p.label}: ${pct(p.v)}`).join(", ")}">
      ${parts.map((p) => `<span style="width:${(p.v * 100).toFixed(1)}%;background:${p.c}"></span>`).join("")}
    </div>
    <ul class="legend">${parts.map((p) => `<li><i style="background:${p.c}"></i><span>${p.label} <b class="num">${pct(p.v)}</b></span></li>`).join("")}</ul>`;
}

function bowlGrid(c) {
  const horizon = c.fc.horizon;
  const filled = Math.min(c.goal.days, Math.round(c.pct * c.goal.days));
  let cells = "";
  for (let i = 0; i < horizon; i += 1) cells += `<span class="${i < filled ? "full goal" : i < c.goal.days ? "goal" : "off"}"></span>`;
  return `<div class="bowlgrid" role="img" aria-label="${filled} of ${c.goal.days} days of food funded. The grid shows the first ${horizon} days; days past the goal are dotted.">${cells}</div>
    <p class="small muted">One square is one day of food${c.goal.animals > 1 ? ` for all ${c.goal.animals} animals` : ""}. Filled: funded. Outlined: the goal. Dotted: past the forecast, not asked for.</p>`;
}

function card(c) {
  return `<a class="card" href="${esc(c.link)}">
    <div class="card-head">${petAvatar(c.profile, 76)}
      <div class="stack" style="gap:4px"><h3>${esc(c.name)}</h3>
      <span class="small muted">${c.profile.type === 2 ? "Cat" : "Dog"} · ${ageText(c.profile.age)} · ${esc(stateName(DATA.model, c.profile.state) || "Malaysia")}</span></div>
    </div>
    <p class="wait">Likely to need <b class="num">${Math.round(c.fc.days)}</b> days of care</p>
    <div class="row">${c.fc.longWait >= 0.35 ? `<span class="pill long">${pct(c.fc.longWait)} chance of a long wait</span>` : ""}${c.matchLeft > 0.5 ? `<span class="pill match">Gifts doubled</span>` : ""}</div>
    <div class="meter" aria-hidden="true"><span style="width:${(c.pct * 100).toFixed(1)}%"></span></div>
    <div class="card-foot"><span class="num"><b>${money(c.raised, cur)}</b> of ${money(c.goal.total, cur)}</span><span class="small muted">${c.remaining <= 0 ? "Fully funded" : `${money(c.remaining, cur)} to go`}</span></div>
  </a>`;
}

/* ---------- views ---------- */

function viewHome() {
  let list = allCampaigns();
  if (ui.filter === "dogs") list = list.filter((c) => c.profile.type === 1);
  if (ui.filter === "cats") list = list.filter((c) => c.profile.type === 2);
  list.sort(ui.sort === "wait" ? (a, b) => b.fc.days - a.fc.days : (a, b) => b.pct - a.pct);
  const pool = store.pool();
  const chip = (group, value, label) => `<button type="button" class="chip" data-${group}="${value}" aria-pressed="${ui[group] === value}">${label}</button>`;
  return `
    <section class="intro">
      <h1>Fill a bowl. Shorten the wait.</h1>
      <p class="lede">Each pet here has a goal with an end. A forecast estimates how many days the pet is likely to wait for a home, and the goal is the food and vet care for those days. One bowl is one day of food.</p>
    </section>
    ${modelNotice()}
    <div class="notice"><strong>Sponsor match, demo:</strong> ${money(pool, cur)} this month, steered to the pets forecast to wait longest. Gifts to those pets are doubled while it lasts. <a href="#/sponsor">See how it is split</a></div>
    <section class="stack" aria-label="Pets">
      <div class="row between">
        <div class="chips" role="group" aria-label="Show">${chip("filter", "all", "All pets")}${chip("filter", "dogs", "Dogs")}${chip("filter", "cats", "Cats")}</div>
        <div class="chips" role="group" aria-label="Order">${chip("sort", "wait", "Longest wait first")}${chip("sort", "close", "Closest to goal")}</div>
      </div>
      <div class="feed">${list.map(card).join("")}</div>
    </section>
    <section class="panel">
      <h2>How a goal is set</h2>
      <ol class="steps">
        <li><h3>A rescuer lists a pet</h3><p class="muted">The same facts as an adoption listing: species, age, photos, health, a description.</p></li>
        <li><h3>The forecast runs in your browser</h3><p class="muted">A model trained on past PetFinder.my listings estimates the days of care ahead. Nothing is sent to a server.</p></li>
        <li><h3>The goal is those days, priced</h3><p class="muted">Food for each forecast day, plus vaccination or neutering if still needed. When the goal is met, the campaign closes.</p></li>
        <li><h3>Adopted early? Bowls roll over</h3><p class="muted">Unused bowls move to the same rescuer's pet with the longest forecast wait.</p></li>
      </ol>
    </section>`;
}

function viewCampaign(c) {
  if (!c) return viewMissing();
  const p = c.profile;
  const options = GIVE_OPTIONS.filter((o) => o.bowls * c.goal.bowlPrice <= c.remaining + 0.001);
  const share = baseUrl() + c.link;
  const embed = `<iframe src="${baseUrl()}embed.html${c.link.startsWith("#/c/") ? "#" + c.link.slice(4) : "#demo:" + c.id}" title="Bowl by Bowl: ${esc(c.name)}" width="340" height="250" style="border:0" loading="lazy"></iframe>`;
  return `
    <p><a href="#/">← All pets</a></p>
    ${modelNotice()}
    <div class="campaign">
      <section class="stack">
        <div class="who">${petAvatar(p, 132)}
          <div class="stack" style="gap:6px"><h1 style="overflow-wrap:anywhere">${esc(c.name)}</h1>
          <p class="muted">Listed by ${esc(c.rescuer)}${c.demo ? "" : " · campaign made with the builder"}</p></div>
        </div>
        <dl class="facts">
          <div><dt>Species</dt><dd>${p.type === 2 ? "Cat" : "Dog"}${p.quantity > 1 ? ` (${p.quantity} animals)` : ""}</dd></div>
          <div><dt>Age</dt><dd>${ageText(p.age)}</dd></div>
          <div><dt>Sex</dt><dd>${GENDER[p.gender]}</dd></div>
          <div><dt>Size</dt><dd>${SIZE[p.size]}</dd></div>
          <div><dt>Vaccinated</dt><dd>${YES_NO[p.vaccinated]}</dd></div>
          <div><dt>Dewormed</dt><dd>${YES_NO[p.dewormed]}</dd></div>
          <div><dt>Neutered</dt><dd>${YES_NO[p.sterilized]}</dd></div>
          <div><dt>Health</dt><dd>${HEALTH[p.health]}</dd></div>
        </dl>
        <p class="desc">${esc(p.description) || "<span class='muted'>No description yet.</span>"}</p>
        <div class="panel">
          <h2>What the goal pays for</h2>
          <table><tbody>
            ${c.goal.items.map((it) => `<tr><td>${esc(it.label)}<br><span class="small muted">${esc(it.detail)}</span></td><td class="r">${money(it.amount, cur)}</td></tr>`).join("")}
            <tr class="total"><td>Goal</td><td class="r">${money(c.goal.total, cur)}</td></tr>
          </tbody></table>
          <p class="small muted">Prices are placeholder assumptions for the demo. A shelter sets its own within fixed limits. If ${esc(c.name)} is adopted before the bowls run out, the rest roll over to ${esc(c.rescuer)}'s pet with the longest forecast wait.</p>
        </div>
      </section>
      <section class="panel" aria-label="Forecast and giving">
        <div><p class="muted">Forecast care needed</p><p class="bignum num">${days(c.fc.days)}</p><p class="small muted">Expected days in care within the first ${c.fc.horizon} days, from the model.</p></div>
        ${probBar(c.fc)}
        ${bowlGrid(c)}
        <div class="row between"><p class="num"><b style="font-size:1.3rem">${money(c.raised, cur)}</b> raised of ${money(c.goal.total, cur)}</p><p class="muted num">${pct(c.pct)}</p></div>
        ${c.matchLeft > 0.5 ? `<p><span class="pill match">Sponsor match</span> ${money(c.matchLeft, cur)} is set aside for ${esc(c.name)}. Each ringgit you give releases one more.</p>` : ""}
        ${c.remaining <= 0
          ? `<div class="notice"><strong>Fully funded.</strong> This campaign is closed. <a href="#/">Find the pet with the longest wait</a></div>`
          : `<div class="row" role="group" aria-label="Give">
              ${options.map((o, i) => `<button type="button" class="btn${i === 0 ? " primary" : ""}" data-give="${o.bowls}">${o.label} · ${money(o.bowls * c.goal.bowlPrice, cur)}</button>`).join("")}
              <button type="button" class="btn${options.length ? "" : " primary"}" data-give="rest">Fill the rest · ${money(c.remaining, cur)}</button>
            </div>
            <p class="small muted">Gifts are grouped by the week because card and bank fees have a fixed part, and a single bowl would lose too much of itself to the fee.</p>`}
        <details><summary><b>Share or embed this campaign</b></summary>
          <div class="stack" style="margin-top:10px">
            <div class="row"><button type="button" class="btn" data-copy="${esc(share)}" data-done="Campaign link copied">Copy campaign link</button>
            <button type="button" class="btn" data-copy="${esc(embed)}" data-done="Embed code copied">Copy embed code</button></div>
            <p class="small muted">The embed is a small card for a listing page or a blog. It runs the same forecast in the visitor's browser.</p>
          </div>
        </details>
      </section>
    </div>`;
}

function viewMissing() {
  return `<section class="intro"><h1>That campaign link did not open</h1><p class="lede">The link may have been cut short when it was copied. Ask the rescuer to send it again, or pick a pet from the list.</p><p><a class="btn primary" href="#/">See all pets</a></p></section>`;
}

/* ---------- rescuer builder ---------- */

function defaultDraft() {
  const firstState = Object.keys(DATA.model.encoders?.state_names ?? {})[0] || 0;
  return { rescuer: "", nudge: 1, bowlPrice: "", profile: sanitizeProfile({ type: 2, name: "", age: 6, mixed: true, gender: 2, color1: 3, nColors: 1, size: 2, fur: 1, vaccinated: 2, dewormed: 2, sterilized: 2, health: 1, quantity: 1, fee: 0, state: Number(firstState), rescuerListings: 1, videos: 0, photos: 1, description: "" }) };
}

function options(map, selected) {
  return Object.entries(map).map(([v, label]) => `<option value="${esc(v)}"${String(selected) === String(v) ? " selected" : ""}>${esc(label)}</option>`).join("");
}

function viewStart() {
  if (!ui.draft) ui.draft = defaultDraft();
  const d = ui.draft;
  const p = d.profile;
  const states = DATA.model.encoders?.state_names ?? {};
  const field = (id, label, control, hint = "", wide = false) => `<div class="field${wide ? " wide" : ""}"><label for="f-${id}">${label}</label>${control}${hint ? `<span class="hint">${hint}</span>` : ""}</div>`;
  const numIn = (id, value, min, max) => `<input id="f-${id}" name="${id}" type="number" inputmode="numeric" min="${min}" max="${max}" value="${esc(value)}">`;
  const sel = (id, map, value) => `<select id="f-${id}" name="${id}">${options(map, value)}</select>`;
  return `
    <section class="intro">
      <h1>Start a campaign</h1>
      <p class="lede">Fill in what you would put on an adoption listing. The forecast and the goal update as you type. Nothing you type leaves this browser until you share the link.</p>
    </section>
    ${modelNotice()}
    <div class="campaign">
      <section class="panel">
        <h2>The pet</h2>
        <form class="builder" id="builder" autocomplete="off">
          ${field("rescuer", "Your name or shelter", `<input id="f-rescuer" name="rescuer" maxlength="60" value="${esc(d.rescuer)}">`)}
          ${field("name", "Pet's name", `<input id="f-name" name="name" maxlength="60" value="${esc(p.name)}">`, "Leave empty if not named yet.")}
          ${field("type", "Species", sel("type", { 1: "Dog", 2: "Cat" }, p.type))}
          ${field("age", "Age in months", numIn("age", p.age, 0, 255))}
          ${field("gender", "Sex", sel("gender", GENDER, p.gender))}
          ${field("quantity", "Animals in this listing", numIn("quantity", p.quantity, 1, 20))}
          ${field("mixed", "Breed", sel("mixed", { 1: "Mixed breed", 0: "Single breed" }, p.mixed ? 1 : 0))}
          ${field("size", "Size when grown", sel("size", SIZE, p.size))}
          ${field("fur", "Fur", sel("fur", FUR, p.fur))}
          ${field("color1", "Main colour", sel("color1", COLORS, p.color1))}
          ${field("nColors", "Number of colours", sel("nColors", { 1: "One", 2: "Two", 3: "Three" }, p.nColors))}
          ${field("vaccinated", "Vaccinated", sel("vaccinated", YES_NO, p.vaccinated))}
          ${field("dewormed", "Dewormed", sel("dewormed", YES_NO, p.dewormed))}
          ${field("sterilized", "Neutered", sel("sterilized", YES_NO, p.sterilized))}
          ${field("health", "Health", sel("health", HEALTH, p.health))}
          ${Object.keys(states).length ? field("state", "State", sel("state", states, p.state)) : ""}
          ${field("fee", `Adoption fee (${cur})`, numIn("fee", p.fee, 0, 3000))}
          ${field("photos", "Photos on the listing", numIn("photos", p.photos, 0, 30))}
          ${field("videos", "Videos on the listing", numIn("videos", p.videos, 0, 8))}
          ${field("rescuerListings", "Pets you have listed before", numIn("rescuerListings", p.rescuerListings, 1, 5000), "Count this one too.")}
          ${field("description", "Description", `<textarea id="f-description" name="description" maxlength="4000">${esc(p.description)}</textarea>`, "", true)}
        </form>
      </section>
      <section class="panel" id="preview" aria-live="polite"></section>
    </div>`;
}

function draftSpec() {
  const d = ui.draft;
  const payload = encodeCampaign({ v: 1, p: d.profile, r: d.rescuer, n: d.nudge, b: d.bowlPrice === "" ? undefined : Number(d.bowlPrice) });
  return { payload, link: `#/c/${payload}` };
}

function renderPreview() {
  const box = document.getElementById("preview");
  if (!box) return;
  const d = ui.draft;
  const { base, ideas } = whatIfs(DATA.model, d.profile);
  const goal = buildGoal(base, { nudge: d.nudge, bowlPrice: d.bowlPrice });
  const ref = bowlPrice(base.profile);
  const { payload, link } = draftSpec();
  const embed = `<iframe src="${baseUrl()}embed.html#${payload}" title="Bowl by Bowl campaign" width="340" height="250" style="border:0" loading="lazy"></iframe>`;
  box.innerHTML = `
    <h2>Your campaign</h2>
    <div><p class="muted">Forecast care needed</p><p class="bignum num">${days(base.days)}</p></div>
    ${probBar(base)}
    <table><tbody>
      ${goal.items.map((it) => `<tr><td>${esc(it.label)}<br><span class="small muted">${esc(it.detail)}</span></td><td class="r">${money(it.amount, cur)}</td></tr>`).join("")}
      <tr class="total"><td>Suggested goal</td><td class="r">${money(goal.total, cur)}</td></tr>
    </tbody></table>
    <div class="field"><label for="f-nudge">Adjust the food goal: ${goal.days} days</label>
      <input id="f-nudge" type="range" min="${GOAL_NUDGE.min}" max="${GOAL_NUDGE.max}" step="0.05" value="${d.nudge}">
      <span class="hint">You know this pet better than the model. You can move the goal between half and one and a half times the forecast, never past ${base.horizon} days.</span></div>
    <div class="field"><label for="f-bowlPrice">Your cost of one bowl (${cur})</label>
      <input id="f-bowlPrice" type="number" inputmode="decimal" step="0.1" min="${(ref * 0.5).toFixed(2)}" max="${(ref * MAX_PRICE_FACTOR).toFixed(2)}" placeholder="${ref.toFixed(2)}" value="${esc(d.bowlPrice)}">
      <span class="hint">Reference price ${money(ref, cur)}. Accepted range ${money(ref * 0.5, cur)} to ${money(ref * MAX_PRICE_FACTOR, cur)}.</span></div>
    ${ideas.length ? `<div><h3>Listings like this found homes sooner when they had</h3><ul class="tips">${ideas.map((i) => `<li>${esc(i.label)}: about <b class="num">${Math.round(i.days)}</b> fewer forecast days</li>`).join("")}</ul><p class="small muted">A pattern in past listings, not a promise. A shorter forecast also means a smaller goal.</p></div>` : ""}
    <div class="row">
      <a class="btn primary" href="${esc(link)}">Open the campaign page</a>
      <button type="button" class="btn" data-copy="${esc(baseUrl() + link)}" data-done="Campaign link copied">Copy link</button>
      <button type="button" class="btn" data-copy="${esc(embed)}" data-done="Embed code copied">Copy embed code</button>
    </div>
    <p class="small muted">The link holds the listing itself, so no account or database is needed. The goal is always recomputed from the listing, so editing a link cannot raise it past the limits above.</p>`;
}

function readBuilder() {
  const form = document.getElementById("builder");
  if (!form) return;
  const v = Object.fromEntries(new FormData(form).entries());
  ui.draft.rescuer = String(v.rescuer || "").slice(0, 60);
  ui.draft.profile = sanitizeProfile({ ...ui.draft.profile, ...v, mixed: v.mixed === "1" });
}

/* ---------- sponsor ---------- */

function viewSponsor() {
  const pool = store.pool();
  const base = demoCampaigns(DATA.model, DATA.demo);
  const needs = base.map((c) => ({ id: c.id, remaining: Math.max(0, c.goal.total - c.base) / 2, longWait: c.fc.longWait, c }));
  const steer = allocateMatch(pool, needs);
  const even = allocateEvenly(pool, needs);
  const rows = needs.slice().sort((a, b) => b.c.fc.days - a.c.fc.days);
  const bowls = rows.reduce((a, n) => a + Math.floor((steer.byId[n.id] || 0) / n.c.goal.bowlPrice), 0);
  return `
    <section class="intro">
      <h1>Sponsor match</h1>
      <p class="lede">A sponsor sets one monthly amount. The forecast steers it: pets likely to wait longest, with the most still unfunded, get the largest share. The match is released one ringgit for each ringgit a donor gives, so it rewards real giving and never pays out on its own.</p>
    </section>
    ${modelNotice()}
    <section class="panel">
      <div class="field" style="max-width:320px"><label for="f-pool">Monthly match pool (${cur})</label><input id="f-pool" type="number" inputmode="numeric" min="0" max="1000000" step="50" value="${pool}"><span class="hint">Simulated. No sponsor is attached to this demo.</span></div>
      <div class="tiles">
        <div class="tile"><span class="muted">Steered by the forecast, share going to likely long waits</span><b class="num">${pct(shareToLongWaits(steer, needs))}</b></div>
        <div class="tile"><span class="muted">Same pool split evenly</span><b class="num">${pct(shareToLongWaits(even, needs))}</b></div>
        <div class="tile"><span class="muted">Bowls this pool can match</span><b class="num">${bowls.toLocaleString("en-MY")}</b></div>
        <div class="tile"><span class="muted">Left over once every pet is covered</span><b class="num">${money(steer.leftover, cur)}</b></div>
      </div>
      <div class="scroll"><table>
        <thead><tr><th>Pet</th><th class="r">Forecast days</th><th class="r">Long wait chance</th><th class="r">Still needed</th><th class="r">Steered match</th><th class="r">Even split</th></tr></thead>
        <tbody>${rows.map((n) => `<tr><td><a href="${esc(n.c.link)}">${esc(n.c.name)}</a></td><td class="r">${Math.round(n.c.fc.days)}</td><td class="r">${pct(n.longWait)}</td><td class="r">${money(n.c.goal.total - n.c.base, cur)}</td><td class="r"><b>${money(steer.byId[n.id] || 0, cur)}</b></td><td class="r">${money(even.byId[n.id] || 0, cur)}</td></tr>`).join("")}</tbody>
      </table></div>
      <p class="small muted">A pet can be matched for at most half of what it still needs, because donors fund the other half. "Likely long wait" means the model gives at least a 35% chance the pet is still waiting at 100 days.</p>
    </section>`;
}

/* ---------- how it works ---------- */

function reliabilityChart(rows) {
  if (!rows?.length) return "";
  const W = 320, H = 240, m = 36;
  const max = Math.max(0.2, ...rows.map((r) => Math.max(r.predicted, r.observed))) * 1.08;
  const x = (v) => m + (v / max) * (W - m - 10);
  const y = (v) => H - m - (v / max) * (H - m - 10);
  const pts = rows.map((r) => `${x(r.predicted).toFixed(1)},${y(r.observed).toFixed(1)}`).join(" ");
  const ticks = [0, max / 2, max].map((t) => Math.round(t * 20) / 20);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Reliability chart: predicted against observed share of pets still waiting at 100 days, in ten groups.">
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(max)}" y2="${y(max)}" stroke-dasharray="4 4" style="stroke:var(--line)"/>
    <line x1="${m}" y1="${H - m}" x2="${W - 10}" y2="${H - m}" style="stroke:var(--muted)"/><line x1="${m}" y1="10" x2="${m}" y2="${H - m}" style="stroke:var(--muted)"/>
    ${ticks.map((t) => `<text x="${x(t)}" y="${H - m + 14}" text-anchor="middle">${Math.round(t * 100)}%</text><text x="${m - 6}" y="${y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`).join("")}
    <polyline points="${pts}" fill="none" stroke-width="2" style="stroke:var(--brand)"/>
    ${rows.map((r) => `<circle cx="${x(r.predicted).toFixed(1)}" cy="${y(r.observed).toFixed(1)}" r="4" style="fill:var(--accent);stroke:var(--ink)"/>`).join("")}
    <text x="${(W + m) / 2}" y="${H - 4}" text-anchor="middle">predicted chance of a long wait</text>
    <text x="12" y="${(H - m) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(H - m) / 2})">observed</text>
  </svg>`;
}

function viewHow() {
  const m = DATA.metrics;
  const meta = DATA.model.meta || {};
  const f3 = (v) => (v === null || v === undefined ? "n/a" : Number(v).toFixed(3));
  const f1 = (v) => (v === null || v === undefined ? "n/a" : Number(v).toFixed(1));
  const headline = m?.headline?.length
    ? `<div class="scroll"><table><thead><tr><th>Forecast</th><th class="r">Log loss</th><th class="r">Kappa</th><th class="r">Long wait AUC</th><th class="r">Care day error</th></tr></thead><tbody>
        ${m.headline.map((r) => `<tr><td>${esc(r.model)}</td><td class="r">${f3(r.log_loss)}</td><td class="r">${f3(r.qwk)}</td><td class="r">${f3(r.auc_long_wait)}</td><td class="r">${f1(r.care_days_mae)} days</td></tr>`).join("")}
      </tbody></table></div>`
    : `<p class="muted">Validation numbers load here once the notebook has run.</p>`;
  const backtest = m?.backtest?.length
    ? `<div class="scroll"><table><thead><tr><th>How the goal is set</th><th class="r">Goal error</th><th class="r">Asked but not needed</th><th class="r">Needed but not asked</th><th class="r">Care days in top 20% of feed</th></tr></thead><tbody>
        ${m.backtest.map((r) => `<tr><td>${esc(r.policy)}</td><td class="r">${f1(r.goal_mae_days)} days</td><td class="r">${f1(r.over_asked_days_per_pet)} days</td><td class="r">${f1(r.unfunded_days_per_pet)} days</td><td class="r">${pct(r.top20_share_of_care_days)}</td></tr>`).join("")}
      </tbody></table></div>`
    : "";
  const worst = (m?.segments || []).slice().sort((a, b) => Math.abs(b.bias_days) - Math.abs(a.bias_days)).slice(0, 4);
  const costs = DEFAULT_COSTS;
  return `
    <section class="intro">
      <h1>How it works</h1>
      <p class="lede">One small model does one job: estimate how many days a pet will need care. Everything else on the site is arithmetic you can check.</p>
    </section>
    ${modelNotice()}
    <section class="panel">
      <h2>The forecast</h2>
      <p style="max-width:65ch">The model is a set of ${DATA.model.trees.length} small decision trees trained on ${meta.n_listings ? Number(meta.n_listings).toLocaleString("en-MY") : "past"} listings (${esc(meta.trained_on || "")}). It reads ${DATA.model.features.length} facts from the listing form and gives the chance of adoption within 7, 30 and 90 days, or of still waiting at ${meta.horizon_days || 100} days. The goal uses the expected days of care inside that ${meta.horizon_days || 100}-day window.</p>
      <p style="max-width:65ch">It runs in your browser from a single ${Math.round((DATA.modelBytes ?? JSON.stringify(DATA.model).length) / 1024)} KB file. There is no server, no account and no paid service behind this site.</p>
      <h3>Checked on rescuers the model never saw</h3>
      ${headline}
      <p class="small muted">${esc(m?.validation || "")}. Lower log loss and care day error are better. Higher kappa and AUC are better.</p>
      <h3>Does a forecast-set goal beat a flat goal?</h3>
      ${backtest}
      <p class="small muted">Replayed on held-out pets. "Care days in top 20% of feed" is the share of all care days that belong to the fifth of pets the feed shows first. A random order would give 20%.</p>
      ${m?.calibration?.reliability_scaled ? `<h3>Do the percentages mean what they say?</h3><div class="row" style="align-items:flex-start">${reliabilityChart(m.calibration.reliability_scaled)}<p style="max-width:42ch" class="muted">Pets are sorted into ten groups by predicted chance of a long wait. A dot on the dashed line means the prediction matched what happened. Average gap: ${f3(m.calibration.ece_long_wait_scaled)}.</p></div>` : ""}
      ${worst.length ? `<h3>Where it is most wrong</h3><ul class="tips">${worst.map((s) => `<li>${esc(s.segment)}: ${esc(s.value)}. The goal ${s.bias_days > 0 ? "asks for" : "falls short by"} about ${Math.abs(s.bias_days).toFixed(1)} days ${s.bias_days > 0 ? "more than needed" : ""} on average.</li>`).join("")}</ul><p class="small muted">This is why a rescuer can move the goal on the campaign form.</p>` : ""}
    </section>
    <section class="panel">
      <h2>The prices</h2>
      <p style="max-width:65ch">These are placeholder assumptions so the demo has numbers. They are not quotes. A shelter enters its own bowl price, between half and ${MAX_PRICE_FACTOR} times the reference.</p>
      <div class="scroll"><table><tbody>
        <tr><td>One bowl, cat</td><td class="r">${money(costs.bowl.cat, cur)}</td></tr>
        <tr><td>One bowl, small dog</td><td class="r">${money(costs.bowl.dogSmall, cur)}</td></tr>
        <tr><td>One bowl, medium dog</td><td class="r">${money(costs.bowl.dogMedium, cur)}</td></tr>
        <tr><td>One bowl, large dog</td><td class="r">${money(costs.bowl.dogLarge, cur)}</td></tr>
        <tr><td>Vaccination</td><td class="r">${money(costs.vaccination, cur)}</td></tr>
        <tr><td>Deworming</td><td class="r">${money(costs.deworming, cur)}</td></tr>
        <tr><td>Spay or neuter, cat / dog</td><td class="r">${money(costs.sterilisation.cat, cur)} / ${money(costs.sterilisation.dog, cur)}</td></tr>
        <tr><td>Vet visit for an injured or unwell pet</td><td class="r">${money(costs.vetVisit, cur)}</td></tr>
      </tbody></table></div>
    </section>
    <section class="panel">
      <h2>Safeguards</h2>
      <ul class="tips">
        <li><b>Goals have a ceiling.</b> A campaign cannot ask for more than ${GOAL_NUDGE.max} times the forecast, more than ${meta.horizon_days || 100} days, or more than ${MAX_PRICE_FACTOR} times the reference price. The goal is recomputed from the listing every time, so an edited link cannot inflate it. Live in this demo.</li>
        <li><b>Campaigns close.</b> Once the goal is met the give buttons disappear. Live in this demo.</li>
        <li><b>The match follows donors.</b> Sponsor money is released only against donor gifts, so scripted page views earn nothing. Live in this demo.</li>
        <li><b>Checkout guards.</b> The demo checkout rejects instant submissions, a hidden field that only scripts fill, and more than six pledges in ten minutes from one browser. In production these checks belong to the payment provider's hosted checkout and its fraud screening.</li>
        <li><b>Who can raise money.</b> In production, campaigns attach to an existing PetFinder.my rescuer account and pay out to that account's verified bank details. This demo has no accounts and moves no money.</li>
      </ul>
    </section>
    <section class="panel">
      <h2>What is simulated</h2>
      <ul class="tips">
        <li>Payments. The checkout records a pledge in your browser and lets you test an approved and a declined result.</li>
        <li>The sponsor and the match pool.</li>
        <li>The pets, the rescuers and their starting totals.</li>
      </ul>
    </section>`;
}

/* ---------- checkout ---------- */

function openCheckout(c, start) {
  const rest = start === "rest";
  const maxBowls = Math.max(1, Math.floor(c.remaining / c.goal.bowlPrice + 1e-9));
  const minBowls = Math.min(MIN_BOWLS, maxBowls);
  let bowls = rest ? 0 : Math.max(minBowls, Math.min(Number(start) || minBowls, maxBowls));
  const opened = Date.now();
  const amount = () => (rest ? c.remaining : Math.round(bowls * c.goal.bowlPrice * 100) / 100);
  const draw = (error = "") => {
    const a = amount();
    const matched = Math.min(c.matchLeft || 0, a, Math.max(0, c.remaining - a));
    dialog.innerHTML = `<form class="dlg" method="dialog" id="pay">
      <h2 id="checkout-title">Give to ${esc(c.name)}</h2>
      ${rest ? `<p>You are filling the rest of the goal: <b class="num">${money(a, cur)}</b>.</p>`
        : `<div class="field"><label for="f-bowls">Bowls</label><div class="stepper"><button type="button" class="btn" data-step="-1" aria-label="One bowl fewer">−</button><input id="f-bowls" type="number" inputmode="numeric" min="${minBowls}" max="${maxBowls}" value="${bowls}"><button type="button" class="btn" data-step="1" aria-label="One bowl more">+</button></div><span class="hint">${money(c.goal.bowlPrice, cur)} a bowl. From ${minBowls} to ${maxBowls} bowls.</span></div>`}
      ${matched > 0.005 ? `<p><span class="pill match">Sponsor match</span> adds ${money(matched, cur)}.</p>` : ""}
      <div class="field"><label for="f-outcome">Test payment result</label><select id="f-outcome"><option value="ok">Approved</option><option value="declined">Declined by the bank</option></select><span class="hint">This is a test checkout. No card is asked for and nothing is charged.</span></div>
      <input class="hp" type="text" name="website" id="f-website" tabindex="-1" autocomplete="off" aria-hidden="true">
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
      <div class="row"><button type="submit" class="btn primary" value="pay">Pay ${money(a, cur)} (test)</button><button type="button" class="btn" data-close>Cancel</button></div>
    </form>`;
  };
  draw();
  dialog.onclick = (e) => {
    const step = e.target.closest("[data-step]");
    if (step) {
      bowls = Math.min(maxBowls, Math.max(minBowls, bowls + Number(step.dataset.step)));
      draw();
    }
    if (e.target.closest("[data-close]")) dialog.close();
  };
  dialog.onchange = (e) => {
    if (e.target.id === "f-bowls") {
      bowls = Math.min(maxBowls, Math.max(minBowls, Math.round(Number(e.target.value) || minBowls)));
      const keep = document.getElementById("f-outcome").value;
      draw();
      document.getElementById("f-outcome").value = keep;
    }
  };
  dialog.onsubmit = (e) => {
    e.preventDefault();
    const outcome = document.getElementById("f-outcome").value;
    if (document.getElementById("f-website").value) return draw("This checkout could not be completed.");
    if (Date.now() - opened < 800) return draw("That was faster than a person can read. Please try again.");
    if (store.rateLimited()) return draw("Too many pledges from this browser in a short time. Please wait a few minutes.");
    if (outcome === "declined") return draw("The test bank declined this payment. Nothing was recorded. Choose Approved to see a successful gift.");
    const a = amount();
    const matched = Math.min(c.matchLeft || 0, a, Math.max(0, c.remaining - a));
    const receipt = shortId(`${c.id}:${Date.now()}`).toUpperCase();
    store.addPledge({ id: c.id, amount: a, ts: Date.now(), receipt });
    dialog.innerHTML = `<div class="dlg"><h2 id="checkout-title">Thank you</h2>
      <p><b class="num">${money(a, cur)}</b> pledged to ${esc(c.name)}${rest ? "" : `: ${bowls} ${bowls === 1 ? "bowl" : "bowls"}`}.${matched > 0.005 ? ` The sponsor match added ${money(matched, cur)}.` : ""}</p>
      <p class="small muted">Test receipt ${esc(receipt)}. Nothing was charged. The pledge is stored in this browser so you can see the campaign update.</p>
      <div class="row"><button type="button" class="btn primary" data-close>Back to the campaign</button></div></div>`;
    render();
    return undefined;
  };
  dialog.showModal();
}

/* ---------- router ---------- */

function currentCampaign() {
  const hash = window.location.hash || "#/";
  if (hash.startsWith("#/pet/")) return allCampaigns().find((c) => c.id === decodeURIComponent(hash.slice(6))) || null;
  if (hash.startsWith("#/c/")) {
    const c = linkCampaign(DATA.model, hash.slice(4));
    return c ? applyMatch([c], 0)[0] : null;
  }
  return undefined;
}

function render() {
  const hash = window.location.hash || "#/";
  let html;
  let nav = "home";
  if (hash.startsWith("#/pet/") || hash.startsWith("#/c/")) html = viewCampaign(currentCampaign());
  else if (hash.startsWith("#/start")) [html, nav] = [viewStart(), "start"];
  else if (hash.startsWith("#/sponsor")) [html, nav] = [viewSponsor(), "sponsor"];
  else if (hash.startsWith("#/how")) [html, nav] = [viewHow(), "how"];
  else html = viewHome();
  app.innerHTML = html;
  document.querySelectorAll("[data-nav]").forEach((a) => (a.dataset.nav === nav ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (nav === "start") renderPreview();
}

app.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (chip) {
    if (chip.dataset.filter) ui.filter = chip.dataset.filter;
    if (chip.dataset.sort) ui.sort = chip.dataset.sort;
    render();
    return;
  }
  const give = e.target.closest("[data-give]");
  if (give) {
    const c = currentCampaign();
    if (c) openCheckout(c, give.dataset.give);
    return;
  }
  const cp = e.target.closest("[data-copy]");
  if (cp) copy(cp.dataset.copy, cp.dataset.done || "Copied");
});

app.addEventListener("input", (e) => {
  if (e.target.closest("#builder")) {
    readBuilder();
    renderPreview();
  } else if (e.target.id === "f-nudge") {
    ui.draft.nudge = Number(e.target.value) || 1;
  } else if (e.target.id === "f-bowlPrice") {
    ui.draft.bowlPrice = e.target.value;
  }
});
app.addEventListener("change", (e) => {
  if (e.target.id === "f-nudge" || e.target.id === "f-bowlPrice") renderPreview();
  if (e.target.id === "f-pool") {
    store.setPool(e.target.value);
    render();
  }
});

document.getElementById("reset-demo").addEventListener("click", () => {
  store.reset();
  render();
  toast("Demo pledges cleared");
});

window.addEventListener("hashchange", () => {
  render();
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
});

loadData()
  .then((data) => {
    DATA = data;
    render();
  })
  .catch((err) => {
    app.innerHTML = `<section class="intro"><h1>The forecast model did not load</h1><p class="lede">Check your connection and reload the page. If you opened this file straight from a folder, serve it over http instead (for example <code>python3 -m http.server</code>).</p><p class="small muted">${esc(err.message)}</p></section>`;
  });
