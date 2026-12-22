import { describe, expect, it } from "vitest";
import { coalesce } from "./coalesce";

describe("coalesce", () => {
  it("runs once at a time and folds calls made meanwhile into one more run", async () => {
    let runs = 0;
    let active = 0;
    let most = 0;
    const job = coalesce(async () => {
      runs++;
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
    });
    await Promise.all([job(), job(), job(), job()]);
    expect(most).toBe(1);
    expect(runs).toBe(2);
  });

  it("starts fresh after a failing run", async () => {
    let runs = 0;
    const job = coalesce(async () => {
      runs++;
      throw new Error("x");
    });
    await job();
    await job();
    expect(runs).toBe(2);
  });
});
