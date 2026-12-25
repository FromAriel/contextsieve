import assert from "node:assert/strict";
import { test } from "node:test";
import { createActions } from "../../public/retail/actions.js";
import { askSales } from "../../public/retail/contract.js";
import { currentDataset } from "../../public/retail/dataset.js";
import { totalSales } from "../../public/retail/engine.js";
import { orders } from "../../public/retail/sales.js";
import {
  ActionRegistry,
  checkSchema,
  validateData,
} from "../../public/runtime/actions.js";
import * as bridge from "../../public/bridge/bridge-actions.js";

const actions = createActions(currentDataset(), { availability: "local-only" });
const { execute } = actions.find(({ name }) => name === "ask_sales");
/** Asks as the runtime does, which checks both sides against the schemas. */
function ask(question) {
  validateData(askSales.inputSchema, { question });
  const reply = JSON.parse(JSON.stringify(execute({ question })));
  validateData(askSales.outputSchema, reply, "result");
  return reply;
}

test("the runtime accepts the ask_sales schemas", () => {
  checkSchema(askSales.inputSchema);
  checkSchema(askSales.outputSchema);
});

test("a plain question gets the same figure as the typed query", () => {
  const reply = ask("How many units of Blue Ceramic Bowl sold last quarter?");
  assert.equal(reply.status, "answered");
  assert.equal(reply.action, "total_sales");
  assert.deepEqual(reply.result, totalSales(currentDataset(), reply.query));
  assert(reply.message.includes(`${reply.result.value} items`), reply.message);
});

test("money is written in dollars, and small groups are counted only", () => {
  const reply = ask("Rank the products by revenue this month.");
  assert.equal(reply.action, "rank_sales");
  const [first] = reply.result.rows;
  const dollars = (first.value / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  assert(reply.message.includes(`${first.label} ${dollars}`), reply.message);
  assert(reply.result.withheld_groups > 0);
  assert.match(reply.message, /more withheld/);
});

test("an unclear question gets a question and complete suggestions", () => {
  const reply = ask("What was the best product last quarter?");
  assert.equal(reply.status, "needs_detail");
  assert.equal(reply.result, undefined);
  assert(reply.suggestions.length > 0);
  for (const suggestion of reply.suggestions)
    assert.equal(ask(suggestion).status, "answered", suggestion);
});

test("a call for help gets examples, and an assumed measure is stated", () => {
  const help = ask("What can you do?");
  assert.equal(help.status, "help");
  assert.equal(help.result, undefined);
  for (const suggestion of help.suggestions)
    assert.equal(ask(suggestion).status, "answered", suggestion);
  const loose = ask("How did we do last month?");
  assert.equal(loose.query.metric, "revenue");
  assert.match(loose.message, /didn't name a measure, so this is revenue/);
});

test("customers are declined, and strange wording is told apart", () => {
  const customers = ask("Which customers bought the Wool Throw?");
  assert.equal(customers.status, "declined");
  assert.equal(customers.reason, "protected_field");
  const strange = ask("How many units of Wool Throw flibbered last quarter?");
  assert.equal(strange.reason, "not_understood");
});

test("no reply holds a customer or an order number", () => {
  const replies = JSON.stringify(
    [
      "Rank the products by revenue this month.",
      "Which customers bought the Wool Throw?",
      `What did ${orders[0].customerName} buy?`,
      `Show order ${orders[0].orderId}`,
    ].map(ask),
  );
  for (const { customerName, customerEmail, orderId } of orders)
    for (const secret of [customerName, customerEmail, orderId])
      assert(!replies.includes(secret));
});

test("the bridge shares only reads, under the page's own names", () => {
  const registry = new ActionRegistry();
  const scope = { base: "https://shop.example", network: "retail" };
  bridge.registerActions({
    register: (definition) => registry.register(scope, definition),
  });
  const shared = [...registry.entries.values()];
  assert.deepEqual(
    shared.map(({ name }) => name).sort(),
    actions.map(({ name }) => name).sort(),
  );
  for (const { effect, availability, callerOrigins } of shared) {
    assert.equal(effect, "read");
    assert.equal(availability, "bridge");
    assert.deepEqual(callerOrigins, ["*"]);
  }
});
