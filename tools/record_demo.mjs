// Records the demo video and the gallery screenshots from the LIVE site.
// Not run in CI. Needs Playwright:  npm install --no-save playwright && npx playwright install chromium
// Usage: node tools/record_demo.mjs https://your-live-site/   [--fast]
import { mkdirSync, readdirSync, renameSync } from "node:fs";
import { chromium } from "playwright";

const base = (process.argv[2] || "http://localhost:8080/").replace(/index\.html$/, "").replace(/\/?$/, "/");
const fast = process.argv.includes("--fast");
const pause = (ms) => new Promise((r) => setTimeout(r, fast ? Math.min(ms, 300) : ms));
mkdirSync("build/video", { recursive: true });
mkdirSync("build/shots", { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  colorScheme: "light",
  recordVideo: { dir: "build/video", size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
page.on("pageerror", (err) => console.error("page error:", err.message));

async function caption(text) {
  await page.evaluate((t) => {
    let bar = document.getElementById("demo-caption");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "demo-caption";
      bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#17231f;color:#fff;font:700 24px/1.35 system-ui,sans-serif;padding:14px 28px;text-align:center;pointer-events:none";
      document.body.appendChild(bar);
    }
    bar.textContent = t;
  }, text);
}
async function scrollTo(selector) {
  await page.locator(selector).first().evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
  await pause(900);
}
const shot = (name) => page.screenshot({ path: `build/shots/${name}.png` });
const go = async (hash) => {
  await page.evaluate((h) => { window.location.hash = h; }, hash);
  await pause(700);
};

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector(".card");
if (await page.locator(".notice.warn").count()) console.warn("WARNING: the site is showing the placeholder-model banner. Put the real model.json on the site before recording the final video.");

await caption("Bowl by Bowl. Every pet has a goal with an end.");
await pause(5000);
await shot("01-home");
await caption("A model forecasts each pet's days in care. The feed shows the longest waits first.");
await scrollTo(".feed");
await pause(6000);

await page.locator(".card").first().click();
await page.waitForSelector(".bowlgrid");
await caption("The forecast, as odds of adoption by 7, 30 and 90 days.");
await pause(6500);
await shot("02-campaign");
await caption("The goal is those days in bowls of food, plus vet items still to do. Nothing past the forecast is asked for.");
await scrollTo(".bowlgrid");
await pause(3500);
await scrollTo("tr.total");
await pause(4500);

await scrollTo("[data-give]");
await page.locator("[data-give]").first().click();
await page.waitForSelector("#f-outcome");
await caption("Test checkout. A declined payment records nothing.");
await page.selectOption("#f-outcome", "declined");
await pause(2500);
await page.locator('dialog button[type="submit"]').click();
await pause(4000);
await shot("03-checkout-declined");
await caption("An approved gift fills bowls, and the sponsor match doubles it.");
await page.selectOption("#f-outcome", "ok");
await pause(1500);
await page.locator('dialog button[type="submit"]').click();
await pause(5000);
await shot("04-checkout-approved");
await page.locator("dialog [data-close]").click();
await scrollTo(".bowlgrid");
await pause(4000);

await go("#/start");
await page.waitForSelector("#builder");
await caption("A rescuer types a new listing. The forecast and goal update on fresh input, in the browser.");
await page.fill("#f-rescuer", "Demo Rescue Group");
await page.fill("#f-name", "Biskut");
await page.selectOption("#f-type", "1");
await page.fill("#f-age", "30");
await pause(1500);
await page.fill("#f-photos", "0");
await pause(2500);
await page.locator("#f-description").pressSequentially("Biskut was found tied to a gate. She is gentle and walks well on a lead.", { delay: fast ? 0 : 45 });
await pause(3000);
await shot("05-builder");
await caption("Tips from past listings. The rescuer can move the goal, inside fixed limits.");
await scrollTo("#f-nudge");
await pause(3500);
await page.fill("#f-photos", "5");
await pause(4500);
await page.locator("#preview a.btn.primary").click();
await page.waitForSelector(".bowlgrid");
await pause(3500);

await go("#/sponsor");
await page.waitForSelector("#f-pool");
await caption("One sponsor pool, steered by the forecast to the longest waits.");
await pause(4500);
await page.fill("#f-pool", "2000");
await page.locator("#f-pool").blur();
await pause(3500);
await shot("06-sponsor");
await scrollTo("table");
await pause(5000);

await go("#/how");
await caption("Validated on rescuers the model never saw, against two baselines, with a backtest of the goal itself.");
await pause(5000);
await scrollTo("table");
await pause(5000);
await shot("07-validation");
if (await page.locator("svg.chart").count()) {
  await scrollTo("svg.chart");
  await pause(5000);
}

await page.goto(`${base}host-demo.html`, { waitUntil: "networkidle" });
await caption("One line of embed code puts the card on a listing page.");
await pause(7000);
await shot("08-embed");

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector(".card");
await caption("Static files, no server, no paid API. Running cost: zero.");
await pause(7000);

await context.close();
await browser.close();
const file = readdirSync("build/video").find((f) => f.endsWith(".webm") && f !== "bowl-by-bowl-demo.webm");
if (file) renameSync(`build/video/${file}`, "build/video/bowl-by-bowl-demo.webm");
console.log("Saved build/video/bowl-by-bowl-demo.webm and build/shots/*.png");
