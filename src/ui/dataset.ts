import { daySpan, formatCount, formatMonth } from "./format";

/** What the interface may know about the open order book. No order rows. */
export interface DatasetSummary {
  source: "sample" | "file";
  orders: number;
  /** YYYY-MM-DD. */
  firstDay: string;
  lastDay: string;
  products: string[];
  categories: string[];
  regions: string[];
}

export interface DatasetOptions {
  /** Rejects with an Error whose message is safe to show. */
  open(file: File): Promise<DatasetSummary>;
  useSample(): Promise<DatasetSummary>;
  /** CSV text for the downloadable template. Its header lists the columns. */
  template: string;
  sample: DatasetSummary;
}

/** The fields a result never carries. An owner's file has no email column. */
export const privateFields = ({ source }: DatasetSummary) =>
  source === "sample"
    ? [
        "Customer names",
        "Customer emails",
        "Order numbers",
        "Individual orders",
      ]
    : ["Customers", "Order numbers", "Individual orders"];

export function describeDataset(data: DatasetSummary) {
  const count = `${formatCount(data.orders)} ${data.source === "sample" ? "invented " : ""}${data.orders === 1 ? "order" : "orders"}`;
  return `${count}, from ${daySpan(data.firstDay, data.lastDay)}.`;
}

/** An answer, a ranking, a clarification and a refusal, in the owner's names. */
export function exampleQuestions(data: DatasetSummary) {
  const month = formatMonth(data.lastDay.slice(0, 7));
  const [product] = data.products;
  const [region] = data.regions;
  const questions = [`What was the total revenue in ${month}?`];
  if (product) questions.push(`How many units of ${product} sold overall?`);
  if (data.categories.length > 1)
    questions.push("Rank the categories by revenue overall.");
  if (region) questions.push(`What was the best product in ${region}?`);
  if (product) questions.push(`Which customers bought ${product}?`);
  return questions;
}
