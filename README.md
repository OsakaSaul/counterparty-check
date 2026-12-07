# Counterparty Check

An open agentic website for the moment before you buy from, book, pay or partner with a business: type its name and see the public records filed under it, each with its link. People can ask it, and so can other websites' agents. It gives no score and no verdict.

Built for the Open Agentic Web Challenge. It follows the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md), profile 0.3.

## What is in it

| Part | File |
|---|---|
| Public index of the agent network | `site/agent-manifest.json` |
| The agent network (data only) | `site/counterparty_check.network.json`, built from `site/counterparty_check.hocon` |
| Browser runtime (Apache 2.0, unchanged) | `site/runtime/` |
| Page, with a form that works without any AI key | `site/index.html`, `site/js/` |
| The page's tools for the agents (all read-only) | `site/site-actions.js` |
| What other sites may run here (one read) | `site/bridge/bridge-actions.js` |
| A second site that calls this one | `caller/` (Invoice Desk) |

## Agents

- `counterparty_desk`: takes the question (from a person or another site's agent).
- `records_reader`: lists the companies that hold a name (the visitor picks), or reads the records of the company picked by its SEC ID, with links.
- `evidence_checker`: removes anything without a record link, any judgement, and any conclusion drawn from a missing record.

## Rules the code enforces

These are in `site/js/records.js`, so the form and the agents get the same facts.

- A name is not an identifier. Typing a name lists the companies that file with the SEC and hold it as whole words (at most 6, the same name first); a word inside another word (Intel in Intellicheck) is never one of them. Nothing else is read until the visitor picks; agents ask "Which Intel do you mean?" and never pick. For the company picked, a Form D notice counts only under its SEC ID and a layoff notice only under its exact name; every other row is listed as not this company.
- "Nothing under this name" is not a warning sign. A search that did not run is "not checked", never "nothing found".
- No record is shown without its link. There is no verdict field.

## Records and limits

The page and its agents ask `https://foxapis.com/api/page-check`, the page's own free allowance; it reads the same records as four free tools at `https://foxapis.com/mcp/data`, none of which needs a key. **No paid call is made anywhere in this project.**

| Tool | What it returns |
|---|---|
| `free_cik_lookup` | United States SEC company identifiers |
| `free_form_d_search` | Private fundraising notices (Form D) |
| `free_warn_search` | State layoff notices (WARN) |
| `free_still_shipping` | Release dates of developer tools |

The allowance is per browser: at least 4 full checks a day (a random id the browser keeps; the network address is only an abuse guard on the server, 100 searches a day for every browser on it together). Listing the companies that hold a name is free. A check of the company picked runs all of its searches or none: when the allowance cannot cover it, nothing runs and the page says "You have used today's free checks on this page. Get a free key (100 credits, no card) to keep going: https://foxapis.com/trial". No people, sanctions, courts, credit, licences, reviews or bank details.

The searches run in the visitor's browser, also when another site's agent asks, so they count against that visitor's allowance.

Tests never use the public allowance: the unit tests refuse any network call (`tests/no-live-calls.mjs`), the browser tests answer every request themselves, and the live check (`tests/live-page-check.mjs`) runs only with `FOXAPIS_TEST_KEY` set.

## Models and keys

The visitor picks the provider and enters their own key in "AI model settings". The key stays in the browser and goes only to that provider. The site pays for no model calls.

## Run it

Live: https://foxapis.com/agentic/?ref=gh-counterparty and the second site that calls it, https://foxapis.pages.dev/agentic-caller/

On your own computer there is nothing to install or build. From the folder of this repository:

```
python -m http.server 8087 --bind 127.0.0.1 --directory site
```

Then open http://127.0.0.1:8087/ . The form works at once; its searches go to the free tools above and count against your connection's daily allowance. The chat needs your own AI provider key.

This simple server is enough for the one site. To try one site calling another, use the browser test below: it serves both on two origins. The caller as written points at the live site.

## Tests

```
node --test tests/records.test.mjs tests/t4015.test.mjs
PLAYWRIGHT_FROM=<folder with playwright in node_modules> node tests/two-sites.e2e.mjs
PLAYWRIGHT_FROM=<folder with playwright in node_modules> node tests/chooser.e2e.mjs
PLAYWRIGHT_FROM=<folder with playwright in node_modules> node tests/key-flow.e2e.mjs
```

The second runs both sites in a real browser on two origins with a **scripted** model and a stand-in record search: nothing is fetched from this site before the visitor agrees, the three agents run in order, the record search runs through this site's bridge and the answer returns with its record link. It does not show how a real model behaves.

The spec's checks: `build_network.mjs` and `check_partner.mjs` from the agentify-website skill.

## Hosting

Static files. Serve `agent-manifest.json`, `*.network.json`, `links.json`, `bridge/`, `runtime/` and the action modules with `Access-Control-Allow-Origin: *`. The second site must be on another origin and its manifest lists this one in `allowed_peers`.

## Licence

MIT (see `LICENSE`), except `runtime/` folders: Apache 2.0 (see `NOTICE`).

---

Part of the Fox family, made by one developer: [FoxAPIs](https://foxapis.com), [FoxPlug](https://foxplug.com), [GetFoxChat](https://getfoxchat.com) and [MentionFox](https://mentionfox.com). Every product is listed at https://github.com/OsakaSaul/OsakaSaul .
