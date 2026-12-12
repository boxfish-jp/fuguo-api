import { describe, expect, it, vi } from "vitest";
import { startManagedSubscription } from "../src/subscription";

describe("startManagedSubscription", () => {
  it("購読を開始しstoppedはfalseを返す", () => {
    const unsubscribe = vi.fn();
    const subscribe = vi.fn(() => unsubscribe);

    const subscription = startManagedSubscription(subscribe);

    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscription.stopped).toBe(false);
  });

  it("stopで購読を解除しstoppedはtrueを返す", () => {
    const unsubscribe = vi.fn();
    const subscription = startManagedSubscription(() => unsubscribe);

    subscription.stop();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscription.stopped).toBe(true);
  });

  it("stopを2回呼んでも購読解除は1回だけ行う", () => {
    const unsubscribe = vi.fn();
    const subscription = startManagedSubscription(() => unsubscribe);

    subscription.stop();
    subscription.stop();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("購読が例外を投げたら同じ例外を投げる", () => {
    const cause = new Error("subscribe failed");
    const subscribe = vi.fn<() => () => void>(() => {
      throw cause;
    });

    expect(() => startManagedSubscription(subscribe)).toThrow(cause);
  });
});
