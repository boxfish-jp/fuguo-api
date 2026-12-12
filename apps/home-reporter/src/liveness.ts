import {
  HOME_REPORTER_DEFAULT_TTL_SECONDS,
  HOME_REPORTER_MAX_TTL_SECONDS,
  HOME_REPORTER_MIN_TTL_SECONDS,
  readSafeIntegerEnv,
  SERVER_STATUS_PATH,
} from "@fuguo-api/shared";
import type { HomeReporterClient } from "./home_reporter_client";

const DEFAULT_INTERVAL_MS = 300_000;
const MIN_INTERVAL_MS = 1000;
const MAX_INTERVAL_MS = 2_147_483_647;

export type LivenessConfig = {
  client: HomeReporterClient;
  intervalMs: number;
  ttlSeconds: number;
};

export const readLivenessConfig = (
  env: NodeJS.ProcessEnv,
  client: HomeReporterClient,
): LivenessConfig => {
  const intervalMs = readSafeIntegerEnv(
    env,
    "LIVENESS_INTERVAL_MS",
    DEFAULT_INTERVAL_MS,
  );
  const ttlSeconds = readSafeIntegerEnv(
    env,
    "LIVENESS_TTL_SECONDS",
    HOME_REPORTER_DEFAULT_TTL_SECONDS,
  );
  if (intervalMs < MIN_INTERVAL_MS || intervalMs > MAX_INTERVAL_MS) {
    throw new Error(
      `LIVENESS_INTERVAL_MS must be between ${MIN_INTERVAL_MS} and ${MAX_INTERVAL_MS}`,
    );
  }
  if (
    ttlSeconds < HOME_REPORTER_MIN_TTL_SECONDS ||
    ttlSeconds > HOME_REPORTER_MAX_TTL_SECONDS
  ) {
    throw new Error(
      `LIVENESS_TTL_SECONDS must be between ${HOME_REPORTER_MIN_TTL_SECONDS} and ${HOME_REPORTER_MAX_TTL_SECONDS}`,
    );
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
