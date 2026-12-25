import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanDecision, ToolDefinition } from "../../src/contract.ts";
import { createPlanner, groundOnly } from "../../src/planner/index.ts";
import { developmentQuestions } from "./questions.ts";
import {
  delivered,
  fakeModel,
  outcomeOf,
  sampleTools,
  withheld,
} from "./support.ts";

const question = "Which region sold the fewest Linen Napkins last quarter?";
const right = {
  metric: "units",
  period: "last_quarter",
  product: "Linen Napkin",
  group_by: "region",
  order: "lowest",
  limit: 1,
};

async function planWith(response: unknown, asked = question) {
  const model = fakeModel(response);
  const decision = await createPlanner(model).plan(asked, sampleTools);
  return { decision, seen: model.seen };
}

function assertMismatch(decision: PlanDecision) {
  assert(decision.kind === "clarification", decision.kind);
  assert.equal(decision.missing, "mismatch");
  assert.equal(decision.options.length, 1);
  assert.notEqual(decision.trace.conflicts?.length ?? 0, 0);
}

test("a proposal that agrees becomes the call", async () => {
  const { decision } = await planWith(delivered("rank_sales", right));
  assert(decision.kind === "call");
  assert.equal(decision.action, "rank_sales");
  assert.deepEqual(decision.arguments, right);
  assert.equal(decision.trace.withheldByModel, false);
  assert.deepEqual(decision.trace.conflicts, []);
});

test("a withheld proposal is used only when it agrees fully", async () => {
  const { decision } = await planWith(withheld("rank_sales", right));
  assert.equal(decision.kind, "call");
  assert.equal(decision.trace.withheldByModel, true);
  assert.equal(decision.trace.confidence, 0.2);

  const wrong = withheld("rank_sales", { ...right, order: "highest" });
  assertMismatch((await planWith(wrong)).decision);
});

test("plain code settles the limit, and the trace says so", async () => {
  const { limit: _, ...proposed } = right;
  const { decision, seen } = await planWith(delivered("rank_sales", proposed));
  assert(decision.kind === "call");
  assert.equal(decision.arguments.limit, 1);
  assert.deepEqual(decision.trace.found.settledByCode, ["limit"]);
  assert.deepEqual(decision.trace.proposed?.arguments, proposed);
  assert(!("limit" in seen[0]!.tools[0]!.parameters.properties));
});

const { product: _product, ...withoutProduct } = right;
const badProposals: Record<string, unknown> = {
  "dropped filter": delivered("rank_sales", withoutProduct),
  "invented filter": delivered("rank_sales", { ...right, region: "West" }),
  "wrong filter": delivered("rank_sales", { ...right, product: "Wool Throw" }),
  "wrong metric": delivered("rank_sales", { ...right, metric: "revenue" }),
  "wrong period": delivered("rank_sales", { ...right, period: "all_time" }),
  "invented months": delivered("rank_sales", {
    ...right,
    start_month: "2026-07",
  }),
  "wrong grouping": delivered("rank_sales", { ...right, group_by: "product" }),
  "wrong order": delivered("rank_sales", { ...right, order: "highest" }),
  "wrong limit": delivered("rank_sales", { ...right, limit: 5 }),
  "limit as text": delivered("rank_sales", { ...right, limit: "1" }),
  "wrong action": delivered("total_sales", right),
  "unknown field": delivered("rank_sales", { ...right, customer: "x" }),
  "unreadable arguments": delivered("rank_sales", "{oops" as never),
  "no proposal": { success: true, function_calls: [], suppressed_calls: [] },
  "unfinished proposal": {
    success: false,
    error_code: "truncated",
    function_calls: [],
    suppressed_calls: [],
  },
  "two proposals": {
    success: true,
    function_calls: [
      { name: "rank_sales", arguments: right },
      { name: "total_sales", arguments: {} },
    ],
  },
  "one delivered and one withheld": {
    success: true,
    function_calls: [{ name: "rank_sales", arguments: right }],
    suppressed_calls: [{ name: "total_sales", arguments: {} }],
  },
};
for (const [name, response] of Object.entries(badProposals))
  test(`never runs a bad proposal: ${name}`, async () => {
    assertMismatch((await planWith(response)).decision);
  });

test("a failed model run is an error, not an answer", async () => {
  await assert.rejects(planWith({ success: false, error: "out of memory" }));
  await assert.rejects(planWith(null));
});

