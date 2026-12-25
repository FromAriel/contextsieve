import assert from "node:assert/strict";
import { test } from "node:test";
import * as contract from "../../public/retail/contract.js";
import { orders } from "../../public/retail/sales.js";
import { checkSchema } from "../../public/runtime/actions.js";

test("the runtime accepts every action schema", () => {
  for (const action of [contract.totalSales, contract.rankSales]) {
    checkSchema(action.inputSchema);
    checkSchema(action.outputSchema);
  }
});

test("the vocabulary matches the order book", () => {
  const seen = (field) => [...new Set(orders.map((order) => order[field]))];
  assert.deepEqual(seen("product").sort(), [...contract.products].sort());
  assert.deepEqual(seen("category").sort(), [...contract.categories].sort());
  assert.deepEqual(seen("region").sort(), [...contract.regions].sort());
  const months = [...new Set(orders.map((order) => order.day.slice(0, 7)))];
  assert.deepEqual(months.sort(), contract.months);
  assert(orders.every((order) => order.day <= contract.today));
});

test("protected fields are absent from both schemas", () => {
  const text = JSON.stringify([contract.totalSales, contract.rankSales]);
  assert.doesNotMatch(text, /customer|email|order_?id/i);
});
