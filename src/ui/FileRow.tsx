/** One changed file: icon, name, folder, hover buttons, +/− counts and status letter, in a fixed grid. */
import type { MouseEvent, ReactNode } from "react";
import type { FileEntry } from "../types";
import { fileIcon } from "./fileIcon";
import { Icon } from "./Icon";
import { Tooltip } from "./kit";

/** The word for each status letter, shown in the letter's tooltip. */
export const STATUS: Record<string, string> = { U: "New file", M: "Modified", D: "Deleted", A: "Added", R: "Renamed", C: "Conflict" };

/** A file row. `buttons` sit beside the counts and never cover them; `showDir` adds the folder after the name. */
export function FileRow({ file, buttons, showCounts = true, showDir = true, selected = false, fresh = false, indent, onOpen, onSelect, onContextMenu }: {
  file: FileEntry;
  buttons?: ReactNode;
  showCounts?: boolean;
  showDir?: boolean;
  selected?: boolean;
  fresh?: boolean;
  indent?: number;
  onOpen?: (file: FileEntry) => void;
  onSelect?: (file: FileEntry, mods: { ctrl: boolean; shift: boolean }) => void;
  onContextMenu?: (e: MouseEvent, file: FileEntry) => void;
}) {
  const slash = file.path.lastIndexOf("/");
  const name = file.path.slice(slash + 1);
  const dir = slash > 0 ? file.path.slice(0, slash) : "";
  const status = STATUS[file.code] ?? file.code;
  const counts = showCounts && file.added !== null && file.deleted !== null;
  return (
    <div
      className={`row c-${file.code}${selected ? " sel" : ""}`}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      data-path={file.path}
      style={indent === undefined ? undefined : { ["--indent" as string]: `${indent}px` }}
      onClick={(e) => {
        const mods = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey };
        onSelect?.(file, mods);
        if (!mods.ctrl && !mods.shift) onOpen?.(file);
      }}
      onContextMenu={onContextMenu && ((e) => onContextMenu(e, file))}
    >
      <Icon name={fileIcon(file.path)} />
      <span className="name" title={file.orig_path ? `${file.orig_path} → ${file.path}` : file.path}>
        {name}
        {fresh && <span className="fresh" title="Changed since you last looked" />}
      </span>
      <span className="dir">{showDir ? dir : ""}</span>
      <span className="hov" onClick={(e) => e.stopPropagation()}>{buttons}</span>
      <span className="stat num">
        {counts && (
          <>
            {file.added! > 0 && <span className="a">+{file.added}</span>}
            {file.deleted! > 0 && <span className="d">−{file.deleted}</span>}
          </>
        )}
      </span>
      <Tooltip label={status}>
        <span className="code" aria-label={status}>{file.code}</span>
      </Tooltip>
    </div>
  );
}
