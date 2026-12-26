/** Pull requests of a repository in GitHub's look: a list, and a page per PR inside the card. */
import { RefreshCw } from "lucide-react";
import { IconButton } from "../ui/kit";
import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../api";
import type { Card, Pr, PrFilter, PrState } from "../types";
import { CardHeader } from "../board/CardHeader";
import { useBoard } from "../board/context";
import { PrList } from "./pr/PrList";
import { PrPage } from "./pr/PrPage";
import { Drawn } from "../board/Drawn";

const REFRESH_MS = 60_000;

/** The list refreshes every minute while the window is visible. PRs opened here have their fetched refs removed when the card goes. */
export function PrCard({ card }: { card: Card }) {
  const [filter, setFilter] = useState<PrFilter>("All");
  const [tab, setTab] = useState<PrState>("Open");
  const [prs, setPrs] = useState<Pr[]>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Pr | null>(null);
  const { theme } = useBoard();
  const opened = useRef(new Set<number>());

  // only the newest request may fill the card, so a slow answer for an old filter or tab is dropped
  const listAsked = useRef(0);
  const load = useCallback(() => {
    const asked = ++listAsked.current;
    api.listPrs(card.repoPath, filter, card.branch ?? null, tab).then(
      (list) => asked === listAsked.current && (setPrs(list), setError("")),
      (e) => asked === listAsked.current && setError(api.errorText(e)),
    );
  }, [card.repoPath, card.branch, filter, tab]);

  useEffect(() => {
    setPrs(undefined);
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const repo = card.repoPath;
    const set = opened.current;
    return () => set.forEach((n) => void api.dropPrRefs(repo, n).catch(() => {}));
  }, [card.repoPath]);

  const show = (pr: Pr) => {
    opened.current.add(pr.number);
    setOpen(pr);
  };

  return (
    <>
      <CardHeader id={card.id} kind="pr" title="Pull requests" repo={{ name: card.repoName, path: card.repoPath }}>
        <IconButton label="Refresh" icon={RefreshCw} onClick={load} />
      </CardHeader>
      <div className="card-body nodrag nowheel">
        <Drawn>
        {open ? (
          <PrPage cardId={card.id} repoPath={card.repoPath} pr={open} onBack={() => setOpen(null)} />
        ) : (
          <PrList repoPath={card.repoPath} prs={prs} error={error} tab={tab} setTab={setTab} filter={filter} setFilter={setFilter} theme={theme} onOpen={show} />
        )}
        </Drawn>
      </div>
    </>
  );
}
