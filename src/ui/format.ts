import type {
  Grouping,
  Metric,
  QueryArguments,
  QueryResult,
} from "../contract";

const locale = "en-US";
const money = new Intl.NumberFormat(locale, {
  style: "currency",
  currency: "USD",
});
const whole = new Intl.NumberFormat(locale);
const fullDate = new Intl.DateTimeFormat(locale, {
  dateStyle: "long",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat(locale, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const periodNames: Record<string, string> = {
  this_month: "This month so far",
  last_month: "Last month",
  last_quarter: "Last quarter",
  this_year: "This year so far",
  last_year: "Last year",
  all_time: "All time",
};

const plurals: Record<Grouping, string> = {
  product: "products",
  category: "categories",
  region: "regions",
  month: "months",
};

export const formatDay = (day: string) =>
  fullDate.format(new Date(`${day}T00:00:00Z`));

export const formatMonth = (month: string) =>
  monthName.format(new Date(`${month}-01T00:00:00Z`));

export const formatCount = (value: number) => whole.format(value);

export const formatValue = (value: number, unit: QueryResult["value_unit"]) =>
  unit === "usd_cents" ? money.format(value / 100) : whole.format(value);

/** The words that follow a figure, such as "items sold". */
export const unitWords = (value: number, metric: Metric) =>
  metric === "revenue" ? "revenue" : value === 1 ? "item sold" : "items sold";

export const metricName = (metric: Metric) =>
  metric === "revenue" ? "Revenue, in US dollars" : "Items sold";

export const groupName = (grouping: Grouping, count = 1) =>
  count === 1 ? grouping : plurals[grouping];

export const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

export const groupLabel = (label: string, grouping?: Grouping) =>
  grouping === "month" && /^\d{4}-\d{2}$/.test(label)
    ? formatMonth(label)
    : label;

/** Inclusive days. The year is said once when both share it. */
export function daySpan(start: string, end: string) {
  if (start === end) return formatDay(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const first = formatDay(start);
  return `${sameYear ? first.replace(/, \d{4}$/, "") : first} to ${formatDay(end)}`;
}

export function dateRange({ start_day: start, end_day: end }: QueryResult) {
  if (!start || !end) return "";
  return daySpan(start, end);
}

export function periodName(query: QueryArguments) {
  const { period, start_month: start, end_month: end } = query;
  if (period !== "custom_months") return periodNames[period] ?? period;
  if (!start || !end) return "Named months";
  return start === end
    ? formatMonth(start)
    : `${formatMonth(start)} to ${formatMonth(end)}`;
}

/** Said when a period opens before the order book does. */
export function coverageNote(
  { start_day: start }: QueryResult,
  firstDay: string,
) {
  return start && start < firstDay
    ? `The order book starts on ${formatDay(firstDay)}.`
    : "";
}

export function filterNames(query: QueryArguments) {
  const names = [query.product, query.category].filter(Boolean);
  if (query.region) names.push(`${query.region} region`);
  return names.length ? names.join(", ") : "Whole shop";
}

export function groupingName({ group_by, order, limit }: QueryArguments) {
  if (!group_by) return "One total";
  const direction = order === "lowest" ? "lowest" : "highest";
  if (limit === 1) return `The ${direction} ${group_by}`;
  const count = limit ? `, ${direction} ${limit}` : `, ${direction} first`;
  return `By ${group_by}${count}`;
}

export function formatDuration(milliseconds: number) {
  return milliseconds < 1000
    ? `${Math.round(milliseconds)} ms`
    : `${(milliseconds / 1000).toFixed(1)} s`;
}
