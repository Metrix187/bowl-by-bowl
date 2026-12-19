// The embeddable card. Put it on a listing page with an <iframe>; it runs the
// same forecast in the visitor's browser and links to the full campaign.
import { petAvatar } from "./avatar.js";
import { money } from "./costs.js";
import { loadData, demoCampaigns, linkCampaign, applyMatch } from "./campaign.js";

const root = document.getElementById("embed");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

loadData()
  .then(({ model, demo }) => {
    const key = decodeURIComponent(window.location.hash.slice(1));
    let c = null;
    if (key.startsWith("demo:")) c = applyMatch(demoCampaigns(model, demo)).find((x) => x.id === key.slice(5)) || null;
    else if (key) {
      const made = linkCampaign(model, key);
      c = made ? applyMatch([made], 0)[0] : null;
    }
    if (!c) {
      root.innerHTML = `<p class="muted">This campaign card has no pet attached. Copy the embed code again from the campaign page.</p>`;
      return;
    }
    const full = new URL(`index.html${c.link}`, window.location.href).href;
    root.innerHTML = `
      <div class="card-head">${petAvatar(c.profile, 64)}
        <div><h3>${esc(c.name)}</h3><p class="small muted">Likely to need <b>${Math.round(c.fc.days)}</b> days of care</p></div></div>
      <div class="meter" aria-hidden="true"><span style="width:${(c.pct * 100).toFixed(1)}%"></span></div>
      <p class="num small"><b>${money(c.raised, c.goal.currency)}</b> of ${money(c.goal.total, c.goal.currency)} · one bowl is ${money(c.goal.bowlPrice, c.goal.currency)}</p>
      <a class="btn primary" href="${esc(full)}" target="_blank" rel="noopener">${c.remaining <= 0 ? "Fully funded" : "Fill a bowl"}</a>
      <p class="small muted">Bowl by Bowl demo. No money moves.</p>`;
  })
  .catch(() => {
    root.innerHTML = `<p class="muted">The campaign card could not load.</p>`;
  });
