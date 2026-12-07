// T4015 (2026-12-06): a name is never the company. The person picks from the companies that hold the name; only the records of the one picked are counted.
// SEC rows below are the ones the free company search returned for "Intel" on 2026-12-07.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { choicesFrom, choicesAnswer, findChoices, checkChosen, choiceById, anchorRows, holdsWords, employerName, savedIdentityReply, MAX_CHOICES } from "../site/js/records.js";

const sec = (cik, name, state, date) => ({ cik, name, state, date, link: `https://www.sec.gov/edgar/browse/?CIK=${cik}` });
const intelRows = [sec(2160558, "Action Intel Inc.", "KY", "2026-11-16"), sec(50863, "INTEL CORP", "CA", "2026-04-24"), sec(2139729, "ADELAR INTEL, LLC", "DC", "2026-07-07"),
  sec(2101836, "BFE Intel SPV, LP", "MD", "2026-01-22"), sec(2104874, "IRIS Intel Inc.", "FL", "2026-01-15"), sec(2023181, "Human Intel Institute", "OR", "2025-10-10"),
  sec(2010844, "SEER Intel Holdings, Inc.", "NY", "2025-06-16"), sec(1040896, "Intellicheck, Inc.", "NY", "2026-11-01"), sec(1525773, "Intelsat S.A.", null, "2026-10-01")];
const reply = (rows) => ({ state: "ok", rows });
const toolReply = (rows) => ({ ok: true, text: async () => JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent: { results: rows } } }) });

test("a word inside another word is never a choice: Intel is not Intellicheck or Intelsat", () => {
  assert.strictEqual(holdsWords("Intel", "Intellicheck, Inc."), false);
  assert.strictEqual(holdsWords("Intel", "Intelsat S.A."), false);
  assert.strictEqual(holdsWords("Intel", "Action Intel Inc."), true);
  const ids = choicesFrom("Intel", intelRows).map((c) => c.id);
  assert.ok(!ids.includes("cik:1040896") && !ids.includes("cik:1525773"));
  assert.strictEqual(ids[0], "cik:50863", "the company with exactly that name comes first, whatever the order of the rows");
});

test("typing Intel shows the chooser and searches nothing else", async () => {
  const asked = [];
  const fetchImpl = async (url, init) => { asked.push(JSON.parse(init.body).params.name); return toolReply(intelRows); };
  const out = await findChoices("Intel", { fetchImpl });
  assert.deepStrictEqual(asked, ["free_cik_lookup"], "one search, of the SEC company list only");
  assert.strictEqual(out.status, "needs_disambiguation");
  assert.strictEqual(out.question, "Which Intel do you mean?");
  assert.strictEqual(out.choices.length, MAX_CHOICES + 1, "at most 6 companies, then None of these");
  assert.strictEqual(out.choiceCount, 7);
  assert.ok(out.choices.at(-1).nameOnly && out.choices.at(-1).id === "name:Intel");
  assert.ok(out.choices.slice(0, -1).every((c) => c.cik && c.link.startsWith("https://www.sec.gov/") && c.descriptor.includes(`SEC ID ${c.cik}`)));
  assert.strictEqual(out.verdict, null);
});

