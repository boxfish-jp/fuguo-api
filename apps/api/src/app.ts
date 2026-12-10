import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { asyncApiDocument } from "./asyncapi";
import type { AppEnv } from "./env";
import { girlfriendRoutes } from "./routes/girlfriend_routes";
import {
  homeReporterRoutes,
  serverStatusPostRoute,
  streamingUrlsPostRoute,
} from "./routes/home_reporter_routes";
import { nowPlayingRoutes } from "./routes/now_playing_routes";
import { serverStatusRoutes } from "./routes/server_status_routes";
import { streamingUrlsRoutes } from "./routes/streaming_urls_routes";

const app = new OpenAPIHono<AppEnv>();

app.route("/", girlfriendRoutes);
app.route("/", homeReporterRoutes);
app.route("/", nowPlayingRoutes);
app.route("/", serverStatusRoutes);
app.route("/", streamingUrlsRoutes);

app.openAPIRegistry.registerPath(serverStatusPostRoute);
app.openAPIRegistry.registerPath(streamingUrlsPostRoute);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: {
    title: "fuguo-api",
    version: "v1",
    description: "ニコ生に生息しているふぐおの色んな情報が取れるAPI",
  },
});

app.get("/asyncapi.json", (c) => c.json(asyncApiDocument));

app.get(
  "/docs",
  Scalar({
    url: "/openapi.json",
    pageTitle: "fuguo-api API Reference",
  }),
);

export default app;
