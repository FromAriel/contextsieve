import { parseCsv } from "./parse-csv.ts";

/** One product line of an order. Matches the rows in public/retail/sales.js. */
export interface Order {
  orderId: string;
  day: string;
  product: string;
  category: string;
  region: string;
  customerName: string;
  customerEmail: string;
  quantity: number;
  unitPriceCents: number;
}

/** Keeps the page responsive and the tool schema under the runtime's 64 KB cap. */
export const orderFileLimits = {
  bytes: 10 * 1024 * 1024,
  rows: 50_000,
  products: 200,
  categories: 50,
  regions: 50,
  months: 120,
  nameLength: 80,
};

export const orderFileColumns = [
  "order_id",
  "date",
  "product",
  "category",
  "region",
  "customer",
  "quantity",
  "unit_price",
] as const;
type Column = (typeof orderFileColumns)[number];

export const orderFileTemplate = `${orderFileColumns.join(",")}
1001,2026-09-14,Blue Ceramic Bowl,Kitchen,North,customer-17,2,24.00
1002,2026-09-15,Linen Napkin,Textiles,West,customer-04,6,9.00
`;

/** Messages name lines and columns only, never the values in the file. */
export class OrderFileError extends Error {}

function readDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const time = Date.parse(`${value}T00:00:00Z`);
  // Date.parse accepts some impossible days, such as February 30.
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === value
    ? value
    : undefined;
}

/** Counts calendar months from first to last, including empty ones between. */
function monthSpan(first: string, last: string) {
  const index = (day: string) =>
    Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  return index(last) - index(first) + 1;
}

function readQuantity(value: string) {
  return /^[1-9]\d{0,6}$/.test(value) ? Number(value) : undefined;
}

/** Reads "24", "24.5" or "$1,024.50" without floating-point rounding. */
function readCents(value: string) {
  const match = /^\$?\s?(\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(
    value,
  );
  if (!match) return undefined;
  return (
    Number(match[1].replaceAll(",", "")) * 100 +
    Number((match[2] ?? "").padEnd(2, "0"))
  );
}

/** One spelling per name, so "Linen napkin" and "Linen Napkin" are one product. */
function nameKeeper() {
  const names = new Map<string, string>();
  return {
    names,
    keep(value: string) {
      const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
      const key = name.toLowerCase();
      if (!names.has(key)) names.set(key, name);
      return names.get(key)!;
    },
  };
}

export function readOrders(text: string): Order[] {
  let rows;
  try {
    rows = parseCsv(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new OrderFileError((error as Error).message);
  }
  const header = rows.shift();
  if (!header) throw new OrderFileError("The file is empty.");

  const titles = header.cells.map((cell) =>
    cell
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );
  const missing = orderFileColumns.filter((name) => !titles.includes(name));
  if (missing.length)
    throw new OrderFileError(`Missing columns: ${missing.join(", ")}.`);
  const repeated = orderFileColumns.filter(
    (name) => titles.indexOf(name) !== titles.lastIndexOf(name),
  );
  if (repeated.length)
    throw new OrderFileError(`Repeated columns: ${repeated.join(", ")}.`);
  if (!rows.length) throw new OrderFileError("The file has no orders.");
  if (rows.length > orderFileLimits.rows)
    throw new OrderFileError(
      `The file has more than ${orderFileLimits.rows.toLocaleString("en-US")} rows.`,
    );

  const products = nameKeeper();
  const categories = nameKeeper();
  const regions = nameKeeper();
  const customers = nameKeeper();

  const orders = rows.map(({ line, cells }) => {
    if (cells.length !== titles.length)
      throw new OrderFileError(
        `Line ${line} has ${cells.length} values, but the header has ${titles.length}.`,
      );
    const read = (column: Column) => {
      const value = cells[titles.indexOf(column)].trim();
      if (!value) throw new OrderFileError(`Line ${line} has no ${column}.`);
      if (value.length > orderFileLimits.nameLength)
        throw new OrderFileError(`Line ${line} has a very long ${column}.`);
      return value;
    };
    const checked = <T>(
      column: Column,
      parse: (value: string) => T | undefined,
      expected: string,
    ) => {
      const value = parse(read(column));
      if (value === undefined)
        throw new OrderFileError(
          `Line ${line}: ${column} should be ${expected}.`,
        );
      return value;
    };

    const day = checked("date", readDay, "a date such as 2026-09-14");
    return {
      orderId: read("order_id"),
      day,
      product: products.keep(read("product")),
      category: categories.keep(read("category")),
      region: regions.keep(read("region")),
      customerName: customers.keep(read("customer")),
      customerEmail: "",
      quantity: checked("quantity", readQuantity, "a whole number above 0"),
      unitPriceCents: checked("unit_price", readCents, "a price such as 24.00"),
    };
  });

  const days = orders.map((order) => order.day).sort();
  for (const [label, count, limit] of [
    ["products", products.names.size, orderFileLimits.products],
    ["categories", categories.names.size, orderFileLimits.categories],
    ["regions", regions.names.size, orderFileLimits.regions],
    [
      "months",
      monthSpan(days[0], days[days.length - 1]),
      orderFileLimits.months,
    ],
  ] as const) {
    if (count > limit)
      throw new OrderFileError(
        `The file has ${count} ${label}. The limit is ${limit}.`,
      );
  }
  return orders;
}

/** Reads a chosen file in this browser. Nothing is uploaded or stored. */
export async function readOrderFile(file: Blob): Promise<Order[]> {
  if (file.size > orderFileLimits.bytes)
    throw new OrderFileError("The file is larger than 10 MB.");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw new OrderFileError(
      "The file is not UTF-8 text. Save it as CSV UTF-8.",
    );
  }
  return readOrders(text);
}
