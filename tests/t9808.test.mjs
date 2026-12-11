// T9808 (2026-12-11): a first-time visitor is never told they used their free checks. When the per-network guard refuses (a busy office or mobile
// network), the page says the network is busy and that this browser's own checks are untouched. Run: node --test tests/
import "./no-live-calls.mjs";
import test from "node:test";
import assert from "node:assert";
import { findChoices, checkChosen, choiceById, LIMIT_MESSAGE, BUSY_NETWORK_MESSAGE } from "../site/js/records.js";

const pageReply = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
const guardRefusal = async () => pageReply({ detail: "limit_reached", message: LIMIT_MESSAGE, searches_left: 12, needed: 2, address_guard: true, searched: 0 }, 429);

test("network guard on a check: busy-network words, never 'you have used'", async () => {
  const out = await checkChosen(choiceById("cik:1691342", "Stripe, Inc."), { fetchImpl: guardRefusal });
  assert.strictEqual(out.limit, true);
  assert.strictEqual(out.addressGuard, true);
  assert.strictEqual(out.reason, BUSY_NETWORK_MESSAGE);
  assert.doesNotMatch(out.reason, /you have used/i);
  assert.match(out.reason, /untouched/);
});

test("network guard on the company list: same", async () => {
  const out = await findChoices("Stripe", { fetchImpl: guardRefusal });
  assert.match(out.message, /^Too many free checks came from your network today/);
  assert.doesNotMatch(out.message, /you have used/i);
});

test("this browser's own limit still says it plainly", async () => {
  const own = async () => pageReply({ detail: "limit_reached", message: LIMIT_MESSAGE, searches_left: 0, needed: 2, address_guard: false, searched: 0 }, 429);
  const out = await checkChosen(choiceById("cik:1691342", "Stripe, Inc."), { fetchImpl: own });
  assert.strictEqual(out.reason, LIMIT_MESSAGE);
  assert.strictEqual(out.addressGuard, false);
});
