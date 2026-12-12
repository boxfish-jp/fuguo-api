import { z } from "zod";

export const MediaInfoMessageSchema = z.looseObject({
  type: z.literal("mediaInfo"),
  kind: z.enum(["anime", "music"]),
  title: z.string(),
  episode: z.string(),
  progressSeconds: z.number().finite().describe("再生位置を秒で表した数値。"),
  durationSeconds: z.number().finite().describe("総再生時間を秒で表した数値。"),
  artist: z.string(),
  album: z.string(),
  artworkUrl: z.string(),
  uri: z.string(),
  playbackStatus: z
    .enum(["Playing", "Paused", "Stopped"])
    .describe(
      "`Playing` は再生中を表す。`Paused` は一時停止を表す。`Stopped` は再生終了を表す。`Stopped` では文字列が空で `progressSeconds` と `durationSeconds` が 0 になることがある。",
    ),
});

export type MediaInfoMessage = z.infer<typeof MediaInfoMessageSchema>;

export const isMediaInfoMessage = (value: unknown): value is MediaInfoMessage =>
  MediaInfoMessageSchema.safeParse(value).success;
