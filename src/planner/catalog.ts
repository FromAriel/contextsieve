import type { ActionName, ToolDefinition } from "../contract.ts";

export const filterFields = ["product", "category", "region"] as const;
export type FilterField = (typeof filterFields)[number];

/** Everything the planner may use, read from the tool schemas it was given. */
export interface Catalog {
  tools: Partial<Record<ActionName, ToolDefinition>>;
  filters: Record<FilterField, string[]>;
  periods: string[];
  /** YYYY-MM labels in time order. The last one is the dataset's month. */
  months: string[];
  groupings: string[];
  maxLimit: number;
}

function valuesOf(tool: ToolDefinition | undefined, field: string): string[] {
  const values = tool?.parameters.properties[field]?.enum;
  return Array.isArray(values)
    ? values.filter((value) => typeof value === "string")
    : [];
}

export function readCatalog(tools: ToolDefinition[]): Catalog {
  const total = tools.find((tool) => tool.name === "total_sales");
  const rank = tools.find((tool) => tool.name === "rank_sales");
  const either = total ?? rank;
  if (!either) throw new Error("No sales action is available to plan for.");
  const maximum = rank?.parameters.properties.limit?.maximum;
  return {
    tools: { total_sales: total, rank_sales: rank },
    filters: {
      product: valuesOf(either, "product"),
      category: valuesOf(either, "category"),
      region: valuesOf(either, "region"),
    },
    periods: valuesOf(either, "period"),
    months: valuesOf(either, "start_month").sort(),
    groupings: valuesOf(rank, "group_by"),
    maxLimit: typeof maximum === "number" ? maximum : 1,
  };
}
