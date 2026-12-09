import { Hono } from "hono";
import type { AppEnv } from "../env";
import { verifyHomeReporterSignature } from "../home_reporter_auth";

const NOW_PLAYING_OBJECT_NAME = "now_playing";
const UPSTREAM_PATH = "/api/now_playing/upstream";
const UPSTREAM_MAX_AGE_SECONDS = 60;

export const nowPlayingRoutes = new Hono<AppEnv>();

const forwardToNowPlaying = (
  env: AppEnv["Bindings"],
  request: Request,
): Promise<Response> =>
  env.NOW_PLAYING.get(
    env.NOW_PLAYING.idFromName(NOW_PLAYING_OBJECT_NAME),
  ).fetch(request);

nowPlayingRoutes.get("/api/now_playing/ws", async (c) =>
  forwardToNowPlaying(c.env, c.req.raw),
);

nowPlayingRoutes.get(UPSTREAM_PATH, async (c) => {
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
  return forwardToNowPlaying(c.env, c.req.raw);
});
