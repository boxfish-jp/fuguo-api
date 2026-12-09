import { Hono } from "hono";
import type { AppEnv } from "../env";
import { verifyHomeReporterSignature } from "../home_reporter_auth";

const LIVE_OBJECT_NAME = "live";
const UPSTREAM_PATH = "/api/live/upstream";
const UPSTREAM_MAX_AGE_SECONDS = 60;

export const liveRoutes = new Hono<AppEnv>();

const forwardToLive = (
  env: AppEnv["Bindings"],
  request: Request,
): Promise<Response> =>
  env.LIVE.get(env.LIVE.idFromName(LIVE_OBJECT_NAME)).fetch(request);

liveRoutes.get("/api/live/ws", async (c) => forwardToLive(c.env, c.req.raw));

liveRoutes.get(UPSTREAM_PATH, async (c) => {
  const authorized = await verifyHomeReporterSignature({
    method: c.req.method,
    path: UPSTREAM_PATH,
    bodyText: "",
    timestamp: c.req.header("X-Home-Timestamp"),
    signature: c.req.header("X-Home-Signature"),
    publicKeyBase64: c.env.HOME_REPORTER_PUBLIC_KEY,
    maxAgeSeconds: UPSTREAM_MAX_AGE_SECONDS,
  });
  if (!authorized) {
    return c.text("unauthorized", 401);
  }
  return forwardToLive(c.env, c.req.raw);
});
