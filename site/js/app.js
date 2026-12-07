// The page. Its form, the saved examples and the agents' tools all go through App.page, so they follow the same rules (records.js).
import { SOURCES, normalName, ENDPOINT, ENDPOINT_FREE, findChoices, choicesAnswer, choiceById, checkChosen, savedIdentityReply } from "./records.js?v=4015";

export const FULL_RECORD = "https://foxapis.com/api/?ref=counterparty-check";

/* ---------- this browser's own memory (T3965): a 24 hour cache of finished checks, and the times of the searches this browser made ---------- */
const DAY = 24 * 3600 * 1000;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or off: the page works without it */ } }, del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } } };
const cacheKey = (name, releases, mode) => `cc-check:${mode}:${releases ? "r" : "-"}:${normalName(name)}`;
/** The free search allowance: the public default, or the larger public free server when the visitor switched it on in this browser (?allowance=free; ?allowance=off clears it). */
export function allowanceMode() {
  if (typeof location !== "undefined") {
    const asked = new URLSearchParams(location.search).get("allowance");
    if (asked === "free") store.set("cc-allowance", "free"); else if (asked === "off") store.del("cc-allowance");
  }
  return store.get("cc-allowance") === "free" ? "free" : "default";
}
function noteSearches(count) { const now = Date.now(); const log = (store.get("cc-searches") || []).filter((t) => now - t < DAY); for (let i = 0; i < count; i++) log.push(now); store.set("cc-searches", log); }
/** About when this browser's own searches start to free up again; null when this browser has not made any in the last 24 hours. */
export function nextFreeUp(now = Date.now()) { const log = (store.get("cc-searches") || []).filter((t) => now - t < DAY).sort((a, b) => a - b); return log.length ? new Date(log[0] + DAY) : null; }

class Page {
  constructor() { this.last = null; this.choices = null; this.pendingReleases = false; this.examples = []; this.listeners = []; }

  /** What the page shows now: the last result or the open choice, the saved examples (each with its SEC ID and the day it was captured). */
  getState() {
    const open = this.last?.status === "needs_disambiguation" ? { question: this.last.question, choices: this.last.choices } : null;
    return { lastCheck: this.last, openChoice: open, savedExamples: this.examples.map((e) => ({ name: e.asked, id: e.cik ? `cik:${e.cik}` : null, capturedOn: e.capturedOn })), fullRecordPage: FULL_RECORD,
      limits: "The free record searches allow 10 searches in 24 hours from one connection. One check uses 3: 1 to list the companies that hold the name, 2 for the records of the one picked (3 with release dates). The same question asked again within 24 hours from this browser is answered from this browser's memory and uses none. A saved example uses none." };
  }

  /** Step 1 (T4015): which companies hold this name. Never the records of any one of them: the visitor picks. */
  async check(name, { includeReleases = false, signal } = {}) {
    const asked = String(name || "").trim();
    if (normalName(asked).length < 2) return { ok: false, reason: "Type the business name, at least two letters." };
    this.pendingReleases = includeReleases === true;
    // T3984: a saved example (Intel, Databricks, Peloton Interactive, any letter case) answers first, here with its recorded company list: no search.
    const saved = this.examples.find((e) => normalName(e.asked) === normalName(asked));
    if (saved) {
      const result = { ...choicesAnswer(asked, savedIdentityReply(saved)), searchesUsed: 0, fromSaved: true, capturedOn: saved.capturedOn,
        label: `company list from the saved example captured ${saved.capturedOn}, used none of your searches` };
      this.show(result);
      return result;
    }
    const mode = allowanceMode(), key = `cc-choices:${mode}:${normalName(asked)}`;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < DAY) { const result = { ...hit.result, searchesUsed: 0, fromMemory: true, memoryAt: hit.at }; this.show(result); return result; }
    const result = await findChoices(asked, { signal, endpoint: mode === "free" ? ENDPOINT_FREE : ENDPOINT });
    if (result.ok) {
      if (result.searchesUsed) noteSearches(result.searchesUsed);
      if (result.status === "needs_disambiguation") store.set(key, { at: Date.now(), result });
      this.show(result);
    }
    return result;
  }

  /** Step 2: the records of the company picked, by its id (cik:<number>, or name:<exact name> for a business with no SEC filing). */
  async choose(id, { name, includeReleases = this.pendingReleases, signal } = {}) {
    const listed = this.last?.status === "needs_disambiguation" ? this.last.choices : this.choices?.choices || [];
    const choice = choiceById(id, name, listed);
    if (!choice) return { ok: false, reason: "That is not one of the companies listed. Use the id of a listed company, such as cik:50863, and its name." };
    if (this.last?.status === "needs_disambiguation") this.choices = this.last;
    if (!includeReleases && choice.cik) {   // a saved example is kept by its SEC ID
      const saved = this.examples.find((e) => String(e.cik) === choice.cik);
      if (saved) { const shown = this.openExample(saved.asked); return { ...shown, label: `saved example, captured ${saved.capturedOn}, used none of your searches` }; }
    }
    const sources = ["raises", "layoffs", ...(includeReleases ? ["releases"] : [])];
    const mode = allowanceMode(), key = `cc-check:${mode}:${includeReleases ? "r" : "-"}:${choice.id}`;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < DAY) { const result = { ...hit.result, saved: false, fromMemory: true, memoryAt: hit.at }; this.show(result); return result; }
    const result = await checkChosen(choice, { sources, signal, endpoint: mode === "free" ? ENDPOINT_FREE : ENDPOINT, otherChoices: listed.filter((c) => !c.nameOnly) });
    if (result.ok) {
      const ran = result.findings.filter((f) => f.status !== "not_checked" && f.source !== "identity").length;   // a search the server answered counts; one that hit the limit or did not run does not
      if (ran) noteSearches(ran);
      if (result.findings.every((f) => f.status !== "not_checked")) store.set(key, { at: Date.now(), result });   // only a check that fully ran is remembered
      this.show({ ...result, saved: false });
    }
    return result;
  }

  /** Shows one saved example, by its name or its id (cik:<number>). Uses no search. */
  openExample(name) {
    const want = String(name || "");
    const found = this.examples.find((e) => normalName(e.asked) === normalName(want) || (e.cik && want === `cik:${e.cik}`));
    if (!found) return { ok: false, reason: "There is no saved example under that name." };
    const result = { ...found, saved: true };
    this.show(result);
    return result;
  }

  show(result) { this.last = result; for (const f of this.listeners) f(result); }
  onShow(f) { this.listeners.push(f); }
}

