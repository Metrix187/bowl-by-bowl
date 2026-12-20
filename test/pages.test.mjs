// Renders every page in a simulated DOM and clicks through the main flows.
// It catches script errors and broken flows; it does not judge how pages look.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const root = new URL("../docs/", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const dom = new JSDOM(html, { url: "https://example.test/bowl/index.html", pretendToBeVisual: true });
const { window } = dom;
for (const key of ["window", "document", "FormData", "localStorage", "HTMLElement"]) globalThis[key] = window[key];
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
globalThis.fetch = async (path) => {
  const body = readFileSync(new URL(String(path), root), "utf8");
  return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
};
window.scrollTo = () => {};
const dialog = window.document.getElementById("checkout");
dialog.showModal = () => dialog.setAttribute("open", "");
dialog.close = () => dialog.removeAttribute("open");

const app = window.document.getElementById("app");
const tick = () => new Promise((r) => setTimeout(r, 30));
const go = async (hash) => {
  window.location.hash = hash;
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  await tick();
};
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));

await import("../docs/js/app.js");
await tick();

test("home lists every demo pet, longest forecast first", async () => {
  const cards = [...app.querySelectorAll(".card")];
  assert.equal(cards.length, 12);
  const waits = cards.map((c) => Number(c.querySelector(".wait b").textContent));
  assert.deepEqual(waits, [...waits].sort((a, b) => b - a));
  click(app.querySelector('[data-filter="cats"]'));
  await tick();
  assert.ok(app.querySelectorAll(".card").length < 12);
  click(app.querySelector('[data-filter="all"]'));
});

test("a campaign page shows a forecast, a 100-day grid and a goal", async () => {
  await go("#/pet/kopi");
  assert.match(app.querySelector("h1").textContent, /Kopi/);
  assert.equal(app.querySelectorAll(".bowlgrid span").length, 100);
  assert.ok(app.querySelector("tr.total"));
  assert.ok(app.querySelectorAll("[data-give]").length >= 2);
});

test("checkout: declined records nothing, approved raises the total", async () => {
  await go("#/pet/kopi");
  const raisedText = () => app.querySelector(".campaign .panel .row.between b").textContent;
  const before = raisedText();
  click(app.querySelector('[data-give="7"]'));
  assert.ok(dialog.hasAttribute("open"));
  const submit = () => dialog.querySelector("form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  submit(); // instantly: must be refused as too fast
  assert.match(dialog.textContent, /faster than a person/);
  await new Promise((r) => setTimeout(r, 900));
  dialog.querySelector("#f-outcome").value = "declined";
  submit();
  assert.match(dialog.textContent, /declined/);
  assert.equal(raisedText(), before);
  dialog.querySelector("#f-outcome").value = "ok";
  submit();
  assert.match(dialog.textContent, /Thank you/);
  assert.notEqual(raisedText(), before);
});

test("the builder makes a campaign link that opens, with odd text kept as text", async () => {
  await go("#/start");
  const form = app.querySelector("#builder");
  form.querySelector("#f-name").value = '<img src=x onerror="alert(1)">';
  form.querySelector("#f-description").value = "Very sweet <b>cat</b> 小猫";
  form.querySelector("#f-age").value = "99999";
  form.querySelector("#f-name").dispatchEvent(new window.Event("input", { bubbles: true }));
  await tick();
  const link = app.querySelector("#preview a.btn.primary").getAttribute("href");
  assert.match(link, /^#\/c\//);
  await go(link);
  assert.equal(app.querySelectorAll("h1 img").length, 0, "the name must not become markup");
  assert.match(app.querySelector("h1").textContent, /<img/);
  assert.match(app.querySelector(".facts").textContent, /21 years/); // age clamped to 255 months
});

test("a broken campaign link gets a plain explanation", async () => {
  await go("#/c/not-a-real-payload");
  assert.match(app.textContent, /did not open/);
});

test("sponsor and how-it-works pages render", async () => {
  await go("#/sponsor");
  assert.equal(app.querySelectorAll("tbody tr").length, 12);
  const pool = app.querySelector("#f-pool");
  pool.value = "2000";
  pool.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();
  assert.match(app.querySelector("#f-pool").value, /2000/);
  await go("#/how");
  assert.match(app.textContent, /Safeguards/);
  assert.ok(app.querySelector("svg.chart"));
  // The size quoted on the page is the model file's size as stored, as in the writeup.
  const kb = Math.round(readFileSync(new URL("data/model.json", root)).length / 1024);
  assert.match(app.textContent, new RegExp(`single ${kb} KB file`));
});
