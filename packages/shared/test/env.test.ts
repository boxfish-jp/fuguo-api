import { describe, expect, it } from "vitest";
import { readSafeIntegerEnv } from "../src/env";

describe("readSafeIntegerEnv", () => {
  it("未設定ならfallbackを返す", () => {
    expect(readSafeIntegerEnv({}, "COUNT", 42)).toBe(42);
  });

  it("空文字ならfallbackを返す", () => {
    expect(readSafeIntegerEnv({ COUNT: "" }, "COUNT", 42)).toBe(42);
  });

  it("設定値の整数を返す", () => {
    expect(readSafeIntegerEnv({ COUNT: "7" }, "COUNT", 42)).toBe(7);
  });

  it("負の整数を返す", () => {
    expect(readSafeIntegerEnv({ COUNT: "-3" }, "COUNT", 42)).toBe(-3);
  });

  it.each(["1.5", "abc", "999999999999999999999"])(
    "%sなら変数名を含むエラーを投げる",
    (value) => {
      expect(() => readSafeIntegerEnv({ COUNT: value }, "COUNT", 42)).toThrow(
        "COUNT must be a safe integer",
      );
    },
  );
});
