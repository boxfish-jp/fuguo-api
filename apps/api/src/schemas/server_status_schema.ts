import {
  HOME_REPORTER_MAX_TTL_SECONDS,
  HOME_REPORTER_MIN_TTL_SECONDS,
} from "@fuguo-api/shared";
import { z } from "@hono/zod-openapi";

export const ServerStatusSchema = z
  .object({
    alive: z.boolean().openapi({
      example: true,
      description: "宅内サーバーが稼働しているかどうか",
    }),
  })
  .openapi("ServerStatus");

export const ServerStatusPostSchema = z.object({
  ttlSeconds: z
    .int()
    .min(HOME_REPORTER_MIN_TTL_SECONDS)
    .max(HOME_REPORTER_MAX_TTL_SECONDS)
    .optional(),
});
