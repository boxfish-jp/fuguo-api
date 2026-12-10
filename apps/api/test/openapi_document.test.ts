import {
  HOME_REPORTER_MAX_TTL_SECONDS,
  HOME_REPORTER_MIN_TTL_SECONDS,
  HOME_REPORTER_SIGNATURE_HEADER,
  HOME_REPORTER_TIMESTAMP_HEADER,
  MAX_STREAMING_URL_LENGTH_CHARS,
  SERVER_STATUS_PATH,
  STREAMING_SITES,
  STREAMING_URLS_PATH,
} from "@fuguo-api/shared";
import { describe, expect, it } from "vitest";
import app from "../src/app";
import { STREAMING_URL_PATTERN } from "../src/schemas/streaming_urls_schema";

type JsonSchema = {
  type?: string;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  pattern?: string;
  enum?: string[];
  nullable?: boolean;
  anyOf?: JsonSchema[];
  $ref?: string;
  properties?: Record<string, JsonSchema>;
};

type OpenApiDocument = {
  paths: Record<
    string,
    {
      post?: {
        parameters?: Array<{
          name: string;
          in: string;
          required?: boolean;
          description?: string;
        }>;
        requestBody?: { content: Record<string, { schema: JsonSchema }> };
        responses: Record<
          string,
          {
            description: string;
            content?: Record<string, { schema?: JsonSchema }>;
          }
        >;
      };
    }
  >;
  components: {
    schemas: Record<string, JsonSchema>;
  };
};

const resolveSchema = (
  document: OpenApiDocument,
  schema: JsonSchema,
): JsonSchema => {
  if (schema.$ref === undefined) {
    return schema;
  }
  const name = schema.$ref.split("/").pop() ?? "";
  return document.components.schemas[name] ?? schema;
};

const fetchPost = async (path: string) => {
  const response = await app.request("/openapi.json");
  const document = (await response.json()) as OpenApiDocument;
  const post = document.paths[path]?.post;
  expect(post, path).toBeDefined();
  return { document, post: post as NonNullable<typeof post> };
};

describe("GET /openapi.json", () => {
  it("署名付きPOSTのパラメータとレスポンスを表す", async () => {
    for (const path of [SERVER_STATUS_PATH, STREAMING_URLS_PATH]) {
      const { post } = await fetchPost(path);

      expect(post.parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: HOME_REPORTER_TIMESTAMP_HEADER,
            in: "header",
            required: true,
          }),
          expect.objectContaining({
            name: HOME_REPORTER_SIGNATURE_HEADER,
            in: "header",
            required: true,
          }),
        ]),
      );
      expect(Object.keys(post.responses).sort()).toEqual([
        "204",
        "400",
        "401",
        "413",
        "500",
      ]);
      expect(post.requestBody?.content).toHaveProperty("application/json");
      expect(post.responses["401"]?.description).toContain("欠落");
      expect(post.responses["500"]?.content?.["text/plain"]?.schema?.type).toBe(
        "string",
      );
    }
  });

  it("ttlSecondsの範囲が共有定数と一致する", async () => {
    const { document, post } = await fetchPost(SERVER_STATUS_PATH);
    const bodySchema = resolveSchema(
      document,
      post.requestBody?.content["application/json"]?.schema ?? {},
    );
    const ttlSeconds = bodySchema.properties?.ttlSeconds;

    expect(ttlSeconds?.minimum).toBe(HOME_REPORTER_MIN_TTL_SECONDS);
    expect(ttlSeconds?.maximum).toBe(HOME_REPORTER_MAX_TTL_SECONDS);
  });

  it("配信URLの形式が共有定数とhttpsポリシーと一致する", async () => {
    const { document, post } = await fetchPost(STREAMING_URLS_PATH);
    const bodySchema = resolveSchema(
      document,
      post.requestBody?.content["application/json"]?.schema ?? {},
    );

    expect(bodySchema.properties?.site?.enum).toEqual([...STREAMING_SITES]);

    const urlSchema = bodySchema.properties?.url ?? {};
    const urlVariants = [urlSchema, ...(urlSchema.anyOf ?? [])];
    const stringVariant = findStringVariant(urlVariants);
    expect(stringVariant?.maxLength).toBe(MAX_STREAMING_URL_LENGTH_CHARS);
    expect(stringVariant?.pattern).toBe(
      new RegExp(STREAMING_URL_PATTERN).source,
    );

    const pattern = new RegExp(stringVariant?.pattern ?? "");
    expect(pattern.test("https://live.nicovideo.jp/watch/lv1")).toBe(true);
    expect(pattern.test("https://www.youtube.com/watch?v=abc123")).toBe(true);
    expect(pattern.test("http://live.nicovideo.jp/watch/lv1")).toBe(false);
    expect(pattern.test("https://user@live.nicovideo.jp/watch/lv1")).toBe(
      false,
    );
    expect(pattern.test("https://")).toBe(false);
    expect(pattern.test("https://live.nicovideo.jp/watch/lv 1")).toBe(false);
    expect(pattern.test("https://example.com:8443/watch")).toBe(true);
    expect(pattern.test("https://[::1]/watch")).toBe(true);
    expect(pattern.test("HTTPS://example.com/watch")).toBe(true);
    expect(pattern.test("https://example.com:abc/watch")).toBe(false);
    expect(pattern.test("https://example.com:999999/watch")).toBe(false);
    expect(pattern.test("https://:443/watch")).toBe(false);
    expect(pattern.test("https://[invalid]/watch")).toBe(false);
    expect(pattern.test("https://live.nicovideo.jp/watch/lv\u0001")).toBe(
      false,
    );
    expect(pattern.test("https://live.nicovideo.jp/watch/lv\t1")).toBe(false);
  });
});

const findStringVariant = (schemas: JsonSchema[]): JsonSchema | undefined =>
  schemas.find((schema) => schema.type === "string") ??
  schemas.find((schema) => schema.maxLength !== undefined);
