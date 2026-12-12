const WEB_SOCKET_OPEN_READY_STATE = 1;

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

export type ReconnectingWebSocketSocket = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onOpen(handler: () => void): void;
  onClose(handler: () => void): void;
  onError(handler: (error: unknown) => void): void;
};

export type ReconnectingWebSocketConfig = {
  createSocket: () => ReconnectingWebSocketSocket;
  onError?: (error: unknown) => void;
};

export type ReconnectingWebSocketConnection = {
  start: () => void;
  send: (data: string) => void;
  stop: () => void;
};

export const createReconnectingWebSocketConnection = (
  config: ReconnectingWebSocketConfig,
): ReconnectingWebSocketConnection => {
  const reportError =
    config.onError ?? ((error: unknown): void => console.error(error));
  let state: "idle" | "running" | "stopped" = "idle";
  let latest: string | null = null;
  let socket: ReconnectingWebSocketSocket | null = null;
  let reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const clearReconnectTimer = (): void => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
  };

  const scheduleReconnect = (): void => {
    if (state !== "running") {
      return;
    }
    clearReconnectTimer();
    const delay = reconnectDelayMs;
    reconnectDelayMs = Math.min(delay * 2, MAX_RECONNECT_DELAY_MS);
    reconnectTimer = setTimeout(connect, delay);
  };

  const connect = (): void => {
    if (state !== "running") {
      return;
    }
    let ws: ReconnectingWebSocketSocket;
    try {
      ws = config.createSocket();
    } catch (error) {
      reportError(error);
      scheduleReconnect();
      return;
    }
    socket = ws;
    ws.onOpen(() => {
      if (state !== "running") {
        return;
      }
      reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
      if (latest !== null) {
        try {
          ws.send(latest);
        } catch (error) {
          reportError(error);
        }
      }
    });
    ws.onClose(() => {
      if (socket === ws) {
        socket = null;
      }
      scheduleReconnect();
    });
    ws.onError((error) => {
      reportError(error);
    });
  };

  return {
    start: () => {
      if (state !== "idle") {
        return;
      }
      state = "running";
      connect();
    },
    send: (data: string) => {
      if (state === "stopped") {
        return;
      }
      latest = data;
      if (socket?.readyState === WEB_SOCKET_OPEN_READY_STATE) {
        try {
          socket.send(data);
        } catch (error) {
          reportError(error);
        }
      }
    },
    stop: () => {
      if (state === "stopped") {
        return;
      }
      state = "stopped";
      clearReconnectTimer();
      socket?.close();
      socket = null;
    },
  };
};
