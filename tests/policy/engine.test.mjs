import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rankSales,
  resolvePeriod,
  totalSales,
} from "../../public/retail/engine.js";
import { order, trio } from "./helpers.mjs";

const sampleRange = { firstDay: "2025-07-01", today: "2026-10-15" };
const total = (orders, args, range = sampleRange) =>
  totalSales(
    { orders, ...range },
    { metric: "units", period: "all_time", ...args },
  );
const rank = (orders, args) =>
  rankSales(
    { orders, ...sampleRange },
    {
      metric: "units",
      period: "all_time",
      group_by: "product",
      order: "highest",
      ...args,
    },
  );
const labels = (result) => result.rows.map((row) => row.label);

// Each period with its first and last day, and the days just outside.
const boundaries = [
  ["this_month", "2026-09-30", "2026-10-01", "2026-10-15", "2026-10-16"],
  ["last_month", "2026-08-31", "2026-09-01", "2026-09-30", "2026-10-01"],
  ["last_quarter", "2026-06-30", "2026-07-01", "2026-09-30", "2026-10-01"],
  ["this_year", "2025-12-31", "2026-01-01", "2026-10-15", "2026-10-16"],
  ["last_year", "2024-12-31", "2025-01-01", "2025-12-31", "2026-01-01"],
  ["all_time", "2025-06-30", "2025-07-01", "2026-10-15", "2026-10-16"],
  [
    ["2026-02", "2026-02"],
    "2026-01-31",
    "2026-02-01",
    "2026-02-28",
    "2026-03-01",
  ],
  [
    ["2025-12", "2026-01"],
    "2025-11-30",
    "2025-12-01",
    "2026-01-31",
    "2026-02-01",
  ],
  [
    ["2026-06", "2026-10"],
    "2026-05-31",
    "2026-06-01",
    "2026-10-15",
    "2026-10-16",
  ],
];
for (const [period, before, start, end, after] of boundaries) {
  test(`${period} includes its first and last day only`, () => {
    const args = Array.isArray(period)
      ? {
          period: "custom_months",
          start_month: period[0],
          end_month: period[1],
        }
      : { period };
    const orders = [
      ...trio({ day: before, quantity: 1000 }),
      ...trio({ day: start, quantity: 1 }),
      ...trio({ day: end, quantity: 10 }),
      ...trio({ day: after, quantity: 1000 }),
    ];
    assert.deepEqual(total(orders, args), {
      outcome: "ok",
      metric: "units",
      value_unit: "items",
      start_day: start,
      end_day: end,
      value: 33,
    });
  });
}

test("revenue multiplies quantity by price in cents", () => {
  const orders = [
    order("ann", { quantity: 2, unitPriceCents: 1250 }),
    order("ben", { quantity: 3, unitPriceCents: 99 }),
    order("cat", { quantity: 1, unitPriceCents: 1 }),
  ];
  const result = total(orders, { metric: "revenue" });
  assert.equal(result.value, 2798);
  assert.equal(result.value_unit, "usd_cents");
});

test("combined filters must all match", () => {
  const bowl = { product: "Blue Ceramic Bowl", category: "Kitchen" };
  const orders = [
    ...trio({ ...bowl, region: "East", quantity: 2 }),
    ...trio({ ...bowl, region: "West", quantity: 50 }),
    ...trio({ ...bowl, region: "East", quantity: 50, day: "2026-10-01" }),
    ...trio({
      product: "Oak Cutting Board",
      category: "Kitchen",
      region: "East",
      quantity: 50,
    }),
  ];
  const filters = { ...bowl, region: "East", period: "last_quarter" };
  assert.equal(total(orders, filters).value, 6);
  assert.deepEqual(rank(orders, { ...filters, group_by: "month" }).rows, [
    { label: "2026-08", value: 6 },
  ]);
  assert.equal(
    total(orders, { ...filters, category: "Decor" }).outcome,
    "empty",
  );
});

test("no matching orders is empty and carries no figures", () => {
  const query = {
    metric: "units",
    value_unit: "items",
    start_day: "2025-07-01",
    end_day: "2026-10-15",
  };
  assert.deepEqual(total([], {}), { outcome: "empty", ...query });
  assert.deepEqual(rank([], {}), {
    outcome: "empty",
    ...query,
    group_by: "product",
    order: "highest",
  });
});

