import { SERVER_STATUS_PATH } from "@fuguo-api/shared";
import type { HomeReporterClient } from "./home_reporter_client";

const DEFAULT_INTERVAL_MS = 300_000;
const DEFAULT_TTL_SECONDS = 600;

export type LivenessConfig = {
  client: HomeReporterClient;
  intervalMs: number;
  ttlSeconds: number;
};

const readSafeInteger = (
  env: NodeJS.ProcessEnv,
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

export const readLivenessConfig = (
  env: NodeJS.ProcessEnv,
  client: HomeReporterClient,
): LivenessConfig => {
  const intervalMs = readSafeInteger(
    env,
    "LIVENESS_INTERVAL_MS",
    DEFAULT_INTERVAL_MS,
  );
  const ttlSeconds = readSafeInteger(
    env,
    "LIVENESS_TTL_SECONDS",
    DEFAULT_TTL_SECONDS,
  );
  if (intervalMs < 1000 || intervalMs > 2_147_483_647) {
    throw new Error("LIVENESS_INTERVAL_MS must be between 1000 and 2147483647");
  }
  if (ttlSeconds < 60 || ttlSeconds > 2_147_483_647) {
    throw new Error("LIVENESS_TTL_SECONDS must be between 60 and 2147483647");
  }
  if (intervalMs >= ttlSeconds * 1000) {
    throw new Error(
      "LIVENESS_INTERVAL_MS must be less than LIVENESS_TTL_SECONDS * 1000",
    );
  }
  return { client, intervalMs, ttlSeconds };
};

export const startLivenessRecording = (
  config: LivenessConfig,
): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const scheduleNext = (): void => {
    if (stopped) {
      return;
    }
    clearTimer();
    timer = setTimeout(writeServerStatus, config.intervalMs);
  };

  const writeServerStatus = (): void => {
    if (stopped) {
      return;
    }
    void (async (): Promise<void> => {
      await config.client.post(SERVER_STATUS_PATH, {
        ttlSeconds: config.ttlSeconds,
      });
    })()
      .catch((error) => {
        console.error(error);
      })
      .finally(scheduleNext);
  };

  writeServerStatus();

  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearTimer();
  };
};
