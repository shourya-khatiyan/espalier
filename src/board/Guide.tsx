/** The in-app guide: the README drawn as headings, lists, tables and code instead of raw markdown. */
import type { ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";

/** The only links the app may open (see `src-tauri/capabilities/default.json`); others show as text. */
const OPENS = "https://github.com/";

/** One line's **bold**, `code` and [links](url). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith("**")) return <b key={i}>{inline(part.slice(2, -2))}</b>;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    const link = /^\[(.+)\]\((.+)\)$/.exec(part);
    if (!link) return part;
    return link[2].startsWith(OPENS)
      ? <button key={i} type="button" className="linkbtn" onClick={() => void openUrl(link[2])}>{link[1]}</button>
      : <span key={i}>{link[1]}</span>;
  });
}

const cells = (row: string) => row.split("|").slice(1, -1).map((c) => c.trim());

/** Draws `text`. Knows only the markdown the README uses: headings, paragraphs, `-` lists, tables, fenced code
 * and the inline marks above. Pictures and the title are left out.
 * shortcut: no nested lists, numbered lists or quotes, add them here when the README needs them. */
export function Guide({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const out: ReactNode[] = [];
  /** The lines from `i` on that pass `test`. */
  const run = (i: number, test: (line: string) => boolean) => {
    const end = lines.findIndex((l, n) => n >= i && !test(l));
    return lines.slice(i, end < 0 ? lines.length : end);
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const code = run(i + 1, (l) => !l.startsWith("```"));
      out.push(<pre key={i}>{code.join("\n")}</pre>);
      i += code.length + 2;
    } else if (line.startsWith("- ")) {
      const items = run(i, (l) => l.startsWith("- "));
      out.push(<ul key={i}>{items.map((l, n) => <li key={n}>{inline(l.slice(2))}</li>)}</ul>);
      i += items.length;
    } else if (line.startsWith("|")) {
      const [head, , ...rows] = run(i, (l) => l.startsWith("|"));
      out.push(
        <table key={i}>
          <thead><tr>{cells(head).map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, n) => <tr key={n}>{cells(r).map((c, m) => <td key={m}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>,
      );
      i += rows.length + 2;
    } else {
      if (line.startsWith("## ")) out.push(<h3 key={i}>{inline(line.slice(3))}</h3>);
      else if (line && !/^(# |!\[)/.test(line)) out.push(<p key={i}>{inline(line)}</p>);
      i += 1;
    }
  }
  return <div className="guide">{out}</div>;
}
