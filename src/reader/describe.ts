import type { QueryArguments, QueryResult } from "../contract.ts";
import { describeMonth } from "../planner/restate.ts";

const centsPerDollar = 100;
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const items = new Intl.NumberFormat("en-US");

const day = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});
const days = (first: string, last: string) =>
  day.formatRange(new Date(first), new Date(last));

const amount = (value: number, unit: QueryResult["value_unit"]) =>
  unit === "usd_cents"
    ? dollars.format(value / centsPerDollar)
    : `${items.format(value)} ${value === 1 ? "item" : "items"}`;

/** One plain sentence a calling agent can pass on without doing any sums. */
export function describeAnswer(query: QueryArguments, result: QueryResult) {
  const { product, category, region } = query;
  const measure = result.metric === "units" ? "Units sold" : "Revenue";
  const grouped = result.group_by ? ` by ${result.group_by}` : "";
  const scope = [
    product,
    category && `${category} category`,
    region && `${region} region`,
    result.start_day &&
      result.end_day &&
      days(result.start_day, result.end_day),
  ].filter(Boolean);
  const subject = `${measure}${grouped} (${scope.join(", ")})`;

  if (result.outcome === "invalid_request")
    return "That range of months ends before it starts.";
  if (result.outcome === "empty") return `${subject}: no matching sales.`;
  if (result.outcome === "withheld")
    return `${subject}: withheld, because too few customers are behind it.`;
  if (result.value !== undefined)
    return `${subject}: ${amount(result.value, result.value_unit)}.`;

  const rows = (result.rows ?? []).map(({ label, value }) => {
    const name = result.group_by === "month" ? describeMonth(label) : label;
    return `${name} ${amount(value, result.value_unit)}`;
  });
  const hidden = result.withheld_groups
    ? ` ${result.withheld_groups} more withheld, because too few customers are behind them.`
    : "";
  const order = query.limit === 1 ? result.order : `${result.order} first`;
  return `${subject}, ${order}: ${rows.join("; ")}.${hidden}`;
}
