// Times the built sites on a simulated 50 Mbps line, in fresh Edge profiles.
// Cold means a new profile with nothing cached. Warm asks again on that page.
import { cpus } from "node:os";
import { chromium } from "playwright-core";
import { serveSites } from "../scripts/serve-sites.mjs";

const runs = 3;
const line = { megabitsPerSecond: 50, latencyMs: 20 };
const millisecondsPerSecond = 1000;
const seconds = (ms) => `${(ms / millisecondsPerSecond).toFixed(2)} s`;
const median = (values) => values.toSorted((a, b) => a - b)[runs >> 1];
const report = (name, values) =>
  console.log(
    `${name.padEnd(46)} median ${seconds(median(values))}, slowest ${seconds(Math.max(...values))}`,
  );

const sites = await serveSites(line);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
console.log(
  `Edge ${browser.version()}, ${cpus()[0].model.trim()}, ${line.megabitsPerSecond} Mbps, ${line.latencyMs} ms added per request`,
);

async function askShop(page, question) {
  await page.locator("#question").fill(question);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.locator(".cs-running").waitFor({ state: "detached" });
}

async function askAssociation(page, question) {
  await page.locator("#question").fill(question);
  await page.getByRole("button", { name: "Ask the shop" }).click();
  const allow = page.getByRole("button", { name: "Always allow" });
  if (!page.allowed) await allow.click();
  page.allowed = true;
  await page.locator('#reply:not([data-state="running"])').waitFor();
}

async function measure(name, url, ready, ask, prepare) {
  const cold = [];
  const warm = [];
  for (let run = 0; run < runs; run += 1) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(90_000);
    let started = performance.now();
    await page.goto(url);
    await page.locator(ready).first().waitFor();
    await prepare?.(page);
    await ask(page, "How many units of Linen Napkin sold last month?");
    cold.push(performance.now() - started);
    started = performance.now();
    await ask(page, "How many units of Wool Throw sold last quarter?");
    warm.push(performance.now() - started);
    await context.close();
  }
  report(`${name}, opening to first reply`, cold);
  report(`${name}, next reply`, warm);
}

try {
  await measure("Shop", sites.shopUrl, ".cs-examples", askShop);
  await measure(
    "Shop with Needle",
    sites.shopUrl,
    ".cs-examples",
    askShop,
    async (page) => {
      await page.locator(".cs-reader summary").click();
      await page.locator("#double-check").check();
    },
  );
  await measure(
    "Association asks shop",
    sites.associationUrl,
    "#examples button",
    askAssociation,
  );
} finally {
  await browser.close();
  await sites.close();
}
