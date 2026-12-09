import {
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  NOW_PLAYING_UPSTREAM_PATH,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { verifyHomeReporterSignature } from "../verify_home_reporter_signature";

const NOW_PLAYING_OBJECT_NAME = "now_playing";
const UPSTREAM_MAX_AGE_SECONDS = 60;

export const nowPlayingRoutes = new Hono<AppEnv>();

const forwardToNowPlaying = (
  env: AppEnv["Bindings"],
  request: Request,
): Promise<Response> =>
  env.NOW_PLAYING.get(
    env.NOW_PLAYING.idFromName(NOW_PLAYING_OBJECT_NAME),
  ).fetch(request);

nowPlayingRoutes.get(NOW_PLAYING_WS_PATH, async (c) =>
  forwardToNowPlaying(c.env, c.req.raw),
);

nowPlayingRoutes.get(NOW_PLAYING_UPSTREAM_PATH, async (c) => {
  const authorized = await verifyHomeReporterSignature({
    method: c.req.method,
    path: NOW_PLAYING_UPSTREAM_PATH,
    bodyText: "",
    timestamp: c.req.header(HOME_REPORTER_TIMESTAMP_HEADER),
    signature: c.req.header(HOME_REPORTER_SIGNATURE_HEADER),
    publicKeyBase64: c.env.HOME_REPORTER_PUBLIC_KEY,
    maxAgeSeconds: UPSTREAM_MAX_AGE_SECONDS,
  });
  if (!authorized) {
    return c.text("unauthorized", 401);
  }
  return forwardToNowPlaying(c.env, c.req.raw);
});
