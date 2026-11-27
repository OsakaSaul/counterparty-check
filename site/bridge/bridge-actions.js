// What other sites' assistants may run here, in a hidden frame on this site: one read. It has no page and keeps nothing.
// The record searches count against the asking visitor's own daily allowance, because they run in that visitor's browser.
import { checkCompany } from "../js/records.js";

export function registerActions(actions) {
  actions.register({
    name: "check_company",
    description: "Search the public records under one business name: SEC company ID, private fundraising notices and state layoff notices, plus release dates of a developer tool when includeReleases is true. Each record has its link. No score and no verdict. Uses 3 of the visitor's 10 free searches a day (4 with releases), so call it once.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"], // returns only what this public page shows, from public records
    inputSchema: { type: "object", additionalProperties: false, required: ["name"], properties: {
      name: { type: "string", minLength: 2, maxLength: 120, description: "The business name exactly as given. Do not correct, extend or guess it." },
      includeReleases: { type: "boolean", description: "True only when the business is a developer tool or API." } } },
    execute: (args) => checkCompany(args.name, { sources: ["identity", "raises", "layoffs", ...(args.includeReleases === true ? ["releases"] : [])] }),
  });
}
