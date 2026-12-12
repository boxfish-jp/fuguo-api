import { SERVER_STATUS_PATH, STREAMING_URLS_PATH } from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import app from "../src/app";

type OpenApiDocument = {
  paths: Record<string, Record<string, unknown>>;
};

const fetchDocument = async (): Promise<OpenApiDocument> => {
  const response = await app.request("/openapi.json");
  expect(response.status).toBe(200);
  return (await response.json()) as OpenApiDocument;
};

describe("GET /openapi.json", () => {
  it("公開GETのpathだけを表す", async () => {
    const document = await fetchDocument();

    expect(Object.keys(document.paths).sort()).toEqual(
      ["/api/girlfriend", SERVER_STATUS_PATH, STREAMING_URLS_PATH].sort(),
    );
    for (const path of Object.values(document.paths)) {
      expect(Object.keys(path)).toEqual(["get"]);
    }
  });
});
