// Runs every held-out question through the real planner and Needle worker, and
// scores two readings of the same run: with Needle's check, and plain code alone.
// Usage: node eval/run.mjs <label>. Outcomes go to eval/results/ (not in Git).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import * as contract from "../public/retail/contract.js";
import { currentDataset } from "../public/retail/dataset.js";
import * as engine from "../public/retail/engine.js";
import { groundOnly } from "../src/planner/index.ts";

const questionTimeoutMs = 90_000;
const label = process.argv[2];
if (!/^[\w-]+$/.test(label ?? ""))
  throw new Error("Give the run a label, such as first.");

const file = JSON.parse(
  await readFile(new URL("questions.json", import.meta.url), "utf8"),
);
const cases = Array.isArray(file) ? file : file.cases;
const tools = [contract.totalSales, contract.rankSales].map(
  ({ name, description, inputSchema }) => ({
    name,
    description,
    parameters: inputSchema,
  }),
);
const answer = (decision) =>
  decision.kind !== "call"
    ? null
    : decision.action === "total_sales"
      ? engine.totalSales(currentDataset(), decision.arguments)
      : engine.rankSales(currentDataset(), decision.arguments);

const cacheDir = join(tmpdir(), `contextsieve-eval-${process.pid}`);
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  cacheDir,
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage();
  await page.route(`${origin}/eval-run`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(`${origin}/eval-run`);
  await page.evaluate(async () => {
    const [{ createPlanner }, { createNeedleClient }] = await Promise.all([
      import("/src/planner/index.ts"),
      import("/src/needle-client.ts"),
    ]);
    const needle = createNeedleClient(`${location.origin}/`);
    globalThis.evalPlanner = createPlanner({
      propose: (question, offered, signal) =>
        needle.run(question, JSON.stringify(offered), () => {}, signal),
    });
  });

  const withNeedle = [];
  const plainCode = [];
  const inferences = [];
  for (const { id, question } of cases) {
    const decision = await page.evaluate(
      ([text, offered, timeout]) =>
        globalThis.evalPlanner.plan(
          text,
          offered,
          AbortSignal.timeout(timeout),
        ),
      [question, tools, questionTimeoutMs],
    );
    if (decision.timings) inferences.push(decision.timings.inferenceMs);
    withNeedle.push({ id, decision, result: answer(decision) });
    const alone = groundOnly(question, tools);
    plainCode.push({ id, decision: alone, result: answer(alone) });
  }

  const folder = new URL("results/", import.meta.url);
  await mkdir(folder, { recursive: true });
  for (const [name, outcomes] of Object.entries({
    needle: withNeedle,
    plain: plainCode,
  }))
    await writeFile(
      new URL(`${label}-${name}.json`, folder),
      JSON.stringify(outcomes, null, 2),
      { flag: "wx" },
    );
  inferences.sort((a, b) => a - b);
  console.log(
    `Needle ran ${inferences.length} times: median ${Math.round(inferences[inferences.length >> 1])} ms, slowest ${Math.round(inferences.at(-1))} ms.`,
  );
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
