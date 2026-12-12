import {
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
} from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import { verifyHomeReporterSignature } from "../src/verify_home_reporter_signature";
import {
  createEd25519KeyPair,
  signHomeReporterRequest,
} from "./home_reporter_helpers";

const nowSeconds = 1_800_000_000;

const headersWith = (
  timestamp: string | undefined,
  signature: string | undefined,
): Headers => {
  const headers = new Headers();
  if (timestamp !== undefined) {
    headers.set(HOME_REPORTER_TIMESTAMP_HEADER, timestamp);
  }
  if (signature !== undefined) {
    headers.set(HOME_REPORTER_SIGNATURE_HEADER, signature);
  }
  return headers;
};

const createSignedInput = () => {
  const keyPair = createEd25519KeyPair();
  const bodyText = JSON.stringify({ ttlSeconds: 600 });
  const signed = signHomeReporterRequest(
    keyPair.privateKey,
    "POST",
    "/api/server_status",
    bodyText,
    String(nowSeconds),
  );
  return {
    keyPair,
    bodyText,
    timestamp: signed.timestamp,
    signature: signed.signature,
    input: {
      method: "POST",
      path: "/api/server_status",
      bodyText,
      headers: new Headers(signed.headers),
      publicKeyBase64: keyPair.publicKeyBase64,
      maxAgeSeconds: 300,
      nowSeconds,
    },
  };
};

describe("verifyHomeReporterSignature", () => {
  it("正しい署名を検証する", async () => {
    const { input } = createSignedInput();

    expect(await verifyHomeReporterSignature(input)).toBe(true);
  });

  it("bodyが改ざんされると失敗する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        bodyText: JSON.stringify({ ttlSeconds: 9999 }),
      }),
    ).toBe(false);
  });

  it("パスが違えば失敗する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        path: "/api/streaming_urls",
      }),
    ).toBe(false);
  });

  it("許容ずれを超えたタイムスタンプは失敗する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        nowSeconds: nowSeconds + 301,
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        nowSeconds: nowSeconds - 301,
      }),
    ).toBe(false);
  });

  it("別鍵で署名すると失敗する", async () => {
    const { input, timestamp } = createSignedInput();
    const other = createEd25519KeyPair();
    const signed = signHomeReporterRequest(
      other.privateKey,
      "POST",
      "/api/server_status",
      input.bodyText,
      String(nowSeconds),
    );

    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith(timestamp, signed.signature),
      }),
    ).toBe(false);
  });

  it("公開鍵が未設定なら失敗する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({ ...input, publicKeyBase64: "" }),
    ).toBe(false);
  });

  it("ヘッダが欠落・不正なら失敗する", async () => {
    const { input, timestamp, signature } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith(undefined, signature),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith(timestamp, undefined),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith("abc", signature),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith(timestamp, "!!!"),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({ ...input, publicKeyBase64: "!!!" }),
    ).toBe(false);
  });

  it("署名ヘッダが無ければ失敗する", async () => {
    const keyPair = createEd25519KeyPair();

    expect(
      await verifyHomeReporterSignature({
        method: "POST",
        path: "/api/server_status",
        bodyText: "{}",
        headers: new Headers(),
        publicKeyBase64: keyPair.publicKeyBase64,
        maxAgeSeconds: 300,
        nowSeconds,
      }),
    ).toBe(false);
  });

  it("メソッドが一致しなければ失敗する", async () => {
    const { input } = createSignedInput();

    expect(await verifyHomeReporterSignature({ ...input, method: "GET" })).toBe(
      false,
    );
    expect(await verifyHomeReporterSignature({ ...input, method: "PUT" })).toBe(
      false,
    );
  });

  it("ちょうど許容ずれの境界は成功する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        nowSeconds: nowSeconds + 300,
      }),
    ).toBe(true);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        nowSeconds: nowSeconds - 300,
      }),
    ).toBe(true);
  });

  it("now_playing用の60秒の境界でも成功し超過で失敗する", async () => {
    const keyPair = createEd25519KeyPair();
    const signed = signHomeReporterRequest(
      keyPair.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
      String(nowSeconds),
    );
    const base = {
      method: "GET",
      path: "/api/now_playing/upstream",
      bodyText: "",
      headers: new Headers(signed.headers),
      publicKeyBase64: keyPair.publicKeyBase64,
      maxAgeSeconds: 60,
    };

    expect(
      await verifyHomeReporterSignature({
        ...base,
        nowSeconds: nowSeconds + 60,
      }),
    ).toBe(true);
    expect(
      await verifyHomeReporterSignature({
        ...base,
        nowSeconds: nowSeconds + 61,
      }),
    ).toBe(false);
  });

  it("base64として有効でもDERとして不正な公開鍵は失敗する", async () => {
    const { input } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        publicKeyBase64: Buffer.from("not a der key").toString("base64"),
      }),
    ).toBe(false);
  });

  it("負数や桁数が不正なタイムスタンプは失敗する", async () => {
    const { input, signature } = createSignedInput();

    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith("-1", signature),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith("1.5", signature),
      }),
    ).toBe(false);
    expect(
      await verifyHomeReporterSignature({
        ...input,
        headers: headersWith("999999999999999999999", signature),
      }),
    ).toBe(false);
  });

  it("空bodyの署名も検証する", async () => {
    const keyPair = createEd25519KeyPair();
    const signed = signHomeReporterRequest(
      keyPair.privateKey,
      "GET",
      "/api/now_playing/upstream",
      "",
      String(nowSeconds),
    );

    expect(
      await verifyHomeReporterSignature({
        method: "GET",
        path: "/api/now_playing/upstream",
        bodyText: "",
        headers: new Headers(signed.headers),
        publicKeyBase64: keyPair.publicKeyBase64,
        maxAgeSeconds: 60,
        nowSeconds,
      }),
    ).toBe(true);
  });
});
