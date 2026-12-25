import assert from "node:assert/strict";
import {
  defineActions,
  groupings,
  metrics,
  orderings,
} from "../../public/retail/contract.js";
import { validateData } from "../../public/runtime/actions.js";

// A second, deliberately plain implementation to check the engine against.
/** Group label to its figure and customers. */
function tally(orders, periodDays, args) {
  const [start, end] = periodDays[args.period] ?? [
    `${args.start_month}-01`,
    `${args.end_month}-31`,
  ];
  const groups = new Map();
  for (const row of orders) {
    if (row.day < start || row.day > end) continue;
    if (args.product && row.product !== args.product) continue;
    if (args.category && row.category !== args.category) continue;
    if (args.region && row.region !== args.region) continue;
    let label = "all";
    if (args.group_by === "month") label = row.day.substring(0, 7);
    else if (args.group_by) label = row[args.group_by];
    if (!groups.has(label)) {
      groups.set(label, { value: 0, customers: new Set() });
    }
    const group = groups.get(label);
    group.value +=
      args.metric === "units"
        ? row.quantity
        : row.quantity * row.unitPriceCents;
    group.customers.add(row.customerName);
  }
  return groups;
}

function checkAgainstTally(groups, args, result) {
  const large = [...groups.keys()].filter(
    (label) => groups.get(label).customers.size >= 3,
  );
  const figures =
    result.rows ??
    ("value" in result ? [{ label: "all", value: result.value }] : []);
  for (const { label, value } of figures) {
    assert(groups.get(label).customers.size >= 3, "a small group was released");
    assert.equal(value, groups.get(label).value);
  }
  if (!groups.size) return assert.equal(result.outcome, "empty");
  if (!large.length) return assert.equal(result.outcome, "withheld");
  assert.equal(result.outcome, "ok");
  if (!args.group_by) return assert.equal(figures.length, 1);
  assert.equal(result.withheld_groups, groups.size - large.length);
  const sign = args.order === "highest" ? 1 : -1;
  const expected = large
    .sort()
    .sort((a, b) => sign * (groups.get(b).value - groups.get(a).value))
    .slice(0, args.limit ?? 10);
  assert.deepEqual(
    figures.map((row) => row.label),
    expected,
  );
}

function* validQueries({ products, categories, regions, months }, periodDays) {
  const relative = Object.keys(periodDays).map((period) => ({ period }));
  const ranges = months.flatMap((start_month, i) =>
    months.slice(i).map((end_month) => ({
      period: "custom_months",
      start_month,
      end_month,
    })),
  );
  const singles = ranges.filter(
    (range) => range.start_month === range.end_month,
  );
  const items = [
    {},
    ...products.map((product) => ({ product })),
    ...categories.map((category) => ({ category })),
    ...categories.map((category) => ({ product: products[0], category })),
  ];
  const areas = regions.map((region) => ({ region }));
  for (const metric of metrics) {
    for (const range of ranges) yield { metric, ...range };
    for (const month of singles) {
      for (const filter of [...items, ...areas]) {
        yield { metric, ...month, ...filter };
      }
    }
    for (const period of relative) {
      for (const item of items) {
        for (const area of [{}, ...areas]) {
          yield { metric, ...period, ...item, ...area };
        }
      }
    }
  }
}

/**
 * Asks a broad set of valid questions and checks every receipt for exact
 * figures, large enough groups and protected values.
 */
export async function sweep(shop, { orders, vocabulary, periodDays }) {
  const { totalSales, rankSales } = defineActions(vocabulary);
  const schemas = {
    total_sales: totalSales.outputSchema,
    rank_sales: rankSales.outputSchema,
  };
  const protectedValues = new Set(
    orders
      .flatMap((row) => [row.orderId, row.customerName, row.customerEmail])
      .filter(Boolean)
      .map((value) => value.toLowerCase()),
  );
  // Many answers repeat, so each distinct text is searched once.
  const texts = new Set();
  const seen = {};

  async function check(name, args) {
    const receipt = await shop.call(name, args);
    assert.equal(receipt.status, "succeeded");
    validateData(schemas[name], receipt.result);
    checkAgainstTally(tally(orders, periodDays, args), args, receipt.result);
    for (const text of JSON.stringify(receipt)
      .toLowerCase()
      .split(/[{}[\],]/))
      texts.add(text);
    const key = `${name} ${receipt.result.outcome}`;
    seen[key] = (seen[key] ?? 0) + 1;
  }

  let step = 0;
  for (const args of validQueries(vocabulary, periodDays)) {
    await check("total_sales", args);
    for (const group_by of groupings) {
      for (const order of orderings) {
        // Cycle through no limit and 1 to 10 rather than trying each one.
        const limit = step++ % 11;
        await check("rank_sales", {
          ...args,
          group_by,
          order,
          ...(limit && { limit }),
        });
      }
    }
  }

  const everything = [...texts].join("\n");
  for (const value of protectedValues) {
    assert(!everything.includes(value), "a protected value was released");
  }
  // The sweep means little unless it reaches every outcome.
  for (const name of Object.keys(schemas)) {
    for (const outcome of ["ok", "empty", "withheld"]) {
      assert(seen[`${name} ${outcome}`] > 0, `${name} was never ${outcome}`);
    }
  }
}
