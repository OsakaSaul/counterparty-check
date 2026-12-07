// Mounts the agents' chat in the page (after the agentify-website skill's template). Every action here only reads, so there is no confirmation dialog of our own;
// the runtime's own consent and confirmation dialogs stay in place.
const GREETING = "Give me a business name and I will list the public records filed under it, each with its link. I give no score and no verdict.";

import { keepTips } from "./tips.js?v=4015c1";   // T4015c1: a tooltip on every chat control

async function start() {
  const status = document.querySelector("#assistant-status");
  keepTips(document.querySelector("#agent-app"));
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js?v=3992");
    const booted = await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
    const needsKey = !booted.engine.mockLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    status.textContent = needsKey ? "The chat needs your own AI provider key: add it in AI model settings below. The form above works without one." : "The agents are connected to this page.";
    if (!needsKey) { const first = document.querySelector("#ns-msgs .ns-msg.bot"); if (first) first.textContent = GREETING; }
  } catch (error) {
    status.textContent = "The chat could not load. The form above still works.";
    console.error("Assistant startup failed", error);
  }
}
if (typeof window !== "undefined") await start();
