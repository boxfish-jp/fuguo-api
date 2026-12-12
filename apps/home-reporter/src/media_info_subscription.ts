import { isMediaInfoMessage, type MediaInfoMessage } from "@fuguo-api/shared";
import { z } from "zod";
import { subscribeToHubMessages } from "./streaming_kit_hub";

export type SubscribeToMediaInfo = (
  hubUrl: string,
  onMediaInfo: (message: MediaInfoMessage) => void,
  onDisconnect?: () => void,
) => () => void;

const HubMediaInfoMessageSchema = z.looseObject({
  type: z.literal("mediaInfo"),
  kind: z.enum(["anime", "music"]),
  title: z.string(),
  episode: z.string(),
  progress: z.number().finite().optional(),
  progressSeconds: z.number().finite().optional(),
  duration: z.number().finite().optional(),
  durationSeconds: z.number().finite().optional(),
  artist: z.string(),
  album: z.string(),
  artworkUrl: z.string(),
  uri: z.string(),
  playbackStatus: z.enum(["Playing", "Paused", "Stopped"]),
});

const parseHubMediaInfoToPublic = (
  message: unknown,
): MediaInfoMessage | null => {
  if (typeof message !== "object" || message === null) {
    return null;
  }
  const hubMessage = { ...(message as Record<string, unknown>) };
  if ("progressSeconds" in hubMessage) {
    delete hubMessage.progress;
  }
  if ("durationSeconds" in hubMessage) {
    delete hubMessage.duration;
  }
  const parsed = HubMediaInfoMessageSchema.safeParse(hubMessage);
  if (!parsed.success) {
    return null;
  }
  const { progress, duration, ...rest } = parsed.data;
  const candidate = {
    ...rest,
    progressSeconds: rest.progressSeconds ?? progress,
    durationSeconds: rest.durationSeconds ?? duration,
  };
  return isMediaInfoMessage(candidate) ? candidate : null;
};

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
      const publicMessage = parseHubMediaInfoToPublic(message);
      if (publicMessage !== null) {
        onMediaInfo(publicMessage);
      } else if (isInvalidMediaInfoMessage(message)) {
        console.warn("invalid mediaInfo message received");
      }
    },
    onDisconnect,
  );
