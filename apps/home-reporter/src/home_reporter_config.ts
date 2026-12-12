import { createPrivateKey, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseHttpUrl } from "@fuguo-api/shared";

export const DEFAULT_PRIVATE_KEY_RELATIVE_PATH =
  ".config/home-reporter/home-reporter.key";

export type HomeReporterClientConfig = {
  apiBaseUrl: string;
  privateKey: KeyObject;
};

const parseApiBaseUrl = (value: string): string => {
  const url = parseHttpUrl(value, "FUGUO_API_BASE_URL");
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
