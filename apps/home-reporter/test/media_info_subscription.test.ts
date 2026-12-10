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

  it("正しいmediaInfoだけコールバックに渡す", () => {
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
    ["titleが文字列でない", { ...validMediaMessage, title: 1 }],
    ["progressがNaN", { ...validMediaMessage, progress: Number.NaN }],
    [
      "playbackStatusが違う",
      { ...validMediaMessage, playbackStatus: "Buffering" },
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

    handleMessage?.({ ...validMediaMessage, title: 1 });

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
