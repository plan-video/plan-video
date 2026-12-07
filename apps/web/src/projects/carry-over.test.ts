/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { describe, expect, it, vi } from "vitest";

import type { SavedComposition, SavedNode } from "./composition";

vi.mock("./browser-store", () => ({ readText: vi.fn(), replaceText: vi.fn(), writeText: vi.fn() }));

const { editorAdditions, withAdditions } = await import("./carry-over");

const layer = (source: string, tag: string, props: Record<string, unknown> = {}, children: SavedNode[] = []): SavedNode => ({ tag, props, source, children });
const post = (scene: string, children: SavedNode[]): SavedComposition => ({ version: 1, children: [layer("index.tsx:s1", "scene", { name: scene, active: true }, children)] });
const names = (composition: SavedComposition) => composition.children[0]!.children.map((child) => child.props.name);

describe("a clip's project made again", () => {
  const made = new Set(["index.tsx:s1", "index.tsx:s2", "index.tsx:s3", "index.tsx:s4"]);
  const edited = post("Old name", [
    layer("index.tsx:s2", "video", { name: "Gameplay", src: "clips/stream.mp4" }),
    layer("index.tsx:bsong", "audio", { name: "My song", src: "sounds/song.mp3", start: 4 }),
    layer("index.tsx:s3", "captions", { name: "Captions", src: "captions/words.json" }),
    // The editor's split of Clip Studio's video and copy of its captions: the new project has its own.
    layer("index.tsx:bsplit", "video", { name: "Gameplay", src: "clips/stream.mp4" }),
    layer("index.tsx:bcopy", "captions", { name: "Captions", src: "captions/words.json" }),
    layer("index.tsx:btext", "text", { name: "Subscribe" }),
    layer("index.tsx:bpic", "image", { name: "Logo", src: "pictures/logo.png" }),
  ]);

  it("keeps the layers added in the editor and leaves out the ones made from the clip's own files", () => {
    expect(editorAdditions(edited, made).map(({ node }) => node.props.name)).toEqual(["My song", "Subscribe", "Logo"]);
  });

  it("puts them back where they sat, in order, under the new scene with fresh sources", () => {
    const next = post("New name", [
      layer("index.tsx:s2", "video", { name: "Gameplay", src: "clips/stream.mp4" }),
      layer("index.tsx:s3", "captions", { name: "Captions", src: "captions/words.json" }),
      layer("index.tsx:s4", "audio", { name: "Music", src: "sounds/music.wav" }),
    ]);
    const merged = withAdditions(next, editorAdditions(edited, made));
    expect(names(merged)).toEqual(["Gameplay", "My song", "Captions", "Subscribe", "Logo", "Music"]);
    const sources = merged.children[0]!.children.map((child) => child.source);
    expect(new Set(sources).size).toBe(sources.length);
    expect(sources.filter((source) => !next.children[0]!.children.some((child) => child.source === source))).toHaveLength(3);
    expect(names(next)).toEqual(["Gameplay", "Captions", "Music"]);
  });

  it("puts one whose layer before it is gone at the end, and one that came first at the start", () => {
    const first = post("Old", [layer("index.tsx:bintro", "text", { name: "Intro" }), layer("index.tsx:s2", "video", { name: "Gameplay", src: "clips/a.mp4" }), layer("index.tsx:boutro", "text", { name: "Outro" })]);
    const next = post("New", [layer("index.tsx:s2", "image", { name: "Facecam", src: "clips/a.mp4" })]);
    expect(names(withAdditions(next, editorAdditions(first, made)))).toEqual(["Intro", "Facecam", "Outro"]);
  });

  it("carries nothing from a project left as it was made", () => {
    expect(editorAdditions(post("Old", [layer("index.tsx:s2", "video", { name: "Gameplay", src: "clips/a.mp4" })]), made)).toEqual([]);
  });

  it("never carries a second active scene", () => {
    const extra = { version: 1 as const, children: [...edited.children, layer("index.tsx:bscene", "scene", { name: "Mine", active: true })] };
    const merged = withAdditions(post("New", []), editorAdditions(extra, made));
    expect(merged.children.filter((child) => child.props.active)).toHaveLength(1);
  });
});
