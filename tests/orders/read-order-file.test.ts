import assert from "node:assert/strict";
import { test } from "node:test";
import {
  orderFileLimits,
  orderFileTemplate,
  readOrderFile,
  readOrders,
} from "../../src/orders/read-order-file.ts";

const header =
  "order_id,date,product,category,region,customer,quantity,unit_price";
const secret = "Zelda Secretname";
const row = (changes: Record<string, string> = {}) =>
  Object.values({
    order_id: "1",
    date: "2026-09-14",
    product: "Bowl",
    category: "Kitchen",
    region: "North",
    customer: secret,
    quantity: "2",
    unit_price: "24.00",
    ...changes,
  }).join(",");
const file = (...rows: string[]) => [header, ...rows].join("\n");

test("the template reads cleanly", () => {
  const orders = readOrders(orderFileTemplate);
  assert.equal(orders.length, 2);
  assert.equal(orders[0].unitPriceCents, 2400);
});

test("quotes, CRLF, a BOM, blank lines and reordered or extra columns work", () => {
  const text =
    "\uFEFFNotes,Unit Price,Quantity,Customer,Region,Category,Product,Date,Order-ID\r\n" +
    '"two\nlines","$1,024.50",3,"Smith, ""Jo""",West,Decor,"Vase, tall",2026-02-28,9\r\n\r\n';
  assert.deepEqual(readOrders(text), [
    {
      orderId: "9",
      day: "2026-02-28",
      product: "Vase, tall",
      category: "Decor",
      region: "West",
      customerName: 'Smith, "Jo"',
      customerEmail: "",
      quantity: 3,
      unitPriceCents: 102450,
    },
  ]);
});

test("names differing only in case or spacing are merged", () => {
  const orders = readOrders(
    file(
      row({ product: "Linen Napkin", customer: "A B" }),
      row({ product: "linen  napkin", customer: "a b" }),
    ),
  );
  assert.equal(new Set(orders.map((order) => order.product)).size, 1);
  assert.equal(new Set(orders.map((order) => order.customerName)).size, 1);
});

test("prices keep exact cents", () => {
  for (const [text, cents] of [
    ["0.29", 29],
    ["19.9", 1990],
    ["1.15", 115],
    ["0", 0],
  ] as const)
    assert.equal(
      readOrders(file(row({ unit_price: text })))[0].unitPriceCents,
      cents,
    );
});

test("bad values name the line and column but never repeat the file", () => {
  for (const changes of [
    { date: "2026-02-30" },
    { date: "14/09/2026" },
    { quantity: "-1" },
    { quantity: "1.5" },
    { unit_price: "24.005" },
    { unit_price: "1,2" },
    { unit_price: "free" },
    { unit_price: "£24.00" },
    { product: "" },
    { customer: secret.repeat(9) },
  ]) {
    const [column, value] = Object.entries(changes)[0];
    const text = file(row(), row(changes));
    assert.throws(
      () => readOrders(text),
      (error: Error) => {
        assert.match(error.message, /^Line 3/);
        assert(!error.message.includes(secret));
        if (value) assert(!error.message.includes(value), column);
        return true;
      },
    );
  }
});

test("structural problems are explained", () => {
  assert.throws(() => readOrders(""), /empty/);
  assert.throws(() => readOrders(header), /no orders/);
  assert.throws(() => readOrders("date,product\n1,2"), /Missing columns/);
  assert.throws(() => readOrders(`${header},date\n`), /Repeated columns: date/);
  assert.throws(() => readOrders(file('1,"open')), /never closed/);
});

test("limits are enforced", async () => {
  const many = Array.from({ length: orderFileLimits.products + 1 }, (_, i) =>
    row({ product: `Item ${i}` }),
  );
  assert.throws(() => readOrders(file(...many)), /201 products/);
  assert.throws(
    () =>
      readOrders(
        file(row({ date: "2016-01-01" }), row({ date: "2026-01-01" })),
      ),
    /121 months/,
  );
  await assert.rejects(
    readOrderFile(new Blob([new Uint8Array(orderFileLimits.bytes + 1)])),
    /larger than 10 MB/,
  );
  await assert.rejects(
    readOrderFile(new Blob([new Uint8Array([0xff, 0xfe, 0x41])])),
    /UTF-8/,
  );
});
