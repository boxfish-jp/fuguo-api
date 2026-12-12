type EnvValues = Readonly<Record<string, string | undefined>>;

export const readSafeIntegerEnv = (
  env: EnvValues,
  name: string,
  fallback: number,
): number => {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer`);
  }
  return value;
};
