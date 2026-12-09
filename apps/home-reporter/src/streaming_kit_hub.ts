import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { io } from "socket.io-client";
import customParser from "socket.io-msgpack-parser";

const DEFAULT_STREAMING_KIT_HUB_URL = "http://localhost:8888";

export type StreamingSite = "niconico" | "youtube";

export type StreamingInfoMessage = {
  type: "streaming_info";
  site: StreamingSite;
  isStreaming: boolean;
  wasStreaming: boolean;
  streamId?: string;
};

export type SubscribeToStreamingInfo = (
  hubUrl: string,
  onStreamingInfo: (message: StreamingInfoMessage) => void,
  onDisconnect?: () => void,
) => () => void;

export type SubscribeToMediaInfo = (
  hubUrl: string,
  onMediaInfo: (message: MediaInfoMessage) => void,
  onDisconnect?: () => void,
) => () => void;

type HubMessageHandlers = {
  onStreamingInfo?: (message: StreamingInfoMessage) => void;
  onMediaInfo?: (message: MediaInfoMessage) => void;
  onDisconnect?: () => void;
};

export const isStreamingInfoMessage = (
  value: unknown,
): value is StreamingInfoMessage => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const message = value as Record<string, unknown>;
  return (
    message.type === "streaming_info" &&
    (message.site === "niconico" || message.site === "youtube") &&
    typeof message.isStreaming === "boolean" &&
    typeof message.wasStreaming === "boolean" &&
    (message.streamId === undefined || typeof message.streamId === "string")
  );
};

const subscribeToHubMessages = (
  hubUrl: string,
  handlers: HubMessageHandlers,
): (() => void) => {
  const socket = io(hubUrl, {
    path: "/ws",
    parser: customParser,
    transports: ["websocket"],
  });

  const handleMessage = (message: unknown): void => {
    if (isStreamingInfoMessage(message)) {
      handlers.onStreamingInfo?.(message);
      return;
    }
    if (isMediaInfoMessage(message)) {
      handlers.onMediaInfo?.(message);
      return;
    }
    if (
      typeof message === "object" &&
      message !== null &&
      (message as Record<string, unknown>).type === "mediaInfo"
    ) {
      console.warn("invalid mediaInfo message received");
    }
  };
  const handleConnectError = (error: Error): void => {
    console.error(error.message);
  };
  const handleDisconnect = (): void => {
    handlers.onDisconnect?.();
  };

  socket.on("message", handleMessage);
  socket.on("connect_error", handleConnectError);
  socket.on("disconnect", handleDisconnect);

  return () => {
    socket.off("message", handleMessage);
    socket.off("connect_error", handleConnectError);
    socket.off("disconnect", handleDisconnect);
    socket.disconnect();
  };
};

export const subscribeToStreamingInfo: SubscribeToStreamingInfo = (
  hubUrl,
  onStreamingInfo,
  onDisconnect,
) => subscribeToHubMessages(hubUrl, { onStreamingInfo, onDisconnect });

export const subscribeToMediaInfo: SubscribeToMediaInfo = (
  hubUrl,
  onMediaInfo,
  onDisconnect,
) => subscribeToHubMessages(hubUrl, { onMediaInfo, onDisconnect });

export const readStreamingKitHubUrl = (env: NodeJS.ProcessEnv): string => {
  const value = env.STREAMING_KIT_HUB_URL;
  if (value === undefined || value === "") {
    return DEFAULT_STREAMING_KIT_HUB_URL;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("STREAMING_KIT_HUB_URL must be an http or https URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("STREAMING_KIT_HUB_URL must be an http or https URL");
  }
  return value;
};
