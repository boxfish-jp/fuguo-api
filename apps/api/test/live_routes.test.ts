import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/app";
import type { Bindings } from "../src/env";

const createEnv = (secret = "secret") => {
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
      LIVE: { idFromName, get },
      LIVE_UPDATE_SECRET: secret,
    } as unknown as Bindings,
  };
};

describe("GET /api/live/upstream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Authorizationヘッダが無ければ401を返しDOへ転送しない", async () => {
    const { env, fetch } = createEnv();

    const response = await app.request("/api/live/upstream", undefined, env);

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("Bearerトークンが違えば401を返しDOへ転送しない", async () => {
    const { env, fetch } = createEnv();

    const response = await app.request(
      "/api/live/upstream",
      { headers: { Authorization: "Bearer wrong" } },
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("シークレットが未設定なら401を返す", async () => {
    const { env, fetch } = createEnv("");

    const response = await app.request(
      "/api/live/upstream",
      { headers: { Authorization: "Bearer " } },
      env,
    );

    expect(response.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("正しいBearerトークンならDOへ転送する", async () => {
    const { env, fetch, idFromName } = createEnv();

    const response = await app.request(
      "/api/live/upstream",
      { headers: { Authorization: "Bearer secret" } },
      env,
    );

    expect(response.status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith("live");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [request] = fetch.mock.calls[0];
    expect(new URL(request.url).pathname).toBe("/api/live/upstream");
  });
});

describe("GET /api/live/ws", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("認証なしでDOへ転送する", async () => {
    const { env, fetch, idFromName } = createEnv();

    const response = await app.request("/api/live/ws", undefined, env);

    expect(response.status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith("live");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [request] = fetch.mock.calls[0];
    expect(new URL(request.url).pathname).toBe("/api/live/ws");
  });
});
