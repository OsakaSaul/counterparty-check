// End to end, in a real browser, with a SCRIPTED model and a stand-in record search (no AI key, no free search used):
// Invoice Desk (origin A) asks Counterparty Check (origin B) after the visitor agrees; B's agents run in the visitor's browser and read the records
// through B's bridge. Run: node tests/two-sites.e2e.mjs   (needs the playwright package; set PLAYWRIGHT_FROM to a folder that has it)
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(pathToFileURL(path.join(process.env.PLAYWRIGHT_FROM || process.cwd(), "x.js")));
const { chromium } = require("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITES = { "counterparty.test": path.join(ROOT, "site"), "desk.test": path.join(ROOT, "caller") };
const MODEL = "https://model.test/v1";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain" };
const rows = [{ name: "Stripe, Inc.", cik: 1691342, date: "2024-04-12", state: "CA", link: "https://www.sec.gov/edgar/browse/?CIK=1691342" }];

const seen = { agents: [], searches: 0, requests: [], partnerTexts: [], beforeConsent: [], consented: false };
const call = (name, args) => ({ tool_calls: [{ index: 0, id: "c" + Math.random().toString(36).slice(2, 8), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
/* the scripted model: which agent is asking (from its instructions), the last user message and the tool results after it decide the next step.
   T4015: the first question gets the companies that hold the name and a question; the visitor picks; the second question gets that company's records. */
function script(body) {
  const system = String(body.messages.find((m) => m.role === "system")?.content || "");
  const last = body.messages.map((m) => m.role).lastIndexOf("user");
  const text = String(body.messages[last]?.content || "");
  const results = body.messages.slice(last + 1).filter((m) => m.role === "tool").map((m) => String(m.content));
  const tools = (body.tools || []).map((t) => t.function.name);
  const who = /Invoice Desk assistant/.test(system) ? "invoice_desk" : /desk of the Counterparty Check/.test(system) ? "counterparty_desk" : /You read records/.test(system) ? "records_reader" : /You check a draft/.test(system) ? "evidence_checker" : "unknown";
  seen.agents.push(`${who}:${/SEC ID/.test(text) || /first one/.test(text) ? "picked:" : ""}${results.length}`);
  const pick = (re) => { const t = tools.find((n) => re.test(n)); assert.ok(t, `${who} was not offered a tool like ${re}; it has ${tools.join(",")}`); return t; };
  if (who === "invoice_desk") {
    if (!/first one/i.test(text)) {
      if (results.length === 0) return call(pick(/^website_get_invoice$/), {});
      if (results.length === 1) return call(pick(/counterparty_check/), { request: "What public records are filed under the business name Stripe?" });
      return { content: "Counterparty Check asks: " + results[1].slice(0, 900) };
    }
    if (results.length === 0) return call(pick(/counterparty_check/), { request: "Records of the business with SEC ID 1691342, Stripe, Inc." });
    return { content: "Counterparty Check reports: " + results[0].slice(0, 600) };
  }
  if (who === "counterparty_desk") {
    if (results.length === 0) return call(pick(/^records_reader$/), { request: text });
    if (/needs_disambiguation/.test(results[0])) return { content: results[0] };   // the choices and the question go back unchanged: the visitor picks
    if (results.length === 1) return call(pick(/^evidence_checker$/), { request: "Draft: " + results[0].slice(0, 900) });
    return { content: results[1] };
  }
  if (who === "records_reader") {
    if (results.length) return { content: results[0] };
    return /SEC ID 1691342/.test(text) ? call(pick(/^website_check_chosen_company$/), { id: "cik:1691342", name: "Stripe, Inc." }) : call(pick(/^website_check_company$/), { name: "Stripe" });
  }
  if (who === "evidence_checker") return { content: "Records of Stripe, Inc. (SEC ID 1691342): https://www.sec.gov/edgar/browse/?CIK=1691342" };
  return { content: "unknown agent" };
}
const sse = (delta) => { const chunk = (d, finish = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: d, finish_reason: finish }] })}\n\n`;
  return chunk({ role: "assistant", ...delta }) + chunk({}, delta.tool_calls ? "tool_calls" : "stop") + "data: [DONE]\n\n"; };

const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
await context.route("**/*", async (route) => {
  const request = route.request(), url = new URL(request.url());
  if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
  if (url.hostname === "model.test") {
    if (!url.pathname.endsWith("/chat/completions")) return route.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ data: [{ id: "alibaba/qwen3.8-flash" }] }) });
    return route.fulfill({ headers: cors, contentType: "text/event-stream", body: sse(script(JSON.parse(request.postData()))) });
  }
  if (url.href === "https://foxapis.com/api/page-check") {   // T4015c: the page's own allowance; the company list is free, a check is one request
    const b = JSON.parse(request.postData()); seen.requests.push(b.op);
    if (b.op === "check") seen.searches += b.sources.length;
    const data = b.op === "state" ? { searches_left: 12, limit: 12 } : b.op === "choices" ? { rows, searches_left: 12 }
      : { sources: Object.fromEntries(b.sources.map((x) => [x, { rows: [] }])), searches_used: b.sources.length, searches_left: 12 - b.sources.length };
    return route.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify(data) });
  }
  if (url.href === "https://foxapis.com/mcp/data") { seen.searches++; const name = JSON.parse(request.postData()).params.name; return route.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ result: { structuredContent: { results: name === "free_cik_lookup" ? rows : [] } } }) }); }
  const base = SITES[url.hostname];
  if (!base) return route.abort();
  if (url.hostname === "counterparty.test" && !seen.consented) seen.beforeConsent.push(url.pathname);
  const sitePath = url.hostname === "counterparty.test" && url.pathname.startsWith("/agentic/") ? url.pathname.slice("/agentic".length) : url.pathname;
  const file = path.join(base, sitePath.endsWith("/") ? sitePath + "index.html" : decodeURIComponent(sitePath));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, headers: cors, body: "" });
  let body = fs.readFileSync(file);
  if (url.hostname === "desk.test" && url.pathname === "/agent-manifest.json") { /* test only: the stand-in model needs no key */
    const m = JSON.parse(body); m.llm_router = { base_url: MODEL, byok_router: MODEL, mock: false, publisher_funded: true }; body = JSON.stringify(m); }
  if (url.hostname === "desk.test" && /.(json|js)$/.test(url.pathname)) body = Buffer.from(String(body).replaceAll("https://foxapis.com", "https://counterparty.test")); /* the caller is built for the live address */
  return route.fulfill({ body, headers: cors, contentType: TYPES[path.extname(file)] || "application/octet-stream" });
});

const page = await context.newPage(); const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
try {
  await page.goto("https://desk.test/", { waitUntil: "load" });
  await page.waitForSelector("#ns-input", { timeout: 20000 });
  await page.fill("#payee", "Stripe");
  await page.fill("#ns-input", "What is on record about who I am paying?");
  await page.press("#ns-input", "Enter");
  await page.waitForSelector(".ns-consent", { timeout: 20000 });
  const card = await page.locator(".ns-consent").last().innerText();
  assert.strictEqual(seen.beforeConsent.length, 0, "something was fetched from the other site before the visitor agreed: " + seen.beforeConsent.join(","));
  assert.match(card, /Counterparty Check/); assert.match(card, /counterparty\.test/);
  console.log("consent card before any contact: " + card.replace(/\s+/g, " ").slice(0, 220));
  seen.consented = true;
  await page.locator(".ns-consent button", { hasText: /^Allow$|Allow once|Allow/ }).first().click();
  await page.waitForFunction(() => /Counterparty Check asks:/.test(document.querySelector("#ns-msgs")?.innerText || ""), null, { timeout: 45000 });
  let shown = await page.locator("#ns-msgs").innerText();
  assert.match(shown, /Which Stripe do you mean\?/); assert.match(shown, /cik:1691342/); assert.match(shown, /needs_disambiguation/);
  assert.ok(seen.searches === 0 && seen.requests.filter((r) => r === "choices").length === 1, "the first question only lists the companies, free: " + seen.searches + " " + seen.requests.join(","));
  console.log("first answer is the chooser, no search used");
  /* the visitor picks; a second consent card may appear for the second call */
  const consents = await page.locator(".ns-consent").count();
  await page.fill("#ns-input", "The first one, Stripe, Inc.");
  await page.press("#ns-input", "Enter");
  await page.waitForFunction((n) => document.querySelectorAll(".ns-consent").length > n || /Counterparty Check reports:/.test(document.querySelector("#ns-msgs")?.innerText || ""), consents, { timeout: 45000 });
  if (await page.locator(".ns-consent").count() > consents) await page.locator(".ns-consent").last().locator("button", { hasText: /^Allow$|Allow once|Allow/ }).first().click();
  await page.waitForFunction(() => /Counterparty Check reports:/.test(document.querySelector("#ns-msgs")?.innerText || ""), null, { timeout: 45000 });
  const answer = await page.locator("#ns-msgs").innerText();
  assert.match(answer, /Stripe, Inc\./); assert.match(answer, /sec\.gov\/edgar\/browse\/\?CIK=1691342/);
  assert.ok(seen.searches === 2 && seen.requests.filter((r) => r === "check").length === 1, "2 searches for the records of the one picked, in one request, through the other site's bridge: " + seen.searches + " " + seen.requests.join(","));
  for (const agent of ["invoice_desk:0", "invoice_desk:1", "counterparty_desk:0", "records_reader:0", "records_reader:1", "invoice_desk:picked:0", "records_reader:picked:0", "evidence_checker:picked:0"]) assert.ok(seen.agents.includes(agent), "missing step " + agent);
  console.log("agent steps: " + seen.agents.join(" > "));
  console.log("record searches: " + seen.searches + " | page errors: " + (errors.join(" | ") || "none"));
  console.log("two-sites.e2e: ok");
} catch (error) {
  console.log("agent steps so far: " + seen.agents.join(" > "), "| searches", seen.searches, "| page errors:", errors.slice(0, 4).join(" | ") || "none");
  console.log("chat shows: " + ((await page.locator("#ns-msgs").innerText().catch(() => "")) || "").replace(/\s+/g, " ").slice(-600));
  console.log("FAIL: " + error.message.split("\n")[0]); process.exitCode = 1;
} finally { await browser.close(); }
