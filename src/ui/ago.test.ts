import { describe, expect, it } from "vitest";
import { ago } from "./ago";

const now = 1_800_000_000;

describe("relative times", () => {
  it("ago gives short and long forms", () => {
    expect(ago(now - 20, now, "short")).toBe("now");
    expect(ago(now - 5 * 60, now, "short")).toBe("5m");
    expect(ago(now - 2 * 3600, now, "short")).toBe("2h");
    expect(ago(now - 3 * 86400, now, "short")).toBe("3d");
    expect(ago(now - 70 * 86400, now, "short")).toBe("2mo");
    expect(ago(now - 800 * 86400, now, "short")).toBe("2y");
    expect(ago(now - 20, now, "long")).toBe("just now");
    expect(ago(now - 60, now, "long")).toBe("1 minute ago");
    expect(ago(now - 3 * 86400, now, "long")).toBe("3 days ago");
  });

  it("a time in the future, from a skewed clock, reads as now", () => {
    expect(ago(now + 500, now, "short")).toBe("now");
  });
});
