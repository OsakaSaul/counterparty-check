// Rows shaped as the live tools returned them on 2026-11-27.
import "./no-live-calls.mjs";
import test from "node:test";
import assert from "node:assert";
import { normalName, splitRows, finding, candidates, checkCompany, readReply } from "../site/js/records.js";

const stripe = [
  { name: "Stripe, Inc.", cik: 1691342, date: "2024-04-12", state: "CA", link: "https://www.sec.gov/edgar/browse/?CIK=1691342" },
  { name: "Fifth Era Coinvestors LLC - Stripe I", cik: 2158199, date: "2026-10-07", state: "CA", link: "https://www.sec.gov/edgar/browse/?CIK=2158199" },
];
const intel = [{ name: "Intel Corporation (SC-12)", notice_id: 59025, date: "2026-11-16", state: "CA", link: "https://edd.ca.gov/x.xlsx" }];
const reply = (rows) => ({ state: "ok", rows });

test("a fund named after a company is never counted as the company", () => {
  const { same, similar } = splitRows("Stripe", stripe);
  assert.deepStrictEqual(same.map((r) => r.name), ["Stripe, Inc."]);
  assert.strictEqual(similar.length, 1);
  assert.strictEqual(candidates("Stripe", reply(stripe)).status, "one_name_match");
});

test("site codes and legal endings do not hide a match; a different name never matches", () => {
  assert.strictEqual(normalName("Intel Corporation (SC-12)"), normalName("intel"));
  assert.strictEqual(finding("layoffs", "Intel", reply(intel)).status, "found");
  assert.strictEqual(finding("layoffs", "Int", reply(intel)).status, "none_under_name");
  assert.strictEqual(finding("raises", "Anduril", reply([{ name: "Greenbird Intelligence Fund, LLC Series Z - Anduril", link: "https://www.sec.gov/a" }])).status, "none_under_name");
});

test("two filers under one name stay two", () => {
  const two = [stripe[0], { ...stripe[0], cik: 9, link: "https://www.sec.gov/edgar/browse/?CIK=9" }];
  assert.strictEqual(candidates("Stripe", reply(two)).status, "several_name_matches");
});

test("nothing found is not a warning; a search that did not run is not 'nothing found'", () => {
  const none = finding("raises", "Quiet Bakery", reply([]));
  assert.match(none.summary, /not a warning sign/);
  for (const r of [{ state: "limit" }, { state: "error", message: "x" }]) {
    const f = finding("raises", "Quiet Bakery", r);
    assert.strictEqual(f.status, "not_checked");
    assert.doesNotMatch(f.summary, /Nothing under/);
  }
  assert.deepStrictEqual(readReply({ result: { content: [{ text: '{"limit_reached":true,"lookups_left":0}' }] } }), { state: "limit" });
});

test("no record is shown without its link, and there is never a verdict", async () => {
  assert.strictEqual(splitRows("Acme", [{ name: "Acme", link: "javascript:alert(1)" }, { name: "Acme" }]).same.length, 0);
  const fake = async () => ({ ok: true, text: async () => JSON.stringify({ result: { structuredContent: { results: stripe } } }) });
  const out = await checkCompany("Stripe", { fetchImpl: fake });
  assert.strictEqual(out.verdict, null);
  assert.strictEqual(out.findings.length, 3);
  assert.doesNotMatch(JSON.stringify(out), /\b(safe|trustworthy|legitimate|scam|fraud|risky)\b/i);
  assert.strictEqual((await checkCompany("x")).ok, false);
});

test("a refusal in words is shown as said, and a busy answer is asked once more", async () => {
  const words = (text) => ({ ok: true, text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }], isError: true } }) });
  let calls = 0;
  const busyThenDown = async () => { calls++; return words(calls === 1 ? "Too many searches at once. Wait a few seconds and try again. Nothing was counted.\n\nFull record: paid" : "The free lookup could not run just now. It was not counted.\n\nFull record: paid"); };
  const out = await checkCompany("Example Widgets", { sources: ["raises"], fetchImpl: busyThenDown, retryAfterMs: 1 });
  assert.equal(calls, 2);
  assert.equal(out.findings[0].status, "not_checked");
  assert.equal(out.findings[0].summary, "Not checked: The free lookup could not run just now. It was not counted.");
});

test("T3965: a tracked tool's dated entries are read as rows, so it is not shown as 'nothing'", () => {
  const body = { result: { structuredContent: { name: "Supabase", slug: "supabase", entries: [{ date: "2026-12-01", link: "https://supabase.com/changelog/a" }], lookups_left: 5 } } };
  const r = readReply(body);
  assert.strictEqual(r.state, "ok");
  assert.strictEqual(finding("releases", "Supabase", r).status, "found");
  assert.strictEqual(finding("releases", "Supabase", readReply({ result: { structuredContent: { candidates: [] } } })).status, "none_under_name");
});

test("T3965: a search stopped by the limit says so with a reason, and is never 'nothing found'", () => {
  const f = finding("raises", "Quiet Bakery", { state: "limit" });
  assert.strictEqual(f.status, "not_checked");
  assert.strictEqual(f.reason, "limit");
  assert.doesNotMatch(f.summary, /Nothing under/);
});

test("T3965: the free-server path asks the free server with its own tool names", async () => {
  const { ENDPOINT, ENDPOINT_FREE } = await import("../site/js/records.js");
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push([url, JSON.parse(init.body).params.name]); return { ok: true, text: async () => JSON.stringify({ result: { structuredContent: { results: [], lookups_left: 9 } } }) }; };
  await checkCompany("Intel", { fetchImpl, endpoint: ENDPOINT_FREE });
  await checkCompany("Intel", { fetchImpl });
  assert.deepStrictEqual(seen.slice(0, 3).map((s) => s[1]), ["search_sec_company_ids", "search_form_d_filers", "search_layoff_notices"]);
  assert.ok(seen.slice(0, 3).every((s) => s[0] === ENDPOINT_FREE));
  assert.deepStrictEqual(seen.slice(3).map((s) => s[1]), ["free_cik_lookup", "free_form_d_search", "free_warn_search"]);
  assert.ok(seen.slice(3).every((s) => s[0] === ENDPOINT));
});
