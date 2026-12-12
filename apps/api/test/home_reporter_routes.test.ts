import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../src/app";
import type { Bindings } from "../src/env";
import {
  createEd25519KeyPair,
  signHomeReporterRequest,
} from "./home_reporter_helpers";

type KvPut = (
  key: string,
  value: string,
  options?: { expirationTtl?: number },
) => Promise<void>;

const createEnv = (publicKeyBase64: string) => {
  const put = vi.fn<KvPut>().mockResolvedValue(undefined);
  const get = vi.fn().mockResolvedValue(null);
  return {
    put,
    env: {
      HOME_REPORTER_KV: { get, put },
      HOME_REPORTER_PUBLIC_KEY: publicKeyBase64,
    } as unknown as Bindings,
  };
};

const signedPost = (
  privateKey: Parameters<typeof signHomeReporterRequest>[0],
  path: string,
  bodyText: string,
) => {
  const signed = signHomeReporterRequest(privateKey, "POST", path, bodyText);
  return {
    method: "POST",
    headers: { ...signed.headers, "Content-Type": "application/json" },
    body: bodyText,
  };
};

describe("POST /api/server_status", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("署名が無ければ401を返し書かない", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request(
      "/api/server_status",
      { method: "POST", body: JSON.stringify({ ttlSeconds: 600 }) },
      env,
    );

    expect(response.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("別鍵の署名なら401を返し書かない", async () => {
    const keyPair = createEd25519KeyPair();
    const other = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify({ ttlSeconds: 600 });

    const response = await app.request(
      "/api/server_status",
      signedPost(other.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("公開鍵が未設定なら401を返す", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv("");
    const bodyText = JSON.stringify({ ttlSeconds: 600 });

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("正しい署名で現在時刻をserver_statusへTTL付きで書く", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const before = Date.now();
    const bodyText = JSON.stringify({ ttlSeconds: 120 });

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put).toHaveBeenCalledTimes(1);
    const [key, value, options] = put.mock.calls[0];
    expect(key).toBe("server_status");
    const writtenAt = Date.parse(value);
    expect(Number.isNaN(writtenAt)).toBe(false);
    expect(writtenAt).toBeGreaterThanOrEqual(before - 1000);
    expect(writtenAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(options).toEqual({ expirationTtl: 120 });
  });

  it("KVへの書き込みが例外を投げたら500を返す（Honoのデフォルトエラーハンドリング）", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    put.mockRejectedValue(new Error("kv down"));
    const bodyText = JSON.stringify({ ttlSeconds: 600 });

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(500);
  });

  it("ttlSeconds省略時は600で書く", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", "{}"),
      env,
    );

    expect(response.status).toBe(204);
    expect(put.mock.calls[0][2]).toEqual({ expirationTtl: 600 });
  });

  it("ttlSecondsが60なら成功する", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify({ ttlSeconds: 60 });

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put.mock.calls[0][2]).toEqual({ expirationTtl: 60 });
  });

  it("16KBを超えるbodyは署名検証前に413を返す", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify({
      ttlSeconds: 600,
      pad: "x".repeat(17 * 1024),
    });

    const signedResponse = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );
    expect(signedResponse.status).toBe(413);

    const unsignedResponse = await app.request(
      "/api/server_status",
      { method: "POST", body: bodyText },
      env,
    );
    expect(unsignedResponse.status).toBe(413);

    expect(put).not.toHaveBeenCalled();
  });

  it("Content-Lengthが上限を超えていれば即413を返す", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify({ ttlSeconds: 600 });
    const signed = signedPost(
      keyPair.privateKey,
      "/api/server_status",
      bodyText,
    );

    const response = await app.request(
      "/api/server_status",
      {
        ...signed,
        headers: {
          ...signed.headers,
          "Content-Length": String(16 * 1024 + 1),
        },
      },
      env,
    );

    expect(response.status).toBe(413);
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    ["59", JSON.stringify({ ttlSeconds: 59 })],
    ["2147483648", JSON.stringify({ ttlSeconds: 2147483648 })],
    ["文字列", JSON.stringify({ ttlSeconds: "600" })],
    ["小数", JSON.stringify({ ttlSeconds: 1.5 })],
    ["壊れたJSON", "{broken"],
  ])("ttlSecondsが%sなら400を返す", async (_name, bodyText) => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request(
      "/api/server_status",
      signedPost(keyPair.privateKey, "/api/server_status", bodyText),
      env,
    );

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });
});

describe("POST /api/streaming_urls", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("KVへの書き込みが例外を投げたら500を返す（Honoのデフォルトエラーハンドリング）", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    put.mockRejectedValue(new Error("kv down"));
    const bodyText = JSON.stringify({
      site: "niconico",
      url: "https://live.nicovideo.jp/watch/lv1",
    });

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(500);
  });

  it("署名が無ければ401を返し書かない", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);

    const response = await app.request(
      "/api/streaming_urls",
      {
        method: "POST",
        body: JSON.stringify({
          site: "niconico",
          url: "https://live.nicovideo.jp/watch/lv1",
        }),
      },
      env,
    );

    expect(response.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("正しい署名でサイト別のキーへJSON文字列を書く", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const url = "https://www.youtube.com/watch?v=abc123";
    const bodyText = JSON.stringify({ site: "youtube", url });

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]).toEqual([
      "streaming_url_youtube",
      JSON.stringify(url),
    ]);
  });

  it("urlがnullならnullのJSONを書く", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify({ site: "niconico", url: null });

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put.mock.calls[0]).toEqual(["streaming_url_niconico", "null"]);
  });

  it("長さちょうど2048のurlなら成功する", async () => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const prefix = "https://example.com/";
    const url = `${prefix}${"a".repeat(2048 - prefix.length)}`;
    expect(url.length).toBe(2048);
    const bodyText = JSON.stringify({ site: "niconico", url });

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put.mock.calls[0][1]).toBe(JSON.stringify(url));
  });

  it.each([
    ["未知のsite", { site: "twitch", url: null }],
    ["httpのurl", { site: "niconico", url: "http://example.com/watch" }],
    [
      "userinfo付きのurl",
      { site: "niconico", url: "https://user:pass@example.com/watch" },
    ],
    ["空白入りのurl", { site: "niconico", url: "https://example.com/a b" }],
    ["長すぎるurl", { site: "niconico", url: `https://${"a".repeat(2048)}` }],
    ["url欠落", { site: "niconico" }],
    ["site欠落", { url: null }],
    [
      "ポート範囲外のurl",
      { site: "niconico", url: "https://example.com:99999/watch/lv123" },
    ],
    [
      "不正なIPv6のurl",
      { site: "niconico", url: "https://[dead:beef]/watch/lv123" },
    ],
  ])("%sなら400を返す", async (_name, body) => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify(body);

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    ["IPv6アドレスのurl", { site: "niconico", url: "https://[::1]/watch" }],
    [
      "明示ポート付きのurl",
      { site: "niconico", url: "https://example.com:8443/watch" },
    ],
    [
      "大文字HTTPSのurl",
      { site: "niconico", url: "HTTPS://example.com/watch" },
    ],
  ])("%sなら204を返す", async (_name, body) => {
    const keyPair = createEd25519KeyPair();
    const { env, put } = createEnv(keyPair.publicKeyBase64);
    const bodyText = JSON.stringify(body);

    const response = await app.request(
      "/api/streaming_urls",
      signedPost(keyPair.privateKey, "/api/streaming_urls", bodyText),
      env,
    );

    expect(response.status).toBe(204);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][1]).toBe(JSON.stringify(body.url));
  });
});
