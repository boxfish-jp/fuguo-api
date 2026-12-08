import { Hono } from "hono";
import type { AppEnv } from "../env";

const LIVE_OBJECT_NAME = "live";

export const liveRoutes = new Hono<AppEnv>();

const forwardToLive = (
  env: AppEnv["Bindings"],
  request: Request,
): Promise<Response> =>
  env.LIVE.get(env.LIVE.idFromName(LIVE_OBJECT_NAME)).fetch(request);

const isAuthorized = (
  authorization: string | undefined,
  secret: string,
): boolean => secret !== "" && authorization === `Bearer ${secret}`;

liveRoutes.get("/api/live/ws", async (c) => forwardToLive(c.env, c.req.raw));

liveRoutes.get("/api/live/upstream", async (c) => {
  if (!isAuthorized(c.req.header("Authorization"), c.env.LIVE_UPDATE_SECRET)) {
    return c.text("unauthorized", 401);
  }
  return forwardToLive(c.env, c.req.raw);
});