export const App = { page: new Page() };

/* ---------- drawing (browser only) ---------- */
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v != null) node.setAttribute(k, v); }
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
};
const link = (href, text, title) => el("a", { href, target: "_blank", rel: "noopener nofollow", title }, text);
const WORD = { found: "Records found", none_under_name: "Nothing under this name", not_checked: "Not checked" };

function recordItem(r) {
  const meta = [r.date, r.state, r.cik ? `SEC ID ${r.cik}` : null].filter(Boolean).join(" · ");
  return el("li", {}, link(r.link, r.name, "Open the record this comes from"), meta ? el("span", { class: "meta" }, meta) : null);
}

function whenLine(result) {
  return result.saved ? `Saved example, captured ${result.capturedOn}. It is not refreshed.`
    : result.fromSaved ? `Company list from the saved example captured ${result.capturedOn}. It used none of your searches.`
    : result.fromMemory ? `Checked on ${new Date(result.memoryAt).toLocaleString()}; this browser kept the answer, so this look used no search.` : `Checked just now (${result.checkedAt.slice(0, 10)}).`;
}

function limitNote(box, limited, of) {
  const back = nextFreeUp();
  box.append(el("div", { class: "limit-note", role: "alert" },
    el("p", {}, el("strong", {}, limited === of ? "Nothing was checked." : `${limited} of ${of} searches were not run.`), " The free searches from this connection are used up for now (10 in 24 hours; one check uses 3, or 4 with release dates)."),
    el("p", {}, back ? `They free up one by one, starting about ${back.toLocaleString()} (24 hours after the first search this browser made). That time is an estimate: the server does not send one.` : "They free up one by one over the 24 hours after they were used. The server does not send an exact time."),
    el("p", {}, "Not checked says nothing about the business. The saved examples above use no searches and still work.")));
}

/** T4015: the companies that hold the name, as cards. Picking one reads its own records; nothing is read before. */
export function drawChoices(box, result, pick = (id) => App.page.choose(id)) {
  box.replaceChildren();
  const heading = el("h2", { id: "result-heading", tabindex: "-1" }, result.status === "needs_disambiguation" ? result.question : `Companies under “${result.asked}”`);
  box.append(heading);
  if (result.status === "not_checked") {
    if (result.reason === "limit") limitNote(box, 1, 1); else box.append(el("p", { class: "note" }, result.message));
    box.hidden = false; showHeading(heading); return;
  }
  box.append(el("p", { class: "when" }, whenLine(result)), el("p", { class: "note" }, result.message));
  const list = el("ul", { class: "choices" });
  for (const c of result.choices) {
    const button = el("button", { type: "button", class: "choice-pick", "data-choice": c.id, title: c.nameOnly ? "Look for state layoff notices under exactly this name" : `Show the records tied to SEC ID ${c.cik}` },
      el("strong", {}, c.title || c.name), el("span", { class: "meta" }, c.descriptor));
    button.addEventListener("click", () => pick(c.id));
    list.append(el("li", { class: `choice${c.nameOnly ? " none-of-these" : ""}` }, button, c.link ? link(c.link, "SEC page", "Open this company's page at the SEC") : null));
  }
  box.append(list);
  box.hidden = false;
  showHeading(heading);
}

