import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const port = Number(process.argv[2] ?? 9335);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const context = browser.contexts()[0];
if (!context) throw new Error("No browser context.");
const pages = context.pages();
const page = pages.find((candidate) => candidate.url().includes("index.html")) ?? pages[0];
if (!page) throw new Error("No app page.");
page.setDefaultTimeout(60_000);
await page.waitForLoadState("domcontentloaded");
const chatList = page.getByRole("navigation", { name: "Chat list", exact: true });
if (await chatList.count()) {
  const planks = chatList.getByRole("button", { name: /^Planks,/u }).first();
  if (await planks.count()) await planks.click();
}
await page.waitForFunction(
  () => document.querySelector('[role="textbox"][aria-multiline="true"]') !== null,
  undefined,
  { timeout: 60_000 },
);

const editor = page.locator('[role="textbox"][aria-multiline="true"]').first();
await editor.waitFor();
const draft = "arruma o bug de login ai";
await editor.fill(draft);
await editor.press("Control+Shift+E");

const card = page.getByRole("region", { name: "Prompt refinado" });
await card.waitFor();
await page.waitForFunction(() => {
  const node = document.querySelector(".prompt-refine-card");
  return node?.getAttribute("data-phase") === "ready" || node?.getAttribute("data-phase") === "failed";
});
const phase = await card.getAttribute("data-phase");
if (phase !== "ready") {
  const failure = await card.locator(".prompt-refine-error").innerText().catch(() => "unknown error");
  console.error(`Installed app prompt refine failed: ${failure}`);
  process.exit(1);
}
const refined = (await card.locator(".prompt-refine-text").innerText()).trim();
assert.ok(refined.length > 0, "The refined prompt is empty.");
assert.notEqual(refined, draft, "The refined prompt did not change the draft.");
await card.getByRole("button", { name: "Adotar" }).click();
assert.equal((await editor.innerText()).trim(), refined, "Adopt did not replace the draft.");
console.log(`PASS installed app: ${refined.slice(0, 120)}`);
await browser.close();
