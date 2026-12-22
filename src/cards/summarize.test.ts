import { describe, expect, it } from "vitest";
import { nextStep, summarize } from "./summarize";

// real git outputs (git 2.x, LC_ALL=C), captured from a scratch remote; stdout and stderr as git printed them
const PUSH_NEW_BRANCH_STDOUT = "branch 'demo/agent-a' set up to track 'origin/demo/agent-a'.\n";
const PUSH_NEW_BRANCH_STDERR = "To F:/.espalier-tmp/w1-fx/remote.git\n * [new branch]      demo/agent-a -> demo/agent-a\n";
const PUSH_UPDATE_STDERR = "To F:/.espalier-tmp/w1-fx/remote.git\n   200d6f8..1be2ac7  demo/agent-a -> demo/agent-a\n";
const PUSH_NOTHING_STDERR = "Everything up-to-date\n";
const PULL_FF = "Updating 58725b5..200d6f8\nFast-forward\n f | 2 ++\n 1 file changed, 2 insertions(+)\n";
const PULL_NOTHING = "Already up to date.\n";
const FETCH_NOTHING = "";
const REJECTED_NFF =
  "To F:/.espalier-tmp/w1-fx/remote.git\n ! [rejected]        demo/agent-a -> demo/agent-a (non-fast-forward)\nerror: failed to push some refs to 'F:/.espalier-tmp/w1-fx/remote.git'\n";
const DIRTY_PULL =
  "error: Your local changes to the following files would be overwritten by merge:\n\tf\nPlease commit your changes or stash them before you merge.\nAborting\n";
const NO_UPSTREAM =
  "There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\nSee git-pull(1) for details.\n";
const CRLF_PATCH = "error: patch failed: crlf.txt:1\nerror: crlf.txt: patch does not apply\n";

describe("summarize", () => {
  it("names the branch a push went to", () => {
    expect(summarize("push", PUSH_NEW_BRANCH_STDOUT, "demo/agent-a")).toBe("Pushed to origin/demo/agent-a");
    expect(summarize("push", PUSH_NEW_BRANCH_STDOUT + PUSH_NEW_BRANCH_STDERR)).toBe("Pushed to origin/demo/agent-a");
    expect(summarize("push", PUSH_UPDATE_STDERR)).toBe("Pushed to origin/demo/agent-a");
    expect(summarize("push", "")).toBe("Pushed");
  });

  it("says when there was nothing to push or pull", () => {
    expect(summarize("push", PUSH_NOTHING_STDERR, "main")).toBe("Already up to date");
    expect(summarize("pull", PULL_NOTHING)).toBe("Already up to date");
  });

  it("counts what a fast-forward pull changed", () => {
    expect(summarize("pull", PULL_FF, "demo/agent-a")).toBe("Pulled into demo/agent-a: 1 file changed");
    expect(summarize("pull", PULL_FF)).toBe("Pulled: 1 file changed");
  });

  it("does not claim a fetch found nothing when git does not say", () => {
    expect(summarize("fetch", FETCH_NOTHING)).toBe("Fetched");
  });

  it("gives every other action a plain past tense", () => {
    expect(summarize("commit", "[main abc1234] fix\n 1 file changed\n", "main")).toBe("Committed to main");
    expect(summarize("stash", "")).toBe("Stashed");
    expect(summarize("discard", "")).toBe("Discarded");
    expect(summarize("switch", "", "demo/agent-b")).toBe("Switched to demo/agent-b");
    expect(summarize("worktree", "")).toBe("Worktree updated");
    expect(summarize("sync", PULL_NOTHING + PUSH_NOTHING_STDERR)).toBe("Already up to date");
    expect(summarize("sync", PULL_FF, "main")).toBe("Synced main");
    expect(summarize("sync", PULL_NOTHING, "main")).toBe("Synced main");
  });
});

describe("nextStep", () => {
  const git = (stderr: string) => ({ kind: "Git", detail: { args: "push", stderr, code: 1 } });

  it("knows the common git failures", () => {
    expect(nextStep(git(REJECTED_NFF))).toBe("Pull first, then push again");
    expect(nextStep(git(DIRTY_PULL))).toBe("Commit or stash your changes, then try again");
    expect(nextStep(git(CRLF_PATCH))).toBe("Line endings differ; stage the whole file instead");
    expect(nextStep(CRLF_PATCH)).toBe("Line endings differ; stage the whole file instead");
    expect(nextStep(git(NO_UPSTREAM))).toBe("Publish the branch first, then pull");
  });

  it("falls back to the details", () => {
    expect(nextStep(git("fatal: something new"))).toBe("See details");
    expect(nextStep({ kind: "Timeout" })).toBe("See details");
  });
});
