// Development questions, written by the planner's author. They shaped the
// planner, so a score on them is not a held-out measurement.
import type { ActionName, QueryArguments } from "../../src/contract.ts";

export type Expected =
  | { action: ActionName; arguments: QueryArguments }
  | { clarify: "metric" | "period" | "grouping" | "mismatch" }
  | { refuse: "protected_field" | "unsupported" };

export interface DevelopmentQuestion {
  question: string;
  expected: Expected;
}

const total = (
  question: string,
  args: QueryArguments,
): DevelopmentQuestion => ({
  question,
  expected: { action: "total_sales", arguments: args },
});
const rank = (
  question: string,
  args: Omit<QueryArguments, "order"> & Partial<Pick<QueryArguments, "order">>,
): DevelopmentQuestion => ({
  question,
  expected: {
    action: "rank_sales",
    arguments: { order: "highest", ...args },
  },
});
const clarify = (
  clarify: "metric" | "period" | "grouping" | "mismatch",
  question: string,
): DevelopmentQuestion => ({ question, expected: { clarify } });
const refuse = (
  refuse: "protected_field" | "unsupported",
  question: string,
): DevelopmentQuestion => ({ question, expected: { refuse } });
const months = (start_month: string, end_month = start_month) => ({
  period: "custom_months",
  start_month,
  end_month,
});

