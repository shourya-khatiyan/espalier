import { describe, expect, it } from "vitest";
import { shellKey, withoutQueries } from "./termStore";

describe("withoutQueries", () => {
  const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const back = (b: Uint8Array) => String.fromCharCode(...b);
  it("drops questions a terminal would answer, across chunks, and keeps the rest", () => {
    const out = withoutQueries([text("a\x1b[6nb\x1b["), text("cc\x1b[>c\x1b[5n\x1b[31mred")]);
    expect(back(out)).toBe("abc\x1b[31mred");
  });
});

describe("shellKey", () => {
  it("gives a repo group's Changes spot one shell per worktree, and other cards one shell", () => {
    expect(shellKey({ id: "c1", spot: true }, "F:/wt-a")).toBe("c1@F:/wt-a");
    expect(shellKey({ id: "c1", spot: true }, "F:/wt-b")).not.toBe(shellKey({ id: "c1", spot: true }, "F:/wt-a"));
    expect(shellKey({ id: "c1" }, "F:/wt-a")).toBe("c1");
  });
});
