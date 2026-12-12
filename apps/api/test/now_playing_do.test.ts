import {
  AUTO_RESPONSE_REQUEST,
  AUTO_RESPONSE_RESPONSE,
  NOW_PLAYING_UPSTREAM_PATH,
  NOW_PLAYING_WS_PATH,
} from "@fuguo-api/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NowPlaying } from "../src/durable_objects/now_playing";
import type { Bindings } from "../src/env";
import { MEDIA_KEY } from "../src/now_playing_core";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject {
    ctx: unknown;
    env: unknown;

    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

class FakeWebSocket {
  readonly send = vi.fn<(data: string) => void>();
  readonly close = vi.fn<(code?: number, reason?: string) => void>();
}

type FakePair = { 0: FakeWebSocket; 1: FakeWebSocket };

const createdPairs: FakePair[] = [];

function FakeWebSocketPair(): FakePair {
  const pair: FakePair = { 0: new FakeWebSocket(), 1: new FakeWebSocket() };
  createdPairs.push(pair);
  return pair;
}

class FakeWebSocketRequestResponsePair {
  readonly request: string;
  readonly response: string;

  constructor(request: string, response: string) {
    this.request = request;
    this.response = response;
  }
}

class FakeResponse {
  readonly body: unknown;
  readonly status: number;
  readonly webSocket: unknown;

  constructor(body: unknown = null, init?: { status?: number }) {
    this.body = body;
    this.status = init?.status ?? 200;
    this.webSocket = (init as { webSocket?: unknown } | undefined)?.webSocket;
  }
}

vi.stubGlobal("WebSocketPair", FakeWebSocketPair);
vi.stubGlobal("WebSocketRequestResponsePair", FakeWebSocketRequestResponsePair);
vi.stubGlobal("Response", FakeResponse);

const mediaInfo = (progressSeconds = 123): string =>
  JSON.stringify({
    type: "mediaInfo",
    kind: "anime",
    title: "テストアニメ",
    episode: "3",
    progressSeconds,
    durationSeconds: 1440,
    artist: "",
    album: "",
    artworkUrl: "",
    uri: "",
    playbackStatus: "Playing",
  });

const createCtx = (initial?: Record<string, string>) => {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const tagsBySocket = new Map<object, string[]>();
  const accepted: Array<{ socket: object; tags: string[] }> = [];
  const get = vi.fn((key: string) => Promise.resolve(values.get(key)));
  const put = vi.fn((key: string, value: string) => {
    values.set(key, value);
    return Promise.resolve();
  });
  const acceptWebSocket = vi.fn((socket: object, tags: string[]) => {
    tagsBySocket.set(socket, tags);
    accepted.push({ socket, tags });
  });
  const getTags = vi.fn((socket: object) => tagsBySocket.get(socket) ?? []);
  const getWebSockets = vi.fn((tag: string) =>
    accepted
      .filter((entry) => entry.tags.includes(tag))
      .map((entry) => entry.socket),
  );
  const setWebSocketAutoResponse = vi.fn();
  const ctx = {
    storage: { get, put },
    acceptWebSocket,
    getTags,
    getWebSockets,
    setWebSocketAutoResponse,
  };
  return {
    ctx,
    values,
    get,
    put,
    acceptWebSocket,
    getTags,
    getWebSockets,
    setWebSocketAutoResponse,
    accepted,
  };
};

type FakeCtx = ReturnType<typeof createCtx>;

const createDo = (fake: FakeCtx): NowPlaying =>
  new NowPlaying(fake.ctx as unknown as DurableObjectState, {} as Bindings);

const websocketRequest = (path: string): Request =>
  new Request(`http://api.test${path}`, {
    headers: { Upgrade: "websocket" },
  });

const fakeResponseOf = (response: Response): FakeResponse =>
  response as unknown as FakeResponse;

const serverSocketOf = (fake: FakeCtx, index: number): FakeWebSocket =>
  fake.accepted[index].socket as FakeWebSocket;

describe("NowPlaying", () => {
  beforeEach(() => {
    createdPairs.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("コンストラクタでping/pongのauto responseを設定する", () => {
    const fake = createCtx();

    createDo(fake);

    expect(fake.setWebSocketAutoResponse).toHaveBeenCalledTimes(1);
    const pair = fake.setWebSocketAutoResponse.mock.calls[0][0] as {
      request: string;
      response: string;
    };
    expect(pair).toBeInstanceOf(FakeWebSocketRequestResponsePair);
    expect(pair.request).toBe(AUTO_RESPONSE_REQUEST);
    expect(pair.response).toBe(AUTO_RESPONSE_RESPONSE);
  });

  it("WebSocketでないリクエストには426を返しacceptしない", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);

    const response = await nowPlaying.fetch(
      new Request(`http://api.test${NOW_PLAYING_WS_PATH}`),
    );

    expect(fakeResponseOf(response).status).toBe(426);
    expect(fake.acceptWebSocket).not.toHaveBeenCalled();
  });

  it("未知パスへのWebSocketには404を返す", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);

    const response = await nowPlaying.fetch(websocketRequest("/api/unknown"));

    expect(fakeResponseOf(response).status).toBe(404);
    expect(fake.acceptWebSocket).not.toHaveBeenCalled();
  });

  it("upstreamパスはupstreamタグでacceptしclientを返す", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);

    const response = await nowPlaying.fetch(
      websocketRequest(NOW_PLAYING_UPSTREAM_PATH),
    );

    expect(fakeResponseOf(response).status).toBe(101);
    expect(fake.acceptWebSocket).toHaveBeenCalledTimes(1);
    expect(fake.acceptWebSocket.mock.calls[0][1]).toEqual(["upstream"]);
    expect(createdPairs).toHaveLength(1);
    expect(serverSocketOf(fake, 0)).toBe(createdPairs[0][1]);
    expect(fakeResponseOf(response).webSocket).toBe(createdPairs[0][0]);
  });

  it("upstreamパスでは保存値があってもsnapshotを送らない", async () => {
    const fake = createCtx({ [MEDIA_KEY]: mediaInfo() });
    const nowPlaying = createDo(fake);

    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_UPSTREAM_PATH));

    expect(createdPairs).toHaveLength(1);
    expect(serverSocketOf(fake, 0)).toBe(createdPairs[0][1]);
    expect(createdPairs[0][1].send).not.toHaveBeenCalled();
    expect(createdPairs[0][0].send).not.toHaveBeenCalled();
  });

  it("viewerパスで保存値が無ければsnapshotを送らない", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);

    const response = await nowPlaying.fetch(
      websocketRequest(NOW_PLAYING_WS_PATH),
    );

    expect(fakeResponseOf(response).status).toBe(101);
    expect(fake.acceptWebSocket.mock.calls[0][1]).toEqual(["viewer"]);
    expect(createdPairs).toHaveLength(1);
    expect(serverSocketOf(fake, 0)).toBe(createdPairs[0][1]);
    expect(fakeResponseOf(response).webSocket).toBe(createdPairs[0][0]);
    expect(serverSocketOf(fake, 0).send).not.toHaveBeenCalled();
  });

  it("viewerパスで保存値があればその値を送る", async () => {
    const raw = mediaInfo();
    const fake = createCtx({ [MEDIA_KEY]: raw });
    const nowPlaying = createDo(fake);

    const response = await nowPlaying.fetch(
      websocketRequest(NOW_PLAYING_WS_PATH),
    );

    expect(createdPairs).toHaveLength(1);
    expect(serverSocketOf(fake, 0)).toBe(createdPairs[0][1]);
    expect(fakeResponseOf(response).webSocket).toBe(createdPairs[0][0]);
    expect(serverSocketOf(fake, 0).send).toHaveBeenCalledWith(raw);
  });

  it("upstreamからのメッセージを保存し全viewerへ配信する", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_WS_PATH));
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_WS_PATH));
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_UPSTREAM_PATH));
    const firstViewer = serverSocketOf(fake, 0);
    const secondViewer = serverSocketOf(fake, 1);
    const upstream = serverSocketOf(fake, 2);
    const raw = mediaInfo();

    await nowPlaying.webSocketMessage(upstream as unknown as WebSocket, raw);

    expect(fake.put).toHaveBeenCalledWith(MEDIA_KEY, raw);
    expect(firstViewer.send).toHaveBeenCalledWith(raw);
    expect(secondViewer.send).toHaveBeenCalledWith(raw);
  });

  it("viewerからの文字列メッセージは保存も配信もしない", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_WS_PATH));
    const viewer = serverSocketOf(fake, 0);

    await nowPlaying.webSocketMessage(
      viewer as unknown as WebSocket,
      mediaInfo(),
    );

    expect(fake.put).not.toHaveBeenCalled();
    expect(viewer.send).not.toHaveBeenCalled();
  });

  it("upstreamからの非文字列メッセージは無視する", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_UPSTREAM_PATH));
    const upstream = serverSocketOf(fake, 0);

    await nowPlaying.webSocketMessage(
      upstream as unknown as WebSocket,
      new ArrayBuffer(8),
    );

    expect(fake.put).not.toHaveBeenCalled();
  });

  it("送信できるcloseコードはcodeとreasonで閉じる", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_WS_PATH));
    const viewer = serverSocketOf(fake, 0);

    nowPlaying.webSocketClose(viewer as unknown as WebSocket, 1000, "bye");

    expect(viewer.close).toHaveBeenCalledWith(1000, "bye");
  });

  it("送信できないcloseコードは引数なしで閉じる", async () => {
    const fake = createCtx();
    const nowPlaying = createDo(fake);
    await nowPlaying.fetch(websocketRequest(NOW_PLAYING_WS_PATH));
    const viewer = serverSocketOf(fake, 0);

    nowPlaying.webSocketClose(viewer as unknown as WebSocket, 1006, "bye");

    expect(viewer.close).toHaveBeenCalledWith();
    expect(viewer.close.mock.calls[0]).toHaveLength(0);
  });
});
