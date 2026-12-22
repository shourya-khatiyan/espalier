import { describe, expect, it } from "vitest";
import { pushMessage } from "./messageHistory";

describe("commit message history", () => {
  it("message history keeps 20 per repo and skips duplicates", () => {
    let list: string[] = [];
    for (let i = 0; i < 25; i++) list = pushMessage(list, `msg ${i}`);
    expect(list.length).toBe(20);
    expect(list[0]).toBe("msg 24");
    list = pushMessage(list, "msg 10");
    expect(list[0]).toBe("msg 10");
    expect(list.filter((m) => m === "msg 10").length).toBe(1);
    expect(pushMessage(list, "   ")).toBe(list);
  });
});
