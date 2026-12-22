import { describe, expect, it } from "vitest";
import { fileIcon, folderIcon } from "./fileIcon";

describe("file icons", () => {
  it("fileIcon maps names, extensions and unknown files", () => {
    expect(fileIcon("package.json")).toBe("mi-nodejs");
    expect(fileIcon("src/x.tsx")).toBe("mi-react_ts");
    expect(fileIcon("docs/README.md")).toBe("mi-readme");
    expect(fileIcon("a.zzz")).toBe("mi-file");
    expect(fileIcon("lib/util.ts")).toBe("mi-typescript");
    expect(fileIcon("src/a.test.ts")).toBe("mi-test-ts");
    expect(fileIcon("Cargo.lock")).toBe("mi-lock");
    expect(fileIcon(".gitignore")).toBe("mi-git");
    expect(fileIcon("IMG.PNG")).toBe("mi-image");
    expect(fileIcon("Makefile")).toBe("mi-file");
  });

  it("folderIcon knows common folders and their open state", () => {
    expect(folderIcon("src", false)).toBe("mi-folder-src");
    expect(folderIcon("src", true)).toBe("mi-folder-src-open");
    expect(folderIcon("Tests", false)).toBe("mi-folder-test");
    expect(folderIcon("whatever", true)).toBe("mi-folder-open");
  });
});
