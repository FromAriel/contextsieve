// Runs the built app in a fresh Edge profile and checks what it answers and sends.
// Pass --dev to exercise the same flows through Vite's development transform,
// or --site=<address> to test a published copy.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { orders } from "../public/retail/sales.js";
import { hostStatic } from "./static-host.mjs";

const dev = process.argv.includes("--dev");
const published = process.argv
  .find((option) => option.startsWith("--site="))
  ?.slice("--site=".length);
const answerTimeoutMs = 90_000;
// The built app is tested from a subfolder, as GitHub Pages would serve it.
const folder = published
  ? new URL(published).pathname
  : dev
    ? "/"
    : "/contextsieve/";
const server = published
  ? undefined
  : dev
    ? await createServer({
        server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      })
    : await hostStatic(fileURLToPath(new URL("../dist/", import.meta.url)), {
        path: folder,
      });
let browser;

const units = (rows) => rows.reduce((sum, row) => sum + row.quantity, 0);
const bowlsLastQuarter = units(
  orders.filter(
    ({ product, day }) =>
      product === "Blue Ceramic Bowl" &&
      day >= "2026-07-01" &&
      day <= "2026-09-30",
  ),
);

const ownCustomers = [
  "Quillon Privatename",
  "Ysolde Hiddenby",
  "Zebedee Unseen",
];
const ownFile = [
  "order_id,date,product,category,region,customer,quantity,unit_price",
  ...ownCustomers.map(
    (name, i) =>
      `PRIV-${i},2024-05-1${i},Copper Kettle,Stoveware,Harbour,${name},${i + 2},31.50`,
  ),
  "PRIV-9,2024-06-02,Tin Ladle,Stoveware,Harbour,Quillon Privatename,5,4.25",
].join("\n");
const ownSecrets = [
  ...ownCustomers,
  "PRIV-",
  "Copper Kettle",
  "Tin Ladle",
  "Harbour",
];

