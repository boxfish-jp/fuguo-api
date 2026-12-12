import { parseHttpUrl } from "@fuguo-api/shared";
import { io } from "socket.io-client";
import customParser from "socket.io-msgpack-parser";

const DEFAULT_STREAMING_KIT_HUB_URL = "http://localhost:8888";

export const subscribeToHubMessages = (
  hubUrl: string,
  onMessage: (message: unknown) => void,
  onDisconnect?: () => void,
): (() => void) => {
  const socket = io(hubUrl, {
    path: "/ws",
    parser: customParser,
    transports: ["websocket"],
  });

  const handleMessage = (message: unknown): void => {
    onMessage(message);
  };
  const handleConnectError = (error: Error): void => {
    console.error(error.message);
  };
  const handleDisconnect = (): void => {
    onDisconnect?.();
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

export const readStreamingKitHubUrl = (env: NodeJS.ProcessEnv): string => {
  const value = env.STREAMING_KIT_HUB_URL;
  if (value === undefined || value === "") {
    return DEFAULT_STREAMING_KIT_HUB_URL;
  }
  parseHttpUrl(value, "STREAMING_KIT_HUB_URL");
  return value;
};
