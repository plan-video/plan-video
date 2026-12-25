import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, { text: string; mtime: number }>();

vi.mock("./browser-store", () => ({
  baseName: (path: string) => path.slice(path.lastIndexOf("/") + 1),
  parentPath: (path: string) => path.slice(0, path.lastIndexOf("/")),
  readText: async (path: string) => files.get(path)?.text ?? null,
  statPath: async (path: string) => {
    const file = files.get(path);
    return file ? { size: file.text.length, mtime: file.mtime } : null;
  },
  copyTree: vi.fn(),
  existsPath: vi.fn(),
  listDirectory: vi.fn(),
  readBlob: vi.fn(),
  removeTree: vi.fn(),
  writeBytes: vi.fn(),
  writeText: async (path: string, text: string) => void files.set(path, { text, mtime: Date.now() }),
}));

const { BROWSER_PROJECTS_ROOT, browserGetProject, browserKeepDraft, browserProjectMaker, browserSetProjectMaker } = await import("./browser");

const dir = `${BROWSER_PROJECTS_ROOT}/@guest/night-market`;
const made = Date.parse("2026-11-27T10:00:00Z");

beforeEach(() => {
  files.clear();
  files.set(`${dir}/package.json`, { text: JSON.stringify({ projectId: "p1", displayName: "Night Market", main: "index.tsx" }), mtime: made });
  files.set(`${dir}/index.tsx`, { text: "", mtime: made });
  files.set(`${dir}/assets.yml`, { text: "", mtime: made });
});

describe("browserGetProject", () => {
  // New post exports a linked project again when this moves, so an edit made after the export goes out.
  it("dates the project by its last saved edit, not by when it was made", async () => {
    const edited = made + 60_000;
    files.set(`${dir}/composition.json`, { text: "{}", mtime: edited });
    expect((await browserGetProject(dir))?.modifiedAt).toBe(new Date(edited).toISOString());
  });

  it("dates a project nobody has edited by when it was made", async () => {
    expect((await browserGetProject(dir))?.modifiedAt).toBe(new Date(made).toISOString());
  });
});

describe("a draft", () => {
  it("is a project like any other once kept, with everything else it held", async () => {
    files.set(`${dir}/package.json`, { text: JSON.stringify({ projectId: "p1", displayName: "Night Market", madeIn: "clip-studio", draft: true }), mtime: made });
    expect((await browserGetProject(dir))?.draft).toBe(true);
    expect(await browserKeepDraft(dir)).toBe(true);
    expect(await browserGetProject(dir)).toMatchObject({ id: "p1", displayName: "Night Market", draft: undefined });
    expect(await browserProjectMaker(dir)).toMatchObject({ madeIn: "clip-studio" });
    expect(await browserKeepDraft(dir)).toBe(false);
  });
});

describe("the page that made a project", () => {
  // Free exports a project Clip Studio made with the watermark, from Clip Studio or the editor alike.
  it("is none for a project made in the editor", async () => {
    expect(await browserProjectMaker(dir)).toBeNull();
  });

  it("is written into an older project without losing what else it holds", async () => {
    await browserSetProjectMaker(dir, "clip-studio");
    expect(await browserProjectMaker(dir)).toEqual({ madeIn: "clip-studio", markSide: "right" });
    expect(await browserGetProject(dir)).toMatchObject({ id: "p1", displayName: "Night Market" });
  });

  it("keeps the corner the mark moved to, until the top right is clear again", async () => {
    await browserSetProjectMaker(dir, "clip-studio", "left");
    expect(await browserProjectMaker(dir)).toEqual({ madeIn: "clip-studio", markSide: "left" });
    await browserSetProjectMaker(dir, "clip-studio", "right");
    expect(await browserProjectMaker(dir)).toEqual({ madeIn: "clip-studio", markSide: "right" });
  });
});
