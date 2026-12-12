import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createReconnectingWebSocketConnection,
  type ReconnectingWebSocketSocket,
} from "../src/reconnecting_websocket";

class FakeSocket implements ReconnectingWebSocketSocket {
  readyState = 0;
  sent: string[] = [];
  private _onOpen: (() => void) | null = null;
  private _onClose: (() => void) | null = null;
  private _onError: ((error: unknown) => void) | null = null;

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  onOpen(handler: () => void): void {
    this._onOpen = handler;
  }

  onClose(handler: () => void): void {
    this._onClose = handler;
  }

  onError(handler: (error: unknown) => void): void {
    this._onError = handler;
  }

  open(): void {
    this.readyState = 1;
    this._onOpen?.();
  }

  serverClose(): void {
    this.readyState = 3;
    this._onClose?.();
  }

  fail(error: unknown): void {
    this._onError?.(error);
  }
}

const createHarness = (createSocketImpl?: () => FakeSocket) => {
  const sockets: FakeSocket[] = [];
  const createSocket = vi.fn<() => FakeSocket>(() => {
    const socket = createSocketImpl?.() ?? new FakeSocket();
    sockets.push(socket);
    return socket;
  });
  const onError = vi.fn<(error: unknown) => void>();
  const connection = createReconnectingWebSocketConnection({
    createSocket,
    onError,
  });
  return {
    connection,
    createSocket,
    onError,
    sockets,
    latest: () => sockets[sockets.length - 1],
  };
};

describe("createReconnectingWebSocketConnection.start", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("startするまでソケットを作らない", () => {
    const harness = createHarness();

    expect(harness.createSocket).not.toHaveBeenCalled();

    harness.connection.stop();
  });

  it("startでソケットを作る", () => {
    const harness = createHarness();

    harness.connection.start();

    expect(harness.sockets).toHaveLength(1);

    harness.connection.stop();
  });

  it("startを2回呼んでもソケットを2つ作らない", () => {
    const harness = createHarness();

    harness.connection.start();
    harness.connection.start();

    expect(harness.sockets).toHaveLength(1);

    harness.connection.stop();
  });

  it("ソケット作成が例外を投げても例外を出さず再接続を試みる", () => {
    const cause = new Error("connect failed");
    const harness = createHarness();
    harness.createSocket.mockImplementationOnce(() => {
      throw cause;
    });

    expect(() => harness.connection.start()).not.toThrow();
    expect(harness.onError).toHaveBeenCalledWith(cause);

    vi.advanceTimersByTime(1_000);
    expect(harness.createSocket).toHaveBeenCalledTimes(2);

    harness.connection.stop();
  });
});

describe("createReconnectingWebSocketConnection.send", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("接続済みならデータをそのまま送る", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.latest().open();

    harness.connection.send("hello");

    expect(harness.latest().sent).toEqual(["hello"]);

    harness.connection.stop();
  });

  it("未接続なら最新値を保持し接続時に送る", () => {
    const harness = createHarness();
    harness.connection.start();

    harness.connection.send("first");
    harness.connection.send("second");
    expect(harness.latest().sent).toEqual([]);

    harness.latest().open();

    expect(harness.latest().sent).toEqual(["second"]);

    harness.connection.stop();
  });

  it("送信が例外を投げても例外を出さずonErrorへ渡す", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.latest().open();
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    expect(() => harness.connection.send("hello")).not.toThrow();
    expect(harness.onError).toHaveBeenCalledTimes(1);

    harness.connection.stop();
  });

  it("送信に失敗した値は再接続時の再送対象に残る", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.latest().open();
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    harness.connection.send("hello");
    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);
    harness.latest().open();

    expect(harness.latest().sent).toEqual(["hello"]);

    harness.connection.stop();
  });

  it("start前にsendした最新値を接続時に送る", () => {
    const harness = createHarness();

    harness.connection.send("before-start");
    harness.connection.start();
    harness.latest().open();

    expect(harness.latest().sent).toEqual(["before-start"]);

    harness.connection.stop();
  });

  it("停止後は送らない", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.latest().open();

    harness.connection.stop();
    harness.connection.send("hello");

    expect(harness.latest().sent).toEqual([]);
  });
});

describe("createReconnectingWebSocketConnectionの再接続", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("切断すると1秒後に再接続する", () => {
    const harness = createHarness();
    harness.connection.start();

    harness.latest().serverClose();
    vi.advanceTimersByTime(999);
    expect(harness.sockets).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(2);

    harness.connection.stop();
  });

  it("再接続に失敗し続けると待ち時間が30秒まで延びる", () => {
    const harness = createHarness();
    harness.connection.start();
    const delays = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];

    for (const delay of delays) {
      const count = harness.sockets.length;
      harness.latest().serverClose();
      vi.advanceTimersByTime(delay - 1);
      expect(harness.sockets).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(harness.sockets).toHaveLength(count + 1);
    }

    harness.connection.stop();
  });

  it("接続に成功すると待ち時間が1秒に戻る", () => {
    const harness = createHarness();
    harness.connection.start();

    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);
    harness.latest().open();
    harness.latest().serverClose();
    vi.advanceTimersByTime(1_000);

    expect(harness.sockets).toHaveLength(3);

    harness.connection.stop();
  });

  it("ソケットのエラーをonErrorへ渡す", () => {
    const harness = createHarness();
    harness.connection.start();
    const cause = new Error("connection refused");

    harness.latest().fail(cause);

    expect(harness.onError).toHaveBeenCalledWith(cause);

    harness.connection.stop();
  });

  it("接続時の再送が例外を投げても例外を出さずonErrorへ渡す", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.connection.send("hello");
    harness.latest().send = () => {
      throw new Error("send failed");
    };

    expect(() => harness.latest().open()).not.toThrow();
    expect(harness.onError).toHaveBeenCalledTimes(1);

    harness.connection.stop();
  });
});

describe("createReconnectingWebSocketConnection.stop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("停止するとソケットを閉じ再接続しない", () => {
    const harness = createHarness();
    harness.connection.start();
    const socket = harness.latest();

    harness.connection.stop();
    harness.connection.stop();

    expect(socket.readyState).toBe(3);

    vi.advanceTimersByTime(60_000);
    expect(harness.sockets).toHaveLength(1);
  });

  it("停止してからstartしてもソケットを作らない", () => {
    const harness = createHarness();

    harness.connection.stop();
    harness.connection.start();

    expect(harness.createSocket).not.toHaveBeenCalled();
  });

  it("切断後に停止すると再接続しない", () => {
    const harness = createHarness();
    harness.connection.start();
    harness.latest().serverClose();

    harness.connection.stop();
    vi.advanceTimersByTime(60_000);

    expect(harness.sockets).toHaveLength(1);
  });
});
