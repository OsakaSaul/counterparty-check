// Counterparty Check: the record reader. Pure functions plus one fetch of the free, no-key record tools.
// Rules it enforces (an agent only sees what these functions return):
//   - a name is not an identifier: a row counts for the company only when its filer or employer name matches the name asked for;
//     other rows are listed as similar names and counted for nothing
//   - "nothing found" is never a finding, and a search that did not run is "not checked", never "nothing found"
//   - every fact carries the link to the record it came from; there is no score and no verdict
export const ENDPOINT = "https://foxapis.com/mcp/data";
// The same four lookups are also served by the public free server, with the tool names below (T3965). checkCompany can ask either; the page and its agents
// use neither since T4015c: they ask PAGE_CHECK (below), the page's own allowance.
export const ENDPOINT_FREE = "https://foxapis.com/mcp/free";
const FREE_TOOL = Object.freeze({ identity: "search_sec_company_ids", raises: "search_form_d_filers", layoffs: "search_layoff_notices", releases: "check_still_shipping" });

const SUFFIX = /\b(?:incorporated|inc|corporation|corp|company|co|llc|l l c|ltd|limited|lp|l p|llp|plc|pbc|holdings?)\b/g;

/** A name reduced for comparison. A trailing site code in brackets, as state notices write it ("Intel Corporation (SC-12)"), is not part of the name. */
export function normalName(value) {
  return String(value || "").toLowerCase().replace(/\([^)]*\)\s*$/, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ")
    .replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
}

export const SOURCES = Object.freeze({
  identity: { tool: "free_cik_lookup", arg: "company", label: "SEC company ID", what: "companies that file with the US securities regulator" },
  raises: { tool: "free_form_d_search", arg: "company", label: "Private fundraising notices (Form D)", what: "notices of a private sale of securities that we hold" },
  layoffs: { tool: "free_warn_search", arg: "company", label: "State layoff notices (WARN)", what: "state layoff notices that we hold" },
  releases: { tool: "free_still_shipping", arg: "product", label: "Latest public releases", what: "release dates of the developer tools and APIs we track" },
});

/** Reads one tool reply. Returns { state: "ok", rows } | { state: "limit" } | { state: "error", message }. */
export function readReply(body) {
  if (!body || body.error) return { state: "error", message: String(body?.error?.message || "No answer.") };
  const result = body.result || {};
  let data = result.structuredContent;
  if (!data) {
    const text = String(result.content?.[0]?.text || "");
    try { data = JSON.parse(text); } catch {
      // A search the server did not run answers in words only ("Too many searches at once...", "The free lookup could not run just now..."): show those words.
      const said = text.split("\n")[0].trim();
      return { state: "error", message: result.isError && said ? said.slice(0, 240) : "The answer could not be read." };
    }
  }
  if (data.limit_reached) return { state: "limit" };
  if (result.isError || data.error) return { state: "error", message: String(data.error || "The search did not run.") };
  // The still-shipping tool answers with the product it tracks and its dated entries, not with "results": read them as rows so a tracked tool is not shown as "nothing".
  const rows = Array.isArray(data.results) ? data.results
    : Array.isArray(data.entries) && data.name ? data.entries.map((e) => ({ name: data.name, date: e.date, link: e.link })) : [];
  return { state: "ok", rows, data };
}

const BUSY = /^Too many searches at once/;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** One source. A "too many at once" answer is not counted by the server, so it is asked once more after a short wait. */
export async function runSource(key, name, options = {}) {
  const first = await askSource(key, name, options);
  if (first.state !== "error" || !BUSY.test(first.message)) return first;
  await pause(options.retryAfterMs ?? 8000);
  return askSource(key, name, options);
}

async function askSource(key, name, { fetchImpl = fetch, signal, endpoint = ENDPOINT } = {}) {
  const source = SOURCES[key];
  const tool = endpoint === ENDPOINT_FREE ? FREE_TOOL[key] : source.tool;
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: { [source.arg]: name } } }),
    });
    if (!response.ok) return { state: "error", message: `The search answered ${response.status}.` };
    const text = await response.text();
    const framed = text.match(/^data: (.*)$/m);
    return readReply(JSON.parse(framed ? framed[1] : text));
  } catch (error) {
    return { state: "error", message: error?.name === "AbortError" ? "The search was stopped." : "The search could not be reached." };
  }
}

