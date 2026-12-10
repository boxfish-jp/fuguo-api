import { describe, expect, it } from "vitest";
import { parseHttpUrl, toWebSocketUrl } from "../src/http_url";

describe("parseHttpUrl", () => {
  it("httpのURLをそのまま返す", () => {
    expect(parseHttpUrl("http://api.example", "LABEL").href).toBe(
      "http://api.example/",
    );
  });

  it("httpsのURLをそのまま返す", () => {
    expect(
      parseHttpUrl("https://api.example:8443/path?q=1", "LABEL").port,
    ).toBe("8443");
  });

  it.each(["ftp://api.example", "ws://api.example", "api.example", ""])(
    "%sならラベルを含むエラーを投げる",
    (value) => {
      expect(() => parseHttpUrl(value, "LABEL")).toThrow(
        "LABEL must be an http or https URL",
      );
    },
  );
});

describe("toWebSocketUrl", () => {
  it("httpのベースURLをwsに変換する", () => {
    expect(
      toWebSocketUrl("http://api.example", "/api/now_playing/upstream"),
    ).toBe("ws://api.example/api/now_playing/upstream");
  });

  it("httpsのベースURLをwssに変換する", () => {
    expect(
      toWebSocketUrl("https://api.example", "/api/now_playing/upstream"),
    ).toBe("wss://api.example/api/now_playing/upstream");
  });

  it("末尾スラッシュを二重にしない", () => {
    expect(toWebSocketUrl("http://api.example/", "/api/x")).toBe(
      "ws://api.example/api/x",
    );
  });

  it("ベースURLのパスは使わずホスト直下へ繋ぐ", () => {
    expect(toWebSocketUrl("https://api.example/fuguo", "/api/x")).toBe(
      "wss://api.example/api/x",
    );
  });
});
