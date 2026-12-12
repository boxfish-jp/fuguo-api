import { describe, expect, it } from "vitest";
import app from "../src/app";

describe("GET /docs", () => {
  it("REST APIとWebSocket APIの両sourceを表す", async () => {
    const response = await app.request("/docs");
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("/openapi.json");
    expect(html).toContain("/asyncapi.json");
    expect(html).toContain("REST API");
    expect(html).toContain("WebSocket API");
    expect(html).toContain('"slug": "openapi"');
    expect(html).toContain('"slug": "asyncapi"');
    expect(html).toMatch(
      /"title": "REST API",\s*"slug": "openapi",\s*"url": "\/openapi\.json",\s*"default": true/,
    );
  });
});

describe("GET /", () => {
  it("404を返す", async () => {
    const response = await app.request("/");

    expect(response.status).toBe(404);
  });
});