const safeLink = (value) => (/^https:\/\/[^\s"'<>]+$/.test(String(value || "")) ? String(value) : null);

/** One source's rows split into the rows under the same name and rows under similar names. */
export function splitRows(name, rows) {
  const want = normalName(name);
  const same = [], similar = [];
  for (const row of rows || []) {
    const item = { name: String(row.name || ""), date: row.date || null, state: row.state || null, link: safeLink(row.link) };
    if (row.cik != null) item.cik = String(row.cik);
    if (!item.name || !item.link) continue; /* a row without its record is not shown */
    (want && normalName(item.name) === want ? same : similar).push(item);
  }
  return { same, similar };
}

/** The finding for one source, in plain words with no judgement. */
export function finding(key, name, reply) {
  const source = SOURCES[key];
  if (reply.state === "limit") return { source: key, label: source.label, status: "not_checked", reason: "limit", summary: "Not checked: the free searches for today are used up on this browser; saved examples still work.", records: [], similar: [] };
  if (reply.state !== "ok") return { source: key, label: source.label, status: "not_checked", summary: `Not checked: ${reply.message}`, records: [], similar: [] };
  const { same, similar } = splitRows(name, reply.rows);
  if (!same.length) {
    return { source: key, label: source.label, status: "none_under_name", records: [], similar: similar.slice(0, 5),
      summary: `Nothing under this exact name in ${source.what}. That is not a warning sign: many sound businesses have no such record.` + (similar.length ? " Records under similar names are listed apart and are not counted." : "") };
  }
  return { source: key, label: source.label, status: "found", records: same.slice(0, 10), similar: similar.slice(0, 5),
    summary: `${same.length === 1 ? "1 record" : `${same.length} records`} under this name in what was returned (at most 10 rows per search). A matching name does not prove it is the same business: open the record to check.` };
}

/** Who might be meant. Never picks one: two filers under one name stay two. */
export function candidates(name, reply) {
  if (reply.state !== "ok") return { status: "not_checked", list: [] };
  const { same, similar } = splitRows(name, reply.rows);
  const status = same.length === 1 ? "one_name_match" : same.length > 1 ? "several_name_matches" : "no_name_match";
  return { status, list: same, similar: similar.slice(0, 8) };
}

/* ---------- T4015 (2026-12-06): a name is never the company. The person picks the company, then its records are read. ----------
   Typing "Intel" in the rehearsal showed records of a company whose name only contains "intel". Now:
   1. findChoices: one search of the SEC company list; the filers holding every word of the name as a whole word, the same name first, at most 6.
      A run of letters inside another word (Intel in Intellicheck) is never a choice. Nothing else is searched.
   2. checkChosen: the records of the one picked, anchored on its SEC ID: a Form D notice counts only when it is filed under that SEC ID;
      a layoff notice (WARN notices carry no ID) only under that company's exact name. Every other row is listed as not this company. */
export const MAX_CHOICES = 6;

/* ---------- T4015c (2026-12-07): the page's own free allowance ----------
   A first visit ran out in the middle of a check ("2 of 4 searches were not run"): the page shared 10 searches a day per network address with every other
   free lookup, and our own rehearsals from the same address had used them. Now the page and its agents ask PAGE_CHECK:
   - the allowance is per browser: a random id this browser keeps (localStorage "cc-browser"), at least 4 full checks a day; the network address is only an
     abuse guard on the server (100 searches a day, every browser on it together);
   - listing the companies that hold a name costs nothing;
   - reading the records of the one picked is ONE request that runs all of its searches or none: when the allowance cannot cover them all, nothing runs and
     the answer is LIMIT_MESSAGE. */
export const PAGE_CHECK = "https://foxapis.com/api/page-check";
export const LIMIT_MESSAGE = "You have used today's free checks on this page. Get a free key (100 credits, no card) to keep going: https://foxapis.com/trial";
// T9808: the address guard refused, not this browser: a first visit on a busy office or mobile network must never read "you have used".
export const BUSY_NETWORK_MESSAGE = "Too many free checks came from your network today: an office or mobile network shares one address. Your own free checks are untouched. Try again later, or get a free key (100 credits, no card) to keep going: https://foxapis.com/trial";
export const SEARCHES_PER_CHECK = 2;   // records of the company picked: private fundraising notices and state layoff notices (one more with release dates)
let tokenInMemory = null;
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
/** This browser's own random id for the page's allowance. Where storage is off, one id for as long as the page is open. */
export function browserToken() {
  try {
    let t = localStorage.getItem("cc-browser");
    if (!/^[0-9a-f]{32}$/.test(t || "")) { t = randomHex(); localStorage.setItem("cc-browser", t); }
    return t;
  } catch { return (tokenInMemory ||= randomHex()); }
}

async function askPageOnce(body, { fetchImpl = fetch, signal, pageCheck = PAGE_CHECK, headers = {} } = {}) {
  try {
    const response = await fetchImpl(pageCheck, { method: "POST", signal, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ ...body, token: browserToken() }) });
    let data = null;
    try { data = JSON.parse(await response.text()); } catch { data = null; }
    if (response.status === 429 && data?.detail === "limit_reached") return { state: "limit", searchesLeft: Number(data.searches_left) || 0, needed: Number(data.needed) || 0, addressGuard: data.address_guard === true };
    if (response.status === 429) return { state: "error", message: String(data?.message || "Too many searches at once. Wait a few seconds and try again. Nothing was counted.") };
    if (!response.ok || !data || typeof data !== "object") return { state: "error", message: String(data?.detail || data?.error || `The search answered ${response.status}. Nothing was counted.`) };
    return { state: "ok", data };
  } catch (error) {
    return { state: "error", message: error?.name === "AbortError" ? "The search was stopped." : "The search could not be reached." };
  }
}
/** One request to the page's allowance. A "too many at once" answer is not counted by the server, so it is asked once more after a short wait. */
export async function askPage(body, options = {}) {
  const first = await askPageOnce(body, options);
  if (first.state !== "error" || !BUSY.test(first.message)) return first;
  await pause(options.retryAfterMs ?? 8000);
  return askPageOnce(body, options);
}
/** How many free searches this browser has left today; counts nothing. null when the server could not say. */
export async function pageAllowance(options = {}) {
  const r = await askPage({ op: "state" }, options);
  return r.state === "ok" ? { searchesLeft: Number(r.data.searches_left) || 0, limit: Number(r.data.limit) || 0 } : null;
}
const cikOf = (row) => { const m = String(row?.link || "").match(/\/(?:edgar\/data\/|CIK=)0*(\d+)/i); return row?.cik != null ? String(row.cik).replace(/^0+/, "") : m ? m[1] : null; };
/** A state layoff notice names the employer, often with its site after a dash or in brackets ("Intel Corporation - SC-12"): the site is not part of the name. */
export function employerName(value) { return normalName(String(value || "").replace(/\s+[-–]\s+.*$/, "")); }
/** Every word of the name asked for is a whole word of the other name. */
export function holdsWords(asked, name) { const want = normalName(asked).split(" ").filter(Boolean), have = new Set(normalName(name).split(" ")); return want.length > 0 && want.every((w) => have.has(w)); }

