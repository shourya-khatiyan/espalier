import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import readme from "../../README.md?raw";
import { Guide } from "./Guide";

const html = (text: string) => renderToStaticMarkup(<Guide text={text} />);

it("draws headings, lists, tables, code and inline marks", () => {
  expect(html("# T\n\n![x](a.webp)\n\n## Keys\n\nPress **Ctrl+`K`** now")).toBe('<div class="guide"><h3>Keys</h3><p>Press <b>Ctrl+<code>K</code></b> now</p></div>');
  expect(html("- a\n- [b](https://x.dev)\nend")).toContain("<ul><li>a</li><li><span>b</span></li></ul><p>end</p>");
  expect(html("| A | B |\n|---|---|\n| 1 | `2` |")).toContain("<tbody><tr><td>1</td><td><code>2</code></td></tr></tbody>");
  expect(html("```sh\nrun\n\n- it\n```\nend")).toContain("<pre>run\n\n- it</pre><p>end</p>");
  expect(html("[me](https://github.com/x)")).toContain('class="linkbtn"');
});

it("leaves no markdown marks in the README and shows page text as text", () => {
  const words = html(readme).replace(/<pre>.*?<\/pre>|<code>.*?<\/code>/gs, "").replace(/<[^>]+>/g, " ");
  expect(words).not.toMatch(/\*\*|`|\]\(|\|---|^#/m);
  expect(html("<img src=x>")).toContain("&lt;img");
});
