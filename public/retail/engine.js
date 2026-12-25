// @ts-check
// Answers typed sales queries and applies the disclosure policy.
// The rules are described in docs/planning/CONTRACT.md.
import {
  maxRankedRows,
  minCustomersPerFigure,
  shiftMonth,
} from "./contract.js";

/** @typedef {import("./sales.js").Order} Order */
/** @typedef {import("../../src/contract.ts").QueryArguments} QueryArguments */
/** @typedef {import("../../src/contract.ts").QueryResult} QueryResult */
/** @typedef {{ firstDay: string, today: string }} DateRange The dataset's own first and last day. */
/** @typedef {DateRange & { orders: readonly Order[] }} OrderBook */
/** @typedef {{ start: string, end: string }} Period Inclusive YYYY-MM-DD days. */
/** @typedef {QueryArguments & Required<Pick<QueryArguments, "group_by" | "order">>} RankArguments */

/** The only fields an answer may be grouped by. */
const labelOf = {
  /** @param {Order} order */
  product: (order) => order.product,
  /** @param {Order} order */
  category: (order) => order.category,
  /** @param {Order} order */
  region: (order) => order.region,
  /** @param {Order} order */
  month: (order) => order.day.slice(0, 7),
};

/** @param {string} month YYYY-MM */
function lastDayOf(month) {
  const date = new Date(`${month}-01T00:00:00Z`);
  // Day 0 of the next month is the last day of this one.
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

/**
 * Returns null when the month fields do not fit the period.
 * @param {Pick<QueryArguments, "period" | "start_month" | "end_month">} args
 * @param {DateRange} range
 * @returns {Period | null}
 */
export function resolvePeriod(
  { period, start_month, end_month },
  { firstDay, today },
) {
  /** Whole months, cut off at today. @param {string} first @param {string} last */
  const monthSpan = (first, last) => {
    const lastDay = lastDayOf(last);
    return { start: `${first}-01`, end: lastDay < today ? lastDay : today };
  };
  if (period === "custom_months") {
    if (!start_month || !end_month || start_month > end_month) return null;
    return monthSpan(start_month, end_month);
  }
  if (start_month !== undefined || end_month !== undefined) return null;

  const thisMonth = today.slice(0, 7);
  const january = `${today.slice(0, 4)}-01`;
  switch (period) {
    case "this_month":
      return monthSpan(thisMonth, thisMonth);
    case "last_month": {
      const month = shiftMonth(thisMonth, -1);
      return monthSpan(month, month);
    }
    case "last_quarter": {
      const monthsIntoQuarter = (Number(today.slice(5, 7)) - 1) % 3;
      const quarter = shiftMonth(thisMonth, -monthsIntoQuarter - 3);
      return monthSpan(quarter, shiftMonth(quarter, 2));
    }
    case "this_year":
      return monthSpan(january, thisMonth);
    case "last_year":
      return monthSpan(shiftMonth(january, -12), shiftMonth(january, -1));
    case "all_time":
      return { start: firstDay, end: today };
    default:
      throw new Error("Unsupported period.");
  }
}

/**
 * @param {readonly Order[]} orders
 * @param {Period} period
 * @param {Pick<QueryArguments, "product" | "category" | "region">} filters
 */
export function selectOrders(orders, period, { product, category, region }) {
  return orders.filter(
    (order) =>
      order.day >= period.start &&
      order.day <= period.end &&
      (product === undefined || order.product === product) &&
      (category === undefined || order.category === category) &&
      (region === undefined || order.region === region),
  );
}

/** @param {readonly Order[]} orders @param {QueryArguments["metric"]} metric */
function sumMetric(orders, metric) {
  const sum = orders.reduce(
    (total, { quantity, unitPriceCents }) =>
      total + (metric === "units" ? quantity : quantity * unitPriceCents),
    0,
  );
  // An opened file can hold figures too large for exact arithmetic.
  if (!Number.isSafeInteger(sum)) throw new Error("The figure is not exact.");
  return sum;
}

/**
 * Opened files have no email column. Where names and emails disagree, the
 * smaller count is used, so shared details never make a group look larger.
 * @param {readonly Order[]} orders
 */
function countCustomers(orders) {
  const names = new Set(orders.map((order) => order.customerName));
  if (orders.every((order) => !order.customerEmail)) return names.size;
  const emails = new Set(orders.map((order) => order.customerEmail));
  return Math.min(names.size, emails.size);
}

/** @param {readonly Order[]} orders */
const canRelease = (orders) => countCustomers(orders) >= minCustomersPerFigure;

/** Code-point order, which `<` does not follow for every character. @param {string} a @param {string} b */
function compareLabels(a, b) {
  const left = Array.from(a, (char) => char.codePointAt(0) ?? 0);
  const right = Array.from(b, (char) => char.codePointAt(0) ?? 0);
  const index = left.findIndex((point, i) => point !== right[i]);
  if (index < 0) return left.length - right.length;
  return left[index] - (right[index] ?? -1);
}

/** @param {QueryArguments["metric"]} metric @returns {Pick<QueryResult, "metric" | "value_unit">} */
const describeMetric = (metric) => ({
  metric,
  value_unit: metric === "units" ? "items" : "usd_cents",
});

/** @param {OrderBook} book @param {QueryArguments} args @returns {QueryResult} */
export function totalSales(book, args) {
  const metric = describeMetric(args.metric);
  const period = resolvePeriod(args, book);
  if (!period) {
    return { outcome: "invalid_request", reason: "bad_month_range", ...metric };
  }
  const query = { ...metric, start_day: period.start, end_day: period.end };
  const matching = selectOrders(book.orders, period, args);
  if (!matching.length) return { outcome: "empty", ...query };
  if (!canRelease(matching)) {
    return { outcome: "withheld", reason: "small_group", ...query };
  }
  return { outcome: "ok", ...query, value: sumMetric(matching, args.metric) };
}

/** @param {OrderBook} book @param {RankArguments} args @returns {QueryResult} */
export function rankSales(book, args) {
  const { group_by, order, limit = maxRankedRows } = args;
  if (!Object.hasOwn(labelOf, group_by)) {
    throw new Error("Unsupported grouping.");
  }
  const ranking = { ...describeMetric(args.metric), group_by, order };
  const period = resolvePeriod(args, book);
  if (!period) {
    return {
      outcome: "invalid_request",
      reason: "bad_month_range",
      ...ranking,
    };
  }
  const query = { ...ranking, start_day: period.start, end_day: period.end };

  /** @type {Map<string, Order[]>} */
  const groups = new Map();
  for (const row of selectOrders(book.orders, period, args)) {
    const label = labelOf[group_by](row);
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }
  if (!groups.size) return { outcome: "empty", ...query };

  const released = [...groups].filter(([, rows]) => canRelease(rows));
  if (!released.length) {
    return { outcome: "withheld", reason: "small_group", ...query };
  }
  const direction = order === "highest" ? -1 : 1;
  const rows = released
    .map(([label, rows]) => ({ label, value: sumMetric(rows, args.metric) }))
    .sort(
      (a, b) =>
        direction * (a.value - b.value) || compareLabels(a.label, b.label),
    )
    .slice(0, limit);
  return {
    outcome: "ok",
    ...query,
    rows,
    withheld_groups: groups.size - released.length,
  };
}
