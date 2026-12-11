// The page. Its form, the saved examples and the agents' tools all go through App.page, so they follow the same rules (records.js).
import { SOURCES, normalName, findChoices, choicesAnswer, choiceById, checkChosen, savedIdentityReply, pageAllowance, LIMIT_MESSAGE, BUSY_NETWORK_MESSAGE, SEARCHES_PER_CHECK } from "./records.js?v=9808";

export const FULL_RECORD = "https://foxapis.com/api/?ref=counterparty-check";
export const TRIAL = "https://foxapis.com/trial";

/* ---------- this browser's own memory (T3965): a 24 hour cache of finished checks, and the times of the searches this browser made ---------- */
const DAY = 24 * 3600 * 1000;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or off: the page works without it */ } } };
// T4015c: the allowance is now this browser's own, so the times of its searches tell when they come back (a new key: searches under the old shared meter do not count).
function noteSearches(count) { const now = Date.now(); const log = (store.get("cc-page-searches") || []).filter((t) => now - t < DAY); for (let i = 0; i < count; i++) log.push(now); store.set("cc-page-searches", log); }
/** About when this browser's searches start to come back; null when this browser made none in the last 24 hours. */
export function nextFreeUp(now = Date.now()) { const log = (store.get("cc-page-searches") || []).filter((t) => now - t < DAY).sort((a, b) => a - b); return log.length ? new Date(log[0] + DAY) : null; }

class Page {
  constructor() { this.last = null; this.choices = null; this.pendingReleases = false; this.examples = []; this.listeners = []; this.allowance = null; this.allowanceListeners = []; }

  /** What the page shows now: the last result or the open choice, the saved examples (each with its SEC ID and the day it was captured), and this browser's free allowance. */
  getState() {
    const open = this.last?.status === "needs_disambiguation" ? { question: this.last.question, choices: this.last.choices } : null;
    return { lastCheck: this.last, openChoice: open, savedExamples: this.examples.map((e) => ({ name: e.asked, id: e.cik ? `cik:${e.cik}` : null, capturedOn: e.capturedOn })), fullRecordPage: FULL_RECORD,
      limits: "Free, no account: at least 4 full checks a day in this browser. Listing the companies that hold a name is free, and so are the saved examples. The same question asked again within 24 hours is answered from this browser's memory. When the free checks are used up, nothing is run and the page says so.",
      atLimit: this.atLimit(), ...(this.atLimit() ? { limitMessage: this.allowance?.addressGuard ? BUSY_NETWORK_MESSAGE : LIMIT_MESSAGE } : {}) };
  }