function choiceFrom(row) {
  const cik = cikOf(row), link = safeLink(row.link);
  if (!cik || !/^\d+$/.test(cik) || !row.name || !link) return null;
  const where = [row.state, row.date ? `latest filing ${row.date}` : null].filter(Boolean).join(", ");
  return { id: `cik:${cik}`, cik, name: String(row.name), state: row.state || null, date: row.date || null, link,
    descriptor: "Company that files with the SEC" + (where ? `, ${where}` : "") + `, SEC ID ${cik}` };
}

/** The companies a typed name may mean: same name first, then names holding every word as a whole word; never a word inside another word. */
export function choicesFrom(asked, rows) {
  const want = normalName(asked), same = [], near = [], seen = new Set();
  for (const row of rows || []) {
    const c = choiceFrom(row);
    if (!c || seen.has(c.cik)) continue;
    if (normalName(c.name) === want) same.push(c); else if (holdsWords(asked, c.name)) near.push(c); else continue;
    seen.add(c.cik);
  }
  return [...same, ...near];
}

const NONE_OF_THESE = (asked) => ({ id: `name:${asked}`, name: asked, title: "None of these: a business with no SEC filing", descriptor: `Looks only for state layoff notices filed under exactly the name “${asked}”. Those notices carry no ID, so a different business with the same name would show too.`, nameOnly: true });

/** Step 1: one look at the SEC company list, free (T4015c). Returns the choices and the question; never the records of any one company. */
export async function findChoices(name, { fetchImpl, signal, retryAfterMs, pageCheck, headers } = {}) {
  const asked = String(name || "").trim();
  if (normalName(asked).length < 2) return { ok: false, reason: "Type the business name, at least two letters." };
  const r = await askPage({ op: "choices", q: asked }, { fetchImpl, signal, retryAfterMs, pageCheck, headers });
  const out = choicesAnswer(asked, r.state === "ok" ? { state: "ok", rows: Array.isArray(r.data.rows) ? r.data.rows : [] } : r);
  return r.state === "ok" && typeof r.data.searches_left === "number" ? { ...out, searchesLeft: r.data.searches_left } : out;
}

