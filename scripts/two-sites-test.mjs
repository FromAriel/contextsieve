// Opens the association's site in a fresh Edge profile and has it ask the shop's
// agent across two origins. The hosted model is a scripted stand-in, so this
// proves the wiring and the limits, not how well a live model behaves.
// Pass --shop=<address> to call a published shop, and --association=<address>
// as well to open a published association.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { build } from "vite";
import { currentDataset } from "../public/retail/dataset.js";
import { rankSales } from "../public/retail/engine.js";
import { orders } from "../public/retail/sales.js";
import { serveSites } from "./serve-sites.mjs";

const standInKey = "otk_test_stand_in";
const router = "https://api.otari.ai";
const screenshotFolder = process.env.SCREENSHOTS;
const topCategory = rankSales(currentDataset(), {
  metric: "revenue",
  period: "last_quarter",
  group_by: "category",
  order: "highest",
}).rows[0];
const topCategoryText = `${topCategory.label} ${(
  topCategory.value / 100
).toLocaleString("en-US", { style: "currency", currency: "USD" })}`;
const secrets = orders.flatMap(({ customerName, customerEmail, orderId }) => [
  customerName,
  customerEmail,
  orderId,
]);

/** Plays both agents' model: pass the question on, then repeat the answer. */
function standInReply({ messages, tools = [] }) {
  const last = messages.at(-1);
  if (last.role === "tool") {
    const reply = JSON.parse(last.content);
    return { content: reply.result?.message ?? reply.text };
  }
  const names = tools.map((tool) => tool.function.name);
  const question = messages.findLast(({ role }) => role === "user").content;
  const own = names.find((name) => name === "website_ask_sales");
  const name = own ?? names.find((item) => item.endsWith("retail"));
  assert(name, `Unexpected tools: ${names.join(", ")}`);
  const args = own
    ? { question }
    : Object.fromEntries([
        [
          Object.keys(
            tools.find((tool) => tool.function.name === name).function
              .parameters.properties,
          )[0],
          question,
        ],
      ]);
  return {
    tool_calls: [
      {
        index: 0,
        id: `call_${messages.length}_${name}`,
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  };
}

const asStream = (delta, model) =>
  [
    { model, choices: [{ index: 0, delta }] },
    {
      model,
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: delta.tool_calls ? "tool_calls" : "stop",
        },
      ],
    },
  ]
    .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
    .join("") + "data: [DONE]\n\n";

const addressFrom = (option) =>
  process.argv.find((item) => item.startsWith(option))?.slice(option.length);
const publishedShop = addressFrom("--shop=");
const publishedAssociation = addressFrom("--association=");
if (!publishedShop && !process.argv.includes("--no-build"))
  await build({ logLevel: "warn" });
