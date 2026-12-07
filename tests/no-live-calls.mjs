// T4015c rule: our own tests never use the public free allowance. Every unit test file imports this first: a network call that was not handed a
// stand-in (fetchImpl) is refused and fails the run. A check against the live site runs only through tests/live-page-check.mjs, which needs FOXAPIS_TEST_KEY.
const tried = [];
globalThis.fetch = async (url) => { tried.push(String(url)); throw new Error("no live calls in tests"); };
process.on("exit", () => {
  if (!tried.length) return;
  console.error("FAIL: a test reached the network (" + tried.join(", ") + "). Pass fetchImpl, or run tests/live-page-check.mjs with FOXAPIS_TEST_KEY.");
  process.exitCode = 1;
});