/** The step 1 answer from one identity reply (also used for a saved example's recorded reply, with no search). Listing the companies costs no search. */
export function choicesAnswer(asked, reply) {
  const base = { ok: true, asked, checkedAt: new Date().toISOString(), verdict: null, searchesUsed: 0 };
  if (reply.state !== "ok") return { ...base, status: "not_checked", reason: reply.state === "limit" ? "limit" : undefined, choices: [],
    addressGuard: reply.addressGuard === true || undefined,
    message: reply.state === "limit" ? `${reply.addressGuard ? BUSY_NETWORK_MESSAGE : LIMIT_MESSAGE} The saved examples still work.` : `Not checked: ${reply.message}` };
  const all = choicesFrom(asked, reply.rows);
  const choices = all.slice(0, MAX_CHOICES);
  return { ...base, status: "needs_disambiguation", needs_disambiguation: true, question: `Which ${asked} do you mean?`, choices: [...choices, NONE_OF_THESE(asked)], choiceCount: all.length,
    message: (all.length ? `${all.length === 1 ? "One company that files with the SEC holds" : `${all.length} companies that file with the SEC hold`} the name “${asked}”${all.length > MAX_CHOICES ? ` (the first ${MAX_CHOICES} are shown)` : ""}. `
      : `No company that files with the SEC holds the name “${asked}” as whole words. `)
      + "A name alone does not say which company is meant, so nothing else was searched. Pick the one you mean; only its own records are then shown." };
}

/** A choice from its id: "cik:<number>" with the company's name, or "name:<exact name>" for a business with no SEC filing. */
export function choiceById(id, name, known = []) {
  const s = String(id || "").trim();
  const hit = known.find((c) => c.id === s);
  if (hit) return hit;
  const cik = s.match(/^cik:0*(\d{1,10})$/i);
  if (cik && normalName(name).length >= 2) return { id: `cik:${cik[1]}`, cik: cik[1], name: String(name).trim(), link: `https://www.sec.gov/edgar/browse/?CIK=${cik[1]}`, descriptor: `SEC ID ${cik[1]}` };
  const byName = s.match(/^name:(.+)$/i);
  if (byName && normalName(byName[1]).length >= 2) return NONE_OF_THESE(byName[1].trim());
  return null;
}

/** One source's rows for the chosen company: its own, and every other row as not this company. */
export function anchorRows(key, choice, rows) {
  const mine = [], others = [];
  for (const row of rows || []) {
    const item = { name: String(row.name || ""), date: row.date || null, state: row.state || null, link: safeLink(row.link) };
    if (!item.name || !item.link) continue;
    const cik = cikOf(row);
    if (cik) item.cik = cik;
    // release dates are looked up only for the one tracked product with exactly the picked name (the server matches it), so every row returned is its own
    const isMine = key === "raises" ? Boolean(choice.cik) && cik === choice.cik : key === "releases" ? true : employerName(item.name) === normalName(choice.name);
    (isMine ? mine : others).push(item);
  }
  return { mine, others };
}

const HOW = { raises: "filed under its SEC ID", layoffs: "filed under its exact name (state layoff notices carry no SEC ID)", releases: "under its exact product name" };

/** The finding for one source, for the chosen company. */
export function chosenFinding(key, choice, reply) {
  const source = SOURCES[key];
  if (reply.state !== "ok") return finding(key, choice.name, reply);
  const { mine, others } = anchorRows(key, choice, reply.rows);
  const notThis = others.slice(0, 5);
  if (!mine.length) return { source: key, label: source.label, status: "none_under_name", records: [], similar: [], notThis,
    summary: `Nothing ${HOW[key] || "under it"} in ${source.what}. That is not a warning sign: many sound businesses have no such record.` + (others.length ? " Records of other companies with similar names are listed apart as not this company." : "") };
  return { source: key, label: source.label, status: "found", records: mine.slice(0, 10), similar: [], notThis,
    summary: `${mine.length === 1 ? "1 record" : `${mine.length} records`} ${HOW[key] || ""} in what was returned (at most 10 rows per search).` };
}

