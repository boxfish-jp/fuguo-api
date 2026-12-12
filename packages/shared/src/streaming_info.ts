import { z } from "zod";
import { STREAMING_SITES } from "./streaming_site";

const streamingInfoMessageSchema = z.looseObject({
  type: z.literal("streaming_info"),
  site: z.enum(STREAMING_SITES),
  isStreaming: z.boolean(),
  wasStreaming: z.boolean(),
  streamId: z.string().optional(),
});

export type StreamingInfoMessage = z.infer<typeof streamingInfoMessageSchema>;

export const isStreamingInfoMessage = (
  value: unknown,
): value is StreamingInfoMessage =>
  streamingInfoMessageSchema.safeParse(value).success;
