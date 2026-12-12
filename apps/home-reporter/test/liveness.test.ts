import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeReporterClient } from "../src/home_reporter_client";
import {
  type LivenessConfig,
  readLivenessConfig,
  startLivenessRecording,
} from "../src/liveness";

const createClient = (
  post: HomeReporterClient["post"] = () => Promise.resolve(),
): HomeReporterClient => ({
  apiBaseUrl: "https://api.example",
  post,
  signedHeaders: () => ({}),
});

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("startLivenessRecording", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("起動直後に/api/server_statusへttlSeconds付きでPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/server_status", {
      ttlSeconds: 600,
    });

    stop();
  });

  it("intervalごとにPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();
    await vi.advanceTimersByTimeAsync(config.intervalMs);
    await flush();

    expect(post).toHaveBeenCalledTimes(2);

    stop();
  });

  it("失敗したらconsole.errorを出し次のintervalで再試行する", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const post = vi
      .fn<HomeReporterClient["post"]>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue(undefined);
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();
    expect(error).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(config.intervalMs);
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);

    stop();
  });

  it("POSTが同期throwしてもconsole.errorを出し次を予約する", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const post = vi.fn<HomeReporterClient["post"]>(() => {
      throw new Error("sync failure");
    });
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();

    expect(error).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(config.intervalMs);
    await flush();

    expect(post).toHaveBeenCalledTimes(2);

    stop();
  });

  it("停止するとタイマーを解除し、以降POSTしない", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();

    stop();
    stop();

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(config.intervalMs * 2);
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
  });

  it("書き込み中に停止しても再スケジュールしない", async () => {
    let resolvePost: (() => void) | undefined;
    const post = vi.fn<HomeReporterClient["post"]>(
      () =>
        new Promise<void>((resolve) => {
          resolvePost = resolve;
        }),
    );
    const config: LivenessConfig = {
      client: createClient(post),
      intervalMs: 60_000,
      ttlSeconds: 600,
    };

    const stop = startLivenessRecording(config);
    await flush();
    expect(post).toHaveBeenCalledTimes(1);

    stop();
    resolvePost?.();
    await flush();

    expect(vi.getTimerCount()).toBe(0);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe("readLivenessConfig", () => {
  const client = createClient();

  it("clientと既定値を返す", () => {
    const config = readLivenessConfig({}, client);

    expect(config.client).toBe(client);
    expect(config.intervalMs).toBe(300_000);
    expect(config.ttlSeconds).toBe(600);
  });

  it("環境変数でintervalとttlを上書きする", () => {
    expect(
      readLivenessConfig(
        {
          LIVENESS_INTERVAL_MS: "60000",
          LIVENESS_TTL_SECONDS: "120",
        },
        client,
      ),
    ).toMatchObject({
      intervalMs: 60_000,
      ttlSeconds: 120,
    });
  });

  it("整数でないintervalなら変数名を含むエラーを投げる", () => {
    expect(() =>
      readLivenessConfig({ LIVENESS_INTERVAL_MS: "1.5" }, client),
    ).toThrow("LIVENESS_INTERVAL_MS");
  });

  it("intervalが0ならエラーを投げる", () => {
    expect(() =>
      readLivenessConfig({ LIVENESS_INTERVAL_MS: "0" }, client),
    ).toThrow("LIVENESS_INTERVAL_MS");
  });

  it("ttlSecondsが60未満ならエラーを投げる", () => {
    expect(() =>
      readLivenessConfig({ LIVENESS_TTL_SECONDS: "59" }, client),
    ).toThrow("LIVENESS_TTL_SECONDS");
  });

  it("ttlSecondsが2147483647を超えればエラーを投げる", () => {
    expect(() =>
      readLivenessConfig({ LIVENESS_TTL_SECONDS: "2147483648" }, client),
    ).toThrow("LIVENESS_TTL_SECONDS");
  });

  it("intervalMsがttlSeconds以上ならエラーを投げる", () => {
    expect(() =>
      readLivenessConfig(
        {
          LIVENESS_INTERVAL_MS: "600000",
          LIVENESS_TTL_SECONDS: "600",
        },
        client,
      ),
    ).toThrow("LIVENESS_INTERVAL_MS");
  });
});
