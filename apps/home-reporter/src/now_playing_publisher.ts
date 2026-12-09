import {
  type MediaInfoMessage,
  NOW_PLAYING_UPSTREAM_PATH,
} from "@fuguo-api/shared";
import WebSocket from "ws";
import type { HomeReporterClient } from "./home_reporter_client";
import {
  type SubscribeToMediaInfo,
  subscribeToMediaInfo,
} from "./streaming_kit_hub";

const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

export type NowPlayingPublisherConfig = {
  client: HomeReporterClient;
  hubUrl: string;
};

export type CreateNowPlayingSocket = (
  url: string,
  headers: Record<string, string>,
) => WebSocket;

const createNowPlayingSocket: CreateNowPlayingSocket = (url, headers) =>
  new WebSocket(url, { headers });

export const nowPlayingUpstreamUrl = (apiBaseUrl: string): string => {
  const url = new URL(NOW_PLAYING_UPSTREAM_PATH, apiBaseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
};

export const startNowPlayingPublishing = (
  config: NowPlayingPublisherConfig,
  subscribe: SubscribeToMediaInfo = subscribeToMediaInfo,
  createSocket: CreateNowPlayingSocket = createNowPlayingSocket,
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
    let ws: WebSocket;
    try {
      ws = createSocket(
        nowPlayingUpstreamUrl(config.client.apiBaseUrl),
        config.client.signedHeaders("GET", NOW_PLAYING_UPSTREAM_PATH, ""),
      );
    } catch (error) {
      console.error(error);
      scheduleReconnect();
      return;
    }
    socket = ws;
    ws.onopen = () => {
      if (stopped) {
        return;
      }
      reconnectDelayMs = INITIAL_RECONNECT_DELAY_MS;
      if (latest !== null) {
        try {
          ws.send(JSON.stringify(latest));
        } catch (error) {
          console.error(error);
        }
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
      try {
        socket.send(JSON.stringify(message));
      } catch (error) {
        console.error(error);
      }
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
