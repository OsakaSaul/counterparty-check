// Row 6503: "Find it from my key" names the provider for every current key format, on both pages (site/ and caller/).
// Fake keys only: no key here is real, and nothing is sent anywhere. Run: node --test tests/
import "./no-live-calls.mjs";
import test from "node:test";
import assert from "node:assert";

const FILL = "x".repeat(36);
const CASES = [
  ["AIza" + FILL, "Google AI Studio"],
  ["AQ." + FILL, "Google AI Studio"],
  ["gsk_" + FILL, "Groq"],
  ["sk-proj-" + FILL, "OpenAI"],
  ["sk-svcacct-" + FILL, "OpenAI"],
  ["xai-" + FILL, "xAI"],
  ["pplx-" + FILL, "Perplexity"],
  ["sk-ant-api03-" + FILL, "Anthropic"],
];

for (const side of ["site", "caller"]) {
  test(`${side}: each key prefix names its provider`, async () => {
    const ui = await import(`../${side}/runtime/ui.js`);
    for (const [key, name] of CASES) {
      const p = ui.providerForApiKey(key);
      assert.ok(p, `${side}: no provider for a ${key.slice(0, 8)}... key`);
      assert.match(p.name, new RegExp(name, "i"), `${side}: ${key.slice(0, 8)}... named ${p.name}`);
      assert.deepStrictEqual(ui.candidateProviders(key).map((c) => c.name), [p.name]);
    }
  });

  test(`${side}: a plain sk- key goes only to DeepSeek and OpenAI; an unknown key goes nowhere`, async () => {
    const ui = await import(`../${side}/runtime/ui.js`);
    assert.deepStrictEqual(ui.candidateProviders("sk-" + FILL).map((c) => c.name).sort(), ["DeepSeek", "OpenAI"]);
    assert.deepStrictEqual(ui.candidateProviders("zz-" + FILL), []);
    assert.deepStrictEqual(ui.candidateProviders("AQ" + FILL), [], "AQ without the dot is not a Google key");
  });
}
