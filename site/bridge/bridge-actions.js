// What other sites' assistants may run here, in a hidden frame on this site: two reads. It has no page and keeps nothing.
// The record searches count against the asking visitor's own daily allowance, because they run in that visitor's browser.
// T3983: a saved example (Intel, Databricks, Peloton) is answered with no search at all, labelled with the day it was captured.
// T4015c (2026-12-07): every caller uses the page's own allowance (records.js PAGE_CHECK): per browser, the company list free, a check all or nothing.
// The larger allowance of the public free server for our own callers (T3983 b) is gone: the page's allowance already gives every visitor at least 4 full checks a day.
// T4015 (2026-12-06): a name never picks the company. check_company answers with the companies that hold the name and a question; the caller asks its visitor;
// check_chosen_company reads the records of the one picked, by its SEC ID.
import { normalName, findChoices, choicesAnswer, choiceById, checkChosen, savedIdentityReply } from "../js/records.js?v=4015c";

let examples = null;
async function savedExamples() {
  if (!examples) {
    try { const response = await fetch(new URL("../demo/cases.json", import.meta.url), { cache: "no-cache" }); examples = response.ok ? (await response.json()).cases || [] : []; } catch { examples = []; }
  }
  return examples;
}
const dayOf = (e) => String(e.checkedAt || e.capturedOn || "").slice(0, 10) || e.capturedOn;

export function registerActions(actions) {
  actions.register({
    name: "check_company",
    description: "Look up which companies that file with the SEC hold one business name. It never reads the records of any one of them: the answer has status needs_disambiguation, a question such as \"Which Intel do you mean?\" and up to 6 choices (id, name, state, SEC ID, a one-line descriptor, link) plus a \"None of these\" choice for a business with no SEC filing. Show the choices to your visitor and ask that question; never pick one yourself, even when only one is listed. Then call check_chosen_company with the id and name picked. Free: it uses none of the visitor's free checks. If it says the free checks are used up, say so plainly; that is not about the name.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"], // returns only what this public page shows, from public records
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: {
      name: { type: "string", minLength: 2, maxLength: 120, description: "The business name exactly as given. Do not correct, extend or guess it." } } },
    execute: async (args, context) => {
      const saved = (await savedExamples()).find((e) => normalName(e.asked) === normalName(args.name));
      if (saved) return { ...choicesAnswer(String(args.name).trim(), savedIdentityReply(saved)), searchesUsed: 0, fromSaved: true, label: `company list from the saved example captured ${dayOf(saved)}, used none of your searches` };
      return findChoices(args.name);
    },
  });
  actions.register({
    name: "check_chosen_company",
    description: "Read the public records of the one company the visitor picked from check_company's choices: private fundraising notices filed under its SEC ID and state layoff notices under its exact name, each with its link; records of other companies with similar names are listed as not this company. No score and no verdict. Call it only after the visitor picked. Uses one of the visitor's free checks (at least 4 a day in their browser); the saved example Intel (cik:50863) uses none. It runs all of its searches or none: when the free checks are used up nothing runs and the answer is ok false with limit true and the message to give the visitor word for word.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: { type: "object", additionalProperties: false, required: ["id", "name"], properties: {
      id: { type: "string", minLength: 5, maxLength: 130, description: "The id of the choice picked, exactly as check_company gave it, such as cik:50863." },
      name: { type: "string", minLength: 2, maxLength: 160, description: "The name of the choice picked, exactly as check_company gave it." },
      includeReleases: { type: "boolean", description: "True only when the business is a developer tool or API." } } },
    execute: async (args, context) => {
      const choice = choiceById(args.id, args.name);
      if (!choice) return { ok: false, reason: "That id is not a choice. Use an id from check_company, such as cik:50863, with its name." };
      if (args.includeReleases !== true && choice.cik) {
        const saved = (await savedExamples()).find((e) => String(e.cik) === choice.cik);
        if (saved) return { ...saved, saved: true, capturedOn: dayOf(saved), label: "saved example, captured " + dayOf(saved) + ", used none of your searches" };
      }
      return checkChosen(choice, { sources: ["raises", "layoffs", ...(args.includeReleases === true ? ["releases"] : [])] });
    },
  });
}
