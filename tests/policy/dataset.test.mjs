import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import * as contract from "../../public/retail/contract.js";
import {
  currentDataset,
  openDataset,
  useSampleDataset,
} from "../../public/retail/dataset.js";
import { checkSchema } from "../../public/runtime/actions.js";
import { readOrders } from "../../src/orders/read-order-file.ts";
import { openShop, order, trio } from "./helpers.mjs";
import { sweep } from "./sweep.mjs";

afterEach(() => useSampleDataset());

const plants = [
  ["Tall Fern", "Leafy", "Harbor"],
  ["Moss Ball", "Leafy", "Hill"],
  ["Red Cactus", "Dry", "Harbor"],
  ["Desert Rose", "Dry", "Valley"],
];
// No orders in December, and quarters that cross a year end.
const days = ["2023-11-20", "2023-11-30", "2024-01-09", "2024-02-29"];

/** A made-up owner file, read the way the page reads it. */
function plantOrders() {
  const lines = [
    "order_id,date,product,category,region,customer,quantity,unit_price",
  ];
  for (let i = 0; i < 48; i += 1) {
    const [product, category, region] = plants[i % 4];
    const day = days[Math.floor(i / 4) % 4];
    // Desert Rose has two customers however many orders it gets.
    const buyer = product === "Desert Rose" ? i % 8 : Math.floor(i / 4) % 11;
    lines.push(
      `PLANT-${i},${day},${product},${category},${region},Buyer <${buyer}>,${(i % 5) + 1},${i}.25`,
    );
  }
  return readOrders(lines.join("\n"));
}
const plantVocabulary = {
  products: ["Desert Rose", "Moss Ball", "Red Cactus", "Tall Fern"],
  categories: ["Dry", "Leafy"],
  regions: ["Harbor", "Hill", "Valley"],
  months: ["2023-11", "2023-12", "2024-01", "2024-02"],
};
const enumsOf = (shop) => {
  const { product, category, region, start_month, end_month } =
    shop.catalog[1].inputSchema.properties;
  assert.deepEqual(start_month.enum, end_month.enum);
  return {
    products: product.enum,
    categories: category.enum,
    regions: region.enum,
    months: start_month.enum,
  };
};
const sampleVocabulary = {
  products: contract.products,
  categories: contract.categories,
  regions: contract.regions,
  months: contract.months,
};
const allUnits = { metric: "units", period: "all_time" };

test("opening orders returns a summary with no customer data", () => {
  assert.deepEqual(openDataset(plantOrders()), {
    orderCount: 48,
    firstDay: "2023-11-20",
    lastDay: "2024-02-29",
    products: 4,
    categories: 2,
    regions: 3,
  });
  assert.deepEqual(useSampleDataset(), {
    orderCount: 900,
    firstDay: "2025-07-01",
    lastDay: "2026-10-15",
    products: 8,
    categories: 4,
    regions: 4,
  });
});

test("the schemas follow the dataset, there and back", () => {
  assert.deepEqual(enumsOf(openShop()), sampleVocabulary);
  openDataset(plantOrders());
  const shop = openShop();
  assert.deepEqual(enumsOf(shop), plantVocabulary);
  assert.throws(
    () => shop.prepare("total_sales", { ...allUnits, product: "Wool Throw" }),
    /Invalid arguments\.product/,
  );
  useSampleDataset();
  assert.deepEqual(enumsOf(openShop()), sampleVocabulary);
});

test("registered actions keep the dataset they started with", async () => {
  const ask = async (shop) => (await shop.call("total_sales", allUnits)).result;
  const sampleShop = openShop();
  const before = await ask(sampleShop);

  openDataset(plantOrders());
  const plantShop = openShop();
  const plantTotal = await ask(plantShop);
  assert.equal(plantTotal.start_day, "2023-11-20");
  assert.equal(plantTotal.end_day, "2024-02-29");
  assert.notEqual(plantTotal.value, before.value);
  assert.deepEqual(await ask(sampleShop), before);

  openDataset(trio({ quantity: 7 }));
  assert.equal((await ask(openShop())).value, 21);
  assert.deepEqual(await ask(plantShop), plantTotal);
  assert.deepEqual(await ask(sampleShop), before);

  useSampleDataset();
  assert.deepEqual(await ask(openShop()), before);
  assert.deepEqual(await ask(plantShop), plantTotal);
});

test("later changes by the caller have no effect", async () => {
  const orders = trio({ quantity: 2, note: "call Ann" });
  openDataset(orders);
  const shop = openShop();
  orders[0].quantity = 1000;
  orders.push(...trio({ quantity: 1000 }));
  const { result } = await shop.call("total_sales", allUnits);
  assert.equal(result.value, 6);
  const [stored] = currentDataset().orders;
  assert.throws(() => (stored.quantity = 5), TypeError);
  assert.throws(() => currentDataset().orders.push(stored), TypeError);
  assert(!("note" in stored));
});

test("orders that cannot be used leave the dataset unchanged", () => {
  openDataset(plantOrders());
  const before = currentDataset();
  assert.throws(() => openDataset([]), /no orders/);
  for (const day of ["1999-01-01", "9999-12-31"]) {
    assert.throws(
      () => openDataset([order("ann"), order("ben", { day })]),
      /^Error: The orders span more than 120 months\.$/,
    );
  }
  assert.equal(currentDataset(), before);
});

test("the largest allowed vocabulary still registers", async () => {
  const name = (kind, i) => `${kind} ${i} `.padEnd(80, "x");
  const orders = Array.from({ length: 600 }, (_, i) =>
    order(`c${i % 9}`, {
      product: name("p", i % 200),
      category: name("c", i % 50),
      region: name("r", i % 50),
      day: `${2015 + Math.floor((i % 120) / 12)}-${String((i % 12) + 1).padStart(2, "0")}-15`,
    }),
  );
  openDataset(orders);
  const shop = openShop();
  for (const action of shop.catalog) checkSchema(action.inputSchema);
  const receipt = await shop.call("rank_sales", {
    ...allUnits,
    group_by: "product",
    order: "highest",
  });
  assert.equal(receipt.result.rows.length, 10);
});

test("no answer over an opened file exposes a customer or small group", async () => {
  const orders = plantOrders();
  openDataset(orders);
  await sweep(openShop(), {
    orders,
    vocabulary: plantVocabulary,
    periodDays: {
      this_month: ["2024-02-01", "2024-02-29"],
      last_month: ["2024-01-01", "2024-01-31"],
      last_quarter: ["2023-10-01", "2023-12-31"],
      this_year: ["2024-01-01", "2024-02-29"],
      last_year: ["2023-01-01", "2023-12-31"],
      all_time: ["2023-11-20", "2024-02-29"],
    },
  });
});
