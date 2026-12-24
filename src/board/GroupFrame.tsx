/** A group on the canvas: a frame with a header (collapse, name, summary, add, menu); its cards sit inside. A repo
 * group shows its repository's colour, how many of its worktrees need the user, and resizes its fixed slots. */
import { useEffect, type CSSProperties } from "react";
import { NodeResizer, useNodesStore, type NodeProps } from "@xyflow/react";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import { alert, askName, Button, IconButton, MenuButton } from "../ui/kit";
import { ChevronDown, ChevronRight, Ellipsis, LayoutTemplate, Layers, Pencil, Plus, X } from "lucide-react";
import * as api from "../api";
import { useBoard } from "./context";
import { GROUP_GAP, GROUP_HEADER, GROUP_PAD, groupName, groupSummary } from "./groups";
import { useSignals } from "./needs";
import { isGroupNode, type BoardNode, type GroupNode } from "./nodes";
import { convertible, SLOT_MIN } from "./repoGroup";
import { useTracker } from "./tracker";
import { repoColor } from "../ui/repoColor";

/** The smallest repo group: every slot at its minimum. */
const MIN_W = SLOT_MIN.worktrees.w + SLOT_MIN.changes.w + SLOT_MIN.pr.w + 2 * GROUP_GAP + 2 * GROUP_PAD;
const MIN_H = GROUP_HEADER + 2 * GROUP_PAD + SLOT_MIN.changes.h + GROUP_GAP + SLOT_MIN.terminal.h;

export function GroupFrame({ id, data }: NodeProps<GroupNode>) {
  const { group, cards, over, missing } = data;
  const { updateGroup, ungroup, closeGroup, showAddCard, resetLayout, resizeRepoGroup, convertGroup, setMissing } = useBoard();
  const { needs, changed } = useSignals();
  const views = useTracker();
  const repo = group.repo;
  const name = repo?.name ?? groupName(group, cards);
  const done = cards.filter((c) => needs.get(c.id) === "done").length;
  const sameRepo = new Set(cards.map((c) => c.repoId)).size === 1;
  // a board holds at most one repo group per repository
  const candidate = convertible(group, cards);
  const taken = useNodesStore((st) => candidate !== null && (st.nodes as BoardNode[]).some((n) => isGroupNode(n) && n.data.group.repo?.path === candidate));
  const offer = taken ? null : candidate;
  const mine = repo ? views.filter((v) => v.repo_path === repo.path) : [];
  const needYou = new Set(mine.filter((v) => v.state === "done" || v.state === "new").map((v) => v.path)).size;
  // a repo group counts the repository's worktrees, not the ones its cards happen to show
  const repoChanged = mine.reduce((n, v) => n + v.changed, 0);
  const summary = repo && mine.length
    ? [`${mine.length} worktree${mine.length === 1 ? "" : "s"}`, repoChanged ? `${repoChanged} changed` : ""].filter(Boolean).join(" · ")
    : groupSummary(cards, changed);

  // a repo group whose folder is gone shows a notice instead of its cards' errors
  useEffect(() => {
    if (!repo) return;
    let stale = false;
    const check = () => api.resolveFolder(repo.path).then(() => !stale && setMissing(id, false), () => !stale && setMissing(id, true));
    check();
    window.addEventListener("focus", check);
    return () => {
      stale = true;
      window.removeEventListener("focus", check);
    };
  }, [repo?.path]);

  const rename = async () => {
    const title = await askName({
      title: "Rename group", label: "Group name", initial: group.title, placeholder: groupName({ ...group, title: "" }, cards),
      hint: "Leave it empty to use the repository's name.", confirmLabel: "Rename", check: () => null,
    });
    if (title !== null) updateGroup(id, { title });
  };

  const locate = async () => {
    const picked = await pickFolder({ directory: true });
    if (typeof picked !== "string" || !repo) return;
    try {
      const { repo: found, worktree } = await api.resolveFolder(picked);
      updateGroup(id, { repo: { id: found.id, name: found.name, path: found.worktrees[0]?.path ?? worktree } });
    } catch (e) {
      void alert({ title: "That folder is not a repository", body: `${picked}\n\n${api.errorText(e)}` });
    }
  };

  return (
    <>
      {repo && !group.collapsed && !missing && (
        <NodeResizer minWidth={MIN_W} minHeight={MIN_H} onResizeEnd={(_, p) => resizeRepoGroup(id, { w: p.width, h: p.height })} />
      )}
      <section
        className={`group${over ? " over" : ""}${group.collapsed ? " collapsed" : ""}${repo ? " repo-group" : ""}`}
        style={repo ? ({ "--repo": `var(--repo-${repoColor(repo.path)})` } as CSSProperties) : undefined}
        aria-label={`${repo ? "Repo group" : "Group"} ${name}`}
      >
        <div className="group-label">{name}</div>
        <div className="group-head">
          <IconButton
            className="nodrag"
            label={group.collapsed ? "Expand group" : "Collapse group"}
            icon={group.collapsed ? ChevronRight : ChevronDown}
            aria-expanded={!group.collapsed}
            onClick={() => updateGroup(id, { collapsed: !group.collapsed })}
          />
          <Icon name={repo || sameRepo ? "ci-repo" : "ci-layers"} />
          <span className="title">{name}</span>
          <span className="meta">
            <span>{summary}</span>
            {needYou > 0 && <span className="badge need"><i aria-hidden />{needYou} need{needYou === 1 ? "s" : ""} you</span>}
            {!repo && done > 0 && (
              <span className="badge done">
                <Icon name="ci-check" size={14} />
                {done} done?
              </span>
            )}
          </span>
          <span className="actions nodrag">
            {offer && (
              <Button size="sm" className="group-offer" onClick={() => void convertGroup(id)}>
                <LayoutTemplate size={14} strokeWidth={1.75} aria-hidden />
                Make this a repo group
              </Button>
            )}
            {!repo && <IconButton label="Add card to this group" icon={Plus} onClick={() => showAddCard(id)} />}
            <MenuButton
              label="Group menu"
              items={repo
                ? [
                  { kind: "item", label: "Add card", icon: Plus, run: () => showAddCard(id) },
                  { kind: "item", label: "Reset layout", icon: LayoutTemplate, run: () => resetLayout(id) },
                  { kind: "item", label: "Ungroup", icon: Layers, run: () => ungroup(id) },
                  { kind: "sep" },
                  { kind: "item", label: "Close group", icon: X, danger: true, run: () => closeGroup(id) },
                ]
                : [
                  { kind: "item", label: "Add card", icon: Plus, run: () => showAddCard(id) },
                  { kind: "item", label: "Rename", icon: Pencil, run: rename },
                  { kind: "item", label: "Ungroup", icon: Layers, run: () => ungroup(id) },
                  { kind: "sep" },
                  { kind: "item", label: "Close all cards", icon: X, danger: true, run: () => closeGroup(id) },
                ]}
            >
              <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
            </MenuButton>
          </span>
        </div>
        {missing && !group.collapsed && (
          <div className="group-missing nodrag" role="alert">
            <p>Folder not found · <span className="path">{repo?.path}</span></p>
            <div>
              <Button size="sm" onClick={() => void locate()}>Locate…</Button>
              <Button size="sm" variant="danger" onClick={() => closeGroup(id)}>Remove group</Button>
            </div>
          </div>
        )}
        {cards.length === 0 && !group.collapsed && !missing && <div className="drop-hint">Drag cards here, or use +</div>}
      </section>
    </>
  );
}
