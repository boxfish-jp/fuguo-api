import customParser from "socket.io-msgpack-parser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readStreamingKitHubUrl,
  subscribeToHubMessages,
} from "../src/streaming_kit_hub";

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const socket = {
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, handler);
    }),
    off: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (handlers.get(event) === handler) {
        handlers.delete(event);
      }
    }),
    disconnect: vi.fn(),
  };
  const io = vi.fn(() => socket);
  return { handlers, socket, io };
});

vi.mock("socket.io-client", () => ({
  io: mocks.io,
}));

describe("readStreamingKitHubUrl", () => {
  it("未設定ならlocalhostを返す", () => {
    expect(readStreamingKitHubUrl({})).toBe("http://localhost:8888");
  });

  it("空文字なら既定値を返す", () => {
    expect(readStreamingKitHubUrl({ STREAMING_KIT_HUB_URL: "" })).toBe(
      "http://localhost:8888",
    );
  });

  it("設定値で上書きする", () => {
    expect(
      readStreamingKitHubUrl({
        STREAMING_KIT_HUB_URL: "https://hub.example:8888",
      }),
    ).toBe("https://hub.example:8888");
  });

  it.each(["ftp://hub.example:8888", "ws://hub.example:8888", "hub.example"])(
    "%sなら変数名を含むエラーを投げる",
    (value) => {
      expect(() =>
        readStreamingKitHubUrl({ STREAMING_KIT_HUB_URL: value }),
      ).toThrow("STREAMING_KIT_HUB_URL");
    },
  );
});

describe("subscribeToHubMessages", () => {
  beforeEach(() => {
    mocks.io.mockClear();
    mocks.socket.on.mockClear();
    mocks.socket.off.mockClear();
    mocks.socket.disconnect.mockClear();
    mocks.handlers.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ioにhubUrlとpathとparserとtransportsを渡す", () => {
    const unsubscribe = subscribeToHubMessages(
      "http://hub.example:8888",
      vi.fn(),
    );

    expect(mocks.io).toHaveBeenCalledWith("http://hub.example:8888", {
      path: "/ws",
      parser: customParser,
      transports: ["websocket"],
    });

    unsubscribe();
  });

  it("messageをそのままコールバックに渡す", () => {
    const onMessage = vi.fn();
    const unsubscribe = subscribeToHubMessages(
      "http://hub.example:8888",
      onMessage,
    );
    const handleMessage = mocks.handlers.get("message");
    const message = { type: "anything", value: 1 };

    handleMessage?.(message);

    expect(onMessage).toHaveBeenCalledWith(message);

    unsubscribe();
  });

  it("connect_errorはerror.messageだけをconsole.errorに出す", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unsubscribe = subscribeToHubMessages(
      "http://hub.example:8888",
      vi.fn(),
    );
    const handleConnectError = mocks.handlers.get("connect_error");

    handleConnectError?.(new Error("connection refused"));

    expect(error).toHaveBeenCalledWith("connection refused");

    unsubscribe();
  });

  it("disconnectでonDisconnectを呼ぶ", () => {
    const onDisconnect = vi.fn();
    const unsubscribe = subscribeToHubMessages(
      "http://hub.example:8888",
      vi.fn(),
      onDisconnect,
    );
    const handleDisconnect = mocks.handlers.get("disconnect");

    handleDisconnect?.();

    expect(onDisconnect).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("解除関数がmessageとconnect_errorとdisconnectのoffとsocket.disconnectを呼ぶ", () => {
    const unsubscribe = subscribeToHubMessages(
      "http://hub.example:8888",
      vi.fn(),
    );
    const handleMessage = mocks.handlers.get("message");
    const handleConnectError = mocks.handlers.get("connect_error");
    const handleDisconnect = mocks.handlers.get("disconnect");

    unsubscribe();

    expect(mocks.socket.off).toHaveBeenCalledWith("message", handleMessage);
    expect(mocks.socket.off).toHaveBeenCalledWith(
      "connect_error",
      handleConnectError,
    );
    expect(mocks.socket.off).toHaveBeenCalledWith(
      "disconnect",
      handleDisconnect,
    );
    expect(mocks.socket.off.mock.invocationCallOrder[2]).toBeLessThan(
      mocks.socket.disconnect.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.socket.disconnect).toHaveBeenCalledTimes(1);
  });
});
