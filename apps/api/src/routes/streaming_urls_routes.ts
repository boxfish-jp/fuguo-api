import { parseJson, STREAMING_URLS_PATH } from "@fuguo-api/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../env";
import {
  getCachedKvValue,
  SERVER_STATUS_KEY,
  STREAMING_URL_KEYS,
} from "../kv_access";
import { StreamingUrlsSchema } from "../schemas/streaming_urls_schema";

const parseStreamingUrl = (value: string | null): string | null => {
  if (value === null) {
    return null;
  }
  const parsed = parseJson(value);
  if (!parsed.ok) {
    console.error(parsed.error);
    return null;
  }
  if (parsed.value === null || typeof parsed.value === "string") {
    return parsed.value;
  }
  console.error(new Error(`unexpected streaming url: ${value}`));
  return null;
};

const route = createRoute({
  method: "get",
  path: STREAMING_URLS_PATH,
  tags: ["StreamingUrls"],
  summary: "配信中のサイト別URLを返す",
  description:
    "KVに記録されたサイト別の配信URLを読み、配信していればそのURLを返す。配信していなければnull。宅内サーバーが生存していない場合もnull。cacheTtlにより最大30秒ほど遅れる。",
  responses: {
    200: {
      description: "配信中のサイト別URL。配信していなければnull",
      content: { "application/json": { schema: StreamingUrlsSchema } },
    },
    500: {
      description: "KVの読み取りに失敗した",
      content: { "text/plain": { schema: z.string() } },
    },
  },
});

export const streamingUrlsRoutes = new OpenAPIHono<AppEnv>();

streamingUrlsRoutes.openapi(route, async (c) => {
  const [serverStatusValue, niconico, youtube] = await Promise.all([
    getCachedKvValue(c.env.HOME_REPORTER_KV, SERVER_STATUS_KEY),
    getCachedKvValue(c.env.HOME_REPORTER_KV, STREAMING_URL_KEYS.niconico),
    getCachedKvValue(c.env.HOME_REPORTER_KV, STREAMING_URL_KEYS.youtube),
  ]);
  if (serverStatusValue === null) {
    return c.json(null, 200);
  }
  const urls = {
    niconico: parseStreamingUrl(niconico),
    youtube: parseStreamingUrl(youtube),
  };
  if (urls.niconico === null && urls.youtube === null) {
    return c.json(null, 200);
  }
  return c.json(urls, 200);
});
