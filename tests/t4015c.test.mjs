// T4015c (2026-12-07): first use must work. The company list is free; a check is one request that runs all of its searches or none; at the limit the page
// says so before anything runs, in one sentence with the link to a free key. Run: node --test tests/
import "./no-live-calls.mjs";
import test from "node:test";
import assert from "node:assert";
import { findChoices, checkChosen, choiceById, browserToken, pageAllowance, LIMIT_MESSAGE, BUSY_NETWORK_MESSAGE, PAGE_CHECK } from "../site/js/records.js";

const pageReply = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
const stripe = () => choiceById("cik:1691342", "Stripe, Inc.");

test("this browser keeps one random id for its allowance", () => {
  const a = browserToken(), b = browserToken();
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.strictEqual(a, b);
});

test("at the limit nothing runs and the visitor gets the one sentence with the free key link", async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return pageReply({ detail: "limit_reached", message: LIMIT_MESSAGE, searches_left: 1, needed: 2, searched: 0 }, 429); };
  const out = await checkChosen(stripe(), { fetchImpl });
  assert.strictEqual(sent.length, 1, "one request: the server refuses it before any search");
  assert.deepStrictEqual({ ok: out.ok, limit: out.limit, reason: out.reason, findings: out.findings }, { ok: false, limit: true, reason: LIMIT_MESSAGE, findings: undefined });
  assert.strictEqual(LIMIT_MESSAGE, "You have used today's free checks on this page. Get a free key (100 credits, no card) to keep going: https://foxapis.com/trial");
  assert.doesNotMatch(LIMIT_MESSAGE, /\d+ of \d+|server|connection|search/i, "no counting and no server internals");
});

test("a check is never half run: release dates and records go in one request", async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push([url, JSON.parse(init.body)]); return pageReply({ sources: { raises: { rows: [] }, layoffs: { rows: [] }, releases: { rows: [{ name: "Stripe", date: "2026-12-01", link: "https://stripe.com/blog/changelog" }] } }, searches_used: 3, searches_left: 9 }); };
  const out = await checkChosen(stripe(), { fetchImpl, sources: ["raises", "layoffs", "releases"] });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0][0], PAGE_CHECK);
  assert.deepStrictEqual(sent[0][1].sources, ["raises", "layoffs", "releases"]);
  assert.deepStrictEqual(out.findings.map((f) => [f.source, f.status]), [["identity", "found"], ["raises", "none_under_name"], ["layoffs", "none_under_name"], ["releases", "found"]]);
  assert.strictEqual(out.searchesUsed, 3);
});

test("a name that is no tracked developer tool: release dates are not looked up and no search is used", async () => {
  const fetchImpl = async () => pageReply({ sources: { raises: { rows: [] }, layoffs: { rows: [] } }, releases_untracked: true, searches_used: 2, searches_left: 10 });
  const out = await checkChosen(stripe(), { fetchImpl, sources: ["raises", "layoffs", "releases"] });
  const releases = out.findings.find((f) => f.source === "releases");
  assert.strictEqual(releases.status, "none_under_name");
  assert.match(releases.summary, /No search was used/);
});

test("a search that failed on the server's side is Not checked, never nothing found", async () => {
  const fetchImpl = async () => pageReply({ sources: { raises: { rows: [] }, layoffs: { error: "The search could not run just now. It was not counted." } }, searches_used: 1, searches_left: 11 });
  const out = await checkChosen(stripe(), { fetchImpl });
  const layoffs = out.findings.find((f) => f.source === "layoffs");
  assert.strictEqual(layoffs.status, "not_checked");
  assert.match(layoffs.summary, /It was not counted/);
});

test("listing the companies at the address guard says the network is busy (T9808: never 'you have used' with searches left), and counts nothing", async () => {
  const fetchImpl = async () => pageReply({ detail: "limit_reached", message: LIMIT_MESSAGE, searches_left: 12, needed: 0, address_guard: true, searched: 0 }, 429);
  const out = await findChoices("Stripe", { fetchImpl });
  assert.strictEqual(out.status, "not_checked");
  assert.ok(out.message.startsWith(BUSY_NETWORK_MESSAGE));
  assert.strictEqual(out.searchesUsed, 0);
});

test("the allowance is read without counting anything", async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body).op); return pageReply({ searches_left: 12, limit: 12, checks_left: 6 }); };
  assert.deepStrictEqual(await pageAllowance({ fetchImpl }), { searchesLeft: 12, limit: 12 });
  assert.deepStrictEqual(sent, ["state"]);
});
