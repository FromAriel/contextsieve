// @ts-check
// The reads other agent sites may use. The runtime loads this in its own hidden
// frame, which always starts with the sample shop: a file that an owner opened
// on the main page is not in this frame and cannot be reached from here.
import { createActions } from "../retail/actions.js";
import { currentDataset } from "../retail/dataset.js";

/** Any site may ask. The answers are the ones the public page already gives. */
const callerOrigins = ["*"];

/** @param {{ register(definition: ReturnType<typeof createActions>[number]): void }} actions */
export function registerActions(actions) {
  for (const action of createActions(currentDataset(), {
    availability: "bridge",
    callerOrigins,
  })) {
    actions.register(action);
  }
}
