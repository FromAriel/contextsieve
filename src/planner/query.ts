import type { QueryArguments } from "../contract.ts";

export const queryFields = [
  "metric",
  "period",
  "start_month",
  "end_month",
  "product",
  "category",
  "region",
  "group_by",
  "order",
  "limit",
] as const satisfies (keyof QueryArguments)[];

export type QueryField = (typeof queryFields)[number];

export const sameQuery = (one: QueryArguments, other: QueryArguments) =>
  queryFields.every((field) => one[field] === other[field]);
