import { describe, expect, it } from "vitest";
import { DEFAULTS, idleToCopy, readSettings } from "./settings";

describe("settings", () => {
  it("settings fall back to defaults for missing or bad values", () => {
    expect(readSettings(null)).toEqual(DEFAULTS);
    expect(readSettings("not json")).toEqual(DEFAULTS);
    expect(readSettings(JSON.stringify({ counts: false, idleMinutes: 3, fetchMinutes: 30, extra: 1, treeByDefault: "yes" }))).toEqual({
      ...DEFAULTS,
      counts: false,
      fetchMinutes: 30,
    });
    expect(DEFAULTS).toEqual({ counts: true, treeByDefault: false, alwaysShowButtons: false, idleMinutes: 5, fetchMinutes: 15, confirmClose: true, scrollback: 1000 });
  });
});

describe("moving the idle time to the app's own settings", () => {
  it("copies the old value once, only over the default", () => {
    expect(idleToCopy(5, 10, false)).toBe(10);
    expect(idleToCopy(5, 5, false)).toBeNull();
    expect(idleToCopy(2, 10, false)).toBeNull();
    expect(idleToCopy(5, 10, true)).toBeNull();
  });
});
