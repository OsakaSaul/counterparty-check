// The page. Its form, the saved examples and the agents' tools all go through App.page, so they follow the same rules (records.js).
import { checkCompany, SOURCES, normalName, ENDPOINT, ENDPOINT_FREE } from "./records.js";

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
  constructor() { this.last = null; this.examples = []; this.listeners = []; }

  /** What the page shows now: the last result and the saved examples (each with the day it was captured). */
  getState() {
    return { lastCheck: this.last, savedExamples: this.examples.map((e) => ({ name: e.asked, capturedOn: e.capturedOn })), fullRecordPage: FULL_RECORD,
      limits: "The free record searches allow 10 searches in 24 hours from one connection. One check uses 3, or 4 with release dates. The same check asked again within 24 hours from this browser is answered from this browser's memory and uses none." };
  }

  /** Runs a live check and shows it. Returns {ok:false, reason} without searching when the name is too short. */
  async check(name, { includeReleases = false, signal } = {}) {
    const sources = ["identity", "raises", "layoffs", ...(includeReleases ? ["releases"] : [])];
    const mode = allowanceMode(), key = cacheKey(name, includeReleases, mode);
    const hit = normalName(name).length >= 2 ? store.get(key) : null;
    if (hit && Date.now() - hit.at < DAY) { const result = { ...hit.result, saved: false, fromMemory: true, memoryAt: hit.at }; this.show(result); return result; }
    const result = await checkCompany(name, { sources, signal, endpoint: mode === "free" ? ENDPOINT_FREE : ENDPOINT });
    if (result.ok) {
      const ran = result.findings.filter((f) => f.status !== "not_checked").length;   // a search the server answered counts; one that hit the limit or did not run does not
      if (ran) noteSearches(ran);
      if (result.findings.every((f) => f.status !== "not_checked")) store.set(key, { at: Date.now(), result });   // only a check that fully ran is remembered
      this.show({ ...result, saved: false });
    }
    return result;
  }

  /** Shows one saved example. Uses no search. */
  openExample(name) {
    const found = this.examples.find((e) => normalName(e.asked) === normalName(name));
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

export function drawResult(box, result) {
  box.replaceChildren();
  const when = result.saved ? `Saved example, captured ${result.capturedOn}. It is not refreshed.`
    : result.fromMemory ? `Checked on ${new Date(result.memoryAt).toLocaleString()}; this browser kept the answer, so this look used no search.` : `Checked just now (${result.checkedAt.slice(0, 10)}).`;
  const heading = el("h2", { id: "result-heading", tabindex: "-1" }, `Public records under “${result.asked}”`);
  box.append(heading);
  const limited = result.findings.filter((f) => f.reason === "limit").length;
  if (limited) {
    const back = nextFreeUp();
    box.append(el("div", { class: "limit-note", role: "alert" },
      el("p", {}, el("strong", {}, limited === result.findings.length ? "Nothing was checked." : `${limited} of ${result.findings.length} searches were not run.`), " The free searches from this connection are used up for now (10 in 24 hours; one check uses 3, or 4 with release dates)."),
      el("p", {}, back ? `They free up one by one, starting about ${back.toLocaleString()} (24 hours after the first search this browser made). That time is an estimate: the server does not send one.` : "They free up one by one over the 24 hours after they were used. The server does not send an exact time."),
      el("p", {}, "Not checked says nothing about the business. The saved examples above use no searches and still work.")));
  }
  box.append(el("p", { class: "when" }, when), el("p", { class: "note" }, result.note));
  for (const f of result.findings) {
    const card = el("article", { class: `card ${f.status}` }, el("h3", { title: SOURCES[f.source]?.what || f.label }, f.label), el("p", { class: "status" }, WORD[f.status] || f.status), el("p", {}, f.summary));
    if (f.records.length) card.append(el("ul", { class: "records" }, ...f.records.map(recordItem)));
    if (f.similar.length) card.append(el("details", {}, el("summary", { title: "These are not counted: the name differs" }, `Similar names, not counted (${f.similar.length})`), el("ul", { class: "records" }, ...f.similar.map(recordItem))));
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
  App.page.onShow((r) => drawResult(out, r));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const idle = button.textContent;
    button.disabled = true; button.textContent = "Checking…"; button.setAttribute("aria-busy", "true");
    say.textContent = "Checking the records. This takes a few seconds."; busy.textContent = "Checking…";
    try {
      const result = await App.page.check(input.value, { includeReleases: releases.checked });
      say.textContent = result.ok ? "" : result.reason;
    } finally {
      button.disabled = false; button.textContent = idle; button.removeAttribute("aria-busy"); busy.textContent = "";
    }
    // Clearing the status lines above moved the page a little: put the heading back at the top of the screen.
    const heading = document.querySelector("#result-heading");
    if (heading && !out.hidden) requestAnimationFrame(() => showHeading(heading));
  });
  const list = document.querySelector("#examples");
  try {
    const response = await fetch(new URL("../demo/cases.json", import.meta.url));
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