export function drawResult(box, result) {
  if (result.status === "needs_disambiguation" || (result.choices && !result.findings)) return drawChoices(box, result);
  box.replaceChildren();
  const when = whenLine(result);
  const who = result.chosen ? (result.chosen.cik ? `Public records of ${result.chosen.name} (SEC ID ${result.chosen.cik})` : `State layoff notices under exactly “${result.chosen.name}”`) : `Public records under “${result.asked}”`;
  const heading = el("h2", { id: "result-heading", tabindex: "-1" }, who);
  box.append(heading);
  const limited = result.findings.filter((f) => f.reason === "limit").length;
  if (limited) limitNote(box, limited, result.findings.length);
  box.append(el("p", { class: "when" }, when), el("p", { class: "note" }, result.note));
  for (const f of result.findings) {
    const card = el("article", { class: `card ${f.status}` }, el("h3", { title: SOURCES[f.source]?.what || f.label }, f.label), el("p", { class: "status" }, WORD[f.status] || f.status), el("p", {}, f.summary));
    if (f.records.length) card.append(el("ul", { class: "records" }, ...f.records.map(recordItem)));
    if (f.notThis?.length) card.append(el("details", {}, el("summary", { title: "Other companies with similar names: not counted" }, `Not this company (${f.notThis.length})`), el("ul", { class: "records" }, ...f.notThis.map(recordItem))));
    if (f.similar?.length) card.append(el("details", {}, el("summary", { title: "These are not counted: the name differs" }, `Similar names, not counted (${f.similar.length})`), el("ul", { class: "records" }, ...f.similar.map(recordItem))));
    box.append(card);
  }
  box.append(el("p", { class: "more" }, link(FULL_RECORD, "Full record through FoxAPIs", "The paid API with the complete records")));
  box.hidden = false;
  showHeading(heading);
}

/** Brings the results into view and moves focus to their heading, so the click visibly did something. */
function showHeading(heading) {
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  heading.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  heading.focus({ preventScroll: true });
}

async function start() {
  const form = document.querySelector("#check-form"), input = document.querySelector("#company"), releases = document.querySelector("#releases");
  const out = document.querySelector("#result"), say = document.querySelector("#check-status"), busy = document.querySelector("#check-busy"), button = form.querySelector("button");
  if (allowanceMode() === "free") say.textContent = "This browser uses the larger free allowance of the public free server.";
  /** Runs one step with the button showing it is working, then brings the result heading back to the top. */
  async function working(control, words, step) {
    const idle = control.textContent;
    control.disabled = true; control.setAttribute("aria-busy", "true"); if (control === button) control.textContent = "Checking…";
    say.textContent = words; busy.textContent = "Checking…";
    try {
      const result = await step();
      say.textContent = result.ok ? "" : result.reason;
    } finally {
      control.disabled = false; control.removeAttribute("aria-busy"); if (control === button) control.textContent = idle; busy.textContent = "";
    }
    // Clearing the status lines above moved the page a little: put the heading back at the top of the screen.
    const heading = document.querySelector("#result-heading");
    if (heading && !out.hidden) requestAnimationFrame(() => showHeading(heading));
  }
  const pick = (id) => working(out.querySelector(`[data-choice="${CSS.escape(id)}"]`) || button, "Reading the records of the company you picked. This takes a few seconds.", () => App.page.choose(id, { includeReleases: releases.checked }));
  App.page.onShow((r) => (r.status === "needs_disambiguation" ? drawChoices(out, r, pick) : drawResult(out, r)));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    working(button, "Looking up which companies hold this name. This takes a few seconds.", () => App.page.check(input.value, { includeReleases: releases.checked }));
  });
  const list = document.querySelector("#examples");
  try {
    const response = await fetch(new URL("../demo/cases.json", import.meta.url), { cache: "no-cache" });
    App.page.examples = response.ok ? (await response.json()).cases || [] : [];
  } catch { App.page.examples = []; }
  if (!App.page.examples.length) { list.closest("section").hidden = true; return; }
  for (const example of App.page.examples) {
    const b = el("button", { type: "button", class: "example", title: `Show the result saved on ${example.capturedOn}. Uses no search.` }, example.asked);
    b.addEventListener("click", () => App.page.openExample(example.asked));   // drawResult scrolls the result into view and moves focus to it
    list.append(b);
  }
}

if (typeof document !== "undefined") start();
