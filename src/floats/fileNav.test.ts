import { describe, expect, it } from "vitest";
import { liveNeighbour, neighbour } from "./fileNav";

describe("neighbour", () => {
  const files = ["a.ts", "b.ts", "c.ts"];
  it("steps to the next and previous file", () => {
    expect(neighbour(files, "b.ts", 1)).toBe("c.ts");
    expect(neighbour(files, "b.ts", -1)).toBe("a.ts");
  });
  it("stops at both ends without wrapping", () => {
    expect(neighbour(files, "c.ts", 1)).toBeNull();
    expect(neighbour(files, "a.ts", -1)).toBeNull();
  });
  it("is null when the current file is not in the list", () => {
    expect(neighbour(files, "zz.ts", 1)).toBeNull();
  });
});

describe("liveNeighbour", () => {
  const shown = ["a.ts", "b.ts", "c.ts", "d.ts"];
  it("reads the card's list as it is now, skipping files staged since", () => {
    expect(liveNeighbour(["a.ts", "b.ts", "d.ts"], shown, "b.ts", 1)).toBe("d.ts");
  });
  it("steps from where the current file was when it has left the list", () => {
    expect(liveNeighbour(["a.ts", "c.ts", "d.ts"], shown, "b.ts", 1)).toBe("c.ts");
    expect(liveNeighbour(["a.ts", "c.ts", "d.ts"], shown, "b.ts", -1)).toBe("a.ts");
    expect(liveNeighbour(["a.ts"], shown, "b.ts", 1)).toBeNull();
  });
  it("picks up files that are new since the panel opened", () => {
    expect(liveNeighbour(["a.ts", "b.ts", "e.ts"], shown, "b.ts", 1)).toBe("e.ts");
  });
});
