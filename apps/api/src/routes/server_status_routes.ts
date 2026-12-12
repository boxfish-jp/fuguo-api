import {
  HOME_REPORTER_DEFAULT_TTL_SECONDS,
  SERVER_STATUS_PATH,
} from "@fuguo-api/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../env";
import { getCachedKvValue, SERVER_STATUS_KEY } from "../kv_access";
import { ServerStatusSchema } from "../schemas/server_status_schema";

const route = createRoute({
  method: "get",
  path: SERVER_STATUS_PATH,
  tags: ["ServerStatus"],
  summary: "宅内サーバーが稼働しているかを返す",
  description: `宅内サーバーの稼働記録があるかどうかで稼働を判定する。反映は最大30秒遅れる場合がある。記録は既定で${HOME_REPORTER_DEFAULT_TTL_SECONDS}秒で失効するため、サーバー停止後も失効までは \`alive:true\` になる場合がある。`,
  responses: {
    200: {
      description: "宅内サーバーの稼働状態",
      content: { "application/json": { schema: ServerStatusSchema } },
    },
    500: {
      description: "データの取得に失敗した。JSONではなくテキストが返る。",
      content: { "text/plain": { schema: z.string() } },
    },
  },
});

export const serverStatusRoutes = new OpenAPIHono<AppEnv>();

serverStatusRoutes.openapi(route, async (c) => {
  const value = await getCachedKvValue(
    c.env.HOME_REPORTER_KV,
    SERVER_STATUS_KEY,
  );
  return c.json({ alive: value !== null }, 200);
});
