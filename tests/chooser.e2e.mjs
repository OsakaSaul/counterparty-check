// T4015, in a real browser with a stand-in record search: typing a name shows the companies that hold it; only the one picked is read.
// Run: node tests/chooser.e2e.mjs   (needs the playwright package; set PLAYWRIGHT_FROM to a folder that has it; SHOT=<file.png> saves a screenshot of the chooser)
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(pathToFileURL(path.join(process.env.PLAYWRIGHT_FROM || process.cwd(), "x.js")));
const { chromium } = require("playwright");
const SITE = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "site");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const sec = (cik, name, state) => ({ cik, name, state, date: "2026-11-01", link: `https://www.sec.gov/edgar/browse/?CIK=${cik}` });
const ROWS = {
  free_cik_lookup: { stripe: [sec(2158199, "Fifth Era Coinvestors LLC - Stripe I", "CA"), sec(1691342, "Stripe, Inc.", "CA"), sec(9, "Stripeline Holdings", "NV")] },
  free_form_d_search: { stripe: [{ name: "Stripe, Inc.", date: "2026-03-01", state: "CA", link: "https://www.sec.gov/Archives/edgar/data/1691342/0001/primary_doc.xml" },
    { name: "Fifth Era Coinvestors LLC - Stripe I", date: "2026-10-07", state: "CA", link: "https://www.sec.gov/Archives/edgar/data/2158199/0002/primary_doc.xml" }] },
  free_warn_search: { stripe: [] },
};
const searches = [];
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1100, height: 1400 } });
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (url.href === "https://foxapis.com/mcp/data") {
    const p = JSON.parse(route.request().postData()).params; searches.push(`${p.name}:${p.arguments.company}`);
    const results = ROWS[p.name]?.[String(p.arguments.company).toLowerCase().replace(/,? inc\.?$/, "")] || [];
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ result: { structuredContent: { results } } }) });
  }
  if (url.hostname !== "counterparty.test") return route.abort();
  const rel = url.pathname.replace(/^\/agentic/, "");
  const file = path.join(SITE, rel.endsWith("/") ? rel + "index.html" : decodeURIComponent(rel));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || "application/octet-stream" });
});
const page = await context.newPage(); const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
const heading = () => page.locator("#result-heading").innerText();
try {
  await page.goto("https://counterparty.test/agentic/", { waitUntil: "load" });
  await page.waitForSelector("#examples button");
  // 1. "Intel" (a saved example's name): the chooser from the saved company list, no search
  await page.fill("#company", "Intel"); await page.click("#check-form button[type=submit], #check-form button");
  await page.waitForFunction(() => /Which Intel do you mean\?/.test(document.querySelector("#result-heading")?.innerText || ""));
  const cards = await page.locator(".choices li").allInnerTexts();
  assert.strictEqual(cards.length, 7, "6 companies and None of these: " + cards.length);
  assert.match(cards[0], /INTEL CORP/); assert.match(cards[6], /None of these/);
  assert.ok(!cards.some((c) => /Intellicheck|Intelsat/.test(c)));
  assert.strictEqual(searches.length, 0, "the saved company list used no search");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: false });
  // 2. picking INTEL CORP opens the saved example kept under SEC ID 50863: still no search
  await page.locator(".choices li").first().locator("button").click();
  await page.waitForFunction(() => /Public records of INTEL CORP \(SEC ID 50863\)/.test(document.querySelector("#result-heading")?.innerText || ""));
  assert.strictEqual(searches.length, 0);
  assert.match(await page.locator("#result").innerText(), /Saved example, captured 2026-11-28/);
  // 3. "Stripe": one search lists the companies; nothing else is read until one is picked
  await page.fill("#company", "Stripe"); await page.click("#check-form button");
  await page.waitForFunction(() => /Which Stripe do you mean\?/.test(document.querySelector("#result-heading")?.innerText || ""));
  assert.deepStrictEqual(searches, ["free_cik_lookup:Stripe"]);
  const stripeCards = await page.locator(".choices li").allInnerTexts();
  assert.match(stripeCards[0], /Stripe, Inc\./, "the same name first");
  assert.ok(!stripeCards.some((c) => /Stripeline/.test(c)), "a word inside another word is not a choice");
  await page.locator(".choices li").first().locator("button").click();
  await page.waitForFunction(() => /Public records of Stripe, Inc\. \(SEC ID 1691342\)/.test(document.querySelector("#result-heading")?.innerText || ""));
  assert.deepStrictEqual(searches.slice(1), ["free_form_d_search:Stripe, Inc.", "free_warn_search:Stripe, Inc."]);
  const result = await page.locator("#result").innerText();
  assert.match(result, /Not this company \(1\)/, "the fund named after Stripe is listed apart");
  assert.deepStrictEqual(errors, []);
  console.log("searches: " + searches.join(" > "));
  console.log("chooser.e2e: ok");
} catch (error) {
  console.log("searches so far: " + searches.join(" > "), "| page errors:", errors.slice(0, 4).join(" | ") || "none");
  console.log("result shows: " + ((await page.locator("#result").innerText().catch(() => "")) || "").replace(/\s+/g, " ").slice(0, 700));
  console.log("FAIL: " + error.message.split("\n")[0]); process.exitCode = 1;
} finally { await browser.close(); }
