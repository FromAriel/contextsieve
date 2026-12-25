// @ts-check
// The order book in use. It lives in this page's memory only: nothing here
// writes to storage or the network.
import * as contract from "./contract.js";
import { orders as sampleOrders } from "./sales.js";

/** @typedef {import("./sales.js").Order} Order */
/** @typedef {import("./contract.js").Vocabulary} Vocabulary */
/**
 * A dataset is never changed after it is made. Opening a file makes a new one.
 * @typedef {{ orders: readonly Order[], firstDay: string, today: string, vocabulary: Vocabulary }} Dataset
 */
/** @typedef {{ orderCount: number, firstDay: string, lastDay: string, products: number, categories: number, regions: number }} DatasetSummary */

/** Keeps the month lists in the tool schemas under the runtime's 64 KB cap. */
const maxMonths = 120;

/** Copies the known fields only. @param {readonly Order[]} orders */
const copyOrders = (orders) =>
  Object.freeze(
    orders.map((order) =>
      Object.freeze({
        orderId: order.orderId,
        day: order.day,
        product: order.product,
        category: order.category,
        region: order.region,
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        quantity: order.quantity,
        unitPriceCents: order.unitPriceCents,
      }),
    ),
  );

/** @param {readonly Order[]} source @returns {Dataset} */
function createDataset(source) {
  if (!source.length) throw new Error("There are no orders to open.");
  const orders = copyOrders(source);
  /** @param {"day" | "product" | "category" | "region"} field */
  const distinct = (field) =>
    [...new Set(orders.map((order) => order[field]))].sort();

  const days = distinct("day");
  const firstDay = days[0];
  const today = days[days.length - 1];
  const months = contract.listMonths(firstDay.slice(0, 7), today.slice(0, 7));
  if (months.length > maxMonths) {
    throw new Error(`The orders span more than ${maxMonths} months.`);
  }
  return Object.freeze({
    orders,
    firstDay,
    today,
    vocabulary: {
      products: distinct("product"),
      categories: distinct("category"),
      regions: distinct("region"),
      months,
    },
  });
}

/** @type {Dataset} */
const sample = Object.freeze({
  orders: copyOrders(sampleOrders),
  firstDay: `${contract.firstMonth}-01`,
  today: contract.today,
  vocabulary: {
    products: contract.products,
    categories: contract.categories,
    regions: contract.regions,
    months: contract.months,
  },
});

let current = sample;

/** For the actions only: this holds customer data. */
export const currentDataset = () => current;

/** Safe to display: no customer data. @returns {DatasetSummary} */
export const summarizeDataset = () => ({
  orderCount: current.orders.length,
  firstDay: current.firstDay,
  lastDay: current.today,
  products: current.vocabulary.products.length,
  categories: current.vocabulary.categories.length,
  regions: current.vocabulary.regions.length,
});

/**
 * Replaces the current dataset. If the orders cannot be used, it stays as it was.
 * Actions registered earlier keep the dataset they were registered with.
 * @param {readonly Order[]} orders
 */
export function openDataset(orders) {
  current = createDataset(orders);
  return summarizeDataset();
}

export function useSampleDataset() {
  current = sample;
  return summarizeDataset();
}
