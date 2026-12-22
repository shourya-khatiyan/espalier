/** Sorting changed files and turning them into a folder tree, like VS Code's Changes view. */
import type { FileEntry } from "../types";

export type Sort = "name" | "path" | "status";

/** A folder (with children) or a file (with `file`) in the tree. `path` is the full repo path. */
export type TreeNode = { name: string; path: string; children: TreeNode[]; file?: FileEntry };

/** One visible line of a flattened tree. */
export type TreeRow = { node: TreeNode; depth: number };

const STATUS_ORDER = "MADRCU";
const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });

/** Returns a sorted copy: by file name, by full path, or by status (M, A, D, R, C, U) then path. */
export function sortFiles(files: FileEntry[], by: Sort): FileEntry[] {
  const rank = (f: FileEntry) => {
    const i = STATUS_ORDER.indexOf(f.code);
    return i < 0 ? STATUS_ORDER.length : i;
  };
  return [...files].sort((a, b) => {
    if (by === "status") return rank(a) - rank(b) || byText(a.path, b.path);
    if (by === "name") return byText(base(a.path), base(b.path)) || byText(a.path, b.path);
    return byText(a.path, b.path);
  });
}

/** Builds a folder tree: folders first, then files, each by name; a folder holding only one folder is merged into "a/b". */
export function buildTree(files: FileEntry[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let at = root;
    parts.slice(0, -1).forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let next = at.children.find((c) => !c.file && c.path === path);
      if (!next) at.children.push((next = { name: part, path, children: [] }));
      at = next;
    });
    at.children.push({ name: parts[parts.length - 1], path: file.path, children: [], file });
  }
  const tidy = (node: TreeNode): TreeNode => {
    let n = node;
    while (!n.file && n.children.length === 1 && !n.children[0].file) {
      const only = n.children[0];
      n = { ...only, name: `${n.name}/${only.name}` };
    }
    return { ...n, children: sorted(n.children.map(tidy)) };
  };
  const sorted = (list: TreeNode[]) => list.sort((a, b) => Number(!!a.file) - Number(!!b.file) || byText(a.name, b.name));
  // the root is not a row, so a lone top folder is not merged into it
  return sorted(root.children.map(tidy));
}

/** Lists the visible rows of a tree, skipping inside collapsed folders, and stops after `limit` file rows.
 * `hidden` counts the files left out by the limit (not those inside collapsed folders). */
export function flattenTree(nodes: TreeNode[], collapsed: Set<string>, limit: number): { rows: TreeRow[]; hidden: number } {
  const rows: TreeRow[] = [];
  let shown = 0;
  let hidden = 0;
  const countFiles = (n: TreeNode): number => (n.file ? 1 : n.children.reduce((s, c) => s + countFiles(c), 0));
  const walk = (list: TreeNode[], depth: number) => {
    for (const node of list) {
      if (shown >= limit) {
        hidden += collapsed.has(node.path) ? 0 : countFiles(node);
        continue;
      }
      rows.push({ node, depth });
      if (node.file) shown++;
      else if (!collapsed.has(node.path)) walk(node.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return { rows, hidden };
}

/** Paths of the file rows on screen, top to bottom: the first `limit` of the sorted list, or the
 * tree's file rows outside collapsed folders. Shift+click selects a range of this order. */
export function visiblePaths(files: FileEntry[], view: "list" | "tree", sort: Sort, collapsed: Set<string>, limit: number): string[] {
  if (view === "list") return sortFiles(files, sort).slice(0, limit).map((f) => f.path);
  return flattenTree(buildTree(files), collapsed, limit).rows.flatMap((r) => (r.node.file ? [r.node.file.path] : []));
}
