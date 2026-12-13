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

const validMediaMessage = {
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

const oldNamedMediaMessage = {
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

  it("新名のmediaInfoをそのまま渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(validMediaMessage);

    expect(onMediaInfo).toHaveBeenCalledWith(validMediaMessage);

    unsubscribe();
  });

  it("追加フィールドを保持して渡す", () => {
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.({ ...validMediaMessage, extraField: "x" });

    expect(onMediaInfo).toHaveBeenCalledWith({
      ...validMediaMessage,
      extraField: "x",
    });

    unsubscribe();
  });

  it("旧名だけのmediaInfoをコールバックに渡さず警告する", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(oldNamedMediaMessage);

    expect(onMediaInfo).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("invalid mediaInfo message received");

    unsubscribe();
  });

  it.each([
    [
      "progressSecondsがなくprogressだけある",
      { ...validMediaMessage, progressSeconds: undefined, progress: 123 },
    ],
    [
      "durationSecondsがなくdurationだけある",
      { ...validMediaMessage, durationSeconds: undefined, duration: 1440 },
    ],
  ])(
    "%smediaInfoをコールバックに渡さず警告する",
    (_name, oldNamedMediaMessage) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const onMediaInfo = vi.fn();
      const unsubscribe = subscribeToMediaInfo(
        "http://hub.example:8888",
        onMediaInfo,
      );
      const handleMessage = mocks.handlers.get("message");

      handleMessage?.(oldNamedMediaMessage);

      expect(onMediaInfo).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith("invalid mediaInfo message received");

      unsubscribe();
    },
  );

  it("streaming_infoはコールバックに渡さず警告も出さない", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(validStreamingMessage);

    expect(onMediaInfo).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();

    unsubscribe();
  });

  it.each([
    ["titleが文字列でない", { ...validMediaMessage, title: 1 }],
    [
      "progressSecondsがNaN",
      { ...validMediaMessage, progressSeconds: Number.NaN },
    ],
    [
      "durationSecondsが文字列",
      { ...validMediaMessage, durationSeconds: "1440" },
    ],
    [
      "durationSecondsが無限大",
      { ...validMediaMessage, durationSeconds: Number.POSITIVE_INFINITY },
    ],
    [
      "progressSecondsが欠落",
      { ...validMediaMessage, progressSeconds: undefined },
    ],
    [
      "durationSecondsが欠落",
      { ...validMediaMessage, durationSeconds: undefined },
    ],
    [
      "playbackStatusが違う",
      { ...validMediaMessage, playbackStatus: "Buffering" },
    ],
  ])("%sメッセージをコールバックに渡さず警告する", (_name, invalidMessage) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onMediaInfo = vi.fn();
    const unsubscribe = subscribeToMediaInfo(
      "http://hub.example:8888",
      onMediaInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(invalidMessage);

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
