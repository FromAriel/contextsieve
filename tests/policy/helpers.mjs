import { registerActions } from "../../public/retail/actions.js";
import { openDataset, useSampleDataset } from "../../public/retail/dataset.js";
import { ActionRegistry } from "../../public/runtime/actions.js";

const scope = { base: "https://shop.example", network: "retail" };

/** Runs calls the way the browser does: register, prepare, execute. */
export function openShop() {
  const registry = new ActionRegistry();
  registerActions({
    register: (definition) => registry.register(scope, definition),
  });
  const catalog = registry.catalog(scope);
  const refs = Object.fromEntries(
    catalog.map((action) => [action.name, action.ref]),
  );
  const prepare = (name, args) =>
    registry.prepare({ kind: "action", action: refs[name], arguments: args });
  const call = async (name, args) => {
    const plan = prepare(name, args);
    const [receipt] = await registry.execute(plan, () => true, "test");
    return receipt;
  };
  return { catalog, prepare, call };
}

/** A shop over the given orders. The sample is current again afterwards. */
export function shopWith(orders) {
  openDataset(orders);
  try {
    return openShop();
  } finally {
    useSampleDataset();
  }
}

let nextId = 1;
/** One order. Defaults keep fixtures short. */
export const order = (customer, fields = {}) => ({
  orderId: `SO-${nextId++}`,
  day: "2026-08-15",
  product: "Wool Throw",
  category: "Textiles",
  region: "North",
  customerName: `Person ${customer}`,
  customerEmail: `${customer}@example.com`,
  quantity: 1,
  unitPriceCents: 100,
  ...fields,
});

/** The same order from three different customers. */
export const trio = (fields) =>
  ["ann", "ben", "cat"].map((customer) => order(customer, fields));
