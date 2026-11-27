// One read: the name typed on this page.
export function registerActions(actions) {
  actions.register({
    name: "get_invoice",
    description: "Read the business name the visitor typed as the payee on this page, and the link to Counterparty Check's page. Call it before asking about the payee.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ payee: (document.querySelector("#payee")?.value || "").trim().slice(0, 120), counterpartyCheckPage: "https://foxapis.com/agentic/" }),
  });
}
