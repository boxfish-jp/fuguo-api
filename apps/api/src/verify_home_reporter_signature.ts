import {
  formatHomeReporterSignedPayload,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
} from "@fuguo-api/shared";

export type VerifyHomeReporterSignatureInput = {
  method: string;
  path: string;
  bodyText: string;
  headers: { get(name: string): string | null };
  publicKeyBase64: string;
  maxAgeSeconds: number;
  nowSeconds?: number;
};

const decodeBase64 = (value: string): Uint8Array | null => {
  try {
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
};

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

const homeReporterSignedPayload = async (
  method: string,
  path: string,
  timestamp: string,
  bodyText: string,
): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(bodyText),
  );
  return formatHomeReporterSignedPayload(
    method,
    path,
    timestamp,
    toHex(new Uint8Array(digest)),
  );
};

export const verifyHomeReporterSignature = async (
  input: VerifyHomeReporterSignatureInput,
): Promise<boolean> => {
  const timestamp =
    input.headers.get(HOME_REPORTER_TIMESTAMP_HEADER) ?? undefined;
  const signatureHeader =
    input.headers.get(HOME_REPORTER_SIGNATURE_HEADER) ?? undefined;
  if (!input.publicKeyBase64) {
    return false;
  }
  if (
    timestamp === undefined ||
    timestamp === "" ||
    signatureHeader === undefined ||
    signatureHeader === ""
  ) {
    return false;
  }
  if (!/^\d+$/.test(timestamp)) {
    return false;
  }
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return false;
  }
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > input.maxAgeSeconds) {
    return false;
  }
  const der = decodeBase64(input.publicKeyBase64);
  const signature = decodeBase64(signatureHeader);
  if (der === null || signature === null) {
    return false;
  }
  try {
    const publicKey = await crypto.subtle.importKey(
      "spki",
      der.buffer as ArrayBuffer,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const payload = await homeReporterSignedPayload(
      input.method,
      input.path,
      timestamp,
      input.bodyText,
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      signature.buffer as ArrayBuffer,
      new TextEncoder().encode(payload),
    );
  } catch {
    return false;
  }
};
