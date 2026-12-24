/** Title bar of a card: kind icon, title, repository chip, state pill, muted details, action buttons, ⋯ menu and
 * close. Dragging it moves the card. */
import { Ellipsis, Layers, Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import type { CardKind } from "../types";
import { Icon } from "../ui/Icon";
import { IconButton, MenuButton, Tooltip, type MenuItem } from "../ui/kit";
import { repoColor } from "../ui/repoColor";
import { useBoard } from "./context";
import { KIND_ICON, type Pill } from "./needs";

/** `repo` shows as a chip in the repository's colour; `pill` is the card's state (see `statePill`). `children` are
 * extra icon buttons shown before the ⋯ menu; `badges` sit after the pill. Every ⋯ menu ends with a Group submenu. */
export function CardHeader({ id, kind, title, repo, pill, meta, badges, menu, children }: {
  id: string; kind: CardKind; title: string; repo?: { name: string; path: string }; pill?: Pill;
  meta?: ReactNode; badges?: ReactNode; menu?: MenuItem[]; children?: ReactNode;
}) {
  const { closeCards, groups, groupOf, moveToGroup } = useBoard();
  const inGroup = groupOf(id);
  const group: MenuItem = {
    kind: "sub",
    label: "Group",
    icon: Layers,
    items: [
      ...groups.filter((g) => g.id !== inGroup && !g.repo).map((g): MenuItem => ({ kind: "item", label: `Move to ${g.name}`, icon: Layers, run: () => moveToGroup(id, g.id) })),
      { kind: "item", label: "New group with this card", icon: Plus, run: () => moveToGroup(id, "new") },
      ...(inGroup ? [{ kind: "item", label: "Remove from group", icon: X, run: () => moveToGroup(id, null) } as MenuItem] : []),
    ],
  };
  const items: MenuItem[] = menu?.length ? [...menu, ...(menu[menu.length - 1].kind === "sub" ? [] : [{ kind: "sep" } as MenuItem]), group] : [group];
  return (
    <div className="card-head">
      <Icon name={KIND_ICON[kind]} className="kind" />
      {/* the name keeps about 12 characters; the repository chip and the pill give way first */}
      <span className="title" title={title} style={{ minWidth: `${Math.min(title.length, 12) + 1}ch` }}>{title}</span>
      {repo && (
        <Tooltip label={repo.path}>
          <span className="repo-chip" tabIndex={-1}>
            <i style={{ background: `var(--repo-${repoColor(repo.path)})` }} aria-hidden />
            {repo.name}
          </span>
        </Tooltip>
      )}
      {pill?.tone && <span className={`pill ${pill.tone}`}>{pill.text}</span>}
      {badges}
      {meta !== undefined && <span className="meta">{meta}</span>}
      <span className="actions nodrag">
        {children}
        <MenuButton label="More actions" items={items}>
          <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
        </MenuButton>
        <span className="vsep" aria-hidden />
        <IconButton label="Close card" icon={X} onClick={() => closeCards([id])} />
      </span>
    </div>
  );
}
