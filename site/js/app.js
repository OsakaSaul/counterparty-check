// The page. Its form, the saved examples and the agents' tools all go through App.page, so they follow the same rules (records.js).
import { checkCompany, SOURCES, normalName } from "./records.js";

export const FULL_RECORD = "https://foxapis.com/api/?ref=counterparty-check";

class Page {
  constructor() { this.last = null; this.examples = []; this.listeners = []; }

  /** What the page shows now: the last result and the saved examples (each with the day it was captured). */
  getState() {
    return { lastCheck: this.last, savedExamples: this.examples.map((e) => ({ name: e.asked, capturedOn: e.capturedOn })), fullRecordPage: FULL_RECORD,
      limits: "The free record searches allow 10 searches in 24 hours from one connection. One check uses 3, or 4 with release dates." };
  }

  /** Runs a live check and shows it. Returns {ok:false, reason} without searching when the name is too short. */
  async check(name, { includeReleases = false, signal } = {}) {
    const sources = ["identity", "raises", "layoffs", ...(includeReleases ? ["releases"] : [])];
    const result = await checkCompany(name, { sources, signal });
    if (result.ok) this.show({ ...result, saved: false });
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
  const when = result.saved ? `Saved example, captured ${result.capturedOn}. It is not refreshed.` : `Checked just now (${result.checkedAt.slice(0, 10)}).`;
  box.append(el("h2", {}, `Public records under “${result.asked}”`), el("p", { class: "when" }, when), el("p", { class: "note" }, result.note));
  for (const f of result.findings) {
    const card = el("article", { class: `card ${f.status}` }, el("h3", { title: SOURCES[f.source]?.what || f.label }, f.label), el("p", { class: "status" }, WORD[f.status] || f.status), el("p", {}, f.summary));
    if (f.records.length) card.append(el("ul", { class: "records" }, ...f.records.map(recordItem)));
    if (f.similar.length) card.append(el("details", {}, el("summary", { title: "These are not counted: the name differs" }, `Similar names, not counted (${f.similar.length})`), el("ul", { class: "records" }, ...f.similar.map(recordItem))));
    box.append(card);
  }
  box.append(el("p", { class: "more" }, link(FULL_RECORD, "Full record through FoxAPIs", "The paid API with the complete records")));
  box.hidden = false;
}

async function start() {
  const form = document.querySelector("#check-form"), input = document.querySelector("#company"), releases = document.querySelector("#releases");
  const out = document.querySelector("#result"), say = document.querySelector("#check-status"), button = form.querySelector("button");
  App.page.onShow((r) => drawResult(out, r));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true; say.textContent = "Searching the records…";
    const result = await App.page.check(input.value, { includeReleases: releases.checked });
    say.textContent = result.ok ? "" : result.reason;
    button.disabled = false;
  });
  const list = document.querySelector("#examples");
  try {
    const response = await fetch(new URL("../demo/cases.json", import.meta.url));
    App.page.examples = response.ok ? (await response.json()).cases || [] : [];
  } catch { App.page.examples = []; }
  if (!App.page.examples.length) { list.closest("section").hidden = true; return; }
  for (const example of App.page.examples) {
    const b = el("button", { type: "button", class: "example", title: `Show the result saved on ${example.capturedOn}. Uses no search.` }, example.asked);
    b.addEventListener("click", () => App.page.openExample(example.asked));
    list.append(b);
  }
}

if (typeof document !== "undefined") start();
