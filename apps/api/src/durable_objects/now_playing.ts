import { DurableObject } from "cloudflare:workers";
import type { Bindings } from "../env";
import {
  closeSocket,
  configureAutoResponse,
  type NowPlayingStorage,
  publishMediaInfo,
  sendLatestMedia,
} from "../now_playing_core";

const UPSTREAM_TAG = "upstream";
const VIEWER_TAG = "viewer";
const UPSTREAM_PATH = "/api/now_playing/upstream";
const VIEWER_PATH = "/api/now_playing/ws";

type AcceptedSocket = {
  client: WebSocket;
  server: WebSocket;
};

const acceptSocket = (ctx: DurableObjectState, tag: string): AcceptedSocket => {
  const pair = new WebSocketPair();
  const [client, server] = Object.values(pair);
  ctx.acceptWebSocket(server, [tag]);
  return { client, server };
};

const isUpstream = (ctx: DurableObjectState, ws: WebSocket): boolean =>
  ctx.getTags(ws).includes(UPSTREAM_TAG);

export class NowPlaying extends DurableObject<Bindings> {
  private get _storage(): NowPlayingStorage {
    return {
      get: (key) => this.ctx.storage.get<string>(key),
      put: (key, value) => this.ctx.storage.put(key, value),
    };
  }

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    configureAutoResponse({
      setWebSocketAutoResponse: (request, response) =>
        ctx.setWebSocketAutoResponse(
          new WebSocketRequestResponsePair(request, response),
        ),
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const { pathname } = new URL(request.url);
    if (pathname === UPSTREAM_PATH) {
      const { client } = acceptSocket(this.ctx, UPSTREAM_TAG);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (pathname === VIEWER_PATH) {
      const { client, server } = acceptSocket(this.ctx, VIEWER_TAG);
      await sendLatestMedia(this._storage, server);
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response("not found", { status: 404 });
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    if (!isUpstream(this.ctx, ws) || typeof message !== "string") {
      return;
    }
    await publishMediaInfo(message, this._storage, () =>
      this.ctx.getWebSockets(VIEWER_TAG),
    );
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    closeSocket(ws, code, reason);
  }

  webSocketError(_ws: WebSocket, error: unknown): void {
    console.error(error);
  }
}
