// The page's operations as tools for the agents. All read: nothing here buys, books, writes or sends anything.
import { App } from "./js/app.js";

const NAME = { type: "string", minLength: 2, maxLength: 120, description: "The business name exactly as the visitor gave it. Do not correct, extend or guess it." };

export function registerActions(actions) {
  actions.register({
    name: "check_company",
    description: "Search the public records under one business name and show them on the page: SEC company ID, private fundraising notices and state layoff notices, plus release dates of a developer tool when includeReleases is true. Each record has its link. Uses 3 of the 10 free searches a day (4 with releases), so call it once per name, only when the visitor asks about a business.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: { name: NAME, includeReleases: { type: "boolean", description: "True only when the business is a developer tool or API." } } },
    execute: (args) => App.page.check(args.name, { includeReleases: args.includeReleases === true }),
  });
  actions.register({
    name: "get_page_state",
    description: "Read what the page shows now: the last result, the names of the saved examples with the day each was captured, the link for the full record, and the search limits. Uses no search. Call it before answering about a result already on the page.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.getState(),
  });
  actions.register({
    name: "open_saved_example",
    description: "Show one saved example by name, with the day it was captured. Uses no search. Use only a name listed by website_get_page_state, and always say it is a saved result.",
    effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: { name: NAME } },
    execute: (args) => App.page.openExample(args.name),
  });
}
