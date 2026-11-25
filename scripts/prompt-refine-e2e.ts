import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createOpenBotLogger } from "@openbot/logging";
import { connectToDevApp } from "./dev-automation/cdp-client";
import { readDevInstanceRecords } from "./dev-automation/instance-registry";

const instance = readDevInstanceRecords().find(
  (record) => record.service === "app" && resolve(record.projectRoot) === resolve(process.cwd()),
);
if (!instance) {
  console.error("No running dev app for this checkout. Start it with bun run dev.");
  process.exit(2);
}

const session = await connectToDevApp(instance.remoteDebuggingPort, createOpenBotLogger("prompt-refine-e2e"), {
  expectedRendererPort: instance.rendererPort,
  ownerPid: instance.pid,
});
const page = session.page;
page.setDefaultTimeout(60_000);

const nav = page.getByRole("navigation", { name: "Chat list", exact: true });
await nav.waitFor();
await nav
  .getByRole("button", { name: /^Chief,/u })
  .first()
  .click();

const editor = page.getByRole("textbox", { name: "Message Chief", exact: true });
await editor.waitFor();

const patch = await page.evaluate(() => {
  const api = (window as unknown as { openbot?: { agent?: Record<string, unknown> } }).openbot;
  const agent = api?.agent;
  if (!agent) return "no-api";
  try {
    const original = agent.askSideQuestion;
    Object.defineProperty(agent, "askSideQuestion", {
      configurable: true,
      value: async () => "Refine de teste: descreva o bug de login e o resultado esperado.",
    });
    return agent.askSideQuestion === original ? "same" : "patched";
  } catch (error) {
    return `not-patched: ${String(error)}`;
  }
});
console.log(`prompt-refine patch: ${patch}`);

const card = page.getByRole("region", { name: "Prompt refinado" });
const draft = "arruma o bug de login ai";

await editor.fill(draft);
await editor.press("Control+Shift+E");
await card.waitFor();
await page.waitForFunction(() => {
  const node = document.querySelector(".prompt-refine-card");
  return node?.getAttribute("data-phase") === "ready" || node?.getAttribute("data-phase") === "failed";
});

const phase = await card.getAttribute("data-phase");
if (phase !== "ready") {
  const failure = await card
    .locator(".prompt-refine-error")
    .innerText()
    .catch(() => "unknown error");
  console.error(`prompt-refine failed before ready: ${failure}`);
  process.exit(1);
}

const refined = (await card.locator(".prompt-refine-text").innerText()).trim();
assert.ok(refined.length > 0, "The refined prompt is empty.");
assert.notEqual(refined, draft, "The refined prompt did not change the draft.");
await card.getByRole("button", { name: "Adotar" }).click();
assert.equal((await editor.innerText()).trim(), refined, "Adopt did not replace the draft.");
console.log("prompt-refine adopt: ok");

await editor.fill(draft);
await page.locator(".composer-refine-trigger").click();
await card.waitFor();
await page.waitForFunction(() => document.querySelector(".prompt-refine-card")?.getAttribute("data-phase") === "ready");
await card.getByRole("button", { name: "Descartar" }).click();
assert.equal((await editor.innerText()).trim(), draft, "Discard changed the draft.");
console.log("prompt-refine discard: ok");
console.log("PASS");
process.exit(0);