test("the records of the one picked: Form D by its SEC ID, layoff notices by its exact name, the rest listed as not this company", async () => {
  const intel = choiceById("cik:50863", "INTEL CORP");
  const raises = [{ name: "INTEL CORP", date: "2025-03-25", state: "CA", link: "https://www.sec.gov/Archives/edgar/data/50863/000095017225000078/primary_doc.xml" },
    { name: "Action Intel Inc.", date: "2026-11-16", state: "KY", link: "https://www.sec.gov/Archives/edgar/data/2160558/000216055826000001/primary_doc.xml" }];
  const layoffs = [{ name: "Intel Corporation - SC-12", date: "2026-11-16", state: "CA", link: "https://edd.ca.gov/x.xlsx" }, { name: "Intel Corporation (SC-11)", date: "2026-11-16", state: "CA", link: "https://edd.ca.gov/x.xlsx" },
    { name: "Intellicheck Mobilisa", date: "2026-01-01", state: "WA", link: "https://esd.wa.gov/x" }];
  const byTool = { free_form_d_search: raises, free_warn_search: layoffs };
  const asked = [];
  const fetchImpl = async (url, init) => { const p = JSON.parse(init.body).params; asked.push([p.name, p.arguments.company]); return toolReply(byTool[p.name]); };
  const out = await checkChosen(intel, { fetchImpl, otherChoices: choicesFrom("Intel", intelRows) });
  assert.deepStrictEqual(asked, [["free_form_d_search", "INTEL CORP"], ["free_warn_search", "INTEL CORP"]], "two searches, under the chosen company's name");
  const [identity, r, l] = out.findings;
  assert.strictEqual(identity.records[0].cik, "50863");
  assert.ok(identity.notThis.length === 5 && identity.notThis.every((x) => x.cik !== "50863"));
  assert.deepStrictEqual(r.records.map((x) => x.name), ["INTEL CORP"]);
  assert.deepStrictEqual(r.notThis.map((x) => x.name), ["Action Intel Inc."]);
  assert.deepStrictEqual(l.records.map((x) => x.name), ["Intel Corporation - SC-12", "Intel Corporation (SC-11)"]);
  assert.deepStrictEqual(l.notThis.map((x) => x.name), ["Intellicheck Mobilisa"]);
  assert.strictEqual(out.chosen.cik, "50863");
});

test("a Form D notice under the same name but another SEC ID is not this company", () => {
  const pick = choiceById("cik:1", "ACME CORP");
  const { mine, others } = anchorRows("raises", pick, [{ name: "ACME CORP", link: "https://www.sec.gov/Archives/edgar/data/2/x.xml" }, { name: "ACME CORP", link: "https://www.sec.gov/Archives/edgar/data/1/x.xml" }]);
  assert.strictEqual(mine.length, 1);
  assert.strictEqual(others.length, 1);
  assert.strictEqual(employerName("Intel Corporation, Inc. - SC-9"), "intel");
});

test("None of these: only layoff notices under exactly the name, and it says they carry no ID", async () => {
  const pick = choiceById("name:Corner Bakery Example");
  const asked = [];
  const fetchImpl = async (url, init) => { asked.push(JSON.parse(init.body).params.name); return toolReply([]); };
  const out = await checkChosen(pick, { fetchImpl });
  assert.deepStrictEqual(asked, ["free_warn_search"]);
  assert.match(out.note, /carry no ID/);
});

test("an id that was not offered is refused", () => {
  assert.strictEqual(choiceById("cik:50863"), null, "a CIK needs the name that came with it");
  assert.strictEqual(choiceById("50863", "INTEL CORP"), null);
});

test("the saved Intel example is kept by its SEC ID and intel.com, and its company list answers the chooser with no search", () => {
  const cases = JSON.parse(fs.readFileSync(new URL("../site/demo/cases.json", import.meta.url), "utf8")).cases;
  const intel = cases.find((c) => c.asked === "Intel");
  assert.strictEqual(intel.cik, 50863);
  assert.strictEqual(intel.domain, "intel.com");
  assert.strictEqual(intel.chosen.id, "cik:50863");
  const list = choicesAnswer("Intel", savedIdentityReply(intel));
  assert.strictEqual(list.status, "needs_disambiguation");
  assert.strictEqual(list.choices[0].id, "cik:50863");
  for (const c of cases) for (const f of c.findings) for (const r of f.records) if (f.source === "raises") assert.match(r.link, new RegExp(`/data/${c.cik}/`));
});

test("nothing holds the words: no company choices, only None of these", () => {
  const out = choicesAnswer("Zzyzx Example", reply([sec(5, "Zzyzxian Holdings", "NV", "2020-01-01")]));
  assert.strictEqual(out.choiceCount, 0);
  assert.strictEqual(out.choices.length, 1);
  assert.ok(out.choices[0].nameOnly);
});
