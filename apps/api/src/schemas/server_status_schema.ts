import {
  HOME_REPORTER_DEFAULT_TTL_SECONDS,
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

export const ServerStatusPostSchema = z
  .object({
    ttlSeconds: z
      .int()
      .min(HOME_REPORTER_MIN_TTL_SECONDS)
      .max(HOME_REPORTER_MAX_TTL_SECONDS)
      .optional()
      .openapi({
        example: HOME_REPORTER_DEFAULT_TTL_SECONDS,
        description: `記録の失効秒。省略すると${HOME_REPORTER_DEFAULT_TTL_SECONDS}`,
      }),
  })
  .openapi("ServerStatusPost", {
    description: "宅内サーバーの稼働記録を書くための本文",
  });
