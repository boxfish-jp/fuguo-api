export type ParseJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; error: unknown };

export const parseJson = (text: string): ParseJsonResult => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error };
  }
};

export const parseJsonObject = (
  text: string,
): Record<string, unknown> | null => {
  const parsed = parseJson(text);
  if (!parsed.ok) {
    return null;
  }
  const value = parsed.value;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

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

export const canonicalJsonString = (value: unknown): string =>
  JSON.stringify(sortValue(value));
