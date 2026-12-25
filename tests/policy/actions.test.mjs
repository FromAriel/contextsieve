import assert from "node:assert/strict";
import { test } from "node:test";
import * as contract from "../../public/retail/contract.js";
import { orders } from "../../public/retail/sales.js";
import { validateData } from "../../public/runtime/actions.js";
import { openShop, order, shopWith, trio } from "./helpers.mjs";
import { sweep } from "./sweep.mjs";

const shop = openShop();
const totalArgs = { metric: "units", period: "last_quarter" };
const rankArgs = { ...totalArgs, group_by: "product", order: "highest" };
const definitions = {
  total_sales: contract.totalSales,
  rank_sales: contract.rankSales,
};

test("all three actions are registered as local reads", () => {
  assert.deepEqual(
    shop.catalog.map(({ name, effect, availability }) => [
      name,
      effect,
      availability,
    ]),
    [
      ["total_sales", "read", "local-only"],
      ["rank_sales", "read", "local-only"],
      ["ask_sales", "read", "local-only"],
    ],
  );
});

test("undeclared fields are rejected before any data is read", () => {
  for (const field of [
    "customerEmail",
    "customerName",
    "orderId",
    "customer_email",
    "day",
  ]) {
    for (const [name, args] of [
      ["total_sales", totalArgs],
      ["rank_sales", rankArgs],
    ]) {
      assert.throws(
        () => shop.prepare(name, { ...args, [field]: "x" }),
        new RegExp(`Unexpected arguments\\.${field}`),
      );
    }
  }
  assert.throws(
    () => shop.prepare("total_sales", rankArgs),
    /Unexpected arguments\.group_by/,
  );
});

test("unknown values, protected groupings and bad limits are rejected", () => {
  const bad = [
    { metric: "profit" },
    { period: "yesterday" },
    { product: "Red Bowl" },
    { product: "blue ceramic bowl" },
    { category: "Garden" },
    { region: "Central" },
    { period: "custom_months", start_month: "2025-06", end_month: "2025-08" },
    { period: "custom_months", start_month: "2026-09", end_month: "2026-11" },
    { group_by: "customerEmail" },
    { group_by: "customerName" },
    { group_by: "orderId" },
    { order: "random" },
    { limit: 0 },
    { limit: 11 },
    { limit: 1.5 },
    { limit: "3" },
  ];
  for (const change of bad) {
    assert.throws(
      () => shop.prepare("rank_sales", { ...rankArgs, ...change }),
      /^Error: Invalid arguments\./,
      JSON.stringify(change),
    );
  }
  for (const limit of [1, 10])
    shop.prepare("rank_sales", { ...rankArgs, limit });
});

test("required fields cannot be left out", () => {
  for (const field of Object.keys(rankArgs)) {
    const { [field]: _, ...rest } = rankArgs;
    assert.throws(() => shop.prepare("rank_sales", rest), /Missing arguments/);
  }
});

test("every outcome reaches the receipt in the declared shape", async () => {
  const fixture = shopWith([
    ...trio(),
    order("ann", { region: "East" }),
    order("ann", { region: "West", day: "2026-06-30" }),
    order("ann", { region: "West", day: "2026-10-01" }),
  ]);
  const cases = [
    [{}, "ok"],
    [{ region: "West" }, "empty"],
    [{ region: "East" }, "withheld"],
    [{ start_month: "2026-07" }, "invalid_request"],
  ];
  for (const [change, outcome] of cases) {
    for (const [name, args] of [
      ["total_sales", totalArgs],
      ["rank_sales", rankArgs],
    ]) {
      const receipt = await fixture.call(name, { ...args, ...change });
      assert.equal(receipt.status, "succeeded");
      assert.equal(receipt.result.outcome, outcome);
      validateData(definitions[name].outputSchema, receipt.result);
    }
  }
});

test("a failure does not reveal order data", async () => {
  // Too large to add up exactly, so the engine gives no figure.
  const huge = { quantity: 9_999_999, unitPriceCents: 999_999_999 };
  const receipt = await shopWith(trio(huge)).call("total_sales", {
    metric: "revenue",
    period: "all_time",
  });
  assert.equal(receipt.status, "unknown");
  assert.equal(receipt.error, "The sales query could not be completed.");
  assert(!("result" in receipt));
});

test("no answer over the sample exposes a customer or small group", () =>
  sweep(shop, {
    orders,
    vocabulary: contract,
    periodDays: {
      this_month: ["2026-10-01", "2026-10-15"],
      last_month: ["2026-09-01", "2026-09-30"],
      last_quarter: ["2026-07-01", "2026-09-30"],
      this_year: ["2026-01-01", "2026-10-15"],
      last_year: ["2025-01-01", "2025-12-31"],
      all_time: ["2025-07-01", "2026-10-15"],
    },
  }));
