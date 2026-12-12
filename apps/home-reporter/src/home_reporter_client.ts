import { createHash, sign } from "node:crypto";
import {
  formatHomeReporterSignedPayload,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
} from "@fuguo-api/shared";
import type { HomeReporterClientConfig } from "./home_reporter_config";

const REQUEST_TIMEOUT_MS = 10_000;

export type HomeReporterClient = {
  apiBaseUrl: string;
  post: (path: string, body: unknown) => Promise<void>;
  signedHeaders: (
    method: string,
    path: string,
    bodyText: string,
  ) => Record<string, string>;
};

const sha256Hex = (bodyText: string): string =>
  createHash("sha256").update(bodyText).digest("hex");

export const createHomeReporterClient = (
  config: HomeReporterClientConfig,
  request: typeof fetch = fetch,
): HomeReporterClient => {
  const signedHeaders = (
    method: string,
    path: string,
    bodyText: string,
  ): Record<string, string> => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = formatHomeReporterSignedPayload(
      method,
      path,
      timestamp,
      sha256Hex(bodyText),
    );
    const signature = sign(null, Buffer.from(payload), config.privateKey);
    return {
      [HOME_REPORTER_TIMESTAMP_HEADER]: timestamp,
      [HOME_REPORTER_SIGNATURE_HEADER]: signature.toString("base64"),
    };
  };

  const post = async (path: string, body: unknown): Promise<void> => {
    const bodyText = JSON.stringify(body);
    const response = await request(new URL(path, config.apiBaseUrl), {
      method: "POST",
      headers: {
        ...signedHeaders("POST", path, bodyText),
        "Content-Type": "application/json",
      },
      body: bodyText,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(
        `home reporter API POST ${path} failed with status ${response.status}: ${await response.text()}`,
      );
    }
  };

  return { apiBaseUrl: config.apiBaseUrl, post, signedHeaders };
};
