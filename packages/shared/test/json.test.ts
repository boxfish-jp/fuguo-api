import { describe, expect, it } from "vitest";
import { canonicalJsonString, parseJson } from "../src/json";

describe("parseJson", () => {
  it("JSONオブジェクトを値として返す", () => {
    expect(parseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it("JSON nullを成功として返す", () => {
    expect(parseJson("null")).toEqual({ ok: true, value: null });
  });

  it("壊れたJSONなら失敗とエラーを返す", () => {
    const result = parseJson("{broken");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(SyntaxError);
    }
  });
});

describe("canonicalJsonString", () => {
  it("キーの順序が違っても同じ文字列を返す", () => {
    expect(canonicalJsonString({ b: 1, a: { d: 4, c: 3 } })).toBe(
      canonicalJsonString({ a: { c: 3, d: 4 }, b: 1 }),
    );
  });

  it("配列の順序はそのまま保持する", () => {
    expect(canonicalJsonString([{ b: 1, a: 2 }, 3])).toBe('[{"a":2,"b":1},3]');
  });

  it("プリミティブはそのままJSON文字列化する", () => {
    expect(canonicalJsonString("x")).toBe('"x"');
    expect(canonicalJsonString(null)).toBe("null");
    expect(canonicalJsonString(42)).toBe("42");
  });
});
