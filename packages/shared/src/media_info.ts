import { z } from "zod";

export const MediaInfoMessageSchema = z.looseObject({
  type: z.literal("mediaInfo"),
  kind: z.enum(["anime", "music"]),
  title: z.string(),
  episode: z.string(),
  progress: z.number().finite(),
  duration: z.number().finite(),
  artist: z.string(),
  album: z.string(),
  artworkUrl: z.string(),
  uri: z.string(),
  playbackStatus: z.enum(["Playing", "Paused", "Stopped"]),
});

export type MediaInfoMessage = z.infer<typeof MediaInfoMessageSchema>;

export const isMediaInfoMessage = (value: unknown): value is MediaInfoMessage =>
  MediaInfoMessageSchema.safeParse(value).success;
