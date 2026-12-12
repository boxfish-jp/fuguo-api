import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { subscribeToMediaInfo } from "../src/media_info_subscription";

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const socket = {
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, handler);
    }),
    off: vi.fn(() => {}),
    disconnect: vi.fn(),
  };
  const io = vi.fn(() => socket);
  return { handlers, socket, io };
});

vi.mock("socket.io-client", () => ({
  io: mocks.io,
}));

const hubMediaMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progress: 123,
  duration: 1440,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
} as const;

const convertedMediaMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progressSeconds: 123,
  durationSeconds: 1440,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
} as const;

const newNamedMediaMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progressSeconds: 45,
  durationSeconds: 210,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
} as const;

const progressNewNamedMediaMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progressSeconds: 123,
  duration: 1440,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
} as const;

const durationNewNamedMediaMessage = {
  type: "mediaInfo",
  kind: "anime",
  title: "テストアニメ",
  episode: "3",
  progress: 123,
  durationSeconds: 1440,
  artist: "",
  album: "",
  artworkUrl: "",
  uri: "",
  playbackStatus: "Playing",
} as const;

const validStreamingMessage = {
  type: "streaming_info",
  site: "niconico",
  isStreaming: true,
  wasStreaming: false,
  streamId: "lv351748501",
};

describe("subscribeToMediaInfo", () => {
  beforeEach(() => {
    mocks.io.mockClear();
    mocks.socket.on.mockClear();
    mocks.handlers.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("旧名のmediaInfoを新名に変換して渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(hubMediaMessage);

    expect(onMediaInfo).toHaveBeenCalledWith(convertedMediaMessage);
    expect(onMediaInfo.mock.calls[0][0]).not.toHaveProperty("progress");
    expect(onMediaInfo.mock.calls[0][0]).not.toHaveProperty("duration");

    unsubscribe();
  });

  it("新名のmediaInfoをそのまま渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(newNamedMediaMessage);

    expect(onMediaInfo).toHaveBeenCalledWith(newNamedMediaMessage);

    unsubscribe();
  });

  it("旧名と新名の両方がある場合は新名を優先する", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.({
      ...hubMediaMessage,
      progressSeconds: 999,
      durationSeconds: 9999,
    });

    expect(onMediaInfo).toHaveBeenCalledWith({
      ...convertedMediaMessage,
      progressSeconds: 999,
      durationSeconds: 9999,
    });

    unsubscribe();
  });

  it.each([
    ["再生位置のみ新名", progressNewNamedMediaMessage],
    ["総時間のみ新名", durationNewNamedMediaMessage],
  ])("量ごとに新名と旧名を解決して渡す（%s）", (_name, mixedMediaMessage) => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(mixedMediaMessage);

    expect(onMediaInfo).toHaveBeenCalledWith(convertedMediaMessage);

    unsubscribe();
  });

  it("量ごとに新名を優先して新名が0の場合も0を渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.({
      ...hubMediaMessage,
      progressSeconds: 0,
      durationSeconds: 0,
    });

    expect(onMediaInfo).toHaveBeenCalledWith({
      ...convertedMediaMessage,
      progressSeconds: 0,
      durationSeconds: 0,
    });

    unsubscribe();
  });

  it.each([
    [
      "progressが文字列でprogressSecondsが正当",
      { ...hubMediaMessage, progress: "123", progressSeconds: 123 },
    ],
    [
      "durationがNaNでdurationSecondsが正当",
      { ...hubMediaMessage, duration: Number.NaN, durationSeconds: 1440 },
    ],
  ])("%s場合は量ごとに新名の値で渡す", (_name, mediaMessage) => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(mediaMessage);

    expect(onMediaInfo).toHaveBeenCalledWith(convertedMediaMessage);

    unsubscribe();
  });

  it("追加フィールドを保持して渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.({ ...hubMediaMessage, extraField: "x" });

    expect(onMediaInfo).toHaveBeenCalledWith({
      ...convertedMediaMessage,
      extraField: "x",
    });

    unsubscribe();
  });

  it.each([
    [
      "progressSecondsがNaNでprogressが正当",
      { ...hubMediaMessage, progressSeconds: Number.NaN },
    ],
    [
      "durationSecondsが文字列でdurationが正当",
      { ...hubMediaMessage, durationSeconds: "1440" },
    ],
    [
      "durationSecondsが無限大でdurationが正当",
      { ...hubMediaMessage, durationSeconds: Number.POSITIVE_INFINITY },
    ],
  ])(
    "新名が不正な場合は旧名が正しくても渡さず警告する（%s）",
    (_name, invalidMediaMessage) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onMediaInfo = vi.fn();
      const unsubscribe = subscribeToMediaInfo(
        "http://hub.example:8888",
        onMediaInfo,
      );
      const handleMessage = mocks.handlers.get("message");

      handleMessage?.(invalidMediaMessage);

      expect(onMediaInfo).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("invalid mediaInfo message received");

      unsubscribe();
    },
  );

  it("streaming_infoはコールバックに渡さない", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(validStreamingMessage);

    expect(onMediaInfo).not.toHaveBeenCalled();

    unsubscribe();
  });

  it.each([
    ["titleが文字列でない", { ...hubMediaMessage, title: 1 }],
    ["progressがNaN", { ...hubMediaMessage, progress: Number.NaN }],
    [
      "progressSecondsとprogressが両方ない",
      { ...newNamedMediaMessage, progressSeconds: undefined },
    ],
    [
      "durationSecondsとdurationが両方ない",
      { ...hubMediaMessage, duration: undefined },
    ],
    [
      "durationSecondsが数値でない",
      { ...newNamedMediaMessage, durationSeconds: "210" },
    ],
    [
      "playbackStatusが違う",
      { ...hubMediaMessage, playbackStatus: "Buffering" },
    ],
  ])("%sメッセージをコールバックに渡さない", (_name, invalidMessage) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(invalidMessage);

    expect(onMediaInfo).not.toHaveBeenCalled();

    unsubscribe();
  });

  it("不正なmediaInfoはコールバックに渡さずconsole.warnを出す", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.({ ...hubMediaMessage, title: 1 });

    expect(onMediaInfo).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("invalid mediaInfo message received");

    unsubscribe();
  });

  it("disconnectでonDisconnectを呼ぶ", () => {
    const onDisconnect = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      vi.fn(),
      onDisconnect,
    );
    const handleDisconnect = mocks.handlers.get("disconnect");

    handleDisconnect?.();

    expect(onDisconnect).toHaveBeenCalledTimes(1);

    unsubscribe();
  });
});
