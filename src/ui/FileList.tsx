/** A list or folder tree of changed files, capped at a number of rows with a "Show more" button. */
import { pressable } from "./pressable";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { FileEntry } from "../types";
import { folderIcon } from "./fileIcon";
import { buildTree, flattenTree, sortFiles, type Sort, visiblePaths } from "./fileTree";
import { FileRow } from "./FileRow";
import { Icon } from "./Icon";

const STEP = 300;
const INDENT = 12;

/** Changed files as a flat list (name, then folder) or a tree. Selection and buttons come from the caller. */
export function FileList({ files, view = "list", sort = "path", showCounts = true, selection, fresh, label, renderButtons, onOpen, onSelect, onContextMenu }: {
  files: FileEntry[];
  view?: "list" | "tree";
  sort?: Sort;
  showCounts?: boolean;
  selection?: Set<string>;
  fresh?: Set<string>;
  label: string;
  renderButtons?: (file: FileEntry) => ReactNode;
  onOpen?: (file: FileEntry) => void;
  /** `shown` is every file path on screen, in order, for Shift+click ranges. */
  onSelect?: (file: FileEntry, mods: { ctrl: boolean; shift: boolean }, shown: string[]) => void;
  onContextMenu?: (e: MouseEvent, file: FileEntry) => void;
}) {
  const [limit, setLimit] = useState(STEP);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const sorted = useMemo(() => sortFiles(files, sort), [files, sort]);
  const tree = useMemo(() => (view === "tree" ? flattenTree(buildTree(files), collapsed, limit) : null), [view, files, collapsed, limit]);

  const row = (file: FileEntry, indent?: number) => (
    <FileRow
      key={file.path}
      file={file}
      showCounts={showCounts}
      showDir={view === "list"}
      indent={indent}
      selected={selection?.has(file.path)}
      fresh={fresh?.has(file.path)}
      buttons={renderButtons?.(file)}
      onOpen={onOpen}
      onSelect={onSelect && ((f, mods) => onSelect(f, mods, visiblePaths(files, view, sort, collapsed, limit)))}
      onContextMenu={onContextMenu}
    />
  );
  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const hidden = tree ? tree.hidden : Math.max(0, sorted.length - limit);
  return (
    <div className="flist" role="listbox" aria-label={label} aria-multiselectable={Boolean(selection)}>
      {tree
        ? tree.rows.map(({ node, depth }) =>
            node.file ? (
              row(node.file, 22 + depth * INDENT)
            ) : (
              <div key={node.path} className="folder" style={{ ["--indent" as string]: `${6 + depth * INDENT}px` }} aria-expanded={!collapsed.has(node.path)} {...pressable(() => toggle(node.path))}>
                <Icon name={collapsed.has(node.path) ? "ci-chevron-right" : "ci-chevron-down"} />
                <Icon name={folderIcon(node.name.slice(node.name.lastIndexOf("/") + 1), !collapsed.has(node.path))} />
                <span>{node.name}</span>
              </div>
            ),
          )
        : sorted.slice(0, limit).map((f) => row(f))}
      {hidden > 0 && (
        <button type="button" className="btn ghost more" onClick={() => setLimit(limit + STEP)}>
          Show {Math.min(hidden, STEP)} more of {hidden}
        </button>
      )}
    </div>
  );
}
