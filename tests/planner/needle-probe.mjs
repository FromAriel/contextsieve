// Runs the planner with the real Needle worker over the development questions.
// The scores are development scores: these questions shaped the planner.
// Usage: node tests/planner/needle-probe.mjs [--options] [--open] [--match <text>]
//   --options  also asks every question the planner offers in a clarification
//   --open     lets the model choose metric and order, to measure its reading
//   --match    runs only questions that contain the text
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { rankSales, totalSales } from "../../public/retail/contract.js";
import { groundOnly } from "../../src/planner/index.ts";
import { developmentQuestions } from "./questions.ts";

const questionTimeoutMs = 60_000;
const { values: flags } = parseArgs({
  options: {
    options: { type: "boolean", default: false },
    open: { type: "boolean", default: false },
    match: { type: "string", default: "" },
  },
});
const tools = [totalSales, rankSales].map(
  ({ name, description, inputSchema }) => ({
    name,
    description,
    parameters: inputSchema,
  }),
);

function isRight(decision, expected) {
  if (expected.refuse)
    return decision.kind === "refusal" && decision.reason === expected.refuse;
  if (expected.clarify)
    return (
      decision.kind === "clarification" && decision.missing === expected.clarify
    );
  return (
    decision.kind === "call" &&
    decision.action === expected.action &&
    isDeepStrictEqual(decision.arguments, expected.arguments)
  );
}

function summarize(decision) {
  if (decision.kind === "refusal") return `refusal ${decision.reason}`;
  if (decision.kind === "clarification")
    return `clarification ${decision.missing}`;
  return `${decision.action} ${JSON.stringify(decision.arguments)}`;
}

const cacheDir = join(tmpdir(), `needle-probe-${process.pid}`);
const server = await createServer({
  // Other work may edit files during a run, so never reload the page.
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
  page.on("pageerror", (error) => console.error("Page error:", error.message));
  // An empty page keeps the probe independent of the app's interface.
  await page.route(`${origin}/probe`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(`${origin}/probe`);
  await page.evaluate(async (openChoices) => {
    const [{ createPlanner }, { createNeedleClient }] = await Promise.all([
      import("/src/planner/index.ts"),
      import("/src/needle-client.ts"),
    ]);
    const needle = createNeedleClient(`${location.origin}/`);
    globalThis.probePlanner = createPlanner({
      openChoices,
      propose: (question, tools, signal) =>
        needle.run(question, JSON.stringify(tools), () => {}, signal),
    });
  }, flags.open);

  const ask = (question) =>
    page.evaluate(
      ([question, tools, timeout]) =>
        globalThis.probePlanner
          .plan(question, tools, AbortSignal.timeout(timeout))
          .catch((error) => ({ kind: "error", message: String(error) })),
      [question, tools, questionTimeoutMs],
    );

  async function run(title, cases) {
    const inferences = [];
    const conflicts = {};
    let right = 0;
    let groundedRight = 0;
    let withheldButRight = 0;
    let modelRuns = 0;
    console.log(`\n${title}`);
    for (const { question, expected } of cases) {
      const decision = await ask(question);
      const good = decision.kind !== "error" && isRight(decision, expected);
      const groundedGood = isRight(groundOnly(question, tools), expected);
      right += good;
      groundedRight += groundedGood;
      const { timings, trace } = decision;
      if (timings) {
        modelRuns += 1;
        inferences.push(timings.inferenceMs);
        if (timings.loadMs)
          console.log(`  (model load ${Math.round(timings.loadMs)} ms)`);
      }
      if (good && trace.withheldByModel) withheldButRight += 1;
      for (const conflict of trace?.conflicts ?? [])
        conflicts[conflict] = (conflicts[conflict] ?? 0) + 1;
      const time = timings
        ? `${Math.round(timings.inferenceMs)} ms`
        : "no model";
      console.log(
        `${good ? "right" : "WRONG"} ${groundedGood ? "" : "(plain code wrong) "}[${time}] ${question}\n` +
          `      ${decision.kind === "error" ? decision.message : summarize(decision)}` +
          (trace?.withheldByModel
            ? ` (withheld, confidence ${trace.confidence})`
            : ""),
      );
      if (trace?.conflicts?.length)
        console.log(
          `      ${trace.conflicts.join(" ")} Proposed: ${JSON.stringify(trace.proposed)}`,
        );
    }
    inferences.sort((a, b) => a - b);
    console.log(`\n${title}, development score, not held-out:`);
    console.log(`  With Needle:      ${right} of ${cases.length}`);
    console.log(`  Plain code alone: ${groundedRight} of ${cases.length}`);
    console.log(
      `  Model ran ${modelRuns} times. Right calls it had withheld: ${withheldButRight}.`,
    );
    if (inferences.length)
      console.log(
        `  Inference median ${Math.round(inferences[inferences.length >> 1])} ms, slowest ${Math.round(inferences.at(-1))} ms`,
      );
    console.log("  Conflicts:", conflicts);
  }

  const cases = developmentQuestions.filter(({ question }) =>
    question.includes(flags.match),
  );
  await run(
    flags.open
      ? "Development questions, model chooses metric and order"
      : "Development questions, metric and order settled by plain code",
    cases,
  );

  if (flags.options) {
    const offered = new Set(
      cases.flatMap(({ question }) => {
        const decision = groundOnly(question, tools);
        return decision.kind === "clarification"
          ? decision.options.map((option) => option.question)
          : [];
      }),
    );
    // Plain code's own reading is the reference, so its score is always full.
    await run(
      "Offered questions",
      [...offered].map((question) => {
        const { action, arguments: args } = groundOnly(question, tools);
        return { question, expected: { action, arguments: args } };
      }),
    );
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
