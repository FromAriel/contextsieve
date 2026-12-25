import assert from "node:assert/strict";
import { test } from "node:test";
import { groundOnly } from "../../src/planner/index.ts";
import { reading, toolsFor } from "./support.ts";

const tools = toolsFor({
  products: [
    "Napkin",
    "Linen Napkin",
    "C++ Mug (12 oz.)",
    "A* Poster [large]",
    "2024 Calendar",
    "Oak Shelf",
    "Pine Shelf",
    "Garden Gloves",
    "Return Address Stamp",
    "Tea Towel",
  ],
  categories: ["Home & Table", "Garden", "Stamps", "Towel Sets"],
  regions: ["New York", "North-East", "Garden"],
  months: ["2023-11", "2023-12", "2024-01", "2024-02"],
});
const productIn = (question: string) => {
  const found = reading(question, tools);
  return typeof found === "string" ? found : found.product;
};

test("names come from the schema, whatever characters they hold", () => {
  const cases: [string, string][] = [
    ["How many napkins did we sell last month?", "Napkin"],
    ["How many linen napkins did we sell last month?", "Linen Napkin"],
    ["How many C++ Mugs (12 oz.) did we sell last month?", "C++ Mug (12 oz.)"],
    ["Revenue from A* Poster [large] last month", "A* Poster [large]"],
    ["How many 2024 Calendars did we sell last month?", "2024 Calendar"],
    [
      "How many return address stamps did we sell last month?",
      "Return Address Stamp",
    ],
  ];
  for (const [question, product] of cases)
    assert.equal(productIn(question), product, question);
});

test("the sample shop's names mean nothing here", () => {
  assert.equal(productIn("How many wool throws last month?"), "unsupported");
  assert.equal(reading("Units in the West last month", tools), "unsupported");
});

test("today is the last month in the schema", () => {
  assert.deepEqual(reading("Revenue in December", tools), {
    metric: "revenue",
    period: "custom_months",
    start_month: "2023-12",
    end_month: "2023-12",
  });
  assert.deepEqual(reading("Revenue in 2023", tools), {
    metric: "revenue",
    period: "last_year",
  });
  assert.equal(reading("Revenue in March", tools), "unsupported");
});

test("a word that fits several names is asked about", () => {
  const optionsFor = (question: string) => {
    const decision = groundOnly(question, tools);
    assert(decision.kind === "clarification", question);
    assert.equal(decision.missing, "mismatch");
    // Every option must settle the question it came from.
    return decision.options.map((option) => {
      const next = groundOnly(option.question, tools);
      assert.equal(next.kind, "call", option.question);
      return option.label;
    });
  };
  assert.deepEqual(optionsFor("How many shelves did we sell last month?"), [
    "Oak Shelf",
    "Pine Shelf",
  ]);
  // The period is missing too, but an option must never pick the shelf.
  assert.deepEqual(optionsFor("How many shelves did we sell?"), [
    "Oak Shelf, last month",
    "Pine Shelf, last month",
  ]);
  // "Garden" is a category and a region here.
  assert.deepEqual(optionsFor("Units sold in Garden last month"), [
    "Garden (category)",
    "Garden (region)",
  ]);
  assert.equal(
    productIn("How many garden gloves did we sell last month?"),
    "Garden Gloves",
  );
  // "Towels" points at a product and a category without naming either.
  assert.deepEqual(optionsFor("How many towels did we sell last month?"), [
    "Tea Towel",
    "Towel Sets",
  ]);
  // A misspelled name could be another product, so it is confirmed.
  assert.deepEqual(optionsFor("How many calednars did we sell last month?"), [
    "2024 Calendar",
  ]);
});

test("a large vocabulary is read quickly and exactly", () => {
  const products = Array.from(
    { length: 200 },
    (_, at) => `Model ${at + 1} Widget`,
  );
  const months = Array.from({ length: 120 }, (_, at) => {
    const month = String((at % 12) + 1).padStart(2, "0");
    return `${2015 + Math.floor(at / 12)}-${month}`;
  });
  const large = toolsFor({
    products,
    categories: ["All"],
    regions: [],
    months,
  });
  const started = performance.now();
  assert.deepEqual(
    reading("How many Model 117 Widgets did we sell in March 2019?", large),
    {
      metric: "units",
      period: "custom_months",
      start_month: "2019-03",
      end_month: "2019-03",
      product: "Model 117 Widget",
    },
  );
  assert.deepEqual(reading("Revenue in 2019", large), {
    metric: "revenue",
    period: "custom_months",
    start_month: "2019-01",
    end_month: "2019-12",
  });
  const decision = groundOnly("Revenue from widgets last month", large);
  assert(decision.kind === "clarification");
  assert.equal(decision.options.length, 4);
  assert(performance.now() - started < 2000);
});
