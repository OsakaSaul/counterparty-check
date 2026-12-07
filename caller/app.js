// Mounts the chat. The runtime's consent card appears before anything is sent to the other site.
import { keepTips } from "./tips.js?v=4015c1";   // T4015c1: a tooltip on every chat control

async function start() {
  const status = document.querySelector("#assistant-status");
  keepTips(document.querySelector("#agent-app"));
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js?v=4015");
    const booted = await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href });
    const needsKey = !booted.engine.mockLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    status.textContent = needsKey ? "The chat needs your own AI provider key: add it in AI model settings below." : "The assistant is ready.";
  } catch (error) {
    status.textContent = "The chat could not load.";
    console.error("Assistant startup failed", error);
  }
}
if (typeof window !== "undefined") await start();
