import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  sign,
} from "node:crypto";
import { formatHomeReporterSignedPayload } from "@fuguo-api/shared";

export type Ed25519KeyPair = {
  privateKey: KeyObject;
  publicKey: KeyObject;
  publicKeyBase64: string;
};

export const createEd25519KeyPair = (): Ed25519KeyPair => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    privateKey,
    publicKey,
    publicKeyBase64: publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64"),
  };
};

export const signHomeReporterRequest = (
  privateKey: KeyObject,
  method: string,
  path: string,
  bodyText: string,
  timestamp: string = String(Math.floor(Date.now() / 1000)),
): {
  timestamp: string;
  signature: string;
  headers: Record<string, string>;
} => {
  const digest = createHash("sha256").update(bodyText).digest("hex");
  const payload = formatHomeReporterSignedPayload(
    method,
    path,
    timestamp,
    digest,
  );
  const signature = sign(null, Buffer.from(payload), privateKey).toString(
    "base64",
  );
  return {
    timestamp,
    signature,
    headers: {
      "X-Home-Timestamp": timestamp,
      "X-Home-Signature": signature,
    },
  };
};
