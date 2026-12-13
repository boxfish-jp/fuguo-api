import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { subscribeToHubMessages } from "./streaming_kit_hub";

export type SubscribeToMediaInfo = (
  hubUrl: string,
  onMediaInfo: (message: MediaInfoMessage) => void,
  onDisconnect?: () => void,
) => () => void;

const isInvalidMediaInfoMessage = (message: unknown): boolean =>
  typeof message === "object" &&
  message !== null &&
  (message as Record<string, unknown>).type === "mediaInfo";

export const subscribeToMediaInfo: SubscribeToMediaInfo = (
  hubUrl,
  onMediaInfo,
  onDisconnect,
) =>
  subscribeToHubMessages(
    hubUrl,
    (message) => {
      if (isMediaInfoMessage(message)) {
        onMediaInfo(message);
      } else if (isInvalidMediaInfoMessage(message)) {
        console.warn("invalid mediaInfo message received");
      }
    },
    onDisconnect,
  );
