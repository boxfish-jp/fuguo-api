import { DurableObject } from "cloudflare:workers";
import {
  closeSocket,
  configureAutoResponse,
  NOW_PLAYING_UPSTREAM_PATH,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import type { Bindings } from "../env";
import { NowPlayingCore } from "../now_playing_core";

const UPSTREAM_TAG = "upstream";
const VIEWER_TAG = "viewer";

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
  private readonly _core: NowPlayingCore;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this._core = new NowPlayingCore(
      {
        get: (key) => ctx.storage.get<string>(key),
        put: (key, value) => ctx.storage.put(key, value),
      },
      () => ctx.getWebSockets(VIEWER_TAG),
    );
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
    if (pathname === NOW_PLAYING_UPSTREAM_PATH) {
      const { client } = acceptSocket(this.ctx, UPSTREAM_TAG);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (pathname === NOW_PLAYING_WS_PATH) {
      const { client, server } = acceptSocket(this.ctx, VIEWER_TAG);
      // snapshot送信とpublishの直列化はDOのinput gateに依存する: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/#understand-how-input-and-output-gates-work
      await this._core.sendLatest(server);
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
    await this._core.publish(message);
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    closeSocket(ws, code, reason);
  }

  webSocketError(_ws: WebSocket, error: unknown): void {
    console.error(error);
  }
}
