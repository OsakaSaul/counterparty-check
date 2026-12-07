// The page's operations as tools for the agents. All read: nothing here buys, books, writes or sends anything.
// T4015 (2026-12-06): a name never picks the company. check_company lists the companies that hold the name; the visitor picks; check_chosen_company reads the records of that one.
import { App } from "./js/app.js?v=4015c";

const NAME = { type: "string", minLength: 2, maxLength: 120, description: "The business name exactly as the visitor gave it. Do not correct, extend or guess it." };

export function registerActions(actions) {
  actions.register({
    name: "check_company",
    description: "Look up which companies that file with the SEC hold one business name, and show them on the page as choices. It never reads the records of any one of them: the answer has status needs_disambiguation, a question such as \"Which Intel do you mean?\" and up to 6 choices (id, name, state, SEC ID, a one-line descriptor, link) plus a \"None of these\" choice. Show the choices and ask that question; never pick one yourself, even when only one is listed. Free: listing the companies uses none of the visitor's free checks.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: { name: NAME, includeReleases: { type: "boolean", description: "True only when the business is a developer tool or API." } } },
    execute: (args) => App.page.check(args.name, { includeReleases: args.includeReleases === true }),
  });
  actions.register({
    name: "check_chosen_company",
    description: "Read and show the public records of the one company the visitor picked from check_company's choices: private fundraising notices filed under its SEC ID and state layoff notices under its exact name, each with its link; records of other companies with similar names are listed as not this company. Call it only after the visitor picked. Uses one of the visitor's free checks (at least 4 a day in this browser), none for a saved example (Intel is cik:50863). It runs all of its searches or none: when the free checks are used up nothing runs and the answer is ok false with limit true and the message to show the visitor word for word.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: {
      id: { type: "string", minLength: 5, maxLength: 130, description: "The id of the choice the visitor picked, exactly as check_company gave it, such as cik:50863." },
      name: { type: "string", minLength: 2, maxLength: 160, description: "The name of the choice picked, exactly as check_company gave it." },
      includeReleases: { type: "boolean", description: "True only when the business is a developer tool or API." } } },
    execute: (args) => App.page.choose(args.id, { name: args.name, includeReleases: args.includeReleases === true }),
  });
  actions.register({
    name: "get_page_state",
    description: "Read what the page shows now: the last result or the open choice between companies, the saved examples with their ids and the day each was captured, the link for the full record, and the search limits. Uses no search. Call it before answering about a result already on the page.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.getState(),
  });
  actions.register({
    name: "open_saved_example",
    description: "Show one saved example by name or id, with the day it was captured. Uses no search. Use only a name or id listed by website_get_page_state, and always say it is a saved result.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 2, maxLength: 120, description: "A saved example's name or id as website_get_page_state lists it." } } },
    execute: (args) => App.page.openExample(args.name),
  });
}