test("the model sees one action and only the fields in the question", async () => {
  const { seen } = await planWith(delivered("rank_sales", right));
  assert.equal(seen[0]!.question, question);
  assert.equal(seen[0]!.tools.length, 1);
  const { name, parameters } = seen[0]!.tools[0]!;
  assert.equal(name, "rank_sales");
  assert.deepEqual(Object.keys(parameters.properties).sort(), [
    "group_by",
    "metric",
    "order",
    "period",
    "product",
  ]);
});

test("the trace says which choices the model was not given", async () => {
  const { decision, seen } = await planWith(delivered("rank_sales", right));
  const enumOf = (tools: ToolDefinition[], field: string) =>
    tools[0]!.parameters.properties[field]!.enum;
  assert.deepEqual(decision.trace.found.narrowedByCode, [
    "metric",
    "period",
    "product",
    "order",
  ]);
  assert.deepEqual(enumOf(seen[0]!.tools, "metric"), ["units"]);
  assert.equal((enumOf(seen[0]!.tools, "group_by") as string[]).length, 4);

  const open = fakeModel(delivered("rank_sales", right));
  await createPlanner({ ...open, openChoices: true }).plan(
    question,
    sampleTools,
  );
  assert.deepEqual(enumOf(open.seen[0]!.tools, "metric"), ["units", "revenue"]);
  assert.deepEqual(enumOf(open.seen[0]!.tools, "order"), ["highest", "lowest"]);
});

test("clear refusals and clarifications do not run the model", async () => {
  for (const { question, expected } of developmentQuestions) {
    const { seen } = await planWith(delivered("total_sales", {}), question);
    assert.equal(seen.length, "action" in expected ? 1 : 0, question);
  }
});

test("every offered question would plan as it stands", async () => {
  for (const { question } of developmentQuestions) {
    // An empty proposal turns every supported question into a mismatch.
    const { decision } = await planWith({ success: true }, question);
    if (decision.kind !== "clarification") continue;
    assert(decision.options.length > 0, question);
    const labels = decision.options.map(({ label }) => label);
    assert.equal(new Set(labels).size, labels.length, question);
    for (const option of decision.options) {
      const next = groundOnly(option.question, sampleTools);
      assert.equal(
        next.kind,
        "call",
        `${option.question} -> ${outcomeOf(next)}`,
      );
    }
  }
});

test("a mismatch offers exactly the query plain code read", async () => {
  for (const { question, expected } of developmentQuestions) {
    if (!("action" in expected)) continue;
    const { decision } = await planWith({ success: true }, question);
    assert(decision.kind === "clarification");
    const next = groundOnly(decision.options[0]!.question, sampleTools);
    assert(next.kind === "call");
    assert.equal(next.action, expected.action);
    assert.deepEqual(next.arguments, expected.arguments, question);
  }
});

test("a mismatch never offers the question that just failed", async () => {
  for (const { question, expected } of developmentQuestions) {
    if (!("action" in expected)) continue;
    const seen = new Set([question]);
    let asked = question;
    for (let round = 0; round < 2; round += 1) {
      const { decision } = await planWith({ success: true }, asked);
      assert(decision.kind === "clarification");
      const next = decision.options[0]!.question;
      assert(!seen.has(next), next);
      const reading = groundOnly(next, sampleTools);
      assert(reading.kind === "call", next);
      assert.deepEqual(reading.arguments, expected.arguments, next);
      seen.add(next);
      asked = next;
    }
  }
});

test("decisions repeat nothing private from the question", async () => {
  for (const question of [
    "What did Zebulon Quux buy last month?",
    "Email zebulon.quux@example.com about units sold last month",
    "How many units went to Zebulon Quux last month?",
    "Show order SO-10023 for Zebulon",
  ]) {
    const { decision } = await planWith({ success: true }, question);
    assert.equal(decision.kind, "refusal", question);
    assert.doesNotMatch(JSON.stringify(decision), /zebulon|quux|10023/i);
  }
});

test("a cancelled question stops before the model runs", async () => {
  const model = fakeModel(delivered("rank_sales", right));
  await assert.rejects(
    createPlanner(model).plan(question, sampleTools, AbortSignal.abort()),
  );
  assert.equal(model.seen.length, 0);
});
