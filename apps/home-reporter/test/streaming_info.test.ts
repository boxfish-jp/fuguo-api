import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isStreamingInfoMessage,
  subscribeToStreamingInfo,
} from "../src/streaming_info";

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

const validMessage = {
  type: "streaming_info",
  site: "niconico",
  isStreaming: true,
  wasStreaming: false,
  streamId: "lv351748501",
};

describe("isStreamingInfoMessage", () => {
  it("全フィールドが正しいメッセージを通す", () => {
    expect(isStreamingInfoMessage(validMessage)).toBe(true);
  });

  it("追加フィールドがあっても通す", () => {
    expect(isStreamingInfoMessage({ ...validMessage, extra: "x" })).toBe(true);
  });

  it("streamIdが無くても通す", () => {
    expect(
      isStreamingInfoMessage({
        type: "streaming_info",
        site: "youtube",
        isStreaming: false,
        wasStreaming: true,
      }),
    ).toBe(true);
  });

  it.each([
    ["null", null],
    ["配列", []],
    ["typeが違う", { ...validMessage, type: "other" }],
    ["siteが違う", { ...validMessage, site: "twitch" }],
    ["isStreamingが真偽値でない", { ...validMessage, isStreaming: "true" }],
    [
      "wasStreamingが欠落",
      { type: "streaming_info", site: "niconico", isStreaming: true },
    ],
    ["wasStreamingが真偽値でない", { ...validMessage, wasStreaming: "false" }],
    ["streamIdが文字列でない", { ...validMessage, streamId: 1 }],
  ])("%sメッセージを弾く", (_name, value) => {
    expect(isStreamingInfoMessage(value)).toBe(false);
  });
});

describe("subscribeToStreamingInfo", () => {
  beforeEach(() => {
    mocks.io.mockClear();
    mocks.socket.on.mockClear();
    mocks.handlers.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("正しいstreaming_infoだけコールバックに渡す", () => {
    const onStreamingInfo = vi.fn();
    const unsubscribe = subscribeToStreamingInfo(
      "http://hub.example:8888",
      onStreamingInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(validMessage);

    expect(onStreamingInfo).toHaveBeenCalledWith(validMessage);

    unsubscribe();
  });

  it.each([
    [
      "wasStreamingが欠落",
      { type: "streaming_info", site: "niconico", isStreaming: true },
    ],
    ["wasStreamingが真偽値でない", { ...validMessage, wasStreaming: "false" }],
    ["streamIdが文字列でない", { ...validMessage, streamId: 1 }],
  ])("%sメッセージをコールバックに渡さない", (_name, invalidMessage) => {
    const onStreamingInfo = vi.fn();
    const unsubscribe = subscribeToStreamingInfo(
      "http://hub.example:8888",
      onStreamingInfo,
    );
    const handleMessage = mocks.handlers.get("message");

    handleMessage?.(invalidMessage);

    expect(onStreamingInfo).not.toHaveBeenCalled();

    unsubscribe();
  });

  it("disconnectでonDisconnectを呼ぶ", () => {
    const onDisconnect = vi.fn();
    const unsubscribe = subscribeToStreamingInfo(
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
