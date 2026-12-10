import {
  HOME_REPORTER_DEFAULT_TTL_SECONDS,
  HOME_REPORTER_MAX_TTL_SECONDS,
  HOME_REPORTER_MIN_TTL_SECONDS,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  isStreamingSite,
  MAX_STREAMING_URL_LENGTH_CHARS,
  parseJsonObject,
  SERVER_STATUS_PATH,
  STREAMING_URLS_PATH,
} from "@fuguo-api/shared";
import { createRoute, z } from "@hono/zod-openapi";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../env";
import { SERVER_STATUS_KEY, STREAMING_URL_KEYS } from "../kv_access";
import { ServerStatusPostSchema } from "../schemas/server_status_schema";
import { StreamingUrlsPostSchema } from "../schemas/streaming_urls_schema";
import { verifyHomeReporterSignature } from "../verify_home_reporter_signature";

const MAX_AGE_SECONDS = 300;
const MAX_BODY_BYTES = 16 * 1024;

export const homeReporterRoutes = new Hono<AppEnv>();

const signatureHeadersSchema = z.object({
  [HOME_REPORTER_TIMESTAMP_HEADER]: z.string().openapi({
    description:
      "署名対象のタイムスタンプ（Unix秒）。許容ずれは300秒。必須で、欠落・不正な場合は401",
  }),
  [HOME_REPORTER_SIGNATURE_HEADER]: z.string().openapi({
    description:
      "Ed25519署名（base64）。署名対象は method・path・timestamp・本文のSHA-256 hex を改行区切りで連結した文字列。必須で、欠落・不正な場合は401",
  }),
});

const unauthorizedResponseDefinition = {
  description: "署名が不正、または署名ヘッダが欠落している",
  content: { "text/plain": { schema: z.string() } },
};

const payloadTooLargeResponseDefinition = {
  description: "本文が16KBを超える",
  content: { "text/plain": { schema: z.string() } },
};

const kvFailureResponseDefinition = {
  description: "KVへの書き込みに失敗した",
  content: { "text/plain": { schema: z.string() } },
};

export const serverStatusPostRoute = createRoute({
  method: "post",
  path: SERVER_STATUS_PATH,
  tags: ["ServerStatus"],
  summary: "宅内サーバーの稼働を記録する",
  description:
    "Ed25519署名付きで宅内サーバーの稼働記録をKVへ書く。書き込み用エンドポイントのため、通常のAPI利用者は呼ばない。",
  request: {
    headers: signatureHeadersSchema,
    body: {
      required: true,
      content: { "application/json": { schema: ServerStatusPostSchema } },
    },
  },
  responses: {
    204: { description: "記録した" },
    400: {
      description: "本文が不正（JSONでない、ttlSecondsが範囲外等）",
      content: { "text/plain": { schema: z.string() } },
    },
    401: unauthorizedResponseDefinition,
    413: payloadTooLargeResponseDefinition,
    500: kvFailureResponseDefinition,
  },
});

export const streamingUrlsPostRoute = createRoute({
  method: "post",
  path: STREAMING_URLS_PATH,
  tags: ["StreamingUrls"],
  summary: "サイト別の配信URLを記録する",
  description:
    "Ed25519署名付きでサイト別の配信URLをKVへ書く。書き込み用エンドポイントのため、通常のAPI利用者は呼ばない。",
  request: {
    headers: signatureHeadersSchema,
    body: {
      required: true,
      content: { "application/json": { schema: StreamingUrlsPostSchema } },
    },
  },
  responses: {
    204: { description: "記録した" },
    400: {
      description: "本文が不正（JSONでない、site・urlの形式が不正等）",
      content: { "text/plain": { schema: z.string() } },
    },
    401: unauthorizedResponseDefinition,
    413: payloadTooLargeResponseDefinition,
    500: kvFailureResponseDefinition,
  },
});

type VerifiedRequest =
  | { authorized: true; bodyText: string }
  | { authorized: false; tooLarge: boolean };

const readBodyWithLimit = async (
  request: Request,
): Promise<string | "too-large"> => {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (
      Number.isSafeInteger(declaredLength) &&
      declaredLength > MAX_BODY_BYTES
    ) {
      return "too-large";
    }
  }
  if (request.body === null) {
    return "";
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value === undefined) {
      continue;
    }
    totalBytes += value.byteLength;
    if (totalBytes > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return "too-large";
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
};

const verifySignedRequest = async (
  c: {
    req: {
      method: string;
      raw: Request;
    };
    env: AppEnv["Bindings"];
  },
  path: string,
): Promise<VerifiedRequest> => {
  const bodyText = await readBodyWithLimit(c.req.raw);
  if (bodyText === "too-large") {
    return { authorized: false, tooLarge: true };
  }
  const authorized = await verifyHomeReporterSignature({
    method: c.req.method,
    path,
    bodyText,
    headers: c.req.raw.headers,
    publicKeyBase64: c.env.HOME_REPORTER_PUBLIC_KEY,
    maxAgeSeconds: MAX_AGE_SECONDS,
  });
  return authorized
    ? { authorized: true, bodyText }
    : { authorized: false, tooLarge: false };
};

const unauthorizedResponse = (
  c: Context<AppEnv>,
  verification: Extract<VerifiedRequest, { authorized: false }>,
): Response =>
  verification.tooLarge
    ? c.text("payload too large", 413)
    : c.text("unauthorized", 401);

const hasWhitespaceOrControl = (value: string): boolean =>
  [...value].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code <= 0x20 || code === 0x7f || /\s/u.test(char);
  });

const isStreamingUrlOrNull = (value: unknown): value is string | null => {
  if (value === null) {
    return true;
  }
  if (
    typeof value !== "string" ||
    value.length > MAX_STREAMING_URL_LENGTH_CHARS ||
    hasWhitespaceOrControl(value)
  ) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.host !== "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
};

homeReporterRoutes.post(SERVER_STATUS_PATH, async (c) => {
  const verification = await verifySignedRequest(c, SERVER_STATUS_PATH);
  if (!verification.authorized) {
    return unauthorizedResponse(c, verification);
  }
  const body = parseJsonObject(verification.bodyText);
  if (body === null) {
    return c.text("invalid body", 400);
  }
  const ttlSeconds = body.ttlSeconds;
  if (
    ttlSeconds !== undefined &&
    (!Number.isSafeInteger(ttlSeconds) ||
      typeof ttlSeconds !== "number" ||
      ttlSeconds < HOME_REPORTER_MIN_TTL_SECONDS ||
      ttlSeconds > HOME_REPORTER_MAX_TTL_SECONDS)
  ) {
    return c.text("invalid ttlSeconds", 400);
  }
  await c.env.HOME_REPORTER_KV.put(
    SERVER_STATUS_KEY,
    new Date().toISOString(),
    { expirationTtl: ttlSeconds ?? HOME_REPORTER_DEFAULT_TTL_SECONDS },
  );
  return new Response(null, { status: 204 });
});

homeReporterRoutes.post(STREAMING_URLS_PATH, async (c) => {
  const verification = await verifySignedRequest(c, STREAMING_URLS_PATH);
  if (!verification.authorized) {
    return unauthorizedResponse(c, verification);
  }
  const body = parseJsonObject(verification.bodyText);
  if (
    body === null ||
    !isStreamingSite(body.site) ||
    !isStreamingUrlOrNull(body.url)
  ) {
    return c.text("invalid body", 400);
  }
  await c.env.HOME_REPORTER_KV.put(
    STREAMING_URL_KEYS[body.site],
    JSON.stringify(body.url),
  );
  return new Response(null, { status: 204 });
});
