import { describe, expect, it } from "vitest";
import { checksChip, sortChecks } from "./checks";
import type { CheckRun } from "../../types";

const run = (name: string, bucket: string): CheckRun => ({ name, state: bucket.toUpperCase(), bucket, link: null });

describe("PR checks", () => {
  it("checksChip says what the checks did, with the failing count once the runs are known", () => {
    expect(checksChip("Fail")).toEqual({ tone: "bad", text: "Checks failing" });
    expect(checksChip("Fail", [run("a", "pass"), run("b", "fail"), run("c", "fail")])).toEqual({ tone: "bad", text: "Checks failing (2)" });
    expect(checksChip("Pass")).toEqual({ tone: "ok", text: "Checks passing" });
    expect(checksChip("Pending")).toEqual({ tone: "run", text: "Checks running" });
    expect(checksChip("None")).toBeNull();
  });

  it("sortChecks puts failing runs first, then running, then passing, then skipped", () => {
    const list = [run("ok", "pass"), run("skip", "skipping"), run("bad", "fail"), run("wait", "pending"), run("stop", "cancel")];
    expect(sortChecks(list).map((r) => r.name)).toEqual(["bad", "stop", "wait", "ok", "skip"]);
  });
});
