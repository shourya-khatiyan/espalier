/** Plain words for a pull request's checks (CI runs). */
import type { CheckRun, Checks } from "../../types";

/** The order runs are listed in: what needs a look first. */
const ORDER: Record<string, number> = { fail: 0, cancel: 1, pending: 2, pass: 3, skipping: 4 };

/** The chip for a PR's overall checks; with its `runs` known, a failing chip counts the failed runs. Null when the
 * PR has no checks. */
export function checksChip(state: Checks, runs?: CheckRun[]): { tone: "ok" | "bad" | "run"; text: string } | null {
  if (state === "Fail") {
    const failed = runs?.filter((r) => r.bucket === "fail").length;
    return { tone: "bad", text: failed ? `Checks failing (${failed})` : "Checks failing" };
  }
  if (state === "Pass") return { tone: "ok", text: "Checks passing" };
  if (state === "Pending") return { tone: "run", text: "Checks running" };
  return null;
}

/** `runs` sorted failing, cancelled, running, passing, skipped; by name within each. */
export function sortChecks(runs: CheckRun[]): CheckRun[] {
  return [...runs].sort((a, b) => (ORDER[a.bucket] ?? 9) - (ORDER[b.bucket] ?? 9) || a.name.localeCompare(b.name));
}