  /** True when this browser's free allowance cannot cover a check. */
  atLimit() { return Boolean(this.allowance && (this.allowance.refused || this.allowance.searchesLeft < SEARCHES_PER_CHECK)); }
  setAllowance(next) { this.allowance = next; for (const f of this.allowanceListeners) f(this); }
  onAllowance(f) { this.allowanceListeners.push(f); }
  /** Asks the server how many free searches this browser has left; counts nothing. */
  async readAllowance(options) { const a = await pageAllowance(options); if (a) this.setAllowance({ ...a, refused: false }); return a; }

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
    const key = `cc-choices:${normalName(asked)}`;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < DAY) { const result = { ...hit.result, searchesUsed: 0, fromMemory: true, memoryAt: hit.at }; this.show(result); return result; }
    const result = await findChoices(asked, { signal });   // T4015c: free, whatever this browser has left
    if (result.ok) {
      if (typeof result.searchesLeft === "number") this.setAllowance({ ...(this.allowance || {}), searchesLeft: result.searchesLeft, refused: false });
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
    const key = `cc-check:${includeReleases ? "r" : "-"}:${choice.id}`;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < DAY) { const result = { ...hit.result, saved: false, fromMemory: true, memoryAt: hit.at }; this.show(result); return result; }
    const result = await checkChosen(choice, { sources, signal, otherChoices: listed.filter((c) => !c.nameOnly) });
    if (result.limit) {   // T4015c: refused before any search ran; the choices stay on screen
      this.setAllowance({ ...(this.allowance || {}), searchesLeft: result.searchesLeft ?? 0, refused: true, addressGuard: result.addressGuard === true });
      return result;
    }
    if (result.ok) {
      if (result.searchesUsed) noteSearches(result.searchesUsed);   // the server counts only the searches that ran; one that failed on its side is given back
      if (typeof result.searchesLeft === "number") this.setAllowance({ ...(this.allowance || {}), searchesLeft: result.searchesLeft, refused: false });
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

/** T4015c: when this browser's free checks are used up, say so before anything runs, under the form. */
export function drawAllowance(box, page = App.page) {
  if (!page.atLimit()) { box.hidden = true; box.replaceChildren(); return; }
  if (page.allowance?.addressGuard) {   // T9808: the network's guard, not this browser: never "you have used"
    box.replaceChildren(el("p", {}, "Too many free checks came from your network today: an office or mobile network shares one address. Your own free checks are untouched. Try again later, or get a free key (100 credits, no card) to keep going: ", link(TRIAL, "foxapis.com/trial", "Get a free FoxAPIs key: 100 credits, no card. Opens in a new tab"), "."),
      el("p", {}, "Listing the companies that hold a name and the saved examples still work."));
    box.hidden = false; return;
  }
  const back = nextFreeUp();
  box.replaceChildren(
    el("p", {}, "You have used today's free checks on this page. Get a free key (100 credits, no card) to keep going: ", link(TRIAL, "foxapis.com/trial", "Get a free FoxAPIs key: 100 credits, no card. Opens in a new tab"), "."),
    el("p", {}, (back ? `Your free checks come back from about ${back.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}. ` : "") + "Listing the companies that hold a name and the saved examples still work."));
  box.hidden = false;
}

/** T4015: the companies that hold the name, as cards. Picking one reads its own records; nothing is read before. */
export function drawChoices(box, result, pick = (id) => App.page.choose(id)) {
  box.replaceChildren();
  const heading = el("h2", { id: "result-heading", tabindex: "-1" }, result.status === "needs_disambiguation" ? result.question : `Companies under “${result.asked}”`);
  box.append(heading);
  if (result.status === "not_checked") {
    box.append(el("p", { class: result.reason === "limit" ? "limit-note" : "note" }, result.message));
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
  const allowance = document.querySelector("#allowance"), examplesBox = document.querySelector("#examples-box");
  App.page.onAllowance(() => drawAllowance(allowance));
  App.page.readAllowance();   // T4015c: at the limit the page says so before anything runs
  /** Runs one step with the button showing it is working, then brings the result heading back to the top. */
  async function working(control, words, step) {
    const idle = control.textContent;
    control.disabled = true; control.setAttribute("aria-busy", "true"); if (control === button) control.textContent = "Checking…";
    say.textContent = words; busy.textContent = "Checking…";
    try {
      const result = await step();
      say.textContent = result.ok || result.limit ? "" : result.reason;   // the limit is said in the note under the form, with its link
      if (result.limit) { allowance.scrollIntoView({ block: "center" }); return; }
    } finally {
      control.disabled = false; control.removeAttribute("aria-busy"); if (control === button) control.textContent = idle; busy.textContent = "";
    }
    // Clearing the status lines above moved the page a little: put the heading back at the top of the screen.
    const heading = document.querySelector("#result-heading");
    if (heading && !out.hidden) requestAnimationFrame(() => showHeading(heading));
  }
  const pick = (id) => working(out.querySelector(`[data-choice="${CSS.escape(id)}"]`) || button, "Reading the records of the company you picked. This takes a few seconds.", () => App.page.choose(id, { includeReleases: releases.checked }));
  App.page.onShow((r) => {
    const choosing = r.status === "needs_disambiguation";
    if (examplesBox) examplesBox.open = !choosing;   // T4015c: the saved examples fold away while a choice is open, so the choices sit right under the form
    return choosing ? drawChoices(out, r, pick) : drawResult(out, r);
  });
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
