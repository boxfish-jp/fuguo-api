import {
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  SERVER_STATUS_PATH,
  STREAMING_URLS_PATH,
} from "@fuguo-api/shared";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { SERVER_STATUS_KEY, STREAMING_URL_KEYS } from "../kv_keys";
import { verifyHomeReporterSignature } from "../verify_home_reporter_signature";

const MAX_AGE_SECONDS = 300;
const DEFAULT_TTL_SECONDS = 600;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 2_147_483_647;
const MAX_URL_LENGTH = 2048;
const MAX_BODY_BYTES = 16 * 1024;

export const homeReporterRoutes = new Hono<AppEnv>();

const parseJsonObject = (bodyText: string): Record<string, unknown> | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  return parsed as Record<string, unknown>;
};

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
      header(name: string): string | undefined;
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
    timestamp: c.req.header(HOME_REPORTER_TIMESTAMP_HEADER),
    signature: c.req.header(HOME_REPORTER_SIGNATURE_HEADER),
    publicKeyBase64: c.env.HOME_REPORTER_PUBLIC_KEY,
    maxAgeSeconds: MAX_AGE_SECONDS,
  });
  return authorized
    ? { authorized: true, bodyText }
    : { authorized: false, tooLarge: false };
};

const isStreamingSite = (value: unknown): value is "niconico" | "youtube" =>
  value === "niconico" || value === "youtube";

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
    value.length > MAX_URL_LENGTH ||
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
    return verification.tooLarge
      ? c.text("payload too large", 413)
      : c.text("unauthorized", 401);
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
      ttlSeconds < MIN_TTL_SECONDS ||
      ttlSeconds > MAX_TTL_SECONDS)
  ) {
    return c.text("invalid ttlSeconds", 400);
  }
  await c.env.HOME_REPORTER_KV.put(
    SERVER_STATUS_KEY,
    new Date().toISOString(),
    { expirationTtl: ttlSeconds ?? DEFAULT_TTL_SECONDS },
  );
  return new Response(null, { status: 204 });
});

homeReporterRoutes.post(STREAMING_URLS_PATH, async (c) => {
  const verification = await verifySignedRequest(c, STREAMING_URLS_PATH);
  if (!verification.authorized) {
    return verification.tooLarge
      ? c.text("payload too large", 413)
      : c.text("unauthorized", 401);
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