test("a total needs three different customers, not three orders", () => {
  const orders = [order("ann"), order("ann"), order("ben"), order("ben")];
  assert.deepEqual(total(orders, {}), {
    outcome: "withheld",
    reason: "small_group",
    metric: "units",
    value_unit: "items",
    start_day: "2025-07-01",
    end_day: "2026-10-15",
  });
  assert.equal(total([...orders, order("cat")], {}).value, 5);
});

test("customers are counted within the matching orders", () => {
  const orders = [
    order("ann", { region: "East" }),
    order("ben", { region: "East" }),
    order("cat", { region: "West" }),
  ];
  assert.equal(total(orders, {}).outcome, "ok");
  assert.equal(total(orders, { region: "East" }).outcome, "withheld");
});

test("a ranking leaves out small groups and counts them", () => {
  const orders = [
    ...trio({ region: "North", quantity: 2 }),
    ...trio({ region: "South", quantity: 1 }),
    order("ann", { region: "East", quantity: 500 }),
    order("ann", { region: "West", quantity: 1 }),
    order("ben", { region: "West", quantity: 1 }),
  ];
  const result = rank(orders, { group_by: "region", limit: 1 });
  assert.deepEqual(result, {
    outcome: "ok",
    metric: "units",
    value_unit: "items",
    group_by: "region",
    order: "highest",
    start_day: "2025-07-01",
    end_day: "2026-10-15",
    rows: [{ label: "North", value: 6 }],
    withheld_groups: 2,
  });
});

test("a ranking with only small groups is withheld", () => {
  const orders = [
    order("ann", { region: "North" }),
    order("ben", { region: "South" }),
    order("cat", { region: "East" }),
  ];
  assert.deepEqual(rank(orders, { group_by: "region" }), {
    outcome: "withheld",
    reason: "small_group",
    metric: "units",
    value_unit: "items",
    group_by: "region",
    order: "highest",
    start_day: "2025-07-01",
    end_day: "2026-10-15",
  });
});

test("ties sort by label in both orderings", () => {
  const orders = [
    ...trio({ region: "West", quantity: 2 }),
    ...trio({ region: "South", quantity: 1 }),
    ...trio({ region: "East", quantity: 2 }),
    ...trio({ region: "North", quantity: 1 }),
  ];
  const query = { group_by: "region" };
  assert.deepEqual(labels(rank(orders, query)), [
    "East",
    "West",
    "North",
    "South",
  ]);
  assert.deepEqual(labels(rank(orders, { ...query, order: "lowest" })), [
    "North",
    "South",
    "East",
    "West",
  ]);
  assert.deepEqual(labels(rank(orders, { ...query, limit: 1 })), ["East"]);
});

test("the ranking measure follows the metric", () => {
  const orders = [
    ...trio({ region: "North", quantity: 9, unitPriceCents: 1 }),
    ...trio({ region: "South", quantity: 1, unitPriceCents: 1000 }),
  ];
  const query = { group_by: "region" };
  assert.deepEqual(labels(rank(orders, query)), ["North", "South"]);
  assert.deepEqual(rank(orders, { ...query, metric: "revenue" }).rows, [
    { label: "South", value: 3000 },
    { label: "North", value: 27 },
  ]);
});

test("a ranking returns ten rows unless a limit is given", () => {
  const months = [
    ...["07", "08", "09", "10", "11", "12"].map((month) => `2025-${month}`),
    ...["01", "02", "03", "04", "05", "06"].map((month) => `2026-${month}`),
  ];
  const orders = months.flatMap((month) => trio({ day: `${month}-05` }));
  const query = { group_by: "month" };
  assert.deepEqual(labels(rank(orders, query)), months.slice(0, 10));
  assert.equal(rank(orders, { ...query, limit: 3 }).rows.length, 3);
});

