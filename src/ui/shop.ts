// Display constants. minCustomers mirrors public/retail/contract.js, which stays
// the source of truth: files under public/ cannot be imported into the bundle.

/** A figure needs orders from at least this many different customers. */
export const minCustomers = 3;

export const modelName = "Needle 3";
export const modelDownload = "35 MB";
export const maxQuestionLength = 500;
export const hostedKeyPrefix = "otk_";
/** Names shown per list before the rest are only counted. */
export const maxNamesShown = 12;
