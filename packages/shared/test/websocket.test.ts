import { afterEach, describe, expect, it, vi } from "vitest";
import {
  broadcastToSockets,
  closeSocket,
  configureAutoResponse,
  isSendableCloseCode,
} from "../src/websocket";

describe("isSendableCloseCode", () => {
  it.each([1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 3000, 4999])(
    "%iは送信できる",
    (code) => {
      expect(isSendableCloseCode(code)).toBe(true);
    },
  );

  it.each([1004, 1005, 1006, 1012, 1015, 2999, 5000])(
    "%iは送信できない",
    (code) => {
      expect(isSendableCloseCode(code)).toBe(false);
    },
  );
});

describe("closeSocket", () => {
  const createSocket = () => {
    const close = vi.fn<(code?: number, reason?: string) => void>();
    return { socket: { close }, close };
  };

  it.each([1000, 1011, 3000, 4999])(
    "送信できるcode %iはcodeとreasonで閉じる",
    (code) => {
      const { socket, close } = createSocket();

      closeSocket(socket, code, "bye");

      expect(close).toHaveBeenCalledWith(code, "bye");
    },
  );

  it.each([1005, 1006, 1012, 5000])(
    "送信できないcode %iはcodeなしで閉じる",
    (code) => {
      const { socket, close } = createSocket();

      closeSocket(socket, code, "bye");

      expect(close).toHaveBeenCalledWith();
    },
  );
});

describe("broadcastToSockets", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("全ソケットへ同じデータを送る", () => {
    const first = { send: vi.fn<(data: string) => void>() };
    const second = { send: vi.fn<(data: string) => void>() };

    broadcastToSockets([first, second], "hello");

    expect(first.send).toHaveBeenCalledWith("hello");
    expect(second.send).toHaveBeenCalledWith("hello");
  });

  it("1つのソケットが例外を投げても残りへ送りconsole.errorを出す", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      send: () => {
        throw new Error("closed");
      },
    };
    const healthy = { send: vi.fn<(data: string) => void>() };

    broadcastToSockets([broken, healthy], "hello");

    expect(healthy.send).toHaveBeenCalledWith("hello");
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe("configureAutoResponse", () => {
  it("ping/pongの組を設定する", () => {
    const setWebSocketAutoResponse =
      vi.fn<(request: string, response: string) => void>();

    configureAutoResponse({ setWebSocketAutoResponse });

    expect(setWebSocketAutoResponse).toHaveBeenCalledWith("ping", "pong");
  });
});
