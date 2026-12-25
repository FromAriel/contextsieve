// Loosely worded questions, and the nearby ones that must not be caught.
import assert from "node:assert/strict";
import { test } from "node:test";
import { groundOnly } from "../../src/planner/index.ts";
import { reading, sampleTools, toolsFor } from "./support.ts";

const products = (order = "highest", more = {}) => ({
  metric: "units",
  period: "this_year",
  group_by: "product",
  order,
  ...more,
});
const revenue = { metric: "revenue", period: "last_month" };

const expected: Record<string, unknown> = {
  // Best and slow sellers.
  "What's hot this year?": products(),
  "Top 5 sellers this year": products("highest", { limit: 5 }),
  "What did we sell the most of this year?": products("highest", { limit: 1 }),
  "Most purchased product this year": products("highest", { limit: 1 }),
  "What isn't selling this year?": products("lowest"),
  "What's not selling in Textiles this year?": products("lowest", {
    category: "Textiles",
  }),
  "Most unpopular product this year": products("lowest", { limit: 1 }),
  "Best sellers by region this year": products("highest", {
    group_by: "region",
  }),
  "Hot products by revenue this year": products("highest", {
    metric: "revenue",
  }),
  "How popular was the Wool Throw this year?": {
    metric: "units",
    period: "this_year",
    product: "Wool Throw",
  },
  "Where are our top sellers this year?": "grouping",
  "Least unpopular product this year": "unsupported",
  "Which product did not sell this year?": "unsupported",
  "What are people not buying this year?": "unsupported",
  "Who are our top sellers this year?": "protected_field",
  "Which customers are buying this year?": "protected_field",
  // How we did.
  "How'd we do last month?": revenue,
  "How did the West do last month?": { ...revenue, region: "West" },
  "How's business?": "period",
  "How did sales go last month?": "metric",
  "How did the Wool Throw do last month?": "metric",
  "How was last month different?": "metric",
  "How will we do next month?": "unsupported",
  "How did our customers do last month?": "protected_field",
  // Everyday words.
  "Busiest month this year": products("highest", {
    group_by: "month",
    limit: 1,
  }),
  "Busiest day this year": "unsupported",
  "Busiest and slowest month this year": "unsupported",
  "How much did Kitchen stuff make last month?": {
    ...revenue,
    category: "Kitchen",
  },
  "How much money came back last month?": "unsupported",
  "Help me with revenue last month": revenue,
};

test("loose wording is read as a person would mean it", () => {
  const questions = Object.keys(expected);
  const found = questions.map((question) => [question, reading(question)]);
  assert.deepEqual(Object.fromEntries(found), expected);
});

test("an answer says when it chose the measure", () => {
  const isAssumed = (question: string) => {
    const decision = groundOnly(question, sampleTools);
    assert(decision.kind === "call", question);
    return decision.assumedMetric === true;
  };
  assert(isAssumed("How did we do last month?"));
  assert(isAssumed("Busiest month this year"));
  assert(!isAssumed("How much did we make last month?"));
  assert(!isAssumed("What's hot this month?"));
  assert(!isAssumed("Busiest month by revenue this year"));
});

test("the last few months are offered with and without this month", () => {
  const decision = groundOnly("Revenue in the last 3 months", sampleTools);
  assert(decision.kind === "clarification");
  assert.deepEqual(
    decision.options.map(({ question }) => reading(question)),
    [
      ["2026-07", "2026-09"],
      ["2026-08", "2026-10"],
    ].map(([start_month, end_month]) => ({
      metric: "revenue",
      period: "custom_months",
      start_month,
      end_month,
    })),
  );
  // The months must survive a question about the measure.
  const both = groundOnly("Sales in the last 3 months", sampleTools);
  assert(both.kind === "clarification");
  assert.equal(both.missing, "metric");
  for (const { question } of both.options)
    assert.match(question, /July 2026 to September 2026/);
});

test("help is given only when the whole question asks for it", () => {
  for (const question of [
    "help",
    "Hi!",
    "Hi there, what can you do?",
    "Thanks!",
    "???",
    "How does this work?",
    "who are you",
    "What products do you have?",
    "How far back does the data go?",
    "how are you?",
  ])
    assert.equal(reading(question), "help", question);
  assert.deepEqual(reading("Hi, what was our revenue last month?"), revenue);
  assert.equal(
    reading("What do you know about our customers?"),
    "protected_field",
  );
  assert.equal(reading("Tell me a joke"), "unsupported");
});

test("help fits the shop, and its examples can be asked as they stand", () => {
  const small = toolsFor({
    products: ["Rye Loaf"],
    categories: ["Bread"],
    regions: [],
    months: ["2024-01", "2024-02"],
  });
  for (const tools of [sampleTools, small]) {
    const decision = groundOnly("help", tools);
    assert(decision.kind === "help");
    assert(decision.questions.length >= 3);
    for (const question of decision.questions)
      assert.equal(groundOnly(question, tools).kind, "call", question);
  }
  const names = groundOnly("What do you sell?", small);
  assert(names.kind === "help");
  assert.equal(names.message, "Products: Rye Loaf. Categories: Bread.");
});
