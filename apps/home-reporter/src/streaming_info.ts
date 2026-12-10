import {
  isStreamingInfoMessage,
  type StreamingInfoMessage,
} from "@fuguo-api/shared";
import { subscribeToHubMessages } from "./streaming_kit_hub";

export { isStreamingInfoMessage, type StreamingInfoMessage };

export type SubscribeToStreamingInfo = (
  hubUrl: string,
  onStreamingInfo: (message: StreamingInfoMessage) => void,
  onDisconnect?: () => void,
) => () => void;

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
