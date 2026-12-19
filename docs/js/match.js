// Sponsor match: a sponsor puts up a fixed pool, the forecast decides where it goes.
// Each campaign's weight is its unfunded need, raised for pets the model expects
// to still be waiting at 100 days. Water-filling keeps any campaign from getting
// more than it still needs.

/**
 * campaigns: [{ id, remaining (money still needed), longWait (0..1) }]
 * returns { byId: {id: amount}, spent, leftover }
 */
export function allocateMatch(pool, campaigns) {
  const byId = Object.fromEntries(campaigns.map((c) => [c.id, 0]));
  let left = Math.max(0, Number(pool) || 0);
  let open = campaigns.filter((c) => c.remaining > 0.005).map((c) => ({ ...c, room: c.remaining }));
  let guard = 0;
  while (left > 0.005 && open.length && guard < 50) {
    guard += 1;
    const weights = open.map((c) => c.room * (0.5 + c.longWait));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    if (totalWeight <= 0) break;
    let spentThisRound = 0;
    open.forEach((c, i) => {
      const give = Math.min(c.room, (left * weights[i]) / totalWeight);
      byId[c.id] += give;
      c.room -= give;
      spentThisRound += give;
    });
    left -= spentThisRound;
    open = open.filter((c) => c.room > 0.005);
    if (spentThisRound < 0.005) break;
  }
  for (const id of Object.keys(byId)) byId[id] = Math.round(byId[id] * 100) / 100;
  const spent = Object.values(byId).reduce((a, b) => a + b, 0);
  return { byId, spent: Math.round(spent * 100) / 100, leftover: Math.round(Math.max(0, (Number(pool) || 0) - spent) * 100) / 100 };
}

/** The comparison shown on the sponsor page: the same pool split evenly. */
export function allocateEvenly(pool, campaigns) {
  const byId = Object.fromEntries(campaigns.map((c) => [c.id, 0]));
  let left = Math.max(0, Number(pool) || 0);
  let open = campaigns.filter((c) => c.remaining > 0.005).map((c) => ({ ...c, room: c.remaining }));
  let guard = 0;
  while (left > 0.005 && open.length && guard < 50) {
    guard += 1;
    const share = left / open.length;
    let spent = 0;
    open.forEach((c) => {
      const give = Math.min(c.room, share);
      byId[c.id] += give;
      c.room -= give;
      spent += give;
    });
    left -= spent;
    open = open.filter((c) => c.room > 0.005);
    if (spent < 0.005) break;
  }
  for (const id of Object.keys(byId)) byId[id] = Math.round(byId[id] * 100) / 100;
  return { byId };
}

/** Share of a match that lands on campaigns the model flags as likely long waits. */
export function shareToLongWaits(allocation, campaigns, threshold = 0.35) {
  const total = Object.values(allocation.byId).reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const toLong = campaigns.filter((c) => c.longWait >= threshold).reduce((a, c) => a + (allocation.byId[c.id] || 0), 0);
  return toLong / total;
}
