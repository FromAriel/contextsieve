import type {
  ActionName,
  QueryArguments,
  ToolDefinition,
} from "../contract.ts";
import { filterFields, type Catalog } from "./catalog.ts";
import type { QueryField } from "./query.ts";

export interface Narrowing {
  offered: ToolDefinition;
  /** Fields plain code fills in, because the model is not asked for them. */
  settledByCode: QueryField[];
  /** Fields the model is asked for, but with only one value to choose. */
  narrowedByCode: QueryField[];
}

/** Descriptions written for the model, using words people actually ask with. */
const fieldHints: Partial<Record<QueryField, string>> = {
  metric: "revenue: money earned. units: number of items sold.",
  order: "highest: most, best, top. lowest: least, fewest, worst, bottom.",
};

/**
 * Offers one action with only the fields the question uses, and only the
 * values its wording settles. With `openChoices` the model also has to choose
 * the metric and the order. The probe uses that to measure the model: it often
 * answers "units" for money questions and "highest" for "fewest".
 */
export function narrowTools(
  action: ActionName,
  facts: QueryArguments,
  catalog: Catalog,
  openChoices = false,
): Narrowing {
  const tool = catalog.tools[action]!;
  const source = tool.parameters.properties;
  const properties: ToolDefinition["parameters"]["properties"] = {};
  const narrowedByCode: QueryField[] = [];
  const offer = (field: QueryField, isSettled: boolean) => {
    const description = fieldHints[field] ?? source[field]?.description;
    properties[field] = {
      ...source[field],
      ...(description ? { description } : {}),
      ...(isSettled ? { enum: [facts[field]] } : {}),
    };
    if (isSettled) narrowedByCode.push(field);
  };

  offer("metric", !openChoices);
  offer("period", true);
  for (const field of filterFields)
    if (facts[field] !== undefined) offer(field, true);
  if (action === "rank_sales") {
    offer("group_by", false);
    offer("order", !openChoices);
  }

  const settledByCode = (["start_month", "end_month", "limit"] as const).filter(
    (field) => facts[field] !== undefined,
  );
  return {
    offered: {
      ...tool,
      parameters: {
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    },
    settledByCode,
    narrowedByCode,
  };
}
