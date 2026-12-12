import type { StreamingSite } from "@fuguo-api/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeReporterClient } from "../src/home_reporter_client";
import type {
  StreamingInfoMessage,
  SubscribeToStreamingInfo,
} from "../src/streaming_info";
import {
  readStreamingUrlsConfig,
  startStreamingUrlsRecording,
  streamUrlOf,
} from "../src/streaming_urls";

const createClient = (
  post: HomeReporterClient["post"],
): HomeReporterClient => ({
  apiBaseUrl: "https://api.example",
  post,
  signedHeaders: () => ({}),
});

const message = (
  site: StreamingSite,
  isStreaming: boolean,
  streamId?: string,
): StreamingInfoMessage => ({
  type: "streaming_info",
  site,
  isStreaming,
  wasStreaming: false,
  streamId,
});

const flush = () => vi.advanceTimersByTimeAsync(0);

const createHarness = (post: HomeReporterClient["post"]) => {
  let onStreamingInfo: ((message: StreamingInfoMessage) => void) | undefined;
  let onDisconnect: (() => void) | undefined;
  const unsubscribe = vi.fn<() => void>();
  const subscribe = vi.fn<SubscribeToStreamingInfo>(
    (_hubUrl, nextOnStreamingInfo, nextOnDisconnect) => {
      onStreamingInfo = nextOnStreamingInfo;
      onDisconnect = nextOnDisconnect;
      return unsubscribe;
    },
  );

  const stop = startStreamingUrlsRecording(
    { client: createClient(post), hubUrl: "http://hub.example:8888" },
    subscribe,
  );

  return {
    stop,
    subscribe,
    unsubscribe,
    emit: (info: StreamingInfoMessage) => onStreamingInfo?.(info),
    disconnect: () => onDisconnect?.(),
  };
};

describe("streamUrlOf", () => {
  it("niconicoのstreamIdから視聴URLを作る", () => {
    expect(streamUrlOf(message("niconico", true, "lv351748501"))).toBe(
      "https://live.nicovideo.jp/watch/lv351748501",
    );
  });

  it("youtubeのstreamIdから視聴URLを作る", () => {
    expect(streamUrlOf(message("youtube", true, "abc123"))).toBe(
      "https://www.youtube.com/watch?v=abc123",
    );
  });

  it("配信していなければnullを返す", () => {
    expect(streamUrlOf(message("niconico", false, "lv351748501"))).toBeNull();
  });

  it("配信中でもstreamIdが無ければnullを返す", () => {
    expect(streamUrlOf(message("youtube", true))).toBeNull();
  });

  it("streamIdが空文字ならnullを返す", () => {
    expect(streamUrlOf(message("niconico", true, ""))).toBeNull();
  });
});