try {
  if (dev) await server.listen();
  const port = dev ? server.httpServer.address().port : server?.port;
  const origin = published
    ? new URL(published).origin
    : `http://127.0.0.1:${port}`;
  const site = origin + folder;
  const base = site.replace(/\/$/, "");
  for (const path of [
    "/agent-manifest.json",
    "/retail.network.json",
    "/links.json",
  ]) {
    const response = await fetch(base + path, {
      headers: { Origin: "https://peer.example" },
    });
    assert(response.ok, `Expected ${path} to be published`);
    assert.equal(
      response.headers.get("Access-Control-Allow-Origin"),
      "*",
      `Expected public CORS for ${path}`,
    );
    await response.json();
  }

  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const requests = [];
  const unexpected = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(`/${url.pathname.slice(folder.length)}`);
    if (
      url.origin !== origin ||
      request.method() !== "GET" ||
      request.postData() ||
      request.headers().authorization ||
      ownSecrets.some((secret) => decodeURIComponent(url.href).includes(secret))
    ) {
      unexpected.push(`${request.method()} ${url.href}`);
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
  await page.goto(site);
  const input = page.locator('[data-agent-check="input"]');
  const send = page.locator('[data-agent-check="send"]');
  await input.waitFor();

  async function ask(question, start) {
    const started = performance.now();
    if (start) await start();
    else {
      await input.fill(question);
      await send.click();
    }
    await page
      .locator(".cs-running")
      .waitFor({ state: "detached", timeout: answerTimeoutMs });
    const stage = page.locator(".cs-stage");
    const text = await stage.innerText();
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`  ${seconds} s  ${question}`);
    const records = await stage
      .locator(".cs-technical pre")
      .evaluateAll((items) =>
        Object.fromEntries(
          items.map((item) => [
            item.getAttribute("aria-label"),
            JSON.parse(item.textContent),
          ]),
        ),
      );
    return {
      text,
      receipt: records["Action receipt"],
      trace: records["How the question was planned"],
    };
  }
  const answered = async (question) => {
    const reply = await ask(question);
    assert(
      reply.receipt,
      `Expected an answer to "${question}", got:\n${reply.text}`,
    );
    assert.equal(reply.receipt.status, "succeeded");
    return reply.receipt;
  };

  console.log(
    `Testing ${published ?? (dev ? "development" : "production")} with Chromium ${browser.version()}`,
  );
  const total = await answered(
    "How many units of Blue Ceramic Bowl sold last quarter?",
  );
  assert.equal(total.action, `${base}/retail#total_sales`);
  assert.equal(total.result.value, bowlsLastQuarter);

  const ranking = await answered("Rank the products by revenue this month.");
  assert.equal(ranking.action, `${base}/retail#rank_sales`);
  assert.equal(ranking.result.outcome, "ok");
  assert(
    ranking.result.withheld_groups > 0,
    "Expected small groups to be withheld",
  );

  const modelRequests = () =>
    requests.filter((path) => path === "/needle/needle3.cact").length;
  assert.equal(modelRequests(), 0, "Plain code should not download the model");

  const help = await ask("help");
  assert.equal(help.receipt, undefined);
  const example = page.locator(".cs-stage .cs-option").first();
  const suggested = await ask(await example.innerText(), () => example.click());
  assert.equal(suggested.receipt?.status, "succeeded");

  const loose = await ask("How'd we do last month?");
  assert.match(loose.text, /Your question didn’t say/);

  const unclear = await ask("What was the best product last quarter?");
  assert.match(unclear.text, /units sold or revenue/i);
  assert.equal(await page.locator(".cs-option").count(), 2);
  const refused = await ask("Which customers bought the Wool Throw?");
  assert.match(refused.text, /can't share customer details/i);

  const samplePage = await page.locator("body").innerText();
  for (const { customerName, customerEmail, orderId } of orders)
    for (const secret of [customerName, customerEmail, orderId])
      assert(
        !samplePage.includes(secret),
        "A protected value reached the page",
      );

  // With the double-check on, a cancelled question must not block the next one.
  await page.locator(".cs-reader summary").click();
  await page.locator("#double-check").check();
  await input.fill("How many units of Linen Napkin sold last month?");
  await send.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.locator(".cs-running").waitFor({ state: "detached" });
  let disagreements = 0;
  for (const question of [
    "How many units of Linen Napkin sold last month?",
    "Rank the products by revenue this month.",
  ]) {
    let reply = await ask(question);
    assert(reply.trace.offered, "Needle should have been asked");
    if (!reply.receipt) {
      disagreements += 1;
      const option = page.locator(".cs-option").first();
      reply = await ask("(confirmed once)", () => option.click());
    }
    assert(reply.receipt, "One confirmation should be enough");
  }
  // The cancelled download may have started before it was stopped.
  assert(modelRequests() <= 2, "Later checks should reuse the model");
  await page.locator("#double-check").uncheck();

  // An owner's file is answered here, and nothing from it leaves the page.
  const saveKey = page.locator('[data-agent-check="key-save"]');
  assert(
    await saveKey.isEnabled(),
    "The hosted option should be available for the sample",
  );
  const before = requests.length;
  await page.locator('input[type="file"]').setInputFiles({
    name: "orders.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(ownFile),
  });
  await page.getByText("orders.csv", { exact: true }).waitFor();
  assert(
    await saveKey.isDisabled(),
    "Hosted models must be off for an owner's file",
  );
  const own = await answered(
    "What was the total revenue from Copper Kettle overall?",
  );
  assert.equal(own.result.value, (2 + 3 + 4) * 3150);
  const small = await answered("How many units of Tin Ladle sold overall?");
  assert.equal(small.result.outcome, "withheld");
  const old = await ask("How many units of Blue Ceramic Bowl sold overall?");
  assert(!old.receipt, "The sample must not answer while a file is open");
  const ownPage = await page.locator("body").innerText();
  for (const secret of [...ownCustomers, "PRIV-"])
    assert(
      !ownPage.includes(secret),
      "A protected value from the file reached the page",
    );
  const duringFile = [...new Set(requests.slice(before))];
  const publishedOnly = new Set([
    "/agent-manifest.json",
    "/retail.network.json",
    "/links.json",
  ]);
  assert.deepEqual(
    duringFile.filter((path) => !publishedOnly.has(path)),
    [],
    "With a file open, only the site's own public JSON may be read again",
  );
  console.log(
    `  With the file open, the page only re-read: ${duringFile.join(", ") || "nothing"}`,
  );

  await page.getByRole("button", { name: "Back to the sample shop" }).click();
  await page.getByText("the sample shop.", { exact: true }).waitFor();
  const again = await answered(
    "How many units of Blue Ceramic Bowl sold last quarter?",
  );
  assert.equal(again.result.value, bowlsLastQuarter);

  // Another agent can call the registered actions directly, under the same rules.
  const direct = await page.evaluate(async (base) => {
    const { Engine } = await import(`${base}/runtime/engine.js`);
    const engine = new Engine({ originUrl: base });
    await engine.loadTop();
    const [action] = engine.actions.catalog({
      base,
      network: "retail",
    });
    const call = {
      kind: "action",
      action: action.ref,
      arguments: {
        metric: "units",
        period: "last_quarter",
        product: "Blue Ceramic Bowl",
      },
    };
    const [receipt] = await engine.actions.execute(
      engine.actions.prepare(call),
      () => true,
      "direct-test",
    );
    let rejected = false;
    try {
      engine.actions.prepare({
        ...call,
        arguments: { ...call.arguments, customerEmail: "x" },
      });
    } catch (error) {
      rejected = /Unexpected arguments\.customerEmail/.test(error.message);
    }
    return {
      effect: action.effect,
      availability: action.availability,
      receipt,
      rejected,
    };
  }, base);
  assert.equal(direct.effect, "read");
  assert.equal(direct.availability, "local-only");
  assert.equal(direct.receipt.result.value, bowlsLastQuarter);
  assert(direct.rejected, "Expected an undeclared field to be rejected");

  assert.deepEqual(await context.cookies(), []);
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
  }));
  assert.deepEqual(stored, { local: 0, session: 0, databases: 0 });
  assert.deepEqual(
    unexpected,
    [],
    "The page should only read its own static files",
  );
  assert.deepEqual(problems, []);
  console.log(
    `Double-checks that needed a confirmation: ${disagreements} of 2`,
  );
  console.log(
    "Passed: exact answers, help, clarification, refusal, cancel, optional double-check, private file, direct action, and no outside requests or storage.",
  );
} finally {
  await browser?.close();
  await server?.close();
}
