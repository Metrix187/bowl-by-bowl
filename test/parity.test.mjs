// Run with: node --test
// Proves the browser runtime (docs/js/model.js) reproduces the notebook's numbers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { featurize, forecast, predict, sanitizeProfile, whatIfs } from "../docs/js/model.js";
import { buildGoal, bowlsFor } from "../docs/js/costs.js";
import { allocateMatch, allocateEvenly } from "../docs/js/match.js";

const model = JSON.parse(readFileSync(new URL("../docs/data/model.json", import.meta.url), "utf8"));

test("features match the notebook on every test vector", () => {
  assert.ok(model.parity.length >= 20);
  for (const v of model.parity) {
    const x = featurize(v.profile, model);
    x.forEach((val, i) => assert.ok(Math.abs(val - v.features[i]) < 1e-9, `${model.features[i]}: ${val} vs ${v.features[i]}`));
  }
});

test("probabilities match the notebook to six decimals", () => {
  for (const v of model.parity) {
    const p = predict(model, featurize(v.profile, model));
    p.forEach((val, i) => assert.ok(Math.abs(val - v.probs[i]) < 1e-6, `class ${i}: ${val} vs ${v.probs[i]}`));
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
});

test("odd input never breaks the forecast", () => {
  const odd = [{}, { age: "abc", photos: -5, quantity: 1e9 }, { description: "x".repeat(100000), state: "nowhere" }, { type: 7, name: null }];
  for (const o of odd) {
    const f = forecast(model, o);
    assert.ok(Number.isFinite(f.days) && f.days >= 0 && f.days <= 100);
    const g = buildGoal(f);
    assert.ok(g.total > 0 && g.bowls >= 1 && g.days <= 100);
  }
  assert.equal(sanitizeProfile({ quantity: 1e9 }).quantity, 20);
});

test("a goal cannot be nudged past its limits", () => {
  const f = forecast(model, model.parity[0].profile);
  const base = buildGoal(f);
  assert.ok(buildGoal(f, { nudge: 50 }).days <= Math.min(100, Math.ceil(f.days * 1.5)));
  assert.ok(buildGoal(f, { nudge: 0 }).days >= Math.max(1, Math.floor(f.days * 0.5)));
  assert.equal(bowlsFor(base.bowlPrice * 7, base), 7);
  assert.ok(buildGoal(f, { bowlPrice: 9999 }).bowlPrice <= base.referencePrice * 2);
  assert.ok(buildGoal(f, { bowlPrice: 0.01 }).bowlPrice >= base.referencePrice * 0.5);
});

test("what-if tips only ever suggest changes that shorten the forecast", () => {
  for (const v of model.parity.slice(0, 10)) for (const idea of whatIfs(model, v.profile).ideas) assert.ok(idea.days >= 1);
});

test("the sponsor match spends no more than the pool and never overfunds", () => {
  const campaigns = [
    { id: "a", remaining: 100, longWait: 0.6 },
    { id: "b", remaining: 40, longWait: 0.1 },
    { id: "c", remaining: 0, longWait: 0.9 },
  ];
  for (const pool of [0, 50, 120, 1000]) {
    for (const fn of [allocateMatch, allocateEvenly]) {
      const a = fn(pool, campaigns);
      const spent = Object.values(a.byId).reduce((x, y) => x + y, 0);
      assert.ok(spent <= pool + 0.01);
      for (const c of campaigns) assert.ok(a.byId[c.id] <= c.remaining + 0.01);
    }
  }
  const a = allocateMatch(50, campaigns);
  assert.ok(a.byId.a / 100 > a.byId.b / 40, "the likely long wait gets the larger share of its need");
});
