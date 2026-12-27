/** A card that is only a terminal, in any folder (a git repository or not). Its header shows the
 * branch when the folder is in a repository, and lets you move the card to another folder. */
import { FolderOpen } from "lucide-react";
import { Button, IconButton } from "../ui/kit";
import { Drawn } from "../board/Drawn";
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Card } from "../types";
import { resolveFolder } from "../api";
import { useBoard } from "../board/context";
import { CardHeader } from "../board/CardHeader";
import { LazyTerminal } from "./terminal/LazyTerminal";
import { closeTerminal, hasShell, isRunning } from "./terminal/termStore";

const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const same = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

export function TerminalCard({ card }: { card: Card }) {
  const { updateCard } = useBoard();
  const folder = card.repoPath;
  const [branch, setBranch] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  // the terminal a repo group adds by itself starts no shell until asked; one the user asked for starts at once
  const [started, setStarted] = useState(() => card.repoId.startsWith("folder:") || isRunning(card.id));

  // a shell kept running while the window was closed is shown again without asking
  useEffect(() => {
    if (!started) void hasShell(card.id).then((yes) => yes && setStarted(true), () => {});
  }, [card.id]);

  useEffect(() => {
    let stale = false;
    setBranch(null);
    resolveFolder(folder).then(
      ({ repo, worktree }) => !stale && setBranch(repo.worktrees.find((w) => same(w.path, worktree))?.branch ?? "(detached)"),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [folder]);

  /** Moves the card to another folder: the old shell ends and a new one starts there. */
  const pick = async () => {
    const picked = await open({ directory: true, defaultPath: folder });
    if (typeof picked !== "string" || same(picked, folder)) return;
    await closeTerminal(card.id);
    updateCard(card.id, { repoPath: picked, repoName: baseName(picked), repoId: `folder:${picked}` });
    setRun((n) => n + 1);
    setStarted(true);
  };

  return (
    <>
      <CardHeader id={card.id} kind="terminal" title={branch ?? "Terminal"} repo={{ name: card.repoName, path: card.repoPath }}>
        <IconButton label="Open in another folder (ends this shell)" icon={FolderOpen} onClick={pick} />
      </CardHeader>
      <div className="card-body term-only nodrag nowheel">
        <Drawn>
          {started ? (
            <LazyTerminal key={run} cardId={card.id} worktree={folder} />
          ) : (
            <Button onClick={() => setStarted(true)}>Start terminal</Button>
          )}
        </Drawn>
      </div>
    </>
  );
}
