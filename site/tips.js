// T4015c1: a tooltip on every control of the chat. The runtime (runtime/, kept unchanged) draws its controls without
// a title, so this adds one to each control that has none, now and whenever the chat redraws.
const BY_ID = {
  "ns-ownkey": "Use your own AI provider key for the chat. The key stays in this browser.",
  "ns-input": "Type your question for the agents",
  "ns-send": "Send your question to the agents",
  "ns-profile": "Pick a saved AI model setup",
  "ns-key": "Your AI provider key. It stays in this browser and goes only to the provider you pick.",
  "ns-key-change": "Replace the saved key with a new one",
  "ns-key-provider": "Pick another AI provider",
  "ns-apply": "Save these settings and start the chat",
  "ns-connect-otari": "Sign in at Otari to give the chat a key for your own account, with no copying",
  "ns-connect-openrouter": "Sign in at OpenRouter to give the chat a key for your own account, with no copying",
  "ns-profile-name": "A name for this setup, so you can pick it again",
  "ns-model": "The model name at your provider. Leave it empty to use this site's model.",
  "ns-router": "Your provider's address. Leave it empty for the default.",
  "ns-save-profile": "Save this setup in this browser",
  "ns-delete-profile": "Delete this saved setup from this browser",
};
const BY_DECISION = {
  allow: "Send this one request to the other site",
  always: "Allow this request, and do not ask again for this site while this page is open",
  decline: "Do not contact the other site",
};
const firstText = (el) => [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())?.textContent.trim() || el.textContent.trim();

function tipFor(el) {
  if (BY_ID[el.id]) return BY_ID[el.id];
  if (el.dataset.d && BY_DECISION[el.dataset.d]) return BY_DECISION[el.dataset.d];
  if (el.matches(".ns-key-providers a")) return `Get a key from ${firstText(el)} (opens in a new tab)`;
  if (el.tagName === "SUMMARY") {
    const t = el.textContent.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    if (/settings$/i.test(t) && /AI model/i.test(t)) return "Choose the AI provider and key the chat uses";
    if (/^Advanced/i.test(t)) return "Model name, provider address and saved setups";
    if (/actions connected$/i.test(t)) return "What the agents can do on this page";
    return `Show or hide: ${t}`;
  }
  const words = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.textContent.replace(/\s+/g, " ").trim();
  if (!words) return "";
  return el.tagName === "A" && el.target === "_blank" ? `${words} (opens in a new tab)` : words;
}

function addTips(root) {
  for (const el of root.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
    if (el.title) continue;
    const tip = tipFor(el);
    if (tip) el.title = tip;
  }
}

/** Gives every control inside `root` a tooltip, and keeps doing so as the chat adds controls. */
export function keepTips(root) {
  if (!root) return;
  addTips(root);
  new MutationObserver(() => addTips(root)).observe(root, { childList: true, subtree: true });
}
