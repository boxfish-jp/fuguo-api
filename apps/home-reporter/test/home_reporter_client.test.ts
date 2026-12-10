import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  verify,
} from "node:crypto";
import { formatHomeReporterSignedPayload } from "@fuguo-api/shared";
import { describe, expect, it, vi } from "vitest";
import { createHomeReporterClient } from "../src/home_reporter_client";

const createKeyPair = (): { privateKey: KeyObject; publicKey: KeyObject } =>
  generateKeyPairSync("ed25519");

const verifySigned = (
  publicKey: KeyObject,
  headers: Record<string, string>,
  method: string,
  path: string,
  bodyText: string,
): boolean => {
  const digest = createHash("sha256").update(bodyText).digest("hex");
  const payload = formatHomeReporterSignedPayload(
    method,
    path,
    headers["X-Home-Timestamp"] ?? "",
    digest,
  );
  return verify(
    null,
    Buffer.from(payload),
    publicKey,
    Buffer.from(headers["X-Home-Signature"] ?? "", "base64"),
  );
};

describe("createHomeReporterClient.signedHeaders", () => {
  it("node:cryptoのverifyで通る署名を付ける", () => {
    const { privateKey, publicKey } = createKeyPair();
    const client = createHomeReporterClient({
      apiBaseUrl: "https://api.example",
      privateKey,
    });

    const headers = client.signedHeaders(
      "GET",
      "/api/now_playing/upstream",
      "",
    );

    expect(headers["X-Home-Timestamp"]).toMatch(/^\d+$/);
    expect(headers["X-Home-Signature"]).toBeTruthy();
    expect(
      verifySigned(publicKey, headers, "GET", "/api/now_playing/upstream", ""),
    ).toBe(true);
  });

  it("別のbodyに対する署名はverifyで失敗する", () => {
    const { privateKey, publicKey } = createKeyPair();
    const client = createHomeReporterClient({
      apiBaseUrl: "https://api.example",
      privateKey,
    });

    const headers = client.signedHeaders("POST", "/api/server_status", "{}");

    expect(
      verifySigned(publicKey, headers, "POST", "/api/server_status", "{}"),
    ).toBe(true);
    expect(
      verifySigned(
        publicKey,
        headers,
        "POST",
        "/api/server_status",
        JSON.stringify({ ttlSeconds: 1 }),
      ),
    ).toBe(false);
  });
});

describe("createHomeReporterClient.post", () => {
  it("署名ヘッダ付きでJSONをPOSTする", async () => {
    const { privateKey, publicKey } = createKeyPair();
    const request = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    const client = createHomeReporterClient(
      { apiBaseUrl: "https://api.example", privateKey },
      request,
    );

    await client.post("/api/server_status", { ttlSeconds: 600 });

    expect(request).toHaveBeenCalledTimes(1);
    const [input, init] = request.mock.calls[0];
    expect(String(input)).toBe("https://api.example/api/server_status");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ ttlSeconds: 600 }));
    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(
      verifySigned(
        publicKey,
        headers,
        "POST",
        "/api/server_status",
        String(init?.body),
      ),
    ).toBe(true);
  });

  it("失敗時はstatusと本文を含むエラーを投げる", async () => {
    const { privateKey } = createKeyPair();
    const request = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response("unauthorized", { status: 401 })),
    );
    const client = createHomeReporterClient(
      { apiBaseUrl: "https://api.example", privateKey },
      request,
    );

    await expect(
      client.post("/api/server_status", { ttlSeconds: 600 }),
    ).rejects.toThrow("401");
    await expect(
      client.post("/api/server_status", { ttlSeconds: 600 }),
    ).rejects.toThrow("unauthorized");
  });
});
