// Display constants. minCustomers mirrors public/retail/contract.js, which stays
// the source of truth: files under public/ cannot be imported into the bundle.

/** A figure needs orders from at least this many different customers. */
export const minCustomers = 3;

export const modelName = "Needle 3";
export const modelDownload = "35 MB";
export const maxQuestionLength = 500;
export const hostedKeyPrefix = "otk_";

/** Finds the key in Otari's sample command too, which its Copy button gives. */
export function readHostedKey(pasted: string) {
  const [key, next] = pasted.match(/otk_[\w-]+(.?)/u) ?? [];
  // Dots or an ellipsis mean that part of the key is hidden.
  return key && !/[•*…]/u.test(next ?? "") ? key.replace(/[^\w-]$/u, "") : "";
}
/** Names shown per list before the rest are only counted. */
export const maxNamesShown = 12;
