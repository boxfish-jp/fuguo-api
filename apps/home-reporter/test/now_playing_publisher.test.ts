import type { MediaInfoMessage } from "@fuguo-api/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type WebSocket from "ws";
import type { HomeReporterClient } from "../src/home_reporter_client";
import {
  type CreateNowPlayingSocket,
  nowPlayingUpstreamUrl,
  startNowPlayingPublishing,
} from "../src/now_playing_publisher";
import type { SubscribeToMediaInfo } from "../src/streaming_kit_hub";

const signedHeaders = {
  "X-Home-Timestamp": "1800000000",
  "X-Home-Signature": "sig",
};

const createClient = (): HomeReporterClient => ({
  apiBaseUrl: "http://api.example",
  post: () => Promise.resolve(),
  signedHeaders: vi.fn(() => signedHeaders),
});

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
  const createSocket = vi.fn<CreateNowPlayingSocket>((_url, _headers) => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket as unknown as WebSocket;
  });
  const client = createClient();

  const stop = startNowPlayingPublishing(
    { client, hubUrl: "http://hub.example:8888" },
    subscribe,
    createSocket,
  );

  return {
    stop,
    subscribe,
    unsubscribe,
    createSocket,
    client,
    sockets,
    emit: (message: MediaInfoMessage) => onMediaInfo?.(message),
    latest: () => sockets[sockets.length - 1],
  };
};

describe("nowPlayingUpstreamUrl", () => {
  it("httpのベースURLをwsに変換する", () => {
    expect(nowPlayingUpstreamUrl("http://api.example")).toBe(
      "ws://api.example/api/now_playing/upstream",
    );
  });

  it("httpsのベースURLをwssに変換する", () => {
    expect(nowPlayingUpstreamUrl("https://api.example")).toBe(
      "wss://api.example/api/now_playing/upstream",
    );
  });

  it("末尾スラッシュを二重にしない", () => {
    expect(nowPlayingUpstreamUrl("http://api.example/")).toBe(
      "ws://api.example/api/now_playing/upstream",
    );
  });

  it("ベースURLのパスは使わずホスト直下へ繋ぐ", () => {
    expect(nowPlayingUpstreamUrl("https://api.example/fuguo")).toBe(
      "wss://api.example/api/now_playing/upstream",
    );
  });
});

describe("startNowPlayingPublishing", () => {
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
      "http://hub.example:8888",
      expect.any(Function),
    );

    harness.stop();
  });

  it("upstream URLと署名ヘッダでソケットを作りAuthorizationは付けない", () => {
    const harness = createHarness();

    expect(harness.client.signedHeaders).toHaveBeenCalledWith(
      "GET",
      "/api/now_playing/upstream",
      "",
    );
    expect(harness.createSocket).toHaveBeenCalledWith(
      "ws://api.example/api/now_playing/upstream",
      signedHeaders,
    );
    const [, headers] = harness.createSocket.mock.calls[0];
    expect(headers).not.toHaveProperty("Authorization");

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

  it("切断すると1秒後に再接続し署名を作り直す", () => {
    const harness = createHarness();

    harness.latest().serverClose();
    vi.advanceTimersByTime(999);
    expect(harness.sockets).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(2);
    expect(harness.client.signedHeaders).toHaveBeenCalledTimes(2);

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
    const createSocket = vi.fn<CreateNowPlayingSocket>();

    expect(() =>
      startNowPlayingPublishing(
        { client: createClient(), hubUrl: "http://hub.example:8888" },
        subscribe,
        createSocket,
      ),
    ).toThrow(cause);
    expect(createSocket).not.toHaveBeenCalled();
  });

  it("ソケット作成が例外を投げても例外を出さず再接続を試みる", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unsubscribe = vi.fn<() => void>();
    const subscribe = vi.fn<SubscribeToMediaInfo>(() => unsubscribe);
    const socket = new FakeSocket();
    const createSocket = vi
      .fn<CreateNowPlayingSocket>()
      .mockImplementationOnce(() => {
        throw new Error("connect failed");
      })
      .mockImplementation(() => socket as unknown as WebSocket);

    let stop: (() => void) | undefined;
    expect(() => {
      stop = startNowPlayingPublishing(
        { client: createClient(), hubUrl: "http://hub.example:8888" },
        subscribe,
        createSocket,
      );
    }).not.toThrow();

    expect(error).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1_000);
    expect(createSocket).toHaveBeenCalledTimes(2);

    stop?.();
  });

  it("送信が例外を投げてもmediaInfoハンドラが例外を出さない", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = createHarness();
    harness.latest().open();
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    expect(() => harness.emit(mediaInfo())).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);

    harness.stop();
  });

  it("送信に失敗した値は再接続時の再送対象に残る", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = createHarness();
    harness.latest().open();
    const message = mediaInfo();
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    harness.emit(message);
    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);
    const reconnected = harness.latest();
    reconnected.open();

    expect(reconnected.sent).toEqual([JSON.stringify(message)]);
    expect(error).toHaveBeenCalledTimes(1);

    harness.stop();
  });

  it("接続時の再送が例外を投げてもonopenが例外を出さない", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const harness = createHarness();

    harness.emit(mediaInfo());
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    expect(() => harness.latest().open()).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);

    harness.stop();
  });
});
