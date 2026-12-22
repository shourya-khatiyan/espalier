/** Icons: UI glyphs come from Lucide under their old codicon/octicon names (`ci-*`, `oi-*`); file icons (`mi-*`)
 * and the `logo` come from the SVG sprite. */
import {
  Archive, ArrowDown, ArrowDownUp, ArrowLeft, ArrowUp, Bell, BookMarked, Check, ChevronDown, ChevronRight, ChevronsDownUp,
  Circle, CircleDot, CloudDownload, CloudUpload, Copy, Download, Ellipsis, EllipsisVertical, ExternalLink, FileDiff, FileText,
  Folder, FolderGit2, FolderOpen, GitBranch, GitCommitHorizontal, GitCompare, GitMerge, GitPullRequest, GitPullRequestDraft,
  GripVertical, History, Info, Layers, List, ListTree, Maximize2, MessageSquare, Minus, Pencil, Pin, Plus, RefreshCw, Search,
  Settings, Sparkles, SquareTerminal, SunMoon, Trash2, TriangleAlert, Undo2, X, ZoomIn, ZoomOut, type LucideIcon,
} from "lucide-react";
import sprite from "./sprite.svg?raw";

/** UI glyph names and the Lucide icon drawn for each. */
const GLYPHS: Record<string, LucideIcon> = {
  "ci-git-commit": GitCommitHorizontal, "ci-git-branch": GitBranch, "ci-git-pull-request": GitPullRequest, "ci-source-control": FileDiff,
  "ci-refresh": RefreshCw, "ci-close": X, "ci-ellipsis": Ellipsis, "ci-check": Check, "ci-chevron-down": ChevronDown,
  "ci-chevron-right": ChevronRight, "ci-add": Plus, "ci-remove": Minus, "ci-discard": Undo2, "ci-list-flat": List,
  "ci-list-tree": ListTree, "ci-go-to-file": FileText, "ci-search": Search, "ci-folder": Folder, "ci-repo": BookMarked,
  "ci-sync": ArrowDownUp, "ci-cloud-download": CloudDownload, "ci-cloud-upload": CloudUpload, "ci-edit": Pencil, "ci-copy": Copy,
  "ci-link-external": ExternalLink, "ci-pin": Pin, "ci-zoom-in": ZoomIn, "ci-zoom-out": ZoomOut, "ci-settings-gear": Settings,
  "ci-history": History, "ci-git-compare": GitCompare, "ci-bell": Bell, "ci-collapse-all": ChevronsDownUp, "ci-gripper": GripVertical,
  "ci-git-stash": Archive, "ci-arrow-left": ArrowLeft, "ci-arrow-up": ArrowUp, "ci-arrow-down": ArrowDown, "ci-screen-full": Maximize2,
  "ci-folder-opened": FolderOpen, "ci-circle-filled": Circle, "ci-warning": TriangleAlert, "ci-info": Info,
  "ci-kebab-vertical": EllipsisVertical, "ci-diff": FileDiff, "ci-git-fetch": Download, "ci-layers": Layers,
  "ci-multiple-windows": FolderGit2, "ci-color-mode": SunMoon, "ci-sparkle": Sparkles,
  "oi-git-pull-request": GitPullRequest, "oi-git-pull-request-draft": GitPullRequestDraft, "oi-check": Check, "oi-x": X,
  "oi-dot-fill": CircleDot, "oi-git-commit": GitCommitHorizontal, "oi-file-diff": FileDiff, "oi-comment": MessageSquare,
  "oi-git-merge": GitMerge, "oi-terminal": SquareTerminal, "oi-trash": Trash2,
};

/** One icon by name. Colourful file icons keep their own colours; glyphs use the text colour. */
export function Icon({ name, size = 16, className = "" }: { name: string; size?: 14 | 16; className?: string }) {
  const Glyph = GLYPHS[name];
  if (Glyph) return <Glyph className={`ic lc${size === 14 ? " s14" : ""} ${className}`} size={size} strokeWidth={1.75} aria-hidden focusable="false" />;
  const kind = name.startsWith("mi-") || name.startsWith("k-") || name === "logo" ? "fi" : "ic";
  return (
    <svg className={`${kind}${size === 14 ? " s14" : ""} ${className}`} aria-hidden="true" focusable="false">
      <use href={`#${name}`} />
    </svg>
  );
}

/** The hidden sprite every sprite `<Icon>` points into. Render once at the app root. */
export function Sprite() {
  // the sprite is a file in this repo, built from the icon packages named in THIRD_PARTY.md
  return <div className="sprite" aria-hidden="true" dangerouslySetInnerHTML={{ __html: sprite }} />;
}
