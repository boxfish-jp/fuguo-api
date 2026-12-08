import WebSocket from "ws";
import {
  type MediaInfoMessage,
  readStreamingKitHubUrl,
  type SubscribeToMediaInfo,
  subscribeToMediaInfo,
} from "./streaming_kit_hub";

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

export type LivePublisherConfig = {
  apiBaseUrl: string;
  secret: string;
  hubUrl: string;
};

export type CreateLiveSocket = (
  url: string,
  headers: Record<string, string>,
) => WebSocket;

const createLiveSocket: CreateLiveSocket = (url, headers) =>
  new WebSocket(url, { headers });

export const liveUpstreamUrl = (apiBaseUrl: string): string => {
  const base = apiBaseUrl.endsWith("/") ? apiBaseUrl : `${apiBaseUrl}/`;
  const url = new URL("api/live/upstream", base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
};

const parseApiBaseUrl = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("FUGUO_API_BASE_URL must be an http or https URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("FUGUO_API_BASE_URL must be an http or https URL");
  }
  return value;
};

export const readLivePublisherConfig = (
  env: NodeJS.ProcessEnv,
): LivePublisherConfig | null => {
  const apiBaseUrl = env.FUGUO_API_BASE_URL;
  const secret = env.LIVE_UPDATE_SECRET;
  if (
    apiBaseUrl === undefined ||
    apiBaseUrl === "" ||
    secret === undefined ||
    secret === ""
  ) {
    return null;
  }
  return {
    apiBaseUrl: parseApiBaseUrl(apiBaseUrl),
    secret,
    hubUrl: readStreamingKitHubUrl(env),
  };
};

export const startLivePublishing = (
  config: LivePublisherConfig,
  subscribe: SubscribeToMediaInfo = subscribeToMediaInfo,
  createSocket: CreateLiveSocket = createLiveSocket,
): (() => void) => {
  let stopped = false;
  let latest: MediaInfoMessage | null = null;
  let socket: WebSocket | null = null;
  let reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const clearReconnectTimer = (): void => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
  };

  const scheduleReconnect = (): void => {
    if (stopped) {
      return;
    }
    clearReconnectTimer();
    const delay = reconnectDelayMs;
    reconnectDelayMs = Math.min(delay * 2, MAX_RECONNECT_DELAY_MS);
    reconnectTimer = setTimeout(connect, delay);
  };

  const connect = (): void => {
    if (stopped) {
      return;
    }
    const ws = createSocket(liveUpstreamUrl(config.apiBaseUrl), {
      Authorization: `Bearer ${config.secret}`,
    });
    socket = ws;
    ws.onopen = () => {
      if (stopped) {
        return;
      }
      reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
      if (latest !== null) {
        ws.send(JSON.stringify(latest));
      }
    };
    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
      }
      scheduleReconnect();
    };
    ws.onerror = (error) => {
      console.error(error);
    };
  };

  const handleMediaInfo = (message: MediaInfoMessage): void => {
    if (stopped) {
      return;
    }
    latest = message;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  };

  let unsubscribe: (() => void) | undefined;
  try {
    // onDisconnect を渡さず、socket.io の自動再接続に購読の維持を任せる。
    unsubscribe = subscribe(config.hubUrl, handleMediaInfo);
  } catch (error) {
    stopped = true;
    throw error;
  }
  connect();

  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearReconnectTimer();
    unsubscribe?.();
    socket?.close();
    socket = null;
  };
};
