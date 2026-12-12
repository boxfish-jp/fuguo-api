import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { asyncApiDocument } from "./asyncapi";
import type { AppEnv } from "./env";
import { girlfriendRoutes } from "./routes/girlfriend_routes";
import { homeReporterRoutes } from "./routes/home_reporter_routes";
import { nowPlayingRoutes } from "./routes/now_playing_routes";
import { serverStatusRoutes } from "./routes/server_status_routes";
import { streamingUrlsRoutes } from "./routes/streaming_urls_routes";

const app = new OpenAPIHono<AppEnv>();

app.route("/", girlfriendRoutes);
app.route("/", homeReporterRoutes);
app.route("/", nowPlayingRoutes);
app.route("/", serverStatusRoutes);
app.route("/", streamingUrlsRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: {
    title: "fuguo-api",
    version: "v1",
    description:
      "ふぐおの配信や稼働に関する情報を返す公開API。認証は不要であり、`/docs` を開いたホストへのGETで取得できる。",
  },
});

app.get("/asyncapi.json", (c) => c.json(asyncApiDocument));

app.get(
  "/docs",
  Scalar({
    sources: [
      {
        title: "REST API",
        slug: "openapi",
        url: "/openapi.json",
        default: true,
      },
      {
        title: "WebSocket API",
        slug: "asyncapi",
        url: "/asyncapi.json",
      },
    ],
    pageTitle: "fuguo-api API Reference",
  }),
);

export default app;
