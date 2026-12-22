import { describe, expect, it } from "vitest";
import type { FileEntry } from "../types";
import { buildTree, flattenTree, sortFiles, visiblePaths } from "./fileTree";

const f = (path: string, code = "M"): FileEntry => ({ path, orig_path: null, code, fingerprint: null, added: null, deleted: null });

describe("file tree", () => {
  it("visiblePaths follows the tree on screen and skips collapsed folders", () => {
    const files = [f("z.md"), f("src/b.ts"), f("lib/x/c.ts"), f("src/a.ts")];
    expect(visiblePaths(files, "tree", "path", new Set(), 300)).toEqual(["lib/x/c.ts", "src/a.ts", "src/b.ts", "z.md"]);
    expect(visiblePaths(files, "tree", "path", new Set(["src"]), 300)).toEqual(["lib/x/c.ts", "z.md"]);
    expect(visiblePaths(files, "list", "path", new Set(), 2)).toEqual(["lib/x/c.ts", "src/a.ts"]);
  });

  it("buildTree keeps the one top folder every file shares", () => {
    const tree = buildTree([f("src/a.ts"), f("src/b.ts")]);
    expect(tree.map((n) => n.name)).toEqual(["src"]);
    expect(tree[0].children.map((n) => n.name)).toEqual(["a.ts", "b.ts"]);
    expect(buildTree([f("src/ui/a.ts"), f("src/ui/b.ts"), f("src/c.ts")]).map((n) => n.name)).toEqual(["src"]);
  });

  it("buildTree compacts single-child folders", () => {
    const tree = buildTree([f("src/ui/deep/a.ts"), f("src/ui/deep/b.ts"), f("src/main.ts"), f("README.md")]);
    expect(tree.map((n) => n.name)).toEqual(["src", "README.md"]);
    const src = tree[0];
    expect(src.children.map((n) => n.name)).toEqual(["ui/deep", "main.ts"]);
    expect(src.children[0].path).toBe("src/ui/deep");
    expect(src.children[0].children.map((n) => n.file?.path)).toEqual(["src/ui/deep/a.ts", "src/ui/deep/b.ts"]);
  });

  it("sortFiles by status puts M, A, D, R, C, U in order, then path", () => {
    const files = [f("u", "U"), f("b", "M"), f("d", "D"), f("a", "M"), f("r", "R"), f("n", "A")];
    expect(sortFiles(files, "status").map((x) => x.path)).toEqual(["a", "b", "n", "d", "r", "u"]);
    expect(sortFiles([f("z/a.ts"), f("a/b.ts")], "name").map((x) => x.path)).toEqual(["z/a.ts", "a/b.ts"]);
    expect(sortFiles([f("z/a.ts"), f("a/b.ts")], "path").map((x) => x.path)).toEqual(["a/b.ts", "z/a.ts"]);
  });

  it("tree view keeps the 300-row cap", () => {
    const files = Array.from({ length: 450 }, (_, i) => f(`dir${i % 3}/file${String(i).padStart(3, "0")}.ts`));
    const { rows, hidden } = flattenTree(buildTree(files), new Set(), 300);
    expect(rows.filter((r) => r.node.file).length).toBe(300);
    expect(hidden).toBe(150);
  });

  it("collapsed folders hide their files without counting them as hidden", () => {
    const { rows, hidden } = flattenTree(buildTree([f("a/x.ts"), f("a/y.ts"), f("b.ts")]), new Set(["a"]), 300);
    expect(rows.map((r) => r.node.path)).toEqual(["a", "b.ts"]);
    expect(rows[0].depth).toBe(0);
    expect(hidden).toBe(0);
  });
});
