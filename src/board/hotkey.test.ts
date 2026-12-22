import { describe, expect, it } from "vitest";
import { accelFrom } from "./hotkey";

const key = (code: string, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}) =>
  ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe("recording a hotkey", () => {
  it("turns a key press with modifiers into the shortcut text the app saves", () => {
    expect(accelFrom(key("KeyE", { ctrlKey: true, altKey: true, shiftKey: true }))).toBe("Ctrl+Alt+Shift+E");
    expect(accelFrom(key("Digit7", { ctrlKey: true }))).toBe("Ctrl+7");
    expect(accelFrom(key("F9", { altKey: true }))).toBe("Alt+F9");
    expect(accelFrom(key("Space", { metaKey: true, shiftKey: true }))).toBe("Super+Shift+Space");
  });

  it("waits while only modifiers are down, and refuses keys that would block typing", () => {
    expect(accelFrom(key("ControlLeft", { ctrlKey: true }))).toBeNull();
    expect(accelFrom(key("KeyE"))).toBeNull();
    expect(accelFrom(key("KeyE", { shiftKey: true }))).toBeNull();
    expect(accelFrom(key("Backquote", { ctrlKey: true }))).toBeNull();
  });
});
