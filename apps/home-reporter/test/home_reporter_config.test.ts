import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readHomeReporterApiConfig } from "../src/home_reporter_config";

const tempDirs: string[] = [];

const makeTempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "fuguo-home-reporter-"));
  tempDirs.push(dir);
  return dir;
};

const writePrivateKeyFile = (dir: string, pem: string): string => {
  const path = join(dir, "home-reporter.key");
  writeFileSync(path, pem, { mode: 0o600 });
  return path;
};

const createKeyPair = (): { privateKey: KeyObject; publicKey: KeyObject } =>
  generateKeyPairSync("ed25519");

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("readHomeReporterApiConfig", () => {
  it("ベースURLと秘密鍵ファイルから設定を読む", () => {
    const { privateKey } = createKeyPair();
    const pem = privateKey.export({ format: "pem", type: "pkcs8" });
    const keyPath = writePrivateKeyFile(makeTempDir(), pem as string);

    const config = readHomeReporterApiConfig({
      FUGUO_API_BASE_URL: "https://api.example",
      HOME_REPORTER_PRIVATE_KEY_PATH: keyPath,
    });

    expect(config.apiBaseUrl).toBe("https://api.example");
    expect(config.privateKey.asymmetricKeyType).toBe("ed25519");
  });

  it("パス付きのベースURLを拒否する", () => {
    const { privateKey } = createKeyPair();
    const keyPath = writePrivateKeyFile(
      makeTempDir(),
      privateKey.export({ format: "pem", type: "pkcs8" }) as string,
    );

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example/fuguo",
        HOME_REPORTER_PRIVATE_KEY_PATH: keyPath,
      }),
    ).toThrow("FUGUO_API_BASE_URL");
  });

  it("FUGUO_API_BASE_URLが無ければエラーを投げる", () => {
    expect(() => readHomeReporterApiConfig({})).toThrow(
      "FUGUO_API_BASE_URL is required",
    );
  });

  it("秘密鍵ファイルが欠落していればパスを含むエラーを投げる", () => {
    const missing = join(makeTempDir(), "missing.key");

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        HOME_REPORTER_PRIVATE_KEY_PATH: missing,
      }),
    ).toThrow(missing);
    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        HOME_REPORTER_PRIVATE_KEY_PATH: missing,
      }),
    ).toThrow("HOME_REPORTER_PRIVATE_KEY_PATH");
  });

  it("Ed25519でない鍵ファイルは拒否する", () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const keyPath = writePrivateKeyFile(
      makeTempDir(),
      privateKey.export({ format: "pem", type: "pkcs8" }) as string,
    );

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        HOME_REPORTER_PRIVATE_KEY_PATH: keyPath,
      }),
    ).toThrow("Ed25519");
  });

  it.each([
    "https://api.example?token=1",
    "https://api.example#fragment",
    "https://user:pass@api.example",
  ])("クエリ・ハッシュ・userinfo付きのベースURL %s を拒否する", (value) => {
    const { privateKey } = createKeyPair();
    const keyPath = writePrivateKeyFile(
      makeTempDir(),
      privateKey.export({ format: "pem", type: "pkcs8" }) as string,
    );

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: value,
        HOME_REPORTER_PRIVATE_KEY_PATH: keyPath,
      }),
    ).toThrow("FUGUO_API_BASE_URL");
  });

  it("秘密鍵ファイルの中身が不正ならエラーを投げる", () => {
    const keyPath = writePrivateKeyFile(makeTempDir(), "not a key");

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example",
        HOME_REPORTER_PRIVATE_KEY_PATH: keyPath,
      }),
    ).toThrow(keyPath);
  });

  it("鍵パス未設定時は既定パスを読む", () => {
    const home = makeTempDir();
    vi.stubEnv("HOME", home);

    expect(() =>
      readHomeReporterApiConfig({
        FUGUO_API_BASE_URL: "https://api.example",
      }),
    ).toThrow(join(home, ".config/home-reporter/home-reporter.key"));
  });
});
