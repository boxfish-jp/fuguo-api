import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/app";
import type { Bindings } from "../src/env";
import {
  createEd25519KeyPair,
  signHomeReporterRequest,
} from "./home_reporter_helpers";

const createEnv = (publicKeyBase64: string) => {
  const fetch = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockResolvedValue(new Response("ok"));
  const idFromName = vi.fn((name: string) => name);
  const get = vi.fn(() => ({ fetch }));
  return {
    fetch,
    idFromName,
    get,
    env: {
      NOW_PLAYING: { idFromName, get },
      HOME_REPORTER_PUBLIC_KEY: publicKeyBase64,
    } as unknown as Bindings,
  };
};

describe("GET /api/now_playing/upstream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("署名ヘッダが無ければ401を返しDOへ転送しない", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, fetch } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request(
      "/api/now_playing/upstream",
      undefined,
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("別鍵の署名なら401を返しDOへ転送しない", async () => {
    const keyPair = createEd25519KeyPair();
    const other = createEd25519KeyPair();
    const { env, fetch } = createEnv(keyPair.publicKeyBase64);
    const signed = signHomeReporterRequest(
      other.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
    );

    const response = await app.request(
      "/api/now_playing/upstream",
      { headers: signed.headers },
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("60秒を超えたタイムスタンプなら401を返す", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, fetch } = createEnv(keyPair.publicKeyBase64);
    const signed = signHomeReporterRequest(
      keyPair.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
      String(Math.floor(Date.now() / 1000) - 120),
    );

    const response = await app.request(
      "/api/now_playing/upstream",
      { headers: signed.headers },
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("公開鍵が未設定なら401を返す", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, fetch } = createEnv("");
    const signed = signHomeReporterRequest(
      keyPair.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
    );

    const response = await app.request(
      "/api/now_playing/upstream",
      { headers: signed.headers },
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("正しい署名ならDOへ転送する", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, fetch, idFromName } = createEnv(keyPair.publicKeyBase64);
    const signed = signHomeReporterRequest(
      keyPair.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
    );

    const response = await app.request(
      "/api/now_playing/upstream",
      { headers: signed.headers },
      env,
    );

    expect(response.status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith("now_playing");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [request] = fetch.mock.calls[0];
    expect(new URL(request.url).pathname).toBe("/api/now_playing/upstream");
  });
});

describe("GET /api/now_playing/ws", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("認証なしでDOへ転送する", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, fetch, idFromName } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request("/api/now_playing/ws", undefined, env);

    expect(response.status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith("now_playing");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [request] = fetch.mock.calls[0];
    expect(new URL(request.url).pathname).toBe("/api/now_playing/ws");
  });
});
