// Measures a known limit of the group-size rule: how many withheld figures can be
// worked out exactly by subtracting one allowed answer from another.
import {
  categories,
  minCustomersPerFigure,
  months,
  products,
  regions,
} from "../public/retail/contract.js";
import { currentDataset } from "../public/retail/dataset.js";
import { totalSales } from "../public/retail/engine.js";

const dataset = currentDataset();

/** Every scope a question can name: a product or category, a region, or both. */
const items = [
  {},
  ...products.map((product) => ({ product })),
  ...categories.map((category) => ({ category })),
];
const scopes = items.flatMap((item) => [
  item,
  ...regions.map((region) => ({ ...item, region })),
]);

const revenue = (scope, first, last) =>
  totalSales(dataset, {
    metric: "revenue",
    period: "custom_months",
    start_month: first,
    end_month: last,
    ...scope,
  });

/** Finds two allowed answers whose difference is exactly one month's figure. */
function recover(scope, index) {
  const month = months[index];
  const pairs = [
    ...months
      .slice(0, index)
      .map((first) => [
        revenue(scope, first, month),
        revenue(scope, first, months[index - 1]),
      ]),
    ...months
      .slice(index + 1)
      .map((last) => [
        revenue(scope, month, last),
        revenue(scope, months[index + 1], last),
      ]),
  ];
  const pair = pairs.find((answers) =>
    answers.every(({ outcome }) => outcome === "ok"),
  );
  return pair && pair[0].value - pair[1].value;
}

let withheld = 0;
let recovered = 0;
let oneCustomer = 0;
for (const scope of scopes)
  for (const [index, month] of months.entries()) {
    if (revenue(scope, month, month).outcome !== "withheld") continue;
    withheld += 1;
    const difference = recover(scope, index);
    if (difference === undefined) continue;
    const rows = dataset.orders.filter(
      (order) =>
        order.day.startsWith(month) &&
        Object.entries(scope).every(([field, name]) => order[field] === name),
    );
    const actual = rows.reduce(
      (sum, { quantity, unitPriceCents }) => sum + quantity * unitPriceCents,
      0,
    );
    if (difference !== actual) throw new Error("The subtraction was wrong.");
    recovered += 1;
    if (new Set(rows.map((order) => order.customerName)).size === 1)
      oneCustomer += 1;
  }

console.log(
  `Monthly figures withheld for fewer than ${minCustomersPerFigure} customers: ${withheld}
Recovered exactly from two allowed answers: ${recovered}
Of those, the spending of a single customer: ${oneCustomer}`,
);