test("months must fit the period", () => {
  const start_month = "2026-03";
  const end_month = "2026-05";
  const bad = [
    { period: "custom_months" },
    { period: "custom_months", start_month },
    { period: "custom_months", end_month },
    {
      period: "custom_months",
      start_month: end_month,
      end_month: start_month,
    },
    { period: "last_month", start_month },
    { period: "this_year", end_month },
    { period: "all_time", start_month, end_month },
  ];
  for (const args of bad) {
    const shared = {
      outcome: "invalid_request",
      reason: "bad_month_range",
      metric: "units",
      value_unit: "items",
    };
    assert.equal(resolvePeriod(args, sampleRange), null);
    assert.deepEqual(total(trio(), args), shared);
    assert.deepEqual(rank(trio(), args), {
      ...shared,
      group_by: "product",
      order: "highest",
    });
  }
});

test("periods follow the dataset's own first day and today", () => {
  const days = (range, args) => {
    const { start, end } = resolvePeriod(args, range);
    return [start, end];
  };
  const cases = [
    // In the first quarter, the last quarter is in the year before.
    [
      { firstDay: "2023-11-20", today: "2024-02-29" },
      {
        this_month: ["2024-02-01", "2024-02-29"],
        last_month: ["2024-01-01", "2024-01-31"],
        last_quarter: ["2023-10-01", "2023-12-31"],
        this_year: ["2024-01-01", "2024-02-29"],
        last_year: ["2023-01-01", "2023-12-31"],
        all_time: ["2023-11-20", "2024-02-29"],
      },
    ],
    [
      { firstDay: "2020-03-09", today: "2025-01-01" },
      {
        this_month: ["2025-01-01", "2025-01-01"],
        last_month: ["2024-12-01", "2024-12-31"],
        last_quarter: ["2024-10-01", "2024-12-31"],
        this_year: ["2025-01-01", "2025-01-01"],
        last_year: ["2024-01-01", "2024-12-31"],
        all_time: ["2020-03-09", "2025-01-01"],
      },
    ],
    [
      { firstDay: "2022-06-30", today: "2022-06-30" },
      {
        last_quarter: ["2022-01-01", "2022-03-31"],
        all_time: ["2022-06-30", "2022-06-30"],
      },
    ],
    [
      { firstDay: "2021-01-01", today: "2021-12-31" },
      { last_quarter: ["2021-07-01", "2021-09-30"] },
    ],
  ];
  for (const [range, periods] of cases) {
    for (const [period, expected] of Object.entries(periods)) {
      assert.deepEqual(days(range, { period }), expected, period);
    }
  }
  assert.deepEqual(
    days(cases[0][0], {
      period: "custom_months",
      start_month: "2023-11",
      end_month: "2024-02",
    }),
    ["2023-11-01", "2024-02-29"],
  );
});

test("customers are counted by name when there are no emails", () => {
  const blank = { customerEmail: "" };
  const orders = [order("ann", blank), order("ben", blank)];
  assert.equal(total(orders, {}).outcome, "withheld");
  assert.equal(total([...orders, order("cat", blank)], {}).outcome, "ok");
});

test("a shared name or email never makes a group look larger", () => {
  const sameName = trio({ customerName: "Person ann" });
  const sameEmail = trio({ customerEmail: "ann@example.com" });
  const someBlank = [
    order("ann"),
    order("ben", { customerEmail: "" }),
    order("cat", { customerEmail: "" }),
  ];
  for (const orders of [sameName, sameEmail, someBlank]) {
    assert.equal(total(orders, {}).outcome, "withheld");
  }
});

test("ties use code points, not UTF-16 units", () => {
  // U+FF21 comes before U+1F33F, but its UTF-16 unit is larger.
  const names = ["\u{1F33F} Fern", "\uFF21 Fern", "Fern", "Fern Pot"];
  const orders = names.flatMap((product) => trio({ product }));
  assert.deepEqual(labels(rank(orders, {})), [
    "Fern",
    "Fern Pot",
    "\uFF21 Fern",
    "\u{1F33F} Fern",
  ]);
});

test("the engine itself refuses unknown periods and groupings", () => {
  assert.throws(() => total(trio(), { period: "yesterday" }), /period/);
  for (const group_by of ["customerEmail", "orderId", "constructor"]) {
    assert.throws(() => rank(trio(), { group_by }), /Unsupported grouping/);
  }
});