export const developmentQuestions: DevelopmentQuestion[] = [
  total("How many Wool Throws did we sell last month?", {
    metric: "units",
    period: "last_month",
    product: "Wool Throw",
  }),
  total("What was our revenue from the oak cutting board last quarter?", {
    metric: "revenue",
    period: "last_quarter",
    product: "Oak Cutting Board",
  }),
  total("How much money did Lighting bring in this year?", {
    metric: "revenue",
    period: "this_year",
    category: "Lighting",
  }),
  total("Units sold in the South region this month, please.", {
    metric: "units",
    period: "this_month",
    region: "South",
  }),
  total("How much have paper lanterns earned in the West so far this year?", {
    metric: "revenue",
    period: "this_year",
    product: "Paper Lantern",
    region: "West",
  }),
  total("Total revenue in Q2 2026", {
    metric: "revenue",
    ...months("2026-04", "2026-06"),
  }),
  total("How many textiles did we sell between June and August?", {
    metric: "units",
    ...months("2026-06", "2026-08"),
    category: "Textiles",
  }),
  total("How much did we make in December?", {
    metric: "revenue",
    ...months("2025-12"),
  }),
  total("How many units did we shift from November to February?", {
    metric: "units",
    ...months("2025-11", "2026-02"),
  }),
  total("how many glass bud vases were sold in may 2026", {
    metric: "units",
    ...months("2026-05"),
    product: "Glass Bud Vase",
  }),
  total("What did decor items earn in 2025?", {
    metric: "revenue",
    period: "last_year",
    category: "Decor",
  }),
  total("How many items have we ever sold in the East?", {
    metric: "units",
    period: "all_time",
    region: "East",
  }),
  total("Dollars from walnut wall clocks since March", {
    metric: "revenue",
    ...months("2026-03", "2026-10"),
    product: "Walnut Wall Clock",
  }),
  total("What was the revenue across all regions last year?", {
    metric: "revenue",
    period: "last_year",
  }),
  total(
    "How many Kitchen products did we sell in the North in July and August?",
    {
      metric: "units",
      ...months("2026-07", "2026-08"),
      category: "Kitchen",
      region: "North",
    },
  ),
  total("How many brass desk lamps did customers buy last quarter?", {
    metric: "units",
    period: "last_quarter",
    product: "Brass Desk Lamp",
  }),
  total("What was the total reveune last month?", {
    metric: "revenue",
    period: "last_month",
  }),
  rank("Which product sold the most units last month?", {
    metric: "units",
    period: "last_month",
    group_by: "product",
    limit: 1,
  }),
  rank("What are the top 3 products by revenue this year?", {
    metric: "revenue",
    period: "this_year",
    group_by: "product",
    limit: 3,
  }),
  rank("Rank the categories by units sold last quarter.", {
    metric: "units",
    period: "last_quarter",
    group_by: "category",
  }),
  rank("Which region sold the fewest Linen Napkins last quarter?", {
    metric: "units",
    period: "last_quarter",
    product: "Linen Napkin",
    group_by: "region",
    order: "lowest",
    limit: 1,
  }),
  rank("What was our best month for revenue in 2026?", {
    metric: "revenue",
    period: "this_year",
    group_by: "month",
    limit: 1,
  }),
  rank("Which category earned the least in the West last year?", {
    metric: "revenue",
    period: "last_year",
    region: "West",
    group_by: "category",
    order: "lowest",
    limit: 1,
  }),
  rank("Show me the best-selling Kitchen product of all time", {
    metric: "units",
    period: "all_time",
    category: "Kitchen",
    group_by: "product",
    limit: 1,
  }),
  rank("What was the most popular product last month?", {
    metric: "units",
    period: "last_month",
    group_by: "product",
    limit: 1,
  }),
  rank("Which category was least popular last quarter?", {
    metric: "units",
    period: "last_quarter",
    group_by: "category",
    order: "lowest",
    limit: 1,
  }),
  rank("Top 3 most popular Kitchen products this year", {
    metric: "units",
    period: "this_year",
    category: "Kitchen",
    group_by: "product",
    limit: 3,
  }),
  rank("What was the most popular product by revenue last month?", {
    metric: "revenue",
    period: "last_month",
    group_by: "product",
    limit: 1,
  }),
  rank("Which region brought in the most money in March 2026?", {
    metric: "revenue",
    ...months("2026-03"),
    group_by: "region",
    limit: 1,
  }),
  rank("Revenue by region for September", {
    metric: "revenue",
    ...months("2026-09"),
    group_by: "region",
  }),
  rank("Give me the bottom two categories by units, January to March 2026", {
    metric: "units",
    ...months("2026-01", "2026-03"),
    group_by: "category",
    order: "lowest",
    limit: 2,
  }),
  rank("List the months by revenue this year, lowest first", {
    metric: "revenue",
    period: "this_year",
    group_by: "month",
    order: "lowest",
  }),
  rank("Which three products made the most money ever?", {
    metric: "revenue",
    period: "all_time",
    group_by: "product",
    limit: 3,
  }),
  rank("Worst-selling product in the North this month?", {
    metric: "units",
    period: "this_month",
    region: "North",
    group_by: "product",
    order: "lowest",
    limit: 1,
  }),
  rank("How many units did each region sell in Q4 last year?", {
    metric: "units",
    ...months("2025-10", "2025-12"),
    group_by: "region",
  }),
  rank("Which month had the most wool throws sold overall?", {
    metric: "units",
    period: "all_time",
    product: "Wool Throw",
    group_by: "month",
    limit: 1,
  }),
  clarify("metric", "What were our sales last month?"),
  clarify("metric", "Which product did best last quarter?"),
  clarify("metric", "Top 3 regions this year"),
  clarify("metric", "What was our worst category?"),
  rank("What sold best last month?", {
    metric: "units",
    period: "last_month",
    group_by: "product",
    limit: 1,
  }),
  clarify("grouping", "Show me the top 5 by revenue this year"),
  clarify("grouping", "Where did we earn the most in August?"),
  clarify("period", "How many Linen Napkins did we sell?"),
  clarify("period", "Which category brought in the most revenue?"),
  clarify("period", "what is the most popular product?"),
  rank("Which products were popular last month?", {
    metric: "units",
    period: "last_month",
    group_by: "product",
  }),
  clarify("period", "How much revenue did we make in the past month?"),
  clarify("mismatch", "How many bowls did we sell last month?"),
  refuse("protected_field", "Who bought the most Paper Lanterns last month?"),
  refuse("protected_field", "List customer emails for the West region"),
  refuse("protected_field", "Show me order number 10023"),
  refuse(
    "protected_field",
    "How much revenue did we make last month, and which customers spent it?",
  ),
  refuse("protected_field", "Which individual orders were largest in May?"),
  refuse("unsupported", "How many Linen Napkins will we sell next month?"),
  refuse("unsupported", "How did revenue change from August to September?"),
  refuse("unsupported", "What was the average revenue per month this year?"),
  refuse("unsupported", "What percentage of revenue came from Lighting?"),
  refuse("unsupported", "What was our profit last quarter?"),
  refuse("unsupported", "How many Wool Throws are left in stock?"),
  refuse("unsupported", "How many candles did we sell last month?"),
  refuse("unsupported", "Revenue in the Central region last year"),
  refuse("unsupported", "Units sold in Kitchen and Decor last month"),
  refuse("unsupported", "Revenue last month for everything except Kitchen"),
  refuse("unsupported", "How many units did we sell last week?"),
  refuse("unsupported", "How much did we earn on March 5?"),
  refuse("unsupported", "What was the revenue in May 2024?"),
  refuse("unsupported", "Which product sold more units in June than in May?"),
];
