import {
  createReconnectingWebSocketConnection,
  type ManagedSubscription,
  type MediaInfoMessage,
  NOW_PLAYING_UPSTREAM_PATH,
  type ReconnectingWebSocketSocket,
  startManagedSubscription,
  toWebSocketUrl,
} from "@fuguo-api/shared";
import WebSocket from "ws";
import type { HomeReporterClient } from "./home_reporter_client";
import {
  type SubscribeToMediaInfo,
  subscribeToMediaInfo,
} from "./media_info_subscription";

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

const toReconnectingWebSocketSocket = (
  socket: WebSocket,
): ReconnectingWebSocketSocket => ({
  get readyState() {
    return socket.readyState;
  },
  send: (data: string) => socket.send(data),
  close: () => socket.close(),
  onOpen: (handler: () => void) => {
    socket.onopen = () => handler();
  },
  onClose: (handler: () => void) => {
    socket.onclose = () => handler();
  },
  onError: (handler: (error: unknown) => void) => {
    socket.onerror = (event) => handler(event.error ?? event);
  },
});

export const startNowPlayingPublishing = (
  config: NowPlayingPublisherConfig,
  subscribe: SubscribeToMediaInfo = subscribeToMediaInfo,
  createSocket: CreateNowPlayingSocket = createNowPlayingSocket,
): (() => void) => {
  let subscription: ManagedSubscription | undefined;
  const connection = createReconnectingWebSocketConnection({
    createSocket: () =>
      toReconnectingWebSocketSocket(
        createSocket(
          toWebSocketUrl(config.client.apiBaseUrl, NOW_PLAYING_UPSTREAM_PATH),
          config.client.signedHeaders("GET", NOW_PLAYING_UPSTREAM_PATH, ""),
        ),
      ),
  });

  const handleMediaInfo = (message: MediaInfoMessage): void => {
    if (subscription?.stopped) {
      return;
    }
    connection.send(JSON.stringify(message));
  };

  try {
    subscription = startManagedSubscription(() =>
      subscribe(config.hubUrl, handleMediaInfo),
    );
  } catch (error) {
    connection.stop();
    throw error;
  }
  connection.start();

  return () => {
    subscription?.stop();
    connection.stop();
  };
};
