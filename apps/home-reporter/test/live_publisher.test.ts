import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type WebSocket from "ws";
import {
  type CreateLiveSocket,
  type LivePublisherConfig,
  liveUpstreamUrl,
  readLivePublisherConfig,
  startLivePublishing,
} from "../src/live_publisher";
import type {
  MediaInfoMessage,
  SubscribeToMediaInfo,
} from "../src/streaming_kit_hub";

const config: LivePublisherConfig = {
  apiBaseUrl: "http://api.example",
  secret: "secret",
  hubUrl: "http://hub.example:8888",
};

const mediaInfo = (progress = 123): MediaInfoMessage => ({
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progress,
  duration: 1440,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
});

class FakeSocket {
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  serverClose(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  fail(error: unknown): void {
    this.onerror?.(error);
  }
}

const createHarness = () => {
  let onMediaInfo: ((message: MediaInfoMessage) => void) | undefined;
  const unsubscribe = vi.fn<() => void>();
  const subscribe = vi.fn<SubscribeToMediaInfo>((_hubUrl, nextOnMediaInfo) => {
    onMediaInfo = nextOnMediaInfo;
    return unsubscribe;
  });
  const sockets: FakeSocket[] = [];
  const createSocket = vi.fn<CreateLiveSocket>((_url, _headers) => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket as unknown as WebSocket;
  });

  const stop = startLivePublishing(config, subscribe, createSocket);

  return {
    stop,
    subscribe,
    unsubscribe,
    createSocket,
    sockets,
    emit: (message: MediaInfoMessage) => onMediaInfo?.(message),
    latest: () => sockets[sockets.length - 1],
  };
};

describe("liveUpstreamUrl", () => {
  it("httpのベースURLをwsに変換する", () => {
    expect(liveUpstreamUrl("http://api.example")).toBe(
      "ws://api.example/api/live/upstream",
    );
  });

  it("httpsのベースURLをwssに変換する", () => {
    expect(liveUpstreamUrl("https://api.example")).toBe(
      "wss://api.example/api/live/upstream",
    );
  });

  it("末尾スラッシュを二重にしない", () => {
    expect(liveUpstreamUrl("http://api.example/")).toBe(
      "ws://api.example/api/live/upstream",
    );
  });

  it("ベースURLのパスを保持する", () => {
    expect(liveUpstreamUrl("https://api.example/fuguo")).toBe(
      "wss://api.example/fuguo/api/live/upstream",
    );
  });
});

describe("readLivePublisherConfig", () => {
  it("両方の環境変数が揃っていれば設定を返す", () => {
    expect(
      readLivePublisherConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        LIVE_UPDATE_SECRET: "secret",
      }),
    ).toEqual({
      apiBaseUrl: "https://api.example",
      secret: "secret",
      hubUrl: "http://localhost:8888",
    });
  });

  it("STREAMING_KIT_HUB_URLをhubUrlに使う", () => {
    expect(
      readLivePublisherConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        LIVE_UPDATE_SECRET: "secret",
        STREAMING_KIT_HUB_URL: "http://hub.example:8888",
      }),
    ).toMatchObject({ hubUrl: "http://hub.example:8888" });
  });

  it.each([
    ["FUGUO_API_BASE_URLだけ", { FUGUO_API_BASE_URL: "https://api.example" }],
    ["LIVE_UPDATE_SECRETだけ", { LIVE_UPDATE_SECRET: "secret" }],
    ["どちらも無い", {}],
  ])("%sならnullを返す", (_name, env) => {
    expect(readLivePublisherConfig(env)).toBeNull();
  });

  it("空文字は未設定として扱う", () => {
    expect(
      readLivePublisherConfig({
        FUGUO_API_BASE_URL: "",
        LIVE_UPDATE_SECRET: "secret",
      }),
    ).toBeNull();
  });

  it.each(["ftp://api.example", "api.example"])(
    "FUGUO_API_BASE_URLが%sならエラーを投げる",
    (value) => {
      expect(() =>
        readLivePublisherConfig({
          FUGUO_API_BASE_URL: value,
          LIVE_UPDATE_SECRET: "secret",
        }),
      ).toThrow("FUGUO_API_BASE_URL");
    },
  );
});

