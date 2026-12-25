// @ts-check
import { defineActions, defineAsk } from "./contract.js";
import { currentDataset } from "./dataset.js";
import { rankSales, totalSales } from "./engine.js";
import { askSales } from "./reader.js";

/** @typedef {import("./dataset.js").Dataset} Dataset */
/** @typedef {{ availability: "local-only" | "bridge", callerOrigins?: string[] }} Sharing */

/**
 * Failures reach the caller's receipt, so they carry a fixed message only.
 * @template Args, Result
 * @param {(dataset: Dataset, args: Args) => Result} answer
 * @param {Dataset} dataset
 */
const guarded = (answer, dataset) => (/** @type {Args} */ args) => {
  try {
    return answer(dataset, args);
  } catch {
    throw new Error("The sales query could not be completed.");
  }
};

/**
 * Builds the read-only actions for one dataset.
 * @param {Dataset} dataset
 * @param {Sharing} sharing Who may call them.
 */
export function createActions(dataset, sharing) {
  const definitions = defineActions(dataset.vocabulary);
  const policy = { effect: "read", ...sharing };
  const tools = [definitions.totalSales, definitions.rankSales].map(
    ({ name, description, inputSchema }) => ({
      name,
      description,
      parameters: inputSchema,
    }),
  );
  /** @type {(dataset: Dataset, args: { question: string }) => unknown} */
  const ask = (data, { question }) =>
    askSales(
      question,
      /** @type {import("../../src/contract").ToolDefinition[]} */ (tools),
      (/** @type {string} */ action, /** @type {any} */ query) =>
        /** @type {import("../../src/contract").QueryResult} */ (
          action === "rank_sales"
            ? rankSales(data, query)
            : totalSales(data, query)
        ),
    );
  return [
    {
      ...definitions.totalSales,
      ...policy,
      execute: guarded(totalSales, dataset),
    },
    {
      ...definitions.rankSales,
      ...policy,
      execute: guarded(rankSales, dataset),
    },
    {
      ...defineAsk(definitions),
      ...policy,
      execute: guarded(ask, dataset),
    },
  ];
}

/**
 * Registers actions for the dataset that is current now. They keep using it
 * after another one is opened.
 * @param {{ register(definition: ReturnType<typeof createActions>[number]): void }} actions
 */
export function registerActions(actions) {
  for (const action of createActions(currentDataset(), {
    availability: "local-only",
  })) {
    actions.register(action);
  }
}
