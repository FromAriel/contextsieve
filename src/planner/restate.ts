import type { ActionName, QueryArguments } from "../contract.ts";
import { monthNames } from "./wording.ts";

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" ");

const plurals = {
  product: "products",
  category: "categories",
  region: "regions",
  month: "months",
} as const;
const ends = { highest: "top", lowest: "bottom" } as const;
const measures = { units: "units sold", revenue: "revenue" } as const;

export function describeMonth(label: string) {
  const [year, month] = label.split("-");
  return `${capitalize(monthNames[Number(month) - 1] ?? "")} ${year}`;
}

function describeRange({
  start_month = "",
  end_month = "",
}: Partial<QueryArguments>) {
  return start_month === end_month
    ? describeMonth(start_month)
    : `${describeMonth(start_month)} to ${describeMonth(end_month)}`;
}

/** The period as a short label, such as "last month" or "March 2026". */
export function describePeriod(facts: Partial<QueryArguments>) {
  return facts.period === "custom_months"
    ? describeRange(facts)
    : (facts.period ?? "").replaceAll("_", " ");
}

function periodPhrase(facts: QueryArguments) {
  if (facts.period === "all_time") return "over all time";
  if (facts.period !== "custom_months") return describePeriod(facts);
  const lead = facts.start_month === facts.end_month ? "in" : "from";
  return `${lead} ${describeRange(facts)}`;
}

/**
 * Writes a query as plain questions, best wording first. The later ones label
 * the product, for names that need it, and then use a different sentence.
 */
export function restatements(
  action: ActionName,
  facts: QueryArguments,
): string[] {
  return [
    asQuestion(action, facts, ""),
    asQuestion(action, facts, "the product "),
    asRequest(action, facts, ""),
    asRequest(action, facts, "the product "),
  ];
}

function describeScope(facts: QueryArguments, label: string) {
  const { metric, product, category, region } = facts;
  return {
    item: product && `${metric === "units" ? "of" : "from"} ${label}${product}`,
    rest: join([
      category && `in the ${category} category`,
      region && `in the ${region} region`,
      periodPhrase(facts),
    ]),
  };
}

function asQuestion(action: ActionName, facts: QueryArguments, label: string) {
  const { metric, limit, group_by = "product", order = "highest" } = facts;
  const { item, rest } = describeScope(facts, label);
  const scope = join([item, rest]);
  const isUnits = metric === "units";
  if (action === "total_sales")
    return isUnits
      ? `${join(["How many units", item, "were sold", rest])}?`
      : `What was the revenue ${scope}?`;

  const measure = measures[metric];
  if (limit === 1) {
    const extreme = isUnits
      ? { highest: "most", lowest: "fewest" }[order]
      : order;
    return `Which ${group_by} had the ${extreme} ${measure} ${scope}?`;
  }
  const groups = plurals[group_by];
  return limit === undefined
    ? `Rank ${groups} by ${measure}, ${order} first, ${scope}.`
    : `What were the ${ends[order]} ${limit} ${groups} by ${measure} ${scope}?`;
}

function asRequest(action: ActionName, facts: QueryArguments, label: string) {
  const { metric, limit, group_by = "product", order = "highest" } = facts;
  const { item, rest } = describeScope(facts, label);
  const scope = join([item, rest]);
  const measure = measures[metric];
  if (action === "total_sales") return `Show the total ${measure} ${scope}.`;
  return limit === undefined
    ? `Show ${measure} by ${group_by}, ${order} first, ${scope}.`
    : `Show the ${ends[order]} ${limit} ${plurals[group_by]} by ${measure} ${scope}.`;
}