const sites = await serveSites({ publishedShop, publishedAssociation });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  // A click before the page's script has run would reload it and be lost.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const unready = await plain.newPage();
  await unready.goto(sites.associationUrl);
  for (const control of ["send", "key-save"])
    assert(
      await unready.locator(`[data-agent-check="${control}"]`).isDisabled(),
    );
  await plain.close();

  const context = await browser.newContext({ serviceWorkers: "block" });
  const requests = [];
  const modelRequests = [];
  const unexpected = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    const headers = request.headers();
    if (origin === router) {
      if (request.method() === "OPTIONS")
        return route.fulfill({
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*",
          },
        });
      const body = JSON.parse(request.postData());
      modelRequests.push({ body, authorization: headers.authorization });
      return route.fulfill({
        contentType: "text/event-stream",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: asStream(standInReply(body), body.model),
      });
    }
    requests.push({ origin, pathname });
    const known = [sites.shopOrigin, sites.associationOrigin].includes(origin);
    if (!known || request.method() !== "GET" || headers.authorization) {
      unexpected.push(`${request.method()} ${request.url()}`);
      return route.abort();
    }
    return route.continue();
  });

  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto(sites.associationUrl);
  const consent = page.locator("#consent");
  const answer = page.locator("#answer");
  const shot = async (name) => {
    if (screenshotFolder)
      await page.screenshot({
        path: `${screenshotFolder}/${name}.png`,
        fullPage: true,
      });
  };

  /** Asks one question, and answers the consent card if it is shown. */
  async function ask(question, choice) {
    const started = performance.now();
    await page.locator("#question").fill(question);
    await page.getByRole("button", { name: "Ask the shop" }).click();
    if (choice) {
      await consent.waitFor();
      assert.equal(await page.locator("#consent-text").innerText(), question);
      if (choice === "Ask once") await shot("consent");
      await consent.getByRole("button", { name: choice }).click();
    }
    await page
      .locator('#reply:not([data-state="running"])')
      .waitFor({ timeout: 30_000 });
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const text = await answer.innerText();
    console.log(`  ${seconds} s  ${question}\n         ${text}`);
    return text;
  }
  const toShop = () =>
    requests.filter(({ origin }) => origin === sites.shopOrigin).length;
  const best = "Which category earned the most last quarter?";

  console.log("Without a model:");
  await page.getByRole("button", { name: "Ask the shop" }).waitFor();
  assert.match(await ask(best, "Don't ask"), /chose not to ask/);
  assert.equal(toShop(), 0, "Nothing may be fetched before the visitor agrees");
  assert((await ask(best, "Ask once")).includes(topCategoryText));
  await shot("answer");
  const received = JSON.parse(await page.locator("#raw").textContent());
  const receivedBytes = Buffer.byteLength(JSON.stringify(received[0]));
  const bookBytes = Buffer.byteLength(JSON.stringify(orders));
  console.log(
    `         Received ${receivedBytes} bytes of a ${bookBytes}-byte order book.`,
  );
  await ask("What was the best product last quarter?", "Always allow");
  assert.match(await answer.innerText(), /units sold or revenue/i);
  const suggestion = page.locator("#suggestions button").first();
  await suggestion.click();
  await page.locator('#reply[data-state="done"] #exchange').waitFor();
  assert.match(await answer.innerText(), /last|2026/);
  const refused = await ask("Which customers bought the Wool Throw?");
  assert.match(refused, /can't share customer details/i);
  assert.equal(modelRequests.length, 0);

  console.log("With the scripted model:");
  await page.locator(".model summary").click();
  const keyBox = page.locator('[data-agent-check="key"]');
  const saveKey = page.locator('[data-agent-check="key-save"]');
  await keyBox.fill("export OTARI_API_KEY='otk_test••••in'");
  await saveKey.click();
  assert.match(
    await page.locator("#key-problem").innerText(),
    /whole Otari key/,
  );
  // Otari's Copy button gives a whole command, with the key inside.
  await keyBox.fill(`export OTARI_API_KEY='${standInKey}' curl https://x`);
  await saveKey.click();
  assert.match(await page.locator("#key-state").innerText(), /key is in use/);
  assert((await ask(best, "Ask once")).includes(topCategoryText));
  await shot("assistant");
  const offered = modelRequests.map(({ body }) =>
    (body.tools ?? []).map((tool) => tool.function.name),
  );
  assert(
    offered[0].some((name) => name.endsWith("retail")),
    "The desk should see the shop's agent",
  );
  assert(
    !offered[0].some((name) => name.startsWith("website_")),
    "The desk's own agent must not get the shop's tools directly",
  );
  assert.deepEqual(
    offered.find((names) => names.includes("website_ask_sales")).sort(),
    ["website_ask_sales", "website_rank_sales", "website_total_sales"],
  );
  assert(
    modelRequests.every(
      ({ authorization }) => authorization === `Bearer ${standInKey}`,
    ),
  );

  const seen = JSON.stringify(modelRequests) + (await page.content());
  assert(!secrets.some((secret) => seen.includes(secret)), "A customer leaked");
  assert.deepEqual(
    requests.filter(
      ({ origin, pathname }) =>
        origin === sites.associationOrigin && pathname.includes("retail"),
    ),
    [],
  );
  assert.deepEqual(unexpected, []);
  assert.deepEqual(problems, []);
  assert(!(await page.content()).includes(standInKey));
  const stored = await page.evaluate(
    () => localStorage.length + sessionStorage.length + document.cookie.length,
  );
  assert.equal(stored, 0);
  console.log(
    `Passed: consent first, exact answer, clarification, refusal, and agent to agent in ${modelRequests.length} scripted model calls.`,
  );
} finally {
  await browser?.close();
  await sites.close();
}
