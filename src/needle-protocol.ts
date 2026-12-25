export type NeedleRequest =
  | { type: "load"; baseUrl: string }
  | { type: "complete"; question: string; toolsJson: string };

export type NeedleReply =
  | { type: "downloading"; receivedBytes: number; totalBytes?: number }
  | { type: "starting" }
  | { type: "loaded"; loadMs: number }
  | { type: "result"; response: unknown; inferenceMs: number }
  | { type: "error"; message: string };