/** Step 2: the records of the company picked, in ONE request that runs every search it needs or none (T4015c). One search per source; the company list was step 1.
    At the limit nothing runs: { ok: false, limit: true, reason: LIMIT_MESSAGE }. */
export async function checkChosen(choice, { sources = ["raises", "layoffs"], fetchImpl, signal, retryAfterMs, pageCheck, headers, otherChoices = [] } = {}) {
  if (!choice) return { ok: false, reason: "Pick one of the companies listed first." };
  const keys = sources.filter((key) => SOURCES[key] && key !== "identity" && !(choice.nameOnly && key === "raises"));   // a Form D notice always has an SEC ID: none for a business with no SEC filing
  const r = keys.length ? await askPage({ op: "check", name: choice.name, sources: keys }, { fetchImpl, signal, retryAfterMs, pageCheck, headers }) : { state: "ok", data: { sources: {} } };
  if (r.state === "limit") return { ok: false, limit: true, addressGuard: r.addressGuard === true, reason: r.addressGuard ? BUSY_NETWORK_MESSAGE : LIMIT_MESSAGE, searchesLeft: r.searchesLeft, searchesUsed: 0 };
  const answered = r.state === "ok" ? r.data.sources || {} : {};
  const findings = [];
  if (!choice.nameOnly) {
    const others = otherChoices.filter((c) => c.cik && c.cik !== choice.cik).slice(0, 5).map((c) => ({ name: c.name, date: c.date || null, state: c.state || null, link: c.link, cik: c.cik }));
    findings.push({ source: "identity", label: SOURCES.identity.label, status: "found", records: [{ name: choice.name, date: choice.date || null, state: choice.state || null, link: choice.link, cik: choice.cik }],
      similar: [], notThis: others, summary: `The company picked: SEC ID ${choice.cik}. Only records tied to it are counted below.` });
  }
  for (const key of keys) {
    const got = answered[key];
    if (key === "releases" && !got && r.state === "ok" && r.data.releases_untracked) {
      findings.push({ source: key, label: SOURCES[key].label, status: "none_under_name", records: [], similar: [], notThis: [],
        summary: "No developer tool or API we track has exactly this name, so release dates were not looked up. No search was used." });
      continue;
    }
    const reply = r.state !== "ok" ? r : got && Array.isArray(got.rows) ? { state: "ok", rows: got.rows } : { state: "error", message: String(got?.error || "The search could not run just now. It was not counted.") };
    findings.push(chosenFinding(key, choice, reply));
  }
  const searchesUsed = r.state === "ok" ? Number(r.data.searches_used) || 0 : 0;
  return { ok: true, asked: choice.name, chosen: { id: choice.id, cik: choice.cik || null, name: choice.name, nameOnly: !!choice.nameOnly }, checkedAt: new Date().toISOString(), findings, verdict: null,
    searchesUsed, ...(r.state === "ok" && typeof r.data.searches_left === "number" ? { searchesLeft: r.data.searches_left } : {}),
    note: choice.nameOnly ? "These are state layoff notices under exactly the name you typed. They carry no ID, so a different business with the same name would show too. This does not say whether to deal with the business."
      : `These are the public records tied to SEC ID ${choice.cik}, each with its link. Records of other companies with similar names are listed as not this company. This does not say whether to deal with the business.` };
}

/** The whole check by name, as before T4015. Kept for the tests of the reading rules; the page and the agents use findChoices and checkChosen. sources: which record searches to run (each uses one free search). */
export async function checkCompany(name, { sources = ["identity", "raises", "layoffs"], fetchImpl, signal, retryAfterMs, endpoint } = {}) {
  const asked = String(name || "").trim();
  if (normalName(asked).length < 2) return { ok: false, reason: "Type the business name, at least two letters." };
  const findings = [];
  for (const key of sources) {
    if (!SOURCES[key]) continue;
    findings.push(finding(key, asked, await runSource(key, asked, { fetchImpl, signal, retryAfterMs, endpoint })));
  }
  return { ok: true, asked, checkedAt: new Date().toISOString(), findings, verdict: null,
    note: "This lists public records under the name you typed, each with its link. It does not say whether to deal with the business." };
}

/** A saved example's recorded company list, read as the step 1 reply: no search. */
export function savedIdentityReply(example) {
  const f = (example?.findings || []).find((x) => x.source === "identity");
  return { state: "ok", rows: f ? [...(f.records || []), ...(f.notThis || []), ...(f.similar || [])] : [] };
}