describe("startLivePublishing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("hubUrlを購読する", () => {
    const harness = createHarness();

    expect(harness.subscribe).toHaveBeenCalledWith(
      config.hubUrl,
      expect.any(Function),
    );

    harness.stop();
  });

  it("upstream URLとAuthorizationヘッダでソケットを作る", () => {
    const harness = createHarness();

    expect(harness.createSocket).toHaveBeenCalledWith(
      "ws://api.example/api/live/upstream",
      { Authorization: "Bearer secret" },
    );

    harness.stop();
  });

  it("接続済みならmediaInfoをそのままJSONで送る", () => {
    const harness = createHarness();
    harness.latest().open();

    const message = mediaInfo();
    harness.emit(message);

    expect(harness.latest().sent).toEqual([JSON.stringify(message)]);

    harness.stop();
  });

  it("未接続なら最新値を保持し接続時に送る", () => {
    const harness = createHarness();

    harness.emit(mediaInfo(1));
    harness.emit(mediaInfo(2));
    expect(harness.latest().sent).toEqual([]);

    harness.latest().open();

    expect(harness.latest().sent).toEqual([JSON.stringify(mediaInfo(2))]);

    harness.stop();
  });

  it("接続後に受信したmediaInfoは順に送る", () => {
    const harness = createHarness();
    harness.latest().open();

    harness.emit(mediaInfo(1));
    harness.emit(mediaInfo(2));

    expect(harness.latest().sent).toEqual([
      JSON.stringify(mediaInfo(1)),
      JSON.stringify(mediaInfo(2)),
    ]);

    harness.stop();
  });

  it("切断すると1秒後に再接続する", () => {
    const harness = createHarness();

    harness.latest().serverClose();
    vi.advanceTimersByTime(999);
    expect(harness.sockets).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(2);

    harness.stop();
  });

  it("再接続に失敗し続けると待ち時間が30秒まで延びる", () => {
    const harness = createHarness();
    const delays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];

    for (const delay of delays) {
      const count = harness.sockets.length;
      harness.latest().serverClose();
      vi.advanceTimersByTime(delay - 1);
      expect(harness.sockets).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(harness.sockets).toHaveLength(count + 1);
    }

    harness.stop();
  });

  it("接続に成功すると待ち時間が1秒に戻る", () => {
    const harness = createHarness();

    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);
    harness.latest().open();
    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);

    expect(harness.sockets).toHaveLength(3);

    harness.stop();
  });

  it("停止すると購読を解除しソケットを閉じ再接続しない", () => {
    const harness = createHarness();
    const socket = harness.latest();

    harness.stop();
    harness.stop();

    expect(harness.unsubscribe).toHaveBeenCalledTimes(1);
    expect(socket.readyState).toBe(3);

    vi.advanceTimersByTime(60_000);
    expect(harness.sockets).toHaveLength(1);
  });

  it("停止後はmediaInfoを送らない", () => {
    const harness = createHarness();
    harness.latest().open();

    harness.stop();
    harness.emit(mediaInfo());

    expect(harness.latest().sent).toEqual([]);
  });

  it("ソケットのエラーをconsole.errorに出す", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = createHarness();
    const cause = new Error("connection refused");

    harness.latest().fail(cause);

    expect(error).toHaveBeenCalledWith(cause);

    harness.stop();
  });

  it("購読が例外を投げたらソケットを作らず同じ例外を投げる", () => {
    const cause = new Error("subscribe failed");
    const subscribe = vi.fn<SubscribeToMediaInfo>(() => {
      throw cause;
    });
    const createSocket = vi.fn<CreateLiveSocket>();

    expect(() => startLivePublishing(config, subscribe, createSocket)).toThrow(
      cause,
    );
    expect(createSocket).not.toHaveBeenCalled();
  });
});
