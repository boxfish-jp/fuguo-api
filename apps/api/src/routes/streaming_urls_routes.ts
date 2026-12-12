import {
  HOME_REPORTER_DEFAULT_TTL_SECONDS,
  parseJson,
  STREAMING_URLS_PATH,
} from "@fuguo-api/shared";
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
  description: `配信中のサイト別URLを返す。宅内サーバーが稼働していない場合と、どちらのサイトも配信していない場合は応答全体が \`null\` になる。オブジェクトを返す場合は少なくとも一方にURLがあり、他方は \`null\` になる場合がある。反映は最大30秒遅れる場合がある。記録は既定で${HOME_REPORTER_DEFAULT_TTL_SECONDS}秒で失効するため、サーバー停止後も失効までは稼働していると判定される場合がある。`,
  responses: {
    200: {
      description: "配信中のサイト別URL。応答全体が `null` になる場合がある",
      content: { "application/json": { schema: StreamingUrlsSchema } },
    },
    500: {
      description: "データの取得に失敗した。JSONではなくテキストが返る。",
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
