export const STREAMING_SITES = ["niconico", "youtube"] as const;

export type StreamingSite = (typeof STREAMING_SITES)[number];

export const isStreamingSite = (value: unknown): value is StreamingSite =>
  typeof value === "string" &&
  (STREAMING_SITES as readonly string[]).includes(value);
