import { describe, expect, it } from "vitest";
import { activity, doneAlert, isIdle } from "./activity";

const MIN = 60_000;

describe("idle worktrees", () => {
  it("isIdle waits for the quiet time and resets when seen", () => {
    const entry = { lastChange: 0, seenAt: null, notified: false };
    expect(isIdle(entry, 4 * MIN, 5 * MIN)).toBe(false);
    expect(isIdle(entry, 5 * MIN, 5 * MIN)).toBe(true);
    // looked at after the change: no longer waiting
    expect(isIdle({ ...entry, seenAt: 6 * MIN }, 7 * MIN, 5 * MIN)).toBe(false);
    // a new change after the look starts the wait again
    expect(isIdle({ lastChange: 8 * MIN, seenAt: 6 * MIN, notified: false }, 12 * MIN, 5 * MIN)).toBe(false);
    expect(isIdle({ lastChange: 8 * MIN, seenAt: 6 * MIN, notified: false }, 13 * MIN, 5 * MIN)).toBe(true);
    expect(isIdle({ lastChange: null, seenAt: null, notified: false }, 99 * MIN, 5 * MIN)).toBe(false);
  });

  it("isIdle is false when alerts are off", () => {
    expect(isIdle({ lastChange: 0, seenAt: null, notified: false }, 99 * MIN, 0)).toBe(false);
  });

  it("tick leaves out worktrees the tray already watches, but still counts them as notified", () => {
    activity.changed("F:/loose", 0, "loose");
    activity.changed("F:/tracked", 0, "tracked");
    const got = activity.tick(10 * MIN, MIN, (path) => path === "F:/tracked");
    expect(got.map((e) => e.name)).toEqual(["loose"]);
    expect(activity.tick(11 * MIN, MIN, () => false)).toEqual([]);
  });
});

describe("doneAlert", () => {
  it("uses the tray's wording, and says nothing while alerts are paused", () => {
    expect(doneAlert("agent-a", 5, null, 1000)).toEqual({ title: "agent-a looks done", body: "No changes for 5 minutes" });
    expect(doneAlert("", 1, 500, 1000)).toEqual({ title: "A worktree looks done", body: "No changes for 1 minute" });
    expect(doneAlert("agent-a", 5, 2000, 1000)).toBeNull();
  });
});
