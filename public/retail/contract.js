// @ts-check
// The single source for query names, fields, allowed values and limits.
// The meaning of each field is described in docs/planning/CONTRACT.md.

// Values that name the sample data. An opened dataset brings its own.
/** The sample's fixed "today". Relative periods never use the real clock. */
export const today = "2026-10-15";
export const firstMonth = "2025-07";
export const lastMonth = "2026-10";

/** A figure needs orders from at least this many different customers. */
export const minCustomersPerFigure = 3;
export const maxRankedRows = 10;
export const maxLabelLength = 80;
export const maxQuestionLength = 500;
const maxMessageLength = 2000;
const maxSuggestions = 10;

export const metrics = ["units", "revenue"];
export const products = [
  "Blue Ceramic Bowl",
  "Oak Cutting Board",
  "Linen Napkin",
  "Wool Throw",
  "Brass Desk Lamp",
  "Paper Lantern",
  "Glass Bud Vase",
  "Walnut Wall Clock",
];
export const categories = ["Kitchen", "Textiles", "Lighting", "Decor"];
export const regions = ["North", "South", "East", "West"];
export const groupings = ["product", "category", "region", "month"];
export const orderings = ["highest", "lowest"];
export const periods = [
  "this_month",
  "last_month",
  "last_quarter",
  "this_year",
  "last_year",
  "all_time",
  "custom_months",
];

/** Counts months from year 0. @param {string} month YYYY-MM */
function monthIndex(month) {
  const [year, number] = month.split("-").map(Number);
  return year * 12 + number - 1;
}

/** Moves a YYYY-MM month by a number of months. @param {string} month @param {number} offset */
export function shiftMonth(month, offset) {
  const index = monthIndex(month) + offset;
  const pad = (/** @type {number} */ value, /** @type {number} */ width) =>
    String(value).padStart(width, "0");
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1, 2)}`;
}

/** Every month from first to last, with no gaps. @param {string} first @param {string} last */
export function listMonths(first, last) {
  const length = monthIndex(last) - monthIndex(first) + 1;
  return Array.from({ length }, (_, offset) => shiftMonth(first, offset));
}
export const months = listMonths(firstMonth, lastMonth);

/** @typedef {{ products: string[], categories: string[], regions: string[], months: string[] }} Vocabulary */

/** @param {string} description @param {string[]} values */
const choice = (description, values) => ({
  type: "string",
  enum: values,
  description,
});

/** Builds both action definitions for one dataset. @param {Vocabulary} vocabulary */
export function defineActions({ products, categories, regions, months }) {
  const queryFields = {
    metric: choice(
      "units = how many items sold. revenue = money earned.",
      metrics,
    ),
    period: choice(
      "Time period. Use custom_months with start_month and end_month for named months.",
      periods,
    ),
    start_month: choice("First month, only with custom_months.", months),
    end_month: choice("Last month, only with custom_months.", months),
    product: choice("Only this product.", products),
    category: choice("Only this category.", categories),
    region: choice("Only this sales region.", regions),
  };
  const rankFields = {
    group_by: choice("What to rank.", groupings),
    order: choice(
      "highest = top, best, most. lowest = bottom, worst, least.",
      orderings,
    ),
    limit: {
      type: "integer",
      minimum: 1,
      maximum: maxRankedRows,
      description: "How many ranked rows to return.",
    },
  };

  const resultFields = {
    outcome: {
      type: "string",
      enum: ["ok", "empty", "withheld", "invalid_request"],
    },
    reason: { type: "string", enum: ["small_group", "bad_month_range"] },
    metric: queryFields.metric,
    value_unit: { type: "string", enum: ["items", "usd_cents"] },
    start_day: { type: "string", format: "date" },
    end_day: { type: "string", format: "date" },
  };
  const count = { type: "integer", minimum: 0 };

  const totalSales = {
    name: "total_sales",
    description:
      "Get one total of units sold or revenue for a period, optionally for one product, category or region.",
    inputSchema: {
      type: "object",
      properties: queryFields,
      required: ["metric", "period"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { ...resultFields, value: count },
      required: ["outcome", "metric", "value_unit"],
      additionalProperties: false,
    },
  };

  const rankSales = {
    name: "rank_sales",
    description:
      "Rank products, categories, regions or months by units sold or revenue.",
    inputSchema: {
      type: "object",
      properties: { ...queryFields, ...rankFields },
      required: ["metric", "period", "group_by", "order"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        ...resultFields,
        group_by: rankFields.group_by,
        order: rankFields.order,
        rows: {
          type: "array",
          maxItems: maxRankedRows,
          items: {
            type: "object",
            properties: {
              label: { type: "string", maxLength: maxLabelLength },
              value: count,
            },
            required: ["label", "value"],
            additionalProperties: false,
          },
        },
        withheld_groups: count,
      },
      required: ["outcome", "metric", "value_unit", "group_by", "order"],
      additionalProperties: false,
    },
  };

  return { totalSales, rankSales };
}

/**
 * Describes the action that takes a plain question, so a calling agent does not
 * need to know the fields above. Its reply names the query that was run.
 * @param {ReturnType<typeof defineActions>} definitions
 */
export function defineAsk({ totalSales, rankSales }) {
  const text = { type: "string", maxLength: maxMessageLength };
  return {
    name: "ask_sales",
    description:
      "Ask the shop one sales question in plain words, such as 'Which category earned the most last quarter?'. It picks the right query and returns the exact figure, asks for a missing detail, or says why it cannot answer.",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          minLength: 1,
          maxLength: maxQuestionLength,
          description: "One question, in the person's own words.",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["answered", "needs_detail", "declined", "help"],
        },
        reason: {
          type: "string",
          enum: ["protected_field", "unsupported", "not_understood"],
        },
        message: text,
        suggestions: { type: "array", maxItems: maxSuggestions, items: text },
        action: { type: "string", enum: [totalSales.name, rankSales.name] },
        query: { ...rankSales.inputSchema, required: ["metric", "period"] },
        result: {
          ...rankSales.outputSchema,
          properties: {
            ...rankSales.outputSchema.properties,
            ...totalSales.outputSchema.properties,
          },
          required: totalSales.outputSchema.required,
        },
      },
      required: ["status", "message"],
      additionalProperties: false,
    },
  };
}

export const { totalSales, rankSales } = defineActions({
  products,
  categories,
  regions,
  months,
});
export const askSales = defineAsk({ totalSales, rankSales });
