import { describe, expect, it } from "vitest";
import { request, takeWhenReady } from "./pendingFocus";

describe("pending focus", () => {
  it("a focus request made before load is applied after load", () => {
    request("A");
    expect(takeWhenReady(false)).toBeNull();
    expect(takeWhenReady(true)).toBe("A");
    expect(takeWhenReady(true)).toBeNull();
  });
});
