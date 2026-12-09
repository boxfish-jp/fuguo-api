import { formatHomeReporterSignedPayload } from "@fuguo-api/shared";

export type VerifyHomeReporterSignatureInput = {
  method: string;
  path: string;
  bodyText: string;
  timestamp: string | undefined;
  signature: string | undefined;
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
  if (!input.publicKeyBase64) {
    return false;
  }
  if (
    input.timestamp === undefined ||
    input.timestamp === "" ||
    input.signature === undefined ||
    input.signature === ""
  ) {
    return false;
  }
  if (!/^\d+$/.test(input.timestamp)) {
    return false;
  }
  const timestampSeconds = Number(input.timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return false;
  }
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > input.maxAgeSeconds) {
    return false;
  }
  const der = decodeBase64(input.publicKeyBase64);
  const signature = decodeBase64(input.signature);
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
      input.timestamp,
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
