import { isStreamingSite, type StreamingSite } from "@fuguo-api/shared";
import { subscribeToHubMessages } from "./streaming_kit_hub";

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

export const isStreamingInfoMessage = (
  value: unknown,
): value is StreamingInfoMessage => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const message = value as Record<string, unknown>;
  return (
    message.type === "streaming_info" &&
    isStreamingSite(message.site) &&
    typeof message.isStreaming === "boolean" &&
    typeof message.wasStreaming === "boolean" &&
    (message.streamId === undefined || typeof message.streamId === "string")
  );
};

export const subscribeToStreamingInfo: SubscribeToStreamingInfo = (
  hubUrl,
  onStreamingInfo,
  onDisconnect,
) =>
  subscribeToHubMessages(
    hubUrl,
    (message) => {
      if (isStreamingInfoMessage(message)) {
        onStreamingInfo(message);
      }
    },
    onDisconnect,
  );
