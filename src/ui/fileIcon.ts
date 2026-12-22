/** Picks Material Icon Theme symbols (from the icon sprite) for files and folders, like VS Code. */

const BY_NAME: Record<string, string> = {
  "package.json": "mi-nodejs",
  "package-lock.json": "mi-nodejs",
  ".nvmrc": "mi-nodejs",
  ".gitignore": "mi-git",
  ".gitattributes": "mi-git",
  ".gitmodules": "mi-git",
  dockerfile: "mi-docker",
  "docker-compose.yml": "mi-docker",
  "docker-compose.yaml": "mi-docker",
  "cargo.toml": "mi-rust",
  "tsconfig.json": "mi-settings",
};

const BY_EXT: Record<string, string> = {
  ts: "mi-typescript", mts: "mi-typescript", cts: "mi-typescript",
  tsx: "mi-react_ts",
  js: "mi-javascript", mjs: "mi-javascript", cjs: "mi-javascript", jsx: "mi-javascript",
  json: "mi-json", jsonc: "mi-json",
  md: "mi-markdown", mdx: "mi-markdown",
  css: "mi-css", scss: "mi-css", less: "mi-css",
  html: "mi-html", htm: "mi-html",
  py: "mi-python",
  rs: "mi-rust",
  yml: "mi-yaml", yaml: "mi-yaml",
  toml: "mi-toml",
  lock: "mi-lock",
  png: "mi-image", jpg: "mi-image", jpeg: "mi-image", gif: "mi-image", webp: "mi-image", ico: "mi-image", bmp: "mi-image",
  svg: "mi-svg",
  sh: "mi-console", bash: "mi-console", ps1: "mi-console", cmd: "mi-console", bat: "mi-console",
  ini: "mi-settings", cfg: "mi-settings", conf: "mi-settings",
};

const FOLDERS: Record<string, string> = {
  src: "mi-folder-src",
  components: "mi-folder-components",
  docs: "mi-folder-docs", doc: "mi-folder-docs",
  hooks: "mi-folder-hook",
  test: "mi-folder-test", tests: "mi-folder-test", __tests__: "mi-folder-test",
  lib: "mi-folder-lib",
};

/** Icon symbol id for a file path: by full file name first, then test files, then extension, else a plain file. */
export function fileIcon(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (BY_NAME[name]) return BY_NAME[name];
  if (name.startsWith("readme")) return "mi-readme";
  if (name.startsWith(".env")) return "mi-tune";
  if (name.startsWith("vite.config.")) return "mi-vite";
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(name)) return "mi-test-ts";
  const dot = name.lastIndexOf(".");
  return (dot > 0 && BY_EXT[name.slice(dot + 1)]) || "mi-file";
}

/** Icon symbol id for a folder by its name, in its open or closed form. */
export function folderIcon(name: string, open: boolean): string {
  const base = FOLDERS[name.toLowerCase()] ?? "mi-folder";
  return open ? `${base}-open` : base;
}
