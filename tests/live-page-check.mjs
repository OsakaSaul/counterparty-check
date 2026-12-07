// T4015c: the first-visit run against the live page allowance, the way a new visitor meets it. It costs no credits.
// It refuses to run without FOXAPIS_TEST_KEY: the key makes the server skip the per-address guard, so this run never uses the free checks of the
// address it runs from (the browser allowance still applies, to a fresh random browser id made here).
// Run: FOXAPIS_TEST_KEY=... node tests/live-page-check.mjs   (PAGE_CHECK_URL to point it elsewhere)
import assert from "node:assert";
import { randomBytes } from "node:crypto";

const KEY = String(process.env.FOXAPIS_TEST_KEY || "").trim();
if (!/^fxp_[A-Za-z0-9_-]{10,200}$/.test(KEY)) {
  console.error("Refused: set FOXAPIS_TEST_KEY. Our own runs never use the public free allowance.");
  process.exit(2);
}
const URL_ = process.env.PAGE_CHECK_URL || "https://foxapis.com/api/page-check";
const LIMIT_MESSAGE = "You have used today's free checks on this page. Get a free key (100 credits, no card) to keep going: https://foxapis.com/trial";
const token = randomBytes(16).toString("hex");   // a first visit: a browser that has never been here
async function ask(body) {
  const r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY, "User-Agent": "counterparty-check live test (T4015c)" }, body: JSON.stringify({ ...body, token }) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const log = (...a) => console.log(...a);

const first = await ask({ op: "state" });
assert.strictEqual(first.status, 200, JSON.stringify(first.body));
const start = first.body.searches_left;
log(`first visit: ${start} free searches in this browser`);
assert.ok(start >= 9, "at least 3 full checks of 3 searches");

const choices = await ask({ op: "choices", q: "Intel" });
assert.strictEqual(choices.status, 200, JSON.stringify(choices.body));
assert.ok(choices.body.rows.some((r) => String(r.cik) === "50863"), "INTEL CORP is among the choices");
assert.strictEqual(choices.body.searches_used, 0);
assert.strictEqual((await ask({ op: "state" })).body.searches_left, start, "listing the companies cost nothing");
log(`choices for Intel: ${choices.body.rows.length} companies, 0 searches used`);

const plan = [["INTEL CORP", ["raises", "layoffs"]], ["Stripe, Inc.", ["raises", "layoffs"]], ["Supabase", ["raises", "layoffs", "releases"], "supabase"]];
let left = start, done = 0;
for (const [name, sources, product] of plan) {
  const r = await ask({ op: "check", name, sources, ...(product ? { product } : {}) });
  assert.strictEqual(r.status, 200, name + ": " + JSON.stringify(r.body));
  for (const s of sources) assert.ok(r.body.sources[s] && !r.body.sources[s].error, `${name} ${s}: ${JSON.stringify(r.body.sources[s])}`);
  left -= r.body.searches_used; done += 1;
  assert.strictEqual(r.body.searches_left, left);
  log(`check ${done}: ${name}: ${sources.map((s) => `${s} ${r.body.sources[s].rows.length} rows`).join(", ")}; ${r.body.searches_left} searches left`);
}
assert.ok(done >= 3, "a first-time visitor completes at least 3 full checks");

while (left >= 2) {   // use up the rest, then the next check must be refused before any search runs
  const r = await ask({ op: "check", name: "INTEL CORP", sources: ["raises", "layoffs"] });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  left = r.body.searches_left; done += 1;
}
const refused = await ask({ op: "check", name: "Stripe, Inc.", sources: ["raises", "layoffs", "releases"], product: "stripe" });
assert.strictEqual(refused.status, 429, JSON.stringify(refused.body));
assert.strictEqual(refused.body.detail, "limit_reached");
assert.strictEqual(refused.body.searched, 0);
assert.strictEqual(refused.body.message, LIMIT_MESSAGE);
assert.strictEqual((await ask({ op: "state" })).body.searches_left, left, "nothing was counted for the refused check");
log(`${done} full checks done; the next was refused before any search ran: "${refused.body.message}"`);
log("live-page-check: ok");