describe("startStreamingUrlsRecording", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("配信中のメッセージで/api/streaming_urlsへURLをPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/streaming_urls", {
      site: "niconico",
      url: "https://live.nicovideo.jp/watch/lv351748501",
    });

    harness.stop();
  });

  it("初回の配信停止メッセージでもnullをPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("youtube", false));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/streaming_urls", {
      site: "youtube",
      url: null,
    });

    harness.stop();
  });

  it("同じ値を二度送らない", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();
    harness.emit(message("niconico", true, "lv351748501"));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);

    harness.stop();
  });

  it("値が変わればPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv1"));
    await flush();
    harness.emit(message("niconico", true, "lv2"));
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual({
      site: "niconico",
      url: "https://live.nicovideo.jp/watch/lv2",
    });

    harness.stop();
  });

  it("POSTに失敗したらconsole.errorを出し、次の配信情報で同じ値を再送する", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const post = vi
      .fn<HomeReporterClient["post"]>()
      .mockRejectedValueOnce(new Error("post failed"))
      .mockResolvedValue(undefined);
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();
    expect(error).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();

    expect(post).toHaveBeenCalledTimes(2);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();

    expect(post).toHaveBeenCalledTimes(2);

    harness.stop();
  });

  it("hub切断で両サイトにnullをPOSTする", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    harness.emit(message("youtube", true, "abc123"));
    await flush();
    harness.disconnect();
    await flush();

    expect(post.mock.calls.slice(2)).toEqual([
      ["/api/streaming_urls", { site: "niconico", url: null }],
      ["/api/streaming_urls", { site: "youtube", url: null }],
    ]);

    harness.stop();
  });

  it("hub切断時に既にnullを送っていたサイトはPOSTしない", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("youtube", false));
    await flush();
    expect(post).toHaveBeenCalledTimes(1);

    harness.disconnect();
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual({ site: "niconico", url: null });

    harness.stop();
  });

  it("停止すると購読を解除し、以降POSTしない", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();
    expect(post).toHaveBeenCalledTimes(1);

    harness.stop();
    harness.stop();

    expect(harness.unsubscribe).toHaveBeenCalledTimes(1);

    harness.emit(message("youtube", true, "abc123"));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
  });

  it("subscribeが同期メッセージを流した後に例外を投げたらPOSTせず同じ例外を投げる", async () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const error = new Error("subscribe failed");
    const subscribe = vi.fn<SubscribeToStreamingInfo>(
      (_hubUrl, onStreamingInfo) => {
        onStreamingInfo(message("niconico", true, "lv351748501"));
        throw error;
      },
    );

    expect(() =>
      startStreamingUrlsRecording(
        { client: createClient(post), hubUrl: "http://hub.example:8888" },
        subscribe,
      ),
    ).toThrow(error);

    await flush();

    expect(post).not.toHaveBeenCalled();
  });

  it("同一サイトのPOSTは直列に実行される", async () => {
    const resolvers: Array<() => void> = [];
    const post = vi.fn<HomeReporterClient["post"]>(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    harness.emit(message("niconico", false));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
    expect(resolvers).toHaveLength(1);

    resolvers.shift()?.();
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(resolvers).toHaveLength(1);

    resolvers.shift()?.();
    await flush();

    harness.stop();
  });

  it("サイトが違えばPOSTは直列化されない", async () => {
    const resolvers: Array<() => void> = [];
    const post = vi.fn<HomeReporterClient["post"]>(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    harness.emit(message("youtube", true, "abc123"));
    await flush();

    expect(post).toHaveBeenCalledTimes(2);
    expect(resolvers).toHaveLength(2);

    for (const resolve of resolvers.splice(0)) {
      resolve();
    }
    await flush();

    harness.stop();
  });

  it("停止時に進行中のPOSTが終わっても以降は送らない", async () => {
    let resolvePost: (() => void) | undefined;
    const post = vi.fn<HomeReporterClient["post"]>(
      () =>
        new Promise<void>((resolve) => {
          resolvePost = resolve;
        }),
    );
    const harness = createHarness(post);

    harness.emit(message("niconico", true, "lv351748501"));
    await flush();
    expect(post).toHaveBeenCalledTimes(1);

    harness.stop();
    resolvePost?.();
    await flush();

    harness.emit(message("youtube", true, "abc123"));
    await flush();

    expect(post).toHaveBeenCalledTimes(1);
  });

  it("subscribeにhubUrlを渡す", () => {
    const post = vi.fn<HomeReporterClient["post"]>(() => Promise.resolve());
    const harness = createHarness(post);

    expect(harness.subscribe).toHaveBeenCalledWith(
      "http://hub.example:8888",
      expect.any(Function),
      expect.any(Function),
    );

    harness.stop();
  });
});

describe("readStreamingUrlsConfig", () => {
  it("clientと既定hubUrlを返す", () => {
    const client = createClient(() => Promise.resolve());

    const config = readStreamingUrlsConfig({}, client);

    expect(config.client).toBe(client);
    expect(config.hubUrl).toBe("http://localhost:8888");
  });

  it("環境変数でhubUrlを上書きする", () => {
    const client = createClient(() => Promise.resolve());

    expect(
      readStreamingUrlsConfig(
        { STREAMING_KIT_HUB_URL: "https://hub.example:8888" },
        client,
      ).hubUrl,
    ).toBe("https://hub.example:8888");
  });

  it("hubUrlがhttpでもhttpsでもなければエラーを投げる", () => {
    const client = createClient(() => Promise.resolve());

    expect(() =>
      readStreamingUrlsConfig(
        { STREAMING_KIT_HUB_URL: "ftp://hub.example:8888" },
        client,
      ),
    ).toThrow("STREAMING_KIT_HUB_URL");
  });
});
