import {
  createHash,
  createPrivateKey,
  type KeyObject,
  sign,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const REQUEST_TIMEOUT_MS = 10_000;

export const DEFAULT_PRIVATE_KEY_RELATIVE_PATH =
  ".config/home-reporter/home-reporter.key";

export type HomeReporterClientConfig = {
  apiBaseUrl: string;
  privateKey: KeyObject;
};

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

export const homeReporterSignedPayload = (
  method: string,
  path: string,
  timestamp: string,
  bodyText: string,
): string => `${method}\n${path}\n${timestamp}\n${sha256Hex(bodyText)}`;

const parseApiBaseUrl = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("FUGUO_API_BASE_URL must be an http or https URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("FUGUO_API_BASE_URL must be an http or https URL");
  }
  if (
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new Error(
      "FUGUO_API_BASE_URL must contain only scheme and host (no path)",
    );
  }
  return url.origin;
};

const readPrivateKey = (env: NodeJS.ProcessEnv): KeyObject => {
  const configuredPath = env.HOME_REPORTER_PRIVATE_KEY_PATH;
  const keyPath =
    configuredPath === undefined || configuredPath === ""
      ? join(homedir(), DEFAULT_PRIVATE_KEY_RELATIVE_PATH)
      : configuredPath;
  let pem: string;
  try {
    pem = readFileSync(keyPath, "utf8");
  } catch (error) {
    throw new Error(
      `HOME_REPORTER_PRIVATE_KEY_PATH=${keyPath}: cannot read private key file (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(pem);
  } catch (error) {
    throw new Error(
      `HOME_REPORTER_PRIVATE_KEY_PATH=${keyPath}: invalid private key file (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error(
      `HOME_REPORTER_PRIVATE_KEY_PATH=${keyPath}: private key must be Ed25519`,
    );
  }
  return privateKey;
};

export const readHomeReporterApiConfig = (
  env: NodeJS.ProcessEnv,
): HomeReporterClientConfig => {
  const apiBaseUrl = env.FUGUO_API_BASE_URL;
  if (apiBaseUrl === undefined || apiBaseUrl === "") {
    throw new Error("FUGUO_API_BASE_URL is required");
  }
  return {
    apiBaseUrl: parseApiBaseUrl(apiBaseUrl),
    privateKey: readPrivateKey(env),
  };
};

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
    const payload = homeReporterSignedPayload(
      method,
      path,
      timestamp,
      bodyText,
    );
    const signature = sign(null, Buffer.from(payload), config.privateKey);
    return {
      "X-Home-Timestamp": timestamp,
      "X-Home-Signature": signature.toString("base64"),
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
