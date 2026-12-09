import type { MediaInfoMessage } from "@fuguo-api/shared";

const sortValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, entry]) => [key, sortValue(entry)]);
  return Object.fromEntries(entries);
};

export const canonicalMediaInfoString = (message: MediaInfoMessage): string =>
  JSON.stringify(sortValue(message));

export const isSameMediaInfo = (
  previous: MediaInfoMessage | null,
  next: MediaInfoMessage,
): boolean =>
  previous !== null &&
  canonicalMediaInfoString(previous) === canonicalMediaInfoString(next);
