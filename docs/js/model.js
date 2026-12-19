// Bowl by Bowl: the wait forecast, run in the visitor's browser.
// This file mirrors featurize() and predict_from_export() in notebook/bowl_by_bowl.py.
// test/parity.test.mjs proves the two agree on the test vectors inside model.json.

export function nameIsMissing(name) {
  if (typeof name !== "string") return 1;
  const s = name.trim().toLowerCase();
  if (s === "") return 1;
  return s.includes("no name") || s.includes("unnamed") || s.includes("not named") ? 1 : 0;
}

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Tidy a profile typed by a person or read from a link. Never throws. */
export function sanitizeProfile(p = {}) {
  const int = (v, lo, hi, d) => clamp(Math.round(num(v, d)), lo, hi);
  return {
    type: int(p.type, 1, 2, 1),
    name: String(p.name ?? "").slice(0, 60),
    age: int(p.age, 0, 255, 6),
    mixed: Boolean(p.mixed),
    gender: int(p.gender, 1, 3, 1),
    color1: int(p.color1, 1, 7, 1),
    nColors: int(p.nColors, 1, 3, 1),
    size: int(p.size, 0, 4, 2),
    fur: int(p.fur, 0, 3, 1),
    vaccinated: int(p.vaccinated, 1, 3, 3),
    dewormed: int(p.dewormed, 1, 3, 3),
    sterilized: int(p.sterilized, 1, 3, 3),
    health: int(p.health, 0, 3, 1),
    quantity: int(p.quantity, 1, 20, 1),
    fee: int(p.fee, 0, 3000, 0),
    state: int(p.state, 0, 99999999, 0),
    rescuerListings: int(p.rescuerListings, 1, 5000, 1),
    videos: int(p.videos, 0, 8, 0),
    photos: int(p.photos, 0, 30, 0),
    description: String(p.description ?? "").slice(0, 4000),
  };
}

/** Profile -> feature vector, in the order given by model.features. */
export function featurize(profile, model) {
  const p = profile;
  const desc = String(p.description ?? "").trim();
  const chars = Array.from(desc); // code points, like Python's len()
  let nonAscii = 0;
  for (const c of chars) if (c.codePointAt(0) > 127) nonAscii += 1;
  const words = desc === "" ? 0 : desc.split(/\s+/).filter(Boolean).length;
  const stateFreq = (model.encoders?.state_freq ?? {})[String(p.state)] ?? 0;
  const table = {
    type: num(p.type, 1),
    age_months: num(p.age),
    is_mixed: p.mixed ? 1 : 0,
    gender: num(p.gender, 1),
    color1: num(p.color1, 1),
    n_colors: num(p.nColors, 1),
    maturity_size: num(p.size),
    fur_length: num(p.fur),
    vaccinated: num(p.vaccinated, 3),
    dewormed: num(p.dewormed, 3),
    sterilized: num(p.sterilized, 3),
    health: num(p.health, 1),
    quantity: num(p.quantity, 1),
    fee: num(p.fee),
    state_freq: stateFreq,
    rescuer_listings: num(p.rescuerListings, 1),
    video_amt: num(p.videos),
    photo_amt: num(p.photos),
    desc_chars: chars.length,
    desc_words: words,
    desc_nonascii_share: chars.length ? nonAscii / chars.length : 0,
    name_missing: nameIsMissing(p.name),
  };
  return model.features.map((f) => {
    if (!(f in table)) throw new Error(`The model asks for a field this page does not know: ${f}`);
    return table[f];
  });
}

/** Feature vector -> class probabilities. Walks the exported trees. */
export function predict(model, x) {
  const k = model.num_class;
  const raw = new Array(k).fill(0);
  const trees = model.trees;
  for (let ti = 0; ti < trees.length; ti += 1) {
    const t = trees[ti];
    let i = 0;
    while (t.f[i] >= 0) i = x[t.f[i]] <= t.t[i] ? t.l[i] : t.r[i];
    raw[ti % k] += t.v[i];
  }
  const T = model.temperature || 1;
  const z = raw.map((v) => v / T);
  const top = Math.max(...z);
  const e = z.map((v) => Math.exp(v - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

/** Everything the pages need to know about one profile. */
export function forecast(model, profile) {
  const p = sanitizeProfile(profile);
  const probs = predict(model, featurize(p, model));
  const days = probs.reduce((acc, pr, i) => acc + pr * model.class_days[i], 0);
  return {
    profile: p,
    probs,
    days, // expected care days inside the planning window
    within7: probs[0] + probs[1],
    within30: probs[0] + probs[1] + probs[2],
    within90: probs[0] + probs[1] + probs[2] + probs[3],
    longWait: probs[4],
    horizon: model.meta?.horizon_days ?? 100,
  };
}

/** Small "what if" checks for the rescuer tips. Associations, not promises. */
export function whatIfs(model, profile) {
  const base = forecast(model, profile);
  const p = base.profile;
  const ideas = [];
  const tryChange = (label, change) => {
    const f = forecast(model, { ...p, ...change });
    const saved = base.days - f.days;
    if (saved >= 1) ideas.push({ label, days: saved });
  };
  if (p.photos < 5) tryChange(`Add photos (you have ${p.photos}, try 5)`, { photos: 5 });
  const words = p.description.trim() ? p.description.trim().split(/\s+/).length : 0;
  if (words < 60) {
    const filler = Array.from({ length: 60 }, () => "word").join(" ");
    tryChange("Write a fuller description (about 60 words)", { description: filler });
  }
  if (nameIsMissing(p.name)) tryChange("Give the pet a name", { name: "Named" });
  if (p.videos === 0) tryChange("Add a short video", { videos: 1 });
  ideas.sort((a, b) => b.days - a.days);
  return { base, ideas: ideas.slice(0, 3) };
}
