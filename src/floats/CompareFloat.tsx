/** Two branches side by side: the commits each one lacks and the files the second one changed. */
import { ArrowDownUp, X } from "lucide-react";
import { IconButton } from "../ui/kit";
import { useEffect, useState } from "react";
import * as api from "../api";
import type { Branch, Commit, Compare } from "../types";
import { FileList } from "../ui/FileList";
import { Float } from "../ui/Float";
import { Icon } from "../ui/Icon";
import { ago } from "../ui/ago";
import type { FloatRequest } from "./context";

/** Picks a likely base: main, then master, then dev, then the first branch that is not `head`. */
function defaultBase(list: Branch[], head: string): string {
  const names = list.map((b) => b.name);
  return ["main", "master", "dev", "develop"].find((n) => names.includes(n) && n !== head) ?? names.find((n) => n !== head) ?? "";
}

function CommitList({ title, commits }: { title: string; commits: Commit[] }) {
  const now = Date.now() / 1000;
  return (
    <section className="cmp-list">
      <h3>{title} <span className="count num">{commits.length}</span></h3>
      {commits.length === 0 && <p className="muted">None.</p>}
      {commits.map((c) => (
        <div key={c.oid} className="cmp-row" title={`${c.oid.slice(0, 10)} · ${c.author}`}>
          <span className="s">{c.subject}</span>
          <span className="a">{c.author}</span>
          <span className="d">{ago(c.time, now, "short")}</span>
        </div>
      ))}
    </section>
  );
}

/** The compare panel for one repository. */
export function CompareFloat({ req, onClose }: { req: Extract<FloatRequest, { kind: "compare" }>; onClose: () => void }) {
  const [list, setList] = useState<Branch[]>([]);
  const [base, setBase] = useState("");
  const [head, setHead] = useState(req.head ?? "");
  const [result, setResult] = useState<Compare | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.branches(req.repoPath).then(
      (b) => {
        setList(b);
        const h = head || b[0]?.name || "";
        setHead(h);
        setBase(defaultBase(b, h));
      },
      (e) => setError(api.errorText(e)),
    );
  }, [req.repoPath]);

  useEffect(() => {
    if (!base || !head) return;
    let stale = false;
    setResult(null);
    setError("");
    api.compare(req.repoPath, base, head).then(
      (r) => !stale && setResult(r),
      (e) => !stale && setError(api.errorText(e)),
    );
    return () => {
      stale = true;
    };
  }, [req.repoPath, base, head]);

  const picker = (label: string, value: string, set: (v: string) => void) => (
    <label className="cmp-pick">
      {label}
      <select className="select" value={value} onChange={(e) => set(e.target.value)}>
        {list.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
      </select>
    </label>
  );

  return (
    <Float label="Compare branches" onClose={onClose} className="compare-float">
      <div className="float-head">
        <Icon name="ci-git-compare" />
        <span className="title">Compare branches</span>
        <span className="actions">
          <IconButton label="Close" shortcut="Esc" icon={X} onClick={onClose} />
        </span>
      </div>
      <div className="cmp-bar">
        {picker("Base", base, setBase)}
        <IconButton label="Swap" icon={ArrowDownUp} onClick={() => (setBase(head), setHead(base))} />
        {picker("Compare", head, setHead)}
      </div>
      <div className="float-body">
        {error && <p className="error">{error}</p>}
        {!result && !error && <p className="muted">Comparing…</p>}
        {result && base === head && <p className="muted">Pick two different branches.</p>}
        {result && base !== head && (
          <>
            <CommitList title={`Ahead: in ${head}, not in ${base}`} commits={result.ahead} />
            <CommitList title={`Behind: in ${base}, not in ${head}`} commits={result.behind} />
            <section className="cmp-list">
              <h3>Files changed <span className="count num">{result.files.length}</span></h3>
              {result.files.length === 0 ? <p className="muted">None.</p> : <FileList files={result.files} label="Files changed" />}
            </section>
          </>
        )}
      </div>
    </Float>
  );
}
