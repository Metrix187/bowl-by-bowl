// Shared by the main pages and the embeddable widget: turns profiles into
// campaigns with a forecast, a goal and a running total.
import { forecast } from "./model.js";
import { buildGoal } from "./costs.js";
import { allocateMatch } from "./match.js";
import { store, decodeCampaign, shortId } from "./store.js";

export async function loadData() {
  const sizes = {};
  const get = async (path, optional = false) => {
    try {
      const res = await fetch(path, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      const text = await res.text();
      sizes[path] = new TextEncoder().encode(text).length;
      return JSON.parse(text);
    } catch (err) {
      if (optional) return null;
      throw err;
    }
  };
  const [model, demo, metrics] = await Promise.all([get("data/model.json"), get("data/demo_pets.json"), get("data/metrics.json", true)]);
  // modelBytes is the file's size as stored, the same figure the writeup quotes.
  return { model, demo, metrics, modelBytes: sizes["data/model.json"] };
}

export function stateIdByName(model, name) {
  const names = model.encoders?.state_names ?? {};
  const hit = Object.entries(names).find(([, n]) => String(n).toLowerCase() === String(name || "").toLowerCase());
  return hit ? Number(hit[0]) : 0;
}

export function stateName(model, id) {
  return (model.encoders?.state_names ?? {})[String(id)] || "";
}

export function makeCampaign(model, spec) {
  const fc = forecast(model, spec.profile);
  const goal = buildGoal(fc, { nudge: spec.nudge, bowlPrice: spec.bowlPrice });
  const seedBowls = spec.seed ? Math.floor(spec.seed * goal.bowls) : 0;
  const seedAmount = Math.round(seedBowls * goal.bowlPrice * 100) / 100;
  const pledged = store.pledgesFor(spec.id).reduce((a, p) => a + p.amount, 0);
  return {
    id: spec.id, demo: Boolean(spec.demo), link: spec.link, rescuer: spec.rescuer || "Independent rescuer",
    name: fc.profile.name.trim() || "Not named yet", profile: fc.profile, fc, goal, seedAmount, pledged,
    base: Math.min(goal.total, seedAmount + pledged),
  };
}

export function demoCampaigns(model, demo) {
  return demo.pets.map((pet) =>
    makeCampaign(model, {
      id: pet.id, demo: true, link: `#/pet/${pet.id}`, rescuer: pet.rescuer, seed: pet.seed,
      profile: { ...pet.profile, state: stateIdByName(model, pet.stateName) },
    }),
  );
}

export function linkCampaign(model, payload) {
  const data = decodeCampaign(payload);
  if (!data) return null;
  return makeCampaign(model, {
    id: shortId(payload), link: `#/c/${payload}`, rescuer: String(data.r || "").slice(0, 60) || "Independent rescuer",
    profile: data.p, nudge: data.n, bowlPrice: data.b,
  });
}

/** Adds the sponsor match to a list of campaigns. Match is released bowl for bowl as donors give. */
export function applyMatch(campaigns, pool = store.pool()) {
  const alloc = allocateMatch(pool, campaigns.map((c) => ({ id: c.id, remaining: Math.max(0, c.goal.total - c.base) / 2, longWait: c.fc.longWait })));
  return campaigns.map((c) => {
    const reserved = alloc.byId[c.id] || 0;
    const released = Math.min(reserved, c.pledged);
    const raised = Math.min(c.goal.total, c.base + released);
    return {
      ...c, matchReserved: reserved, matchReleased: released, matchLeft: Math.max(0, reserved - released),
      raised, remaining: Math.max(0, Math.round((c.goal.total - raised) * 100) / 100),
      pct: c.goal.total > 0 ? raised / c.goal.total : 0,
    };
  });
}
