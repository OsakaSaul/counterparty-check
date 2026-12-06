// T3966: the AI key box is never a dead end, in a real browser, on both pages, with a stand-in provider that rejects keys. No real key and no record search is used.
// Run: PLAYWRIGHT_FROM=<folder with playwright> node tests/key-flow.e2e.mjs   (optional: SITE_DIR=<folder> CALLER_DIR=<folder> to test other copies)
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(pathToFileURL(path.join(process.env.PLAYWRIGHT_FROM || process.cwd(), "x.js")));
const { chromium } = require("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITES = { "counterparty.test": process.env.SITE_DIR || path.join(ROOT, "site"), "desk.test": process.env.CALLER_DIR || path.join(ROOT, "caller") };
const MODEL = "https://model.test/v1";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain" };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const browser = await chromium.launch();
const results = [];
for (const [host, startPath] of [["counterparty.test", "/agentic/"], ["desk.test", "/"]]) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  const leaks = [], providerCalls = [], searches = [];
  const SECRETS = ["fxp_live_NOTAREALKEY1234567890", "badkey-one-XXXX", "badkey-two-YYYY", "sk-" + "0123456789abcdef".repeat(2)];
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const carries = SECRETS.some((s) => request.url().includes(s) || (request.postData() || "").includes(s) || Object.values(request.headers()).some((v) => String(v).includes(s)));
    if (url.hostname === "model.test" || url.hostname === "api.deepseek.com") {
      providerCalls.push({ host: url.hostname, path: url.pathname, auth: request.headers()["authorization"] || "" });
      if (url.pathname.endsWith("/chat/completions")) return route.fulfill({ status: 401, headers: cors, contentType: "application/json", body: JSON.stringify({ error: { message: "Incorrect API key provided" } }) });
      return route.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ data: [{ id: "test-model" }, { id: "deepseek-flash" }] }) });
    }
    if (carries && url.hostname !== "api.deepseek.com") leaks.push(url.href);
    if (url.hostname === "foxapis.com") { searches.push(url.href); return route.abort(); }
    const base = SITES[url.hostname]; if (!base) return route.abort();
    const sitePath = url.hostname === "counterparty.test" && url.pathname.startsWith("/agentic/") ? url.pathname.slice("/agentic".length) : url.pathname;
    const file = path.join(base, sitePath.endsWith("/") ? sitePath + "index.html" : decodeURIComponent(sitePath));
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return route.fulfill({ status: 404, headers: cors, body: "" });
    let body = fs.readFileSync(file);
    if (/agent-manifest\.json$/.test(url.pathname)) { const m = JSON.parse(body); m.llm_router = { base_url: MODEL, byok_router: MODEL, mock: false, publisher_funded: false }; body = JSON.stringify(m); }
    return route.fulfill({ body, headers: cors, contentType: TYPES[path.extname(file)] || "application/octet-stream" });
  });
  const page = await context.newPage(); const errors = [];  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  const url = `https://${host}${startPath}`;
  const say = (name) => results.push(`PASS ${host} ${name}`);
  await page.goto(url); await page.waitForSelector("#ns-key", { state: "attached", timeout: 20000 });
  const openSettings = async () => { await page.evaluate(() => { document.querySelector(".ns-settings").open = true; document.querySelector(".ns-settings-advanced").open = true; }); };
  const useProvider = async (key) => { await openSettings(); await page.fill("#ns-key", key); await page.fill("#ns-router", MODEL); await page.fill("#ns-model", "test-model"); await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click("#ns-apply")]); await page.waitForSelector("#ns-input", { timeout: 20000 }); await page.waitForTimeout(500); };
  const sendAndWait = async (text) => { await page.fill("#ns-input", text); await page.press("#ns-input", "Enter"); await page.waitForFunction(() => /invalid or switched off|removed from this browser/.test(document.querySelector("#ns-msgs")?.innerText || ""), null, { timeout: 20000 }); };
  // 1. plain label and a FoxAPIs key is stopped
  await openSettings();
  const label = await page.locator(".ns-settings-body label", { has: page.locator("#ns-key") }).innerText();
  assert.match(label, /not a FoxAPIs key; FoxAPIs needs no key here/); say("label says this is not a FoxAPIs key");
  await page.fill("#ns-key", SECRETS[0]);
  assert.match(await page.locator("#ns-key-status").innerText(), /looks like a FoxAPIs key/); say("FoxAPIs key recognised as you type");
  const before = providerCalls.length; await page.click("#ns-apply"); await page.waitForTimeout(500);
  assert.strictEqual(providerCalls.length, before); assert.ok(await page.locator("#ns-key").isVisible()); say("FoxAPIs key not sent to any provider, not saved, box still open");
  // 2. a bad key: clear words, key removed, nothing dead
  await useProvider(SECRETS[1]); await sendAndWait("hello");
  const text = await page.locator("#ns-msgs").innerText();
  assert.match(text, /invalid or switched off/); assert.match(text, /try a different provider/i); say("bad key shows plain words and what to do");
  assert.strictEqual(await page.inputValue("#ns-key"), ""); say("rejected key not kept in the box");
  const kept = await page.evaluate(() => JSON.stringify([...Object.entries(sessionStorage), ...Object.entries(localStorage)]));
  assert.ok(!kept.includes(SECRETS[1]), "rejected key still stored"); say("rejected key not kept in browser storage");
  for (const id of ["#ns-key-change", "#ns-key-provider"]) assert.ok(await page.locator(id).isVisible(), id + " not reachable");
  assert.ok(await page.locator("#ns-key").isEditable()); say("Change key and Try a different provider reachable; box editable");
  // 3. second bad key, then remove
  await page.click("#ns-key-change"); assert.strictEqual(await page.inputValue("#ns-key"), "");
  await useProvider(SECRETS[2]); await sendAndWait("hello again"); say("second bad key handled the same way");
  await useProvider(SECRETS[2]); await openSettings(); await page.waitForSelector("#ns-key-remove:not([hidden])", { timeout: 4000 }); await page.click("#ns-key-remove");
  assert.strictEqual(await page.inputValue("#ns-key"), ""); assert.match(await page.locator("#ns-key-status").innerText(), /removed from this browser/); say("Remove saved key clears it");
  await page.click("#ns-key-provider"); assert.ok(await page.locator("[data-ns-provider]").first().isVisible()); say("Try a different provider shows the provider list");
  const kept2 = await page.evaluate(() => JSON.stringify([...Object.entries(sessionStorage), ...Object.entries(localStorage)]));
  assert.ok(SECRETS.every((s) => !kept2.includes(s))); say("no key left in this browser after remove");

  // T3977: the "Use my own AI key" button; T3978: a DeepSeek key keeps the DeepSeek settings
  await page.goto(url); await page.waitForSelector("#ns-ownkey", { timeout: 20000 });
  await page.locator("#ns-ownkey").scrollIntoViewIfNeeded(); const box = await page.locator("#ns-ownkey").boundingBox(), msgs = await page.locator("#ns-msgs").boundingBox(); assert.ok(box && box.width > 80 && box.y >= 0 && box.y + box.height <= 900 && box.y < msgs.y, "button not visible above the chat"); say("Use my own AI key button visible above the chat, in the chat header");
  await page.click("#ns-ownkey"); assert.ok(await page.locator("#ns-key").isVisible()); assert.strictEqual(await page.evaluate(() => document.activeElement?.id), "ns-key"); say("button opens the panel with the key box focused");
  await page.locator("[data-ns-provider='DeepSeek']").click({ trial: true }).catch(() => {}); await page.evaluate(() => document.querySelector("[data-ns-provider='DeepSeek']").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  const DS = "sk-" + "0123456789abcdef".repeat(2);
  await page.fill("#ns-key", "  " + DS + "  "); await page.waitForTimeout(200);
  assert.strictEqual(await page.inputValue("#ns-router"), "https://api.deepseek.com"); assert.strictEqual(await page.inputValue("#ns-model"), "deepseek-flash"); say("DeepSeek chosen, key pasted: settings kept");
  await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click("#ns-apply")]); await page.waitForSelector("#ns-input");
  await page.fill("#ns-input", "hi"); await page.press("#ns-input", "Enter"); await page.waitForFunction(() => /invalid or switched off/.test(document.querySelector("#ns-msgs")?.innerText || ""), null, { timeout: 20000 });
  const ds = providerCalls.filter((c) => c.host === "api.deepseek.com"); assert.ok(ds.some((c) => c.path.endsWith("/chat/completions") && c.auth === "Bearer " + DS), "chat did not go to DeepSeek with the trimmed key"); say("chat request went to api.deepseek.com with the trimmed key");
  const dsk = await page.evaluate(() => JSON.stringify([...Object.entries(sessionStorage), ...Object.entries(localStorage)])); assert.ok(!dsk.includes(DS)); say("rejected DeepSeek key not kept");
  assert.deepStrictEqual(leaks, [], "a key reached a site: " + leaks.join(",")); say("no key ever sent to either site");
  assert.ok(providerCalls.every((c) => !c.auth.includes(SECRETS[0])), "FoxAPIs key reached provider"); say("FoxAPIs key never reached the provider");
  assert.strictEqual(searches.length, 0, "a record search ran: " + searches.join(",")); say("no record search used");
  assert.deepStrictEqual(errors, [], "page errors: " + errors.join("|")); say("no page errors");
  await context.close();
}
await browser.close(); console.log(results.join("\n")); console.log("key-flow.e2e: ok");
