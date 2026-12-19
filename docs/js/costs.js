// What a campaign asks for, in ringgit. Every price here is a PLACEHOLDER
// assumption so the demo has numbers to show. A shelter replaces them with its
// own costs on the campaign form, inside the limits below.

export const DEFAULT_COSTS = {
  currency: "RM",
  // One bowl = one day of food for one animal.
  bowl: { cat: 2.5, dogSmall: 3.0, dogMedium: 4.5, dogLarge: 6.5 },
  vaccination: 60,
  deworming: 15,
  sterilisation: { cat: 120, dog: 220 },
  vetVisit: 150, // for a pet listed as injured or unwell
};

// Safeguard: a campaign cannot set prices far above the reference table.
export const MAX_PRICE_FACTOR = 2;
// Safeguard: a rescuer may nudge the bowl goal, but only this far from the forecast.
export const GOAL_NUDGE = { min: 0.5, max: 1.5 };

export function bowlPrice(profile, costs = DEFAULT_COSTS) {
  if (profile.type === 2) return costs.bowl.cat;
  if (profile.size >= 3) return costs.bowl.dogLarge;
  if (profile.size === 2 || profile.size === 0) return costs.bowl.dogMedium;
  return costs.bowl.dogSmall;
}

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * Forecast -> a finite goal.
 * opts.nudge: the rescuer's adjustment to the bowl count (1 = use the forecast as is).
 * opts.bowlPrice: the rescuer's own price for a bowl, kept inside the price limits.
 */
export function buildGoal(fc, opts = {}) {
  const costs = opts.costs || DEFAULT_COSTS;
  const p = fc.profile;
  const safeNudge = Math.min(GOAL_NUDGE.max, Math.max(GOAL_NUDGE.min, Number(opts.nudge) || 1));
  const animals = Math.max(1, p.quantity);
  const days = Math.min(fc.horizon, Math.max(1, Math.ceil(fc.days * safeNudge)));
  const bowls = days * animals;
  const reference = bowlPrice(p, costs);
  const asked = Number(opts.bowlPrice);
  const price = Number.isFinite(asked) && asked > 0 ? round2(Math.min(reference * MAX_PRICE_FACTOR, Math.max(reference * 0.5, asked))) : reference;
  const species = p.type === 2 ? "cat" : "dog";
  const each = animals > 1 ? `${animals} x ` : "";
  const items = [{ key: "bowls", label: `${bowls} bowls of food`, detail: `${days} days${animals > 1 ? ` x ${animals} animals` : ""}, ${costs.currency}${price.toFixed(2)} a bowl`, amount: round2(bowls * price) }];
  if (p.vaccinated === 2) items.push({ key: "vaccination", label: "Vaccination", detail: `${each}${costs.currency}${costs.vaccination}`, amount: round2(costs.vaccination * animals) });
  if (p.dewormed === 2) items.push({ key: "deworming", label: "Deworming", detail: `${each}${costs.currency}${costs.deworming}`, amount: round2(costs.deworming * animals) });
  if (p.sterilized === 2) items.push({ key: "sterilisation", label: "Spay or neuter", detail: `${each}${costs.currency}${costs.sterilisation[species]}`, amount: round2(costs.sterilisation[species] * animals) });
  if (p.health >= 2) items.push({ key: "vet", label: "Vet visit", detail: "listed as injured or unwell", amount: round2(costs.vetVisit * animals) });
  const total = round2(items.reduce((a, it) => a + it.amount, 0));
  return { days, animals, bowls, bowlPrice: price, referencePrice: reference, items, total, currency: costs.currency, nudge: safeNudge };
}

/** How many bowls a sum of money buys for this campaign. */
export function bowlsFor(amount, goal) {
  return Math.floor(amount / goal.bowlPrice + 1e-9);
}

export function money(amount, currency = "RM") {
  const v = Math.round(amount * 100) / 100;
  return `${currency}${v.toLocaleString("en-MY", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
